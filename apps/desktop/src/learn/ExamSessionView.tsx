import { StudyMaterialPanel } from './StudyMaterialPanel';
import './learnStudio.css';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DAILY_EXAM_DURATION_SEC,
  EXAM_PASS_THRESHOLD_PERCENT,
  EXAM_QUESTION_COUNT,
  type AssessmentDefinition,
  type ExamAttemptRecord,
  type ExamOptionKey,
  type ExamResultRecord,
  type GroundedAssessmentQuestion,
  type LearningCourseAggregate,
  type LocalAiRuntimeReport,
  type ScheduledLearningSession,
  type WatchedTranscriptExcerpt,
} from '@me/contracts';
import {
  alignWatchedCoverageWithTranscript,
  buildLinearVideoExtents,
  buildCoherentLecturePassages,
  evaluateExamClock,
  formatSecondsClock,
  generateGroundedAssessment,
  getCourseDisplayTitle,
  type IAssessmentModelAdapter,
  parseTranscriptContent,
  videoPositionToLinearOffset,
  verifyGroundedAssessment,
  isAcademicMcq,
} from '@me/learn';
import { MeButton } from '../components/primitives/BrandAndButtons';
import {
  cancelLocalLlmGeneration,
  createLearningId,
  type Cs50DiscoveryResult,
  discoverOfficialCs50Resources,
  generateGroundedQuestionsLocalLlm,
  getLocalAiRuntimeReport,
  getLocalTodayDateString,
  getSessionExamOverview,
  getSessionIntelligenceBundle,
  importCs50LectureSrtWithMapping,
  probeYouTubeCaptions,
  saveCourseTranscriptBundle,
  saveExamAnswer,
  replaceLegacyExam,
  saveExamCoverageAndAssessment,
  startOrResumeExamAttempt,
  submitOrExpireExamAttempt,
  toUserFriendlyError,
  type YouTubeCaptionProbeResult,
} from './learningApi';

export interface ExamSessionViewProps {
  readonly autoStart?: boolean;
  readonly course: LearningCourseAggregate;
  readonly session: ScheduledLearningSession;
  readonly onBackToPlayer: (jumpSec?: number) => void;
  readonly onExamExaminingStateChange?: (active: boolean) => void;
  readonly onExamResultRecorded?: (result: ExamResultRecord) => Promise<void> | void;
  readonly onContinueNextSession: (nextCursorLinearSec: number) => Promise<void> | void;
  readonly onFinishForToday: (nextCursorLinearSec: number) => Promise<void> | void;
}

const OPTION_KEYS: readonly ExamOptionKey[] = ['A', 'B', 'C', 'D'];

function usableExam(assessment: AssessmentDefinition | null | undefined): assessment is AssessmentDefinition {
  return Boolean(assessment && assessment.modelIdentifier?.startsWith('me-academic-mcq-v2') && assessment.groundingVerified &&
    assessment.questionCount === EXAM_QUESTION_COUNT && assessment.questions.length === EXAM_QUESTION_COUNT &&
    assessment.timeLimitSec === DAILY_EXAM_DURATION_SEC &&
    assessment.passThresholdPercent === EXAM_PASS_THRESHOLD_PERCENT &&
    assessment.questions.every((q, i) => isAcademicMcq(q) && q.questionNumber === i + 1 && q.id &&
      OPTION_KEYS.includes(q.correctOption) && q.prompt?.trim() &&
      OPTION_KEYS.every((key) => q.options?.[key]?.trim()) &&
      new Set(OPTION_KEYS.map((key) => q.options[key].trim().toLowerCase())).size === 4) &&
    new Set(assessment.questions.map((q) => q.id)).size === EXAM_QUESTION_COUNT);
}

export const ExamSessionView: React.FC<ExamSessionViewProps> = ({
  autoStart = false,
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
  const [legacyExamId, setLegacyExamId] = useState<string | null>(null);
  const [replacingLegacy, setReplacingLegacy] = useState(false);
  const [prepStageLabel, setPrepStageLabel] = useState('Finding covered material');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [assessment, setAssessment] = useState<AssessmentDefinition | null>(null);
  const [attempt, setAttempt] = useState<ExamAttemptRecord | null>(null);
  const [latestResult, setLatestResult] = useState<ExamResultRecord | null>(null);
  const [insufficiencyMsg, setInsufficiencyMsg] = useState<string | null>(null);
  const [aiReport, setAiReport] = useState<LocalAiRuntimeReport | null>(null);
  const [captionProbe, setCaptionProbe] = useState<YouTubeCaptionProbeResult | null>(null);
  const [cs50Catalog, setCs50Catalog] = useState<Cs50DiscoveryResult | null>(null);
  const [cs50BusyKey, setCs50BusyKey] = useState<string | null>(null);

  const [qIndex, setQIndex] = useState(0);
  const [remainingSec, setRemainingSec] = useState<number>(DAILY_EXAM_DURATION_SEC);
  const [clockWarning, setClockWarning] = useState<'normal' | 'five_min' | 'one_min' | 'expired'>('normal');
  const [submitting, setSubmitting] = useState(false);
  const [startingExam, setStartingExam] = useState(false);
  const [savingAnswer, setSavingAnswer] = useState(false);
  const [confirmEarlySubmit, setConfirmEarlySubmit] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);

  // Missing transcript recovery controls
  const [attachOpen, setAttachOpen] = useState(false);
  const [studyMaterialOpen,setStudyMaterialOpen]=useState(false);
  const [pastedTranscript, setPastedTranscript] = useState('');
  const [importingTranscript, setImportingTranscript] = useState(false);
  const [dragOverFile, setDragOverFile] = useState(false);

  const [nextCursorLinearSec, setNextCursorLinearSec] = useState<number>(() => {
    const segEnd = session.segments[session.segments.length - 1]?.endSec ?? session.totalDurationSec;
    return segEnd;
  });

  const autoExpiredRef = useRef(false);
  const prepNonceRef = useRef(0);
  const preparingRef = useRef(false);
  const startingRef = useRef(false);
  const autoStartConsumed = useRef(false);
  const submittingRef = useRef(false);
  const answerBusyRef = useRef(false);
  const answerWriteRef = useRef<Promise<void>>(Promise.resolve());
  const onExamResultRecordedRef = useRef(onExamResultRecorded);
  onExamResultRecordedRef.current = onExamResultRecorded;
  const courseRef = useRef(course);
  courseRef.current = course;
  const sessionRef = useRef(session);
  sessionRef.current = session;

  const isCs50Course = useMemo(() => {
    const t = course.title.toLowerCase();
    return (
      t.includes('cs50') ||
      course.sourceUrl.includes('5NgNicANyqM') ||
      t.includes('harvard')
    );
  }, [course.title, course.sourceUrl]);

  const computeAndPrepareExam = useCallback(async () => {
    if (preparingRef.current) return;
    preparingRef.current = true;
    const reqNonce = ++prepNonceRef.current;
    const curCourse = courseRef.current;
    const curSession = sessionRef.current;
    setLoading(true);
    setPrepStageLabel('Finding covered material');
    setLegacyExamId(null);
    setErrorMsg(null);
    setInsufficiencyMsg(null);
    setCaptionProbe(null);

    try {
      const [overview, runtime] = await Promise.all([
        getSessionExamOverview(curSession.id),
        getLocalAiRuntimeReport().catch(() => null),
      ]);
      if (reqNonce !== prepNonceRef.current) return;
      if (runtime) setAiReport(runtime);

      const bundle = await getSessionIntelligenceBundle(curCourse.id, curSession.id);
      if (reqNonce !== prepNonceRef.current) return;

      const { extents } = buildLinearVideoExtents(
        curCourse.videos.map((v) => ({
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
        curSession.cursorStartSec ?? 0,
        ...watchedLin.map((w) => Math.round(w.endSec)),
        ...skippedLin.map((s) => Math.round(s.endSec))
      );
      setNextCursorLinearSec(maxCursor);

      if (overview.activeAttempt) {
        if (overview.assessment && !overview.assessment.modelIdentifier?.startsWith('me-academic-mcq-v2') && !overview.results.some((r) => r.passed)) {
          setAttempt(null);
          setAssessment(null);
          setLegacyExamId(overview.assessment.id);
          return;
        }
        if (!usableExam(overview.assessment) || overview.activeAttempt.assessmentId !== overview.assessment.id) {
          throw new Error('This saved attempt requires recovery. Its records have been preserved; do not start a replacement exam.');
        }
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
          await onExamResultRecordedRef.current?.(res);
        } else {
          setRemainingSec(clk.remainingSec);
          setClockWarning(clk.warningLevel);
        }
        return;
      }

      // Preserve attempted assessments and historical results.
      if (overview.results.length > 0) {
        if (overview.assessment && !overview.assessment.modelIdentifier?.startsWith('me-academic-mcq-v2') && !overview.results.some((r) => r.passed)) {
          setAttempt(null);
          setLatestResult(null);
          setLegacyExamId(overview.assessment.id);
          return;
        }
        setLatestResult(overview.results[0]);
        if (usableExam(overview.assessment)) setAssessment(overview.assessment);
        return;
      }

      setPrepStageLabel('Aligning transcripts & timestamps');
      const alignment = alignWatchedCoverageWithTranscript({
        snapshotId: createLearningId('snap'),
        courseId: curCourse.id,
        sessionId: curSession.id,
        civilDateLocal: getLocalTodayDateString(),
        videos: curCourse.videos.map((v) => ({
          sourceVideoId: v.id,
          videoId: v.videoId,
          videoTitle: v.title,
          orderIndex: v.orderIndex,
          durationSec: v.durationSec,
        })),
        sessionStartLinearSec: curSession.cursorStartSec ?? 0,
        watchedLinearIntervals: watchedLin,
        skippedLinearIntervals: skippedLin,
        transcriptEntries: bundle.entries,
        compilationMappings: bundle.compilationMappings,
        notes: curCourse.notes,
      });

      if (usableExam(overview.assessment) && verifyGroundedAssessment({
        questions: overview.assessment.questions,
        watchedLinearIntervals: watchedLin,
        skippedLinearIntervals: skippedLin,
        videoLinearStartBySourceId: linStartMap,
        expectedQuestionCount: EXAM_QUESTION_COUNT,
        evidencePassages: buildCoherentLecturePassages(alignment.excerpts),
      }).valid) {
        setAssessment(overview.assessment);
        return;
      }
      setAssessment(null);
      let localAdapter: IAssessmentModelAdapter | undefined;
      if (
        alignment.snapshot.availabilityStatus !== 'insufficient_grounded_material' &&
        runtime?.llamaCliDetected &&
        runtime.activeLlmModel
      ) {
        localAdapter = {
          kind: 'local_llm',
          modelIdentifier: runtime.activeLlmModel,
          generateQuestionsJson: async () => '{"questions":[]}',
          generateFromPassages: async ({
            courseTitle,
            passages,
            questionCount,
          }: {
            readonly courseTitle: string;
            readonly passages: readonly WatchedTranscriptExcerpt[];
            readonly questionCount: number;
          }) => {
            setPrepStageLabel(`Local AI is generating additional questions (${questionCount} requested)…`);
            const request = generateGroundedQuestionsLocalLlm({
              courseTitle,
              passages: passages.map((p) => ({
                sourceVideoId: p.sourceVideoId,
                videoId: p.videoId,
                startSec: p.startSec,
                endSec: p.endSec,
                text: p.text,
              })),
              questionCount,
            });
            let timeoutId: number | undefined;
            const res = await Promise.race([
              request,
              new Promise<never>((_, reject) => {
                timeoutId = window.setTimeout(() => {
                  void cancelLocalLlmGeneration().catch(() => {});
                  reject(new Error('Local AI exceeded its bounded preparation budget.'));
                }, Math.min(200_000, 70_000 + questionCount * 4_000));
              }),
            ]).finally(() => window.clearTimeout(timeoutId));
            if (reqNonce !== prepNonceRef.current) throw new Error('Preparation cancelled.');
            const mapped: GroundedAssessmentQuestion[] = res.questions.map((q, idx) => ({
              id: `q_${idx + 1}`,
              questionNumber: idx + 1,
              prompt: q.prompt,
              options: {
                A: q.optionsA,
                B: q.optionsB,
                C: q.optionsC,
                D: q.optionsD,
              },
              correctOption: q.correctOption,
              explanation: q.explanation,
              sourceVideoId: q.sourceVideoId,
              videoId: q.videoId,
              sourceStartSec: q.sourceStartSec,
              sourceEndSec: q.sourceEndSec,
              sourceExcerpt: q.quote,
              groundingScore: 1,
            }));
            return {
              usedLocalLlm: res.usedLocalLlm,
              modelIdentifier: res.modelIdentifier,
              questions: mapped,
              errorReason: res.errorReason,
            };
          },
        };
      } else {
        setPrepStageLabel('Preparing questions from lecture notes & transcripts');
      }

      const gen = await generateGroundedAssessment({
        assessmentId: createLearningId('asmt'),
        courseId: curCourse.id,
        sessionId: curSession.id,
        courseTitle: displayTitle,
        snapshot: alignment.snapshot,
        excerpts: alignment.excerpts,
        videoLinearStartBySourceId: linStartMap,
        watchedLinearIntervals: watchedLin,
        skippedLinearIntervals: skippedLin,
        adapter: localAdapter,
      });
      if (reqNonce !== prepNonceRef.current) return;

      setPrepStageLabel('Checking grounding & saving examination');
      await saveExamCoverageAndAssessment({
        snapshot: alignment.snapshot,
        assessment: gen.assessment,
        newAssessmentStatus: gen.ok ? 'ready' : 'insufficient_material',
      });
      if (reqNonce !== prepNonceRef.current) return;

      if (gen.ok) {
        const persisted = await getSessionExamOverview(curSession.id);
        if (reqNonce !== prepNonceRef.current) return;
        if (!usableExam(persisted.assessment) || persisted.assessment.id !== gen.assessment.id) {
          throw new Error('The prepared exam could not be recovered from storage. Your learning progress is safe.');
        }
        setAssessment(persisted.assessment);
      } else {
        setAssessment(null);
        setInsufficiencyMsg(
          (gen.insufficiencyMessage ?? alignment.sufficiencyReason ?? 'Lecture transcript required.') +
          (gen.diagnostics ? ` ME accepted ${gen.diagnostics.deterministicCount}; local model returned ${gen.diagnostics.modelCount}, accepted ${gen.diagnostics.modelAcceptedCount}.${gen.diagnostics.modelError ? ' Local AI: ' + gen.diagnostics.modelError.slice(0,250) : ''}` : '')
        );
        const firstVid = curSession.segments[0]?.videoId ?? curCourse.videos[0]?.videoId;
        if (firstVid && alignment.snapshot.availabilityStatus === 'insufficient_grounded_material') {
          void probeYouTubeCaptions(firstVid)
            .then((probe) => { if (reqNonce === prepNonceRef.current) setCaptionProbe(probe); })
            .catch(() => {});
        }
        if (isCs50Course) {
          void discoverOfficialCs50Resources(curCourse.id)
            .then((res) => setCs50Catalog(res))
            .catch(() => {});
        }
      }
    } catch (err) {
      if (reqNonce !== prepNonceRef.current) return;
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      if (reqNonce === prepNonceRef.current) {
        preparingRef.current = false;
        setLoading(false);
      }
    }
  }, [course.id, session.id, displayTitle, isCs50Course]);

  useEffect(() => {
    void computeAndPrepareExam();
    return () => {
      prepNonceRef.current += 1;
      preparingRef.current = false;
    };
  }, [computeAndPrepareExam]);

  useEffect(() => {
    const examRunning = Boolean(attempt && !latestResult);
    onExamExaminingStateChange?.(examRunning);
    return () => onExamExaminingStateChange?.(false);
  }, [attempt, latestResult, onExamExaminingStateChange]);

  const handleSubmitExam = useCallback(
    async (expiredAutoSubmitted: boolean) => {
      if (!attempt || submittingRef.current) return;
      submittingRef.current = true;
      setSubmitting(true);
      setErrorMsg(null);
      setConfirmEarlySubmit(false);
      try {
        await answerWriteRef.current;
        const res = await submitOrExpireExamAttempt({
          attemptId: attempt.id,
          expiredAutoSubmitted,
        });
        setAttempt(null);
        setLatestResult(res);
        await onExamResultRecordedRef.current?.(res);
      } catch (err) {
        setErrorMsg(toUserFriendlyError(err));
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
    },
    [attempt]
  );

  useEffect(() => {
    if (!attempt || !assessment || latestResult) return;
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

  const handleStartExam = async (_forceNew = false) => {
    if (!usableExam(assessment) || startingRef.current) return;
    startingRef.current = true;
    setStartingExam(true);
    setErrorMsg(null);
    setReviewOpen(false);
    try {
      const overview = await startOrResumeExamAttempt({
        assessmentId: assessment.id,
        courseId: course.id,
        sessionId: session.id,
        timeLimitSec: assessment.timeLimitSec,
      });
      if (overview.activeAttempt && usableExam(overview.assessment) && overview.activeAttempt.assessmentId === overview.assessment.id) {
        setAssessment(overview.assessment);
        autoExpiredRef.current = false;
        setLatestResult(null);
        setAttempt(overview.activeAttempt);
        setQIndex(overview.activeAttempt.currentQuestionIndex || 0);
        const clk = evaluateExamClock({
          attempt: overview.activeAttempt,
          timeLimitSec: overview.assessment.timeLimitSec,
        });
        setRemainingSec(clk.remainingSec);
        setClockWarning(clk.warningLevel);
      } else {
        throw new Error('The examination could not be started or recovered.');
      }
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      startingRef.current = false;
      setStartingExam(false);
    }
  };

  // Only auto-start after the learner explicitly presses Conduct Exam and the
  // persisted assessment is ready. Never restart a resumed attempt or result.
  useEffect(() => {
    if (!autoStart || autoStartConsumed.current || loading || startingExam || attempt || latestResult || errorMsg || legacyExamId || !usableExam(assessment)) return;
    autoStartConsumed.current = true;
    void handleStartExam();
  }, [autoStart, loading, startingExam, attempt, latestResult, errorMsg, legacyExamId, assessment]);

  const activeQuestion =
    assessment && assessment.questions.length > 0
      ? assessment.questions[Math.max(0, Math.min(assessment.questions.length - 1, qIndex))]
      : undefined;

  const persistAnswer = useCallback(async (option: ExamOptionKey | undefined, toggleFlag: boolean) => {
    if (!attempt || !activeQuestion || !assessment || answerBusyRef.current ||
        submittingRef.current || remainingSec <= 0) return;
    answerBusyRef.current = true;
    setSavingAnswer(true);
    setErrorMsg(null);
    const existing = attempt.answers[activeQuestion.id];
    const selectedOption = option ?? existing?.selectedOption;
    const flagged = toggleFlag ? !existing?.flagged : existing?.flagged ?? false;
    const nextElapsed = Math.max(attempt.monotonicElapsedSec, Math.round(assessment.timeLimitSec - remainingSec));
    const operation = (async () => {
      try {
        await saveExamAnswer({
          attemptId: attempt.id, questionId: activeQuestion.id, selectedOption,
          flagged, currentQuestionIndex: qIndex, monotonicElapsedSec: nextElapsed,
        });
        // Display only answers that the native store acknowledged.
        setAttempt((current) => current?.id === attempt.id ? {
          ...current, monotonicElapsedSec: Math.max(current.monotonicElapsedSec, nextElapsed),
          currentQuestionIndex: qIndex,
          answers: { ...current.answers, [activeQuestion.id]: {
            questionId: activeQuestion.id, selectedOption, flagged, updatedAtUtc: new Date().toISOString(),
          }},
        } : current);
      } catch (err) {
        setErrorMsg('Answer not saved. ' + toUserFriendlyError(err));
      } finally {
        answerBusyRef.current = false;
        setSavingAnswer(false);
      }
    })();
    answerWriteRef.current = operation;
    await operation;
  }, [attempt, activeQuestion, assessment, qIndex, remainingSec]);

  const handleSelectOption = useCallback((option: ExamOptionKey) => persistAnswer(option, false), [persistAnswer]);
  const handleToggleFlag = useCallback(() => persistAnswer(undefined, true), [persistAnswer]);

  useEffect(() => {
    if (!attempt || latestResult || !assessment) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') return;
      if (e.key === '1') void handleSelectOption('A');
      else if (e.key === '2') void handleSelectOption('B');
      else if (e.key === '3') void handleSelectOption('C');
      else if (e.key === '4') void handleSelectOption('D');
      else if (e.key.toLowerCase() === 'f') void handleToggleFlag();
      else if (e.key === 'ArrowRight') {
        setQIndex((i) => Math.min(assessment.questionCount - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        setQIndex((i) => Math.max(0, i - 1));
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
          'No timestamped captions were found. Use .srt, .vtt, or timestamped lines (00:15 Topic...).'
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

  const handleImportOfficialCs50Lecture = async (lecture: Cs50DiscoveryResult['lectures'][number]) => {
    const targetVid =
      course.videos.find((v) => v.id === session.segments[0]?.sourceVideoId) ?? course.videos[0];
    if (!targetVid) return;
    setCs50BusyKey(lecture.lectureKey);
    setErrorMsg(null);
    try {
      await importCs50LectureSrtWithMapping({
        courseId: course.id,
        sourceVideoId: targetVid.id,
        videoId: targetVid.videoId,
        lectureKey: lecture.lectureKey,
        lectureTitle: lecture.title,
        srtUrl: lecture.srtUrl,
        compilationStartSec: lecture.suggestedCompilationStartSec,
        compilationEndSec: lecture.suggestedCompilationEndSec,
        verifiedStatus: 'verified',
      });
      await computeAndPrepareExam();
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setCs50BusyKey(null);
    }
  };

  const answeredCount = useMemo(() => {
    if (!attempt || !assessment) return 0;
    return assessment.questions.filter((q) => Boolean(attempt.answers[q.id]?.selectedOption)).length;
  }, [attempt, assessment]);

  // 1. Deliberate PREPARING YOUR EXAM. Screen (Zero empty loading flash!)
  if (loading || (autoStart && !autoStartConsumed.current && !attempt && !latestResult && !errorMsg && !legacyExamId && usableExam(assessment)) || startingExam) {
    return (
      <div
        data-testid="exam-preparing-view"
        style={{
          maxWidth: '720px',
          margin: '32px auto',
          padding: '32px',
          borderRadius: 'var(--radius-major)',
          background: 'var(--surface-elevated)',
          border: '1px solid var(--border-hairline)',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
      >
        <div className="type-kicker" style={{ color: 'var(--accent-learn)' }}>
          {displayTitle.toUpperCase()}
        </div>
        <h1 className="type-wordmark" style={{ margin: 0, fontSize: 'clamp(1.6rem, 2.5vw, 2.1rem)' }}>
          PREPARING YOUR EXAM.
        </h1>
        <p style={{ margin: 0, fontSize: '0.95rem', color: 'var(--ink-secondary)' }}>
          {startingExam ? 'Opening your exam…' : prepStageLabel}
        </p>
        <div
          style={{
            height: '4px',
            borderRadius: '999px',
            background: 'var(--surface-sunken)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: '48%',
              height: '100%',
              background: 'var(--me-cobalt)',
              borderRadius: '999px',
            }}
          />
        </div>
        <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
          <MeButton
            variant="secondary"
            size="sm"
            onClick={() => {
              prepNonceRef.current += 1;
              preparingRef.current = false;
              void cancelLocalLlmGeneration().catch(() => {});
              onBackToPlayer();
            }}
          >
            Finish Later
          </MeButton>
          <span role="status" style={{ alignSelf: 'center', fontSize: '12px', color: 'var(--me-text-muted)' }}>
            30 questions · 15 minutes
          </span>
        </div>
      </div>
    );
  }

  // 2. RESULT. Screen
  if (latestResult) {
    return (
      <div
        data-testid="exam-result-view"
        style={{
          maxWidth: '880px',
          margin: '42px auto 0',
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
        }}
      >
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
          <div className="me-exam-result-hero">
            <div>
              <div className="type-kicker" style={{ color: latestResult.passed ? 'var(--accent-complete)' : 'var(--me-vermilion)' }}>
                RESULT · {displayTitle.toUpperCase()}
              </div>
              <h1 className="type-wordmark" style={{ margin: '6px 0 0', fontSize: 'clamp(1.9rem, 3vw, 2.5rem)' }}>
                {latestResult.passed ? (latestResult.distinction ? 'Mastered.' : 'Passed.') : 'Needs Review.'}
              </h1>
              <p className="type-caption" style={{ margin: '6px 0 0', color: 'var(--ink-secondary)' }}>
                {latestResult.expiredAutoSubmitted
                  ? 'Time ended. Saved answers graded.'
                  : latestResult.mode === 'practice'
                    ? 'Practice retake completed (0 duplicate XP).'
                    : latestResult.passed
                      ? 'Exam passed. Your learning session is ready to finish.'
                      : `Threshold is ${EXAM_PASS_THRESHOLD_PERCENT}%. Review weak explanations or watch timestamps below before retaking.`}
              </p>
            </div>

            <div className="me-exam-score-ring" style={{background:`conic-gradient(${latestResult.passed?'var(--me-mineral)':'var(--me-vermilion)'} ${Math.max(0,Math.min(100,latestResult.scorePercent))}%, var(--surface-sunken) 0)`}}><div className="me-exam-score-inner">
              <div className="type-wordmark" data-testid="exam-score-percent" style={{ fontSize: 'clamp(2rem,4vw,3.4rem)' }}>
                {latestResult.scorePercent}%
              </div>
              <div className="type-mono" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
                {latestResult.correctCount} / {latestResult.totalQuestions} correct
                {latestResult.xpAwarded > 0 ? ` · +${latestResult.xpAwarded} XP` : ''}
              </div>
            </div></div>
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
                  disabled={startingExam || !usableExam(assessment)}
                  onClick={() => void handleStartExam(true)}
                >
                  {startingExam ? 'Opening Exam…' : 'Retry 15-Minute Exam'}
                </MeButton>
                <MeButton variant="secondary" onClick={() => onBackToPlayer()}>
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

        {errorMsg && <div role="alert" style={{ color: 'var(--me-vermilion)' }}>{errorMsg}</div>}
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
                    Q{item.questionNumber} · {item.isCorrect ? 'CORRECT' : `INCORRECT (ANSWER ${item.correctOption})`}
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
                  Correct ({item.correctOption}): {item.options[item.correctOption]}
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

  // 3. Active RECALL. Exam Screen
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
      <div
        data-testid="exam-active-view"
        style={{ width:'100%', maxWidth: '1180px', margin: '20px auto 0', display: 'flex', flexDirection: 'column', gap: '22px' }}
      >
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
              EXAM · {displayTitle}
            </div>
            <h1 className="type-title" style={{ margin: '4px 0 0', fontFamily:'var(--font-display)',fontWeight:900,fontSize:'clamp(2rem,4vw,3.5rem)',letterSpacing:'-.06em',lineHeight:1 }}>
              RECALL.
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

        <div className="me-exam-layout">
        <div className="me-exam-question-stack" style={{display:'grid',gap:16,minWidth:0}}>
        <div className="me-exam-question"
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
              QUESTION {String(qIndex + 1).padStart(2,'0')} / {assessment.questionCount}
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
            {OPTION_KEYS.map((key) => {
              const selected = selectedOpt === key;
              return (
                <button
                  key={key}
                  type="button"
                  data-testid={`exam-option-${key}`}
                  aria-pressed={selected}
                  disabled={savingAnswer || submitting || remainingSec <= 0}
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
                    {key}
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
            {savingAnswer ? 'Saving…' : 'Answers saved'}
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
              {submitting ? 'Grading…' : 'Finish & Grade'}
            </MeButton>
          )}
        </div>

        </div><aside className="me-exam-sidebar"><div className="type-kicker" style={{color:'var(--accent-learn)'}}>QUESTION MAP</div>        <div style={{display:'grid',gap:8}}><div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8}}><span className="type-caption" style={{color:'var(--ink-secondary)'}}>{answeredCount} answered</span><span className="type-caption" style={{color:'var(--ink-muted)'}}>{assessment.questionCount-answeredCount} remaining</span></div><div role="progressbar" aria-label="Questions answered" aria-valuemin={0} aria-valuemax={assessment.questionCount} aria-valuenow={answeredCount} style={{height:4,background:'var(--surface-sunken)',borderRadius:999,overflow:'hidden'}}><div style={{height:'100%',width:(answeredCount/assessment.questionCount*100)+'%',background:'var(--accent-learn)'}}/></div></div>
        <div className="me-exam-number-grid">
          {assessment.questions.map((q, idx) => {
            const ans = attempt.answers[q.id];
            const isCur = idx === qIndex;
            const isAns = Boolean(ans?.selectedOption);
            return (
              <button
                key={q.id}
                type="button"
                aria-label={`Question ${q.questionNumber}${isAns?' answered':''}`}
                aria-current={isCur?'step':undefined}
                onClick={() => setQIndex(idx)}
                style={{
                  width: '100%',
                  height: '32px',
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

<div className="type-caption" style={{color:'var(--ink-secondary)'}}>Green · Answered<br/>Gold outline · Flagged</div></aside></div>
        {errorMsg && <div role="alert" style={{ color: 'var(--me-vermilion)' }}>{errorMsg}</div>}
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
              {assessment.questionCount - answeredCount} unanswered question(s) will score 0. Submit now?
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

  if (legacyExamId) {
    return (
      <div style={{ maxWidth: '680px', margin: '48px auto', display: 'grid', gap: '16px', padding: '28px', background: 'var(--surface-elevated)', borderRadius: 'var(--radius-major)' }}>
        <div className="type-kicker" style={{ color: 'var(--accent-learn)' }}>EXAM QUALITY UPDATE</div>
        <h1 className="type-wordmark" style={{ margin: 0 }}>Replace the old exam.</h1>
        <p style={{ color: 'var(--ink-secondary)' }}>This exam was built by the older question generator. Replace it with standalone concept-based MCQs. Your watched progress and historical records are retained; the retired attempt will not be graded or awarded XP.</p>
        {errorMsg && <div role="alert">{errorMsg}</div>}
        <MeButton variant="learn" disabled={replacingLegacy} onClick={async () => {
          setReplacingLegacy(true);
          setErrorMsg(null);
          try {
            await replaceLegacyExam(session.id, legacyExamId);
            setLegacyExamId(null);
            setAttempt(null);
            setLatestResult(null);
            setAssessment(null);
            await computeAndPrepareExam();
          } catch (err) {
            setErrorMsg(toUserFriendlyError(err));
          } finally { setReplacingLegacy(false); }
        }}>{replacingLegacy ? 'Replacing…' : 'Replace Old Exam'}</MeButton>
        <MeButton variant="secondary" onClick={() => onBackToPlayer()}>Back to Video</MeButton>
      </div>
    );
  }

  // 4. EXAM READY. or LEARNING COMPLETE. Material Recovery Screen
  const canStartExam = usableExam(assessment) && !insufficiencyMsg;

  return (
    <div
      data-testid="exam-ready-view"
      style={{ maxWidth: '840px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <MeButton variant="secondary" size="sm" icon="previous" onClick={() => onBackToPlayer()}>
          Back to Video
        </MeButton>
        {(assessment || aiReport) && (
          <span className="type-caption" style={{ color: 'var(--ink-muted)' }}>
            {assessment
              ? assessment.generatorKind === 'local_llm' && assessment.modelIdentifier
                ? `Local GPU AI: ${assessment.modelIdentifier}`
                : 'Grounded comprehension engine'
              : aiReport?.llamaCliDetected && aiReport.activeLlmModel
                ? `Local GPU AI ready: ${aiReport.activeLlmModel}`
                : 'Grounded comprehension engine'}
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
          style={{ color: canStartExam ? 'rgba(255,255,255,0.84)' : 'var(--accent-complete)' }}
        >
          {canStartExam ? 'EXAM READY.' : 'LEARNING COMPLETE.'}
        </div>
        <h1 className="type-wordmark" style={{ margin: 0, fontSize: 'clamp(1.7rem, 2.8vw, 2.3rem)', color: 'inherit' }}>
          {canStartExam ? displayTitle : 'Exam needs more valid questions.'}
        </h1>

        {canStartExam && assessment ? (
          <>
            <p style={{ margin: 0, fontSize: '0.96rem', color: 'rgba(255,255,255,0.9)', lineHeight: 1.55 }}>
              {assessment.questionCount} questions · {Math.round(assessment.timeLimitSec / 60)} minutes · 70% to pass
            </p>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '4px' }} data-notif-guard="true">
              <button
                type="button"
                data-testid="start-15m-exam-btn"
                disabled={startingExam}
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
                {startingExam ? 'Opening Exam…' : 'Conduct Exam'}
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
                'Drop or choose an .srt/.vtt subtitle file or paste timestamped notes for your watched segment so ME. can generate a grounded 30-question exam.'}
            </p>
            {captionProbe && (
              <div
                style={{
                  padding: '10px 14px',
                  borderRadius: '12px',
                  background: 'var(--surface-sunken)',
                  fontSize: '0.82rem',
                  color: 'var(--ink-secondary)',
                }}
              >
                {captionProbe.explanation}
              </div>
            )}
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <MeButton variant="learn" onClick={() => setStudyMaterialOpen(v=>!v)} data-testid="open-transcript-import-btn">
                Study Material & Notes
              </MeButton>
              {isCs50Course && !cs50Catalog && (
                <MeButton
                  variant="secondary"
                  onClick={() =>
                    void discoverOfficialCs50Resources(course.id)
                      .then((res) => setCs50Catalog(res))
                      .catch((e) => setErrorMsg(toUserFriendlyError(e)))
                  }
                >
                  Find Official CS50 Subtitles
                </MeButton>
              )}
              <MeButton variant="ghost" onClick={() => void computeAndPrepareExam()}>
                Re-check Material
              </MeButton>
            </div>
          </>
        )}
      </div>

      {studyMaterialOpen&&<StudyMaterialPanel course={course} sessionId={session.id} onClose={()=>setStudyMaterialOpen(false)}/>}
      {errorMsg && (
        <div
          role="alert"
          style={{
            padding: '12px 16px',
            borderRadius: '12px',
            background: 'var(--notif-tint-vermilion)',
            color: 'var(--ink-primary)',
            fontSize: '0.88rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <span>{errorMsg}</span>
          <MeButton variant="secondary" size="sm" onClick={() => canStartExam ? void handleStartExam() : void computeAndPrepareExam()}>
            {canStartExam ? 'Retry Start' : 'Retry Preparation'}
          </MeButton>
        </div>
      )}

      {/* Official Harvard CS50 Resource Discovery Drawer */}
      {cs50Catalog && cs50Catalog.lectures.length > 0 && !canStartExam && (
        <div
          data-testid="cs50-discovery-card"
          style={{
            padding: '20px',
            borderRadius: 'var(--radius-secondary)',
            background: 'var(--surface-elevated)',
            border: '1px solid rgba(66, 99, 235, 0.3)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div>
            <div className="type-kicker" style={{ color: 'var(--accent-learn)' }}>
              OFFICIAL HARVARD CS50 COURSEWARE
            </div>
            <div className="type-title" style={{ fontSize: '1.02rem', marginTop: '2px' }}>
              {cs50Catalog.trackLabel}
            </div>
            {cs50Catalog.isCompilationCourse && (
              <div className="type-caption" style={{ color: 'var(--ink-secondary)', marginTop: '4px' }}>
                Full compilation video detected — subtitles map explicitly to each lecture window inside your video timeline.
              </div>
            )}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {cs50Catalog.lectures.slice(0, 7).map((lec) => (
              <div
                key={lec.lectureKey}
                style={{
                  padding: '10px 12px',
                  borderRadius: '10px',
                  background: 'var(--surface-sunken)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '10px',
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{lec.title}</div>
                  <div className="type-mono" style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
                    {formatSecondsClock(lec.suggestedCompilationStartSec)}–
                    {formatSecondsClock(lec.suggestedCompilationEndSec)} ·{' '}
                    {lec.alreadyImported ? 'Imported & Mapped' : 'Official English .SRT'}
                  </div>
                </div>
                <MeButton
                  variant={lec.alreadyImported ? 'secondary' : 'learn'}
                  size="sm"
                  data-testid={`import-cs50-${lec.lectureKey}`}
                  disabled={cs50BusyKey === lec.lectureKey}
                  onClick={() => void handleImportOfficialCs50Lecture(lec)}
                >
                  {cs50BusyKey === lec.lectureKey
                    ? 'Downloading…'
                    : lec.alreadyImported
                      ? 'Re-sync .SRT'
                      : 'Import & Build Exam'}
                </MeButton>
              </div>
            ))}
          </div>
        </div>
      )}

      {(attachOpen || !canStartExam) && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOverFile(true);
          }}
          onDragLeave={() => setDragOverFile(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOverFile(false);
            const f = e.dataTransfer.files?.[0];
            if (f) {
              void f.text().then((txt) => handleImportTranscriptText(txt, f.name));
            }
          }}
          style={{
            padding: '20px',
            borderRadius: 'var(--radius-secondary)',
            background: dragOverFile ? 'var(--notif-tint-cobalt)' : 'var(--surface-elevated)',
            border: dragOverFile ? '1.5px dashed var(--me-cobalt)' : '1px solid var(--border-hairline)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div>
              <div className="type-title" style={{ fontSize: '1.02rem' }}>
                Attach Lecture Subtitles or Notes
              </div>
              <div className="type-caption" style={{ color: 'var(--ink-muted)' }}>
                Drag and drop an .srt, .vtt, or .txt file here, or paste timestamped excerpts below.
              </div>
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
            placeholder="Paste .srt / .vtt / timestamped notes (e.g. 00:45 Concept summary...)"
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
              {importingTranscript ? 'Indexing…' : 'Save & Build Exam'}
            </MeButton>
          </div>
        </div>
      )}
    </div>
  );
};
