import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DAILY_EXAM_DURATION_SEC,
  type AssessmentDefinition,
  type ExamAttemptRecord,
  type ExamOptionKey,
  type ExamResultRecord,
  type LearningCourseAggregate,
  type LocalAiRuntimeReport,
  type ScheduledLearningSession,
} from '@me/contracts';
import {
  alignWatchedCoverageWithTranscript,
  buildLinearVideoExtents,
  evaluateExamClock,
  formatSecondsClock,
  generateGroundedAssessment,
  getCourseDisplayTitle,
  parseTranscriptContent,
  videoPositionToLinearOffset,
} from '@me/learn';
import { MeButton } from '../components/primitives/BrandAndButtons';
import {
  createLearningId,
  getLocalAiRuntimeReport,
  getLocalTodayDateString,
  getSessionExamOverview,
  getSessionIntelligenceBundle,
  probeYouTubeCaptions,
  saveCourseTranscriptBundle,
  saveExamAnswer,
  saveExamCoverageAndAssessment,
  startOrResumeExamAttempt,
  submitOrExpireExamAttempt,
  toUserFriendlyError,
  type YouTubeCaptionProbeResult,
} from './learningApi';

export interface ExamSessionViewProps {
  readonly course: LearningCourseAggregate;
  readonly session: ScheduledLearningSession;
  readonly onBackToPlayer: (jumpSec?: number) => void;
  readonly onExamExaminingStateChange?: (active: boolean) => void;
  readonly onExamResultRecorded?: (result: ExamResultRecord) => Promise<void> | void;
  readonly onContinueNextSession: (nextCursorLinearSec: number) => Promise<void> | void;
  readonly onFinishForToday: (nextCursorLinearSec: number) => Promise<void> | void;
}

const OPTION_KEYS: readonly ExamOptionKey[] = ['A', 'B', 'C', 'D'];

export const ExamSessionView: React.FC<ExamSessionViewProps> = ({
  course,
  session,
  onBackToPlayer,
  onExamExaminingStateChange,
  onExamResultRecorded,
  onContinueNextSession,
  onFinishForToday,
}) => {
  const displayTitle = getCourseDisplayTitle(course);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [assessment, setAssessment] = useState<AssessmentDefinition | null>(null);
  const [attempt, setAttempt] = useState<ExamAttemptRecord | null>(null);
  const [latestResult, setLatestResult] = useState<ExamResultRecord | null>(null);
  const [insufficiencyMsg, setInsufficiencyMsg] = useState<string | null>(null);
  const [aiReport, setAiReport] = useState<LocalAiRuntimeReport | null>(null);
  const [captionProbe, setCaptionProbe] = useState<YouTubeCaptionProbeResult | null>(null);

  const [qIndex, setQIndex] = useState(0);
  const [remainingSec, setRemainingSec] = useState<number>(DAILY_EXAM_DURATION_SEC);
  const [clockWarning, setClockWarning] = useState<'normal' | 'five_min' | 'one_min' | 'expired'>('normal');
  const [submitting, setSubmitting] = useState(false);
  const [confirmEarlySubmit, setConfirmEarlySubmit] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);

  // Missing transcript import UI
  const [attachOpen, setAttachOpen] = useState(false);
  const [pastedTranscript, setPastedTranscript] = useState('');
  const [importingTranscript, setImportingTranscript] = useState(false);

  const [nextCursorLinearSec, setNextCursorLinearSec] = useState<number>(() => {
    const segEnd = session.segments[session.segments.length - 1]?.endSec ?? session.totalDurationSec;
    return segEnd;
  });

  const autoExpiredRef = useRef(false);

  const computeAndPrepareExam = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    setInsufficiencyMsg(null);
    try {
      const [overview, runtime] = await Promise.all([
        getSessionExamOverview(session.id),
        getLocalAiRuntimeReport().catch(() => null),
      ]);
      if (runtime) setAiReport(runtime);

      const bundle = await getSessionIntelligenceBundle(course.id, session.id);
      const { extents } = buildLinearVideoExtents(
        course.videos.map((v) => ({
          sourceVideoId: v.id,
          videoId: v.videoId,
          videoTitle: v.title,
          orderIndex: v.orderIndex,
          durationSec: v.durationSec,
        }))
      );
      const linStartMap = new Map(extents.map((e) => [e.sourceVideoId, e.linearStartSec]));
      const watchedLin = bundle.watchedIntervals.map((w) => ({
        startSec: videoPositionToLinearOffset(extents, w.sourceVideoId, w.startSec),
        endSec: videoPositionToLinearOffset(extents, w.sourceVideoId, w.endSec),
      }));
      const skippedLin = bundle.skippedIntervals.map((sk) => ({
        startSec: videoPositionToLinearOffset(extents, sk.sourceVideoId, sk.startSec),
        endSec: videoPositionToLinearOffset(extents, sk.sourceVideoId, sk.endSec),
      }));

      const maxCursor = Math.max(
        session.cursorStartSec ?? 0,
        ...watchedLin.map((w) => Math.round(w.endSec)),
        ...skippedLin.map((s) => Math.round(s.endSec))
      );
      setNextCursorLinearSec(maxCursor);

      // If an active attempt already exists in DB, recover immediately without changing snapshot/questions!
      if (overview.activeAttempt && overview.assessment) {
        setAssessment(overview.assessment);
        setAttempt(overview.activeAttempt);
        setQIndex(
          Math.max(
            0,
            Math.min(
              overview.assessment.questions.length - 1,
              overview.activeAttempt.currentQuestionIndex
            )
          )
        );

        const clk = evaluateExamClock({
          attempt: overview.activeAttempt,
          timeLimitSec: overview.assessment.timeLimitSec,
        });
        if (clk.expired) {
          autoExpiredRef.current = true;
          const res = await submitOrExpireExamAttempt({
            attemptId: overview.activeAttempt.id,
            expiredAutoSubmitted: true,
          });
          setAttempt(null);
          setLatestResult(res);
          await onExamResultRecorded?.(res);
        } else {
          setRemainingSec(clk.remainingSec);
          setClockWarning(clk.warningLevel);
        }
        return;
      }

      if (overview.results.length > 0 && overview.assessment && session.state === 'completed') {
        setAssessment(overview.assessment);
        setLatestResult(overview.results[0]);
        return;
      }

      if (overview.assessment && overview.assessment.questions.length > 0 && overview.assessment.groundingVerified) {
        setAssessment(overview.assessment);
        if (overview.results.length > 0 && session.assessmentStatus !== 'ready') {
          setLatestResult(overview.results[0]);
        }
        return;
      }

      // Fresh alignment & generation over watched non-skipped coverage
      const alignment = alignWatchedCoverageWithTranscript({
        snapshotId: createLearningId('snap'),
        courseId: course.id,
        sessionId: session.id,
        civilDateLocal: getLocalTodayDateString(),
        videos: course.videos.map((v) => ({
          sourceVideoId: v.id,
          videoId: v.videoId,
          videoTitle: v.title,
          orderIndex: v.orderIndex,
          durationSec: v.durationSec,
        })),
        sessionStartLinearSec: session.cursorStartSec ?? 0,
        watchedLinearIntervals: watchedLin,
        skippedLinearIntervals: skippedLin,
        transcriptEntries: bundle.entries,
        notes: course.notes,
      });

      const gen = await generateGroundedAssessment({
        assessmentId: createLearningId('asmt'),
        courseId: course.id,
        sessionId: session.id,
        courseTitle: displayTitle,
        snapshot: alignment.snapshot,
        excerpts: alignment.excerpts,
        videoLinearStartBySourceId: linStartMap,
        watchedLinearIntervals: watchedLin,
        skippedLinearIntervals: skippedLin,
      });

      await saveExamCoverageAndAssessment({
        snapshot: alignment.snapshot,
        assessment: gen.assessment,
        newAssessmentStatus: gen.ok ? 'ready' : 'insufficient_material',
      });

      setAssessment(gen.assessment);
      if (!gen.ok) {
        setInsufficiencyMsg(gen.insufficiencyMessage ?? alignment.sufficiencyReason ?? 'Transcript required.');
        const firstVid = session.segments[0]?.videoId ?? course.videos[0]?.videoId;
        if (firstVid) {
          void probeYouTubeCaptions(firstVid)
            .then((probe) => setCaptionProbe(probe))
            .catch(() => {});
        }
      }
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [course, session, displayTitle, onExamResultRecorded]);

  useEffect(() => {
    void computeAndPrepareExam();
  }, [computeAndPrepareExam]);

  useEffect(() => {
    const examRunning = Boolean(attempt && !latestResult);
    onExamExaminingStateChange?.(examRunning);
    return () => onExamExaminingStateChange?.(false);
  }, [attempt, latestResult, onExamExaminingStateChange]);

  const handleSubmitExam = useCallback(
    async (expiredAutoSubmitted: boolean) => {
      if (!attempt || submitting) return;
      setSubmitting(true);
      setConfirmEarlySubmit(false);
      try {
        const res = await submitOrExpireExamAttempt({
          attemptId: attempt.id,
          expiredAutoSubmitted,
        });
        setAttempt(null);
        setLatestResult(res);
        await onExamResultRecorded?.(res);
      } catch (err) {
        setErrorMsg(toUserFriendlyError(err));
      } finally {
        setSubmitting(false);
      }
    },
    [attempt, submitting, onExamResultRecorded]
  );

  // Live 1s countdown synchronized cleanly against persisted UTC deadline
  useEffect(() => {
    if (!attempt || !assessment || latestResult) return;
    autoExpiredRef.current = false;
    const tick = () => {
      const clk = evaluateExamClock({
        attempt,
        timeLimitSec: assessment.timeLimitSec,
      });
      setRemainingSec(clk.remainingSec);
      setClockWarning(clk.warningLevel);
      if (clk.expired && !autoExpiredRef.current) {
        autoExpiredRef.current = true;
        void handleSubmitExam(true);
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [attempt, assessment, latestResult, handleSubmitExam]);

  const handleStartExam = async (forceNew = false) => {
    if (!assessment || assessment.questions.length === 0) return;
    setErrorMsg(null);
    setReviewOpen(false);
    if (forceNew) setLatestResult(null);
    try {
      const overview = await startOrResumeExamAttempt({
        assessmentId: assessment.id,
        courseId: course.id,
        sessionId: session.id,
        timeLimitSec: assessment.timeLimitSec,
      });
      if (overview.activeAttempt) {
        setAttempt(overview.activeAttempt);
        setQIndex(overview.activeAttempt.currentQuestionIndex || 0);
        const clk = evaluateExamClock({
          attempt: overview.activeAttempt,
          timeLimitSec: assessment.timeLimitSec,
        });
        setRemainingSec(clk.remainingSec);
        setClockWarning(clk.warningLevel);
      }
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    }
  };

  const activeQuestion =
    assessment && assessment.questions.length > 0
      ? assessment.questions[Math.max(0, Math.min(assessment.questions.length - 1, qIndex))]
      : undefined;

  const handleSelectOption = useCallback(
    async (option: ExamOptionKey) => {
      if (!attempt || !activeQuestion || !assessment) return;
      const existing = attempt.answers[activeQuestion.id];
      const nextElapsed = Math.max(
        attempt.monotonicElapsedSec,
        Math.round(assessment.timeLimitSec - remainingSec)
      );
      const updatedAttempt: ExamAttemptRecord = {
        ...attempt,
        monotonicElapsedSec: nextElapsed,
        currentQuestionIndex: qIndex,
        answers: {
          ...attempt.answers,
          [activeQuestion.id]: {
            questionId: activeQuestion.id,
            selectedOption: option,
            flagged: existing?.flagged ?? false,
            updatedAtUtc: new Date().toISOString(),
          },
        },
      };
      setAttempt(updatedAttempt);
      try {
        await saveExamAnswer({
          attemptId: attempt.id,
          questionId: activeQuestion.id,
          selectedOption: option,
          flagged: existing?.flagged ?? false,
          currentQuestionIndex: qIndex,
          monotonicElapsedSec: nextElapsed,
        });
      } catch {
        // UI state preserved; next interaction retries DB write cleanly
      }
    },
    [attempt, activeQuestion, assessment, remainingSec, qIndex]
  );

  const handleToggleFlag = useCallback(async () => {
    if (!attempt || !activeQuestion || !assessment) return;
    const existing = attempt.answers[activeQuestion.id];
    const nextFlag = !(existing?.flagged ?? false);
    const nextElapsed = Math.max(
      attempt.monotonicElapsedSec,
      Math.round(assessment.timeLimitSec - remainingSec)
    );
    setAttempt({
      ...attempt,
      answers: {
        ...attempt.answers,
        [activeQuestion.id]: {
          questionId: activeQuestion.id,
          selectedOption: existing?.selectedOption,
          flagged: nextFlag,
          updatedAtUtc: new Date().toISOString(),
        },
      },
    });
    await saveExamAnswer({
      attemptId: attempt.id,
      questionId: activeQuestion.id,
      selectedOption: existing?.selectedOption,
      flagged: nextFlag,
      currentQuestionIndex: qIndex,
      monotonicElapsedSec: nextElapsed,
    }).catch(() => {});
  }, [attempt, activeQuestion, assessment, remainingSec, qIndex]);

  // Keyboard shortcuts during active exam: 1-4 / A-D select option, F flag, ArrowLeft/Right navigate
  useEffect(() => {
    if (!attempt || latestResult) return;
    const onKey = (e: KeyboardEvent) => {
      const tgt = e.target as HTMLElement | null;
      if (tgt?.tagName === 'TEXTAREA' || tgt?.tagName === 'INPUT') return;
      if (e.key === '1' || e.key.toLowerCase() === 'a') void handleSelectOption('A');
      else if (e.key === '2' || e.key.toLowerCase() === 'b') void handleSelectOption('B');
      else if (e.key === '3' || e.key.toLowerCase() === 'c') void handleSelectOption('C');
      else if (e.key === '4' || e.key.toLowerCase() === 'd') void handleSelectOption('D');
      else if (e.key.toLowerCase() === 'f') void handleToggleFlag();
      else if (e.key === 'ArrowRight' && assessment) {
        setQIndex((prev) => Math.min(assessment.questions.length - 1, prev + 1));
      } else if (e.key === 'ArrowLeft') {
        setQIndex((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [attempt, latestResult, assessment, handleSelectOption, handleToggleFlag]);

  const handleImportTranscriptText = async (rawText: string, label: string) => {
    if (!rawText.trim()) return;
    setImportingTranscript(true);
    setErrorMsg(null);
    try {
      const targetVid =
        course.videos.find((v) => v.id === session.segments[0]?.sourceVideoId) ?? course.videos[0];
      if (!targetVid) throw new Error('No video descriptor found.');
      const srcId = createLearningId('trsrc');
      const parsed = parseTranscriptContent({
        rawText,
        courseId: course.id,
        sourceId: srcId,
        sourceVideoId: targetVid.id,
        videoId: targetVid.videoId,
        videoDurationSec: targetVid.durationSec,
      });
      if (parsed.entries.length === 0) {
        throw new Error(
          'No timestamped entries were found. Use .srt, .vtt, or timestamped lines like "00:15 Topic summary...".'
        );
      }
      await saveCourseTranscriptBundle(
        {
          id: srcId,
          courseId: course.id,
          sourceKind: parsed.sourceKind,
          languageCode: 'en',
          label,
          entryCount: parsed.entries.length,
          coveredSec: parsed.coveredSec,
          createdAtUtc: new Date().toISOString(),
        },
        parsed.entries
      );
      setAttachOpen(false);
      setPastedTranscript('');
      await computeAndPrepareExam();
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setImportingTranscript(false);
    }
  };

  const answeredCount = useMemo(() => {
    if (!attempt || !assessment) return 0;
    return assessment.questions.filter((q) => Boolean(attempt.answers[q.id]?.selectedOption)).length;
  }, [attempt, assessment]);

  if (loading) {
    return (
      <div
        style={{
          padding: '32px',
          borderRadius: 'var(--radius-major)',
          background: 'var(--surface-elevated)',
          border: '1px solid var(--border-hairline)',
          color: 'var(--ink-secondary)',
        }}
      >
        Aligning your watched material and verifying comprehension coverage...
      </div>
    );
  }

  // RESULT. Screen
  if (latestResult) {
    return (
      <div data-testid="exam-result-view" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
        <div
          style={{
            padding: '28px',
            borderRadius: 'var(--radius-major)',
            background: latestResult.passed ? 'var(--notif-tint-mineral)' : 'var(--notif-tint-vermilion)',
            border: latestResult.passed
              ? '1px solid rgba(25, 195, 125, 0.35)'
              : '1px solid rgba(255, 89, 52, 0.35)',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
            <div>
              <div className="type-kicker" style={{ color: latestResult.passed ? 'var(--accent-complete)' : 'var(--me-vermilion)' }}>
                RESULT · {displayTitle.toUpperCase()}
              </div>
              <h1 className="type-wordmark" style={{ margin: '6px 0 0', fontSize: 'clamp(1.9rem, 3vw, 2.5rem)' }}>
                {latestResult.passed ? (latestResult.distinction ? 'Mastered.' : 'Passed.') : 'Needs Review.'}
              </h1>
              <p className="type-caption" style={{ margin: '6px 0 0', color: 'var(--ink-secondary)' }}>
                {latestResult.expiredAutoSubmitted
                  ? 'Time expired — your saved answers were automatically graded.'
                  : latestResult.mode === 'practice'
                    ? 'Practice retake completed (0 duplicate XP).'
                    : latestResult.passed
                      ? 'Understanding verified for today’s watched lecture segment.'
                      : 'Review weak sections below and retake when ready — no study XP is lost.'}
              </p>
            </div>

            <div style={{ textAlign: 'right' }}>
              <div className="type-wordmark" data-testid="exam-score-percent" style={{ fontSize: '2.4rem' }}>
                {latestResult.scorePercent}%
              </div>
              <div className="type-mono" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
                {latestResult.correctCount} / {latestResult.totalQuestions} correct
                {latestResult.xpAwarded > 0 ? ` · +${latestResult.xpAwarded} XP` : ''}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }} data-notif-guard="true">
            {latestResult.passed ? (
              <>
                <MeButton
                  variant="complete"
                  data-testid="exam-continue-learning-btn"
                  onClick={() => void onContinueNextSession(nextCursorLinearSec)}
                >
                  Continue Learning
                </MeButton>
                <MeButton
                  variant="primary"
                  data-testid="exam-finish-today-btn"
                  onClick={() => void onFinishForToday(nextCursorLinearSec)}
                >
                  Finish for Today
                </MeButton>
              </>
            ) : (
              <>
                <MeButton
                  variant="learn"
                  data-testid="exam-retry-btn"
                  onClick={() => void handleStartExam(true)}
                >
                  Retry 15-Minute Exam
                </MeButton>
                <MeButton
                  variant="secondary"
                  onClick={() => onBackToPlayer()}
                >
                  Return to Video
                </MeButton>
              </>
            )}

            <MeButton
              variant="ghost"
              data-testid="exam-review-answers-btn"
              onClick={() => setReviewOpen((o) => !o)}
            >
              {reviewOpen ? 'Hide Answer Review' : 'Review Answers'}
            </MeButton>
          </div>
        </div>

        {reviewOpen && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }} data-testid="exam-review-list">
            {latestResult.breakdown.map((item) => (
              <div
                key={item.questionId}
                style={{
                  padding: '16px 18px',
                  borderRadius: 'var(--radius-secondary)',
                  background: 'var(--surface-elevated)',
                  border: item.isCorrect
                    ? '1px solid rgba(25, 195, 125, 0.32)'
                    : '1px solid rgba(255, 89, 52, 0.32)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', alignItems: 'center' }}>
                  <span className="type-kicker" style={{ color: item.isCorrect ? 'var(--accent-complete)' : 'var(--me-vermilion)' }}>
                    Q{item.questionNumber} · {item.isCorrect ? 'CORRECT' : `INCORRECT (CHOSE ${item.selectedOption ?? 'NONE'} · ANSWER ${item.correctOption})`}
                  </span>
                  <button
                    type="button"
                    onClick={() => onBackToPlayer(item.sourceStartSec)}
                    style={{
                      border: 'none',
                      background: 'var(--notif-tint-cobalt)',
                      color: 'var(--accent-learn)',
                      padding: '4px 10px',
                      borderRadius: '8px',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Watch {formatSecondsClock(item.sourceStartSec)}
                  </button>
                </div>
                <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>{item.prompt}</div>
                <div className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                  Correct answer ({item.correctOption}): {item.options[item.correctOption]}
                </div>
                <div className="type-caption" style={{ color: 'var(--ink-muted)' }}>
                  {item.explanation}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // Active RECALL. Screen
  if (attempt && activeQuestion && assessment) {
    const selectedOpt = attempt.answers[activeQuestion.id]?.selectedOption;
    const isFlagged = attempt.answers[activeQuestion.id]?.flagged ?? false;
    const timerColor =
      clockWarning === 'one_min'
        ? 'var(--me-vermilion)'
        : clockWarning === 'five_min'
          ? 'var(--me-champagne)'
          : 'var(--accent-learn)';

    return (
      <div data-testid="exam-active-view" style={{ display: 'flex', flexDirection: 'column', gap: '18px', maxWidth: '880px' }}>
        <div
          data-notif-guard="true"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div className="type-kicker" style={{ color: 'var(--accent-learn)' }}>
              RECALL · {displayTitle.toUpperCase()}
            </div>
            <h1 className="type-title" style={{ margin: '4px 0 0', fontSize: '1.35rem' }}>
              Question {activeQuestion.questionNumber} of {assessment.questionCount}
            </h1>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              data-testid="exam-timer-badge"
              style={{
                padding: '8px 14px',
                borderRadius: '12px',
                background: 'var(--surface-elevated)',
                border: `1px solid ${timerColor}`,
                color: timerColor,
                fontWeight: 800,
              }}
              className="type-timer"
            >
              {formatSecondsClock(remainingSec)}
            </div>
            <MeButton
              variant="secondary"
              size="sm"
              disabled={submitting}
              data-testid="exam-submit-top-btn"
              onClick={() => {
                if (answeredCount < assessment.questionCount) {
                  setConfirmEarlySubmit(true);
                } else {
                  void handleSubmitExam(false);
                }
              }}
            >
              Submit ({answeredCount}/{assessment.questionCount})
            </MeButton>
          </div>
        </div>

        {/* Question Strip */}
        <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
          {assessment.questions.map((q, idx) => {
            const ans = attempt.answers[q.id];
            const isCur = idx === qIndex;
            const isAns = Boolean(ans?.selectedOption);
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => setQIndex(idx)}
                style={{
                  width: '28px',
                  height: '28px',
                  borderRadius: '8px',
                  border: isCur
                    ? '2px solid var(--me-cobalt)'
                    : ans?.flagged
                      ? '1px solid var(--me-champagne)'
                      : '1px solid var(--border-hairline)',
                  background: isCur
                    ? 'var(--me-cobalt)'
                    : isAns
                      ? 'var(--notif-tint-mineral)'
                      : 'var(--surface-elevated)',
                  color: isCur ? '#FFFFFF' : isAns ? 'var(--accent-complete)' : 'var(--ink-secondary)',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {q.questionNumber}
              </button>
            );
          })}
        </div>

        {/* Question Card */}
        <div
          style={{
            padding: '26px',
            borderRadius: 'var(--radius-major)',
            background: 'var(--surface-elevated)',
            border: '1px solid var(--border-hairline)',
            display: 'flex',
            flexDirection: 'column',
            gap: '18px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
            <span className="type-mono" style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
              Source timestamp {formatSecondsClock(activeQuestion.sourceStartSec)}
            </span>
            <button
              type="button"
              onClick={() => void handleToggleFlag()}
              style={{
                padding: '5px 10px',
                borderRadius: '8px',
                border: isFlagged ? '1px solid var(--me-champagne)' : '1px solid var(--border-hairline)',
                background: isFlagged ? 'var(--notif-tint-champagne)' : 'transparent',
                color: isFlagged ? 'var(--me-champagne)' : 'var(--ink-secondary)',
                fontSize: '0.76rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {isFlagged ? 'Flagged' : 'Flag (F)'}
            </button>
          </div>

          <div
            data-testid="exam-question-prompt"
            style={{ fontSize: '1.14rem', fontWeight: 700, lineHeight: 1.48, color: 'var(--ink-primary)' }}
          >
            {activeQuestion.prompt}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {OPTION_KEYS.map((key, idx) => {
              const selected = selectedOpt === key;
              return (
                <button
                  key={key}
                  type="button"
                  data-testid={`exam-option-${key}`}
                  onClick={() => void handleSelectOption(key)}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '32px minmax(0, 1fr)',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '14px 16px',
                    borderRadius: '14px',
                    textAlign: 'left',
                    border: selected
                      ? '2px solid var(--me-cobalt)'
                      : '1px solid var(--border-hairline)',
                    background: selected ? 'var(--notif-tint-cobalt)' : 'var(--surface-base)',
                    color: 'var(--ink-primary)',
                    cursor: 'pointer',
                  }}
                >
                  <span
                    className="type-mono"
                    style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: '8px',
                      background: selected ? 'var(--me-cobalt)' : 'var(--surface-sunken)',
                      color: selected ? '#FFFFFF' : 'var(--ink-secondary)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 800,
                      fontSize: '0.82rem',
                    }}
                  >
                    {idx + 1}
                  </span>
                  <span style={{ fontSize: '0.96rem', lineHeight: 1.45 }}>
                    {activeQuestion.options[key]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <MeButton
            variant="secondary"
            disabled={qIndex === 0}
            onClick={() => setQIndex((i) => Math.max(0, i - 1))}
          >
            Previous
          </MeButton>

          <div className="type-caption" style={{ color: 'var(--ink-muted)' }}>
            Keys 1–4 select · Arrows move · Auto-saved
          </div>

          {qIndex + 1 < assessment.questionCount ? (
            <MeButton
              variant="learn"
              data-testid="exam-next-q-btn"
              onClick={() => setQIndex((i) => Math.min(assessment.questionCount - 1, i + 1))}
            >
              Next Question
            </MeButton>
          ) : (
            <MeButton
              variant="complete"
              disabled={submitting}
              data-testid="exam-finish-submit-btn"
              onClick={() => {
                if (answeredCount < assessment.questionCount) {
                  setConfirmEarlySubmit(true);
                } else {
                  void handleSubmitExam(false);
                }
              }}
            >
              {submitting ? 'Grading...' : 'Finish & Grade'}
            </MeButton>
          )}
        </div>

        {confirmEarlySubmit && (
          <div
            style={{
              padding: '16px 18px',
              borderRadius: '14px',
              background: 'var(--notif-tint-champagne)',
              border: '1px solid rgba(255, 209, 92, 0.45)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ fontSize: '0.88rem' }}>
              {assessment.questionCount - answeredCount} question(s) are unanswered and will count as incorrect. Submit anyway?
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <MeButton variant="secondary" size="sm" onClick={() => setConfirmEarlySubmit(false)}>
                Keep Answering
              </MeButton>
              <MeButton variant="primary" size="sm" onClick={() => void handleSubmitExam(false)}>
                Submit Exam Now
              </MeButton>
            </div>
          </div>
        )}
      </div>
    );
  }

  // EXAM READY. or INSUFFICIENT MATERIAL Entry Screen
  const canStartExam = Boolean(assessment && assessment.questions.length > 0 && !insufficiencyMsg);

  return (
    <div data-testid="exam-ready-view" style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '820px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <MeButton variant="secondary" size="sm" icon="previous" onClick={() => onBackToPlayer()}>
          Back to Video
        </MeButton>
        {aiReport && (
          <span className="type-caption" style={{ color: 'var(--ink-muted)' }}>
            {aiReport.ollamaDetected ? 'Local AI ready' : 'Grounded comprehension engine'}
          </span>
        )}
      </div>

      <div
        style={{
          padding: '28px',
          borderRadius: 'var(--radius-major)',
          background: canStartExam ? 'var(--me-cobalt)' : 'var(--surface-elevated)',
          color: canStartExam ? '#FFFFFF' : 'var(--ink-primary)',
          border: canStartExam ? 'none' : '1px solid var(--border-hairline)',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
      >
        <div
          className="type-kicker"
          style={{ color: canStartExam ? 'rgba(255,255,255,0.82)' : 'var(--me-champagne)' }}
        >
          {canStartExam ? 'EXAM READY.' : 'TRANSCRIPT NEEDED FOR GROUNDED EXAM'}
        </div>
        <h1 className="type-wordmark" style={{ margin: 0, fontSize: 'clamp(1.7rem, 2.8vw, 2.3rem)', color: 'inherit' }}>
          {displayTitle}
        </h1>

        {canStartExam && assessment ? (
          <>
            <p style={{ margin: 0, fontSize: '0.96rem', color: 'rgba(255,255,255,0.9)', lineHeight: 1.55 }}>
              {assessment.questionCount} comprehension questions grounded directly in your watched lecture — excluding skipped intervals. Passing threshold is {assessment.passThresholdPercent}%.
            </p>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '4px' }} data-notif-guard="true">
              <button
                type="button"
                data-testid="start-15m-exam-btn"
                onClick={() => void handleStartExam(false)}
                style={{
                  padding: '11px 20px',
                  borderRadius: '12px',
                  border: 'none',
                  background: '#FFFFFF',
                  color: '#111111',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                Start 15-Minute Exam
              </button>
              <button
                type="button"
                onClick={() => setAttachOpen((o) => !o)}
                style={{
                  padding: '11px 16px',
                  borderRadius: '12px',
                  border: '1px solid rgba(255,255,255,0.35)',
                  background: 'transparent',
                  color: '#FFFFFF',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Update Transcript
              </button>
            </div>
          </>
        ) : (
          <>
            <p style={{ margin: 0, fontSize: '0.94rem', color: 'var(--ink-secondary)', lineHeight: 1.55 }}>
              {insufficiencyMsg ??
                'Attach a subtitle file (.srt or .vtt) or paste lecture transcript/notes so ME. can ground all 30 exam questions strictly in what you watched.'}
            </p>
            {captionProbe && (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: '12px',
                  background: 'var(--surface-sunken)',
                  fontSize: '0.84rem',
                  color: 'var(--ink-secondary)',
                }}
              >
                <strong>Caption check:</strong> {captionProbe.explanation}
              </div>
            )}
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <MeButton variant="learn" onClick={() => setAttachOpen(true)} data-testid="open-transcript-import-btn">
                Import .SRT / .VTT / Transcript
              </MeButton>
              <MeButton variant="secondary" onClick={() => void computeAndPrepareExam()}>
                Re-check Coverage
              </MeButton>
            </div>
          </>
        )}
      </div>

      {errorMsg && (
        <div
          role="alert"
          style={{
            padding: '12px 16px',
            borderRadius: '12px',
            background: 'var(--notif-tint-vermilion)',
            color: 'var(--ink-primary)',
            fontSize: '0.88rem',
          }}
        >
          {errorMsg}
        </div>
      )}

      {(attachOpen || !canStartExam) && (
        <div
          style={{
            padding: '20px',
            borderRadius: 'var(--radius-secondary)',
            background: 'var(--surface-elevated)',
            border: '1px solid var(--border-hairline)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div className="type-title" style={{ fontSize: '1.02rem' }}>
              Attach Transcript or Caption File
            </div>
            <label
              style={{
                padding: '7px 14px',
                borderRadius: '10px',
                background: 'var(--notif-tint-cobalt)',
                color: 'var(--accent-learn)',
                fontSize: '0.82rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Choose .SRT / .VTT File
              <input
                type="file"
                accept=".srt,.vtt,.txt"
                data-testid="transcript-file-input"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  void file.text().then((txt) => handleImportTranscriptText(txt, file.name));
                }}
              />
            </label>
          </div>

          <textarea
            rows={5}
            data-testid="transcript-paste-textarea"
            value={pastedTranscript}
            onChange={(e) => setPastedTranscript(e.target.value)}
            placeholder="Or paste .srt / .vtt / timestamped transcript lines (e.g. 00:45 Key concept explanation...)"
            style={{
              width: '100%',
              padding: '10px 12px',
              borderRadius: '10px',
              border: '1px solid var(--border-hairline)',
              background: 'var(--surface-base)',
              color: 'var(--ink-primary)',
              fontFamily: 'inherit',
              fontSize: '0.86rem',
            }}
          />

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <MeButton
              variant="learn"
              size="sm"
              disabled={importingTranscript || !pastedTranscript.trim()}
              data-testid="save-transcript-btn"
              onClick={() => void handleImportTranscriptText(pastedTranscript, 'Pasted Transcript')}
            >
              {importingTranscript ? 'Indexing...' : 'Save Transcript & Build Exam'}
            </MeButton>
          </div>
        </div>
      )}
    </div>
  );
};
