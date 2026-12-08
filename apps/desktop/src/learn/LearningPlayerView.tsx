import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  DailySkipBudgetRecord,
  ExamResultRecord,
  LearningCourseAggregate,
  ScheduledLearningSession,
} from '@me/contracts';
import {
  buildLinearVideoExtents,
  createDailySkipBudget,
  evaluateWatchTick,
  formatHumanDuration,
  formatSecondsClock,
  formatSessionRelativeClock,
  getCourseDisplayTitle,
  maxAllowedMissingSeconds,
  normalizePlayerDurationSeconds,
  recalculateAdaptiveRemainingPlan,
  YT_PLAYER_STATE,
} from '@me/learn';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { MeIcon } from '../icons/MeIcon';
import { ExamSessionView } from './ExamSessionView';
import {
  acceptIntentionalSkip,
  completeLearningSession,
  type CompleteSessionOutcome,
  createLearningId,
  flagCourseRepairRequired,
  getCourseAggregate,
  getDailySkipBudget,
  getLocalTodayDateString,
  recordWatchedInterval,
  recoverSessionBoundaryGap,
  regenerateFutureSessions,
  savePlaybackCheckpoint,
  toUserFriendlyError,
  upsertCourseContentRef,
} from './learningApi';
import {
  describeYouTubeErrorCode,
  loadYouTubeIframeApi,
  type YtPlayerInstance,
} from './youtubeIframeApi';

export interface LearningPlayerViewProps {
  readonly course: LearningCourseAggregate;
  readonly session: ScheduledLearningSession;
  readonly initialViewPhase?: 'watch' | 'exam';
  readonly onBackToCourse: () => void;
  readonly onFinishForToday?: () => void;
  readonly onSessionUpdated: (course: LearningCourseAggregate) => Promise<void> | void;
  readonly onSessionCompleted: (outcome: CompleteSessionOutcome) => void;
  readonly onOpenNextSession?: (nextSessionId: string) => void;
  readonly onRequestRepair?: (course: LearningCourseAggregate) => void;
  readonly onPlayingStateChange?: (playing: boolean) => void;
  readonly onExamStateChange?: (examRunning: boolean) => void;
  readonly onExamResultRecorded?: (result: ExamResultRecord) => Promise<void> | void;
}

export const LearningPlayerView: React.FC<LearningPlayerViewProps> = ({
  course,
  session,
  initialViewPhase,
  onBackToCourse,
  onFinishForToday,
  onSessionUpdated,
  onSessionCompleted,
  onOpenNextSession,
  onRequestRepair,
  onPlayingStateChange,
  onExamStateChange,
  onExamResultRecorded,
}) => {
  const displayTitle = getCourseDisplayTitle(course);
  const hasExamStage = (session.examDurationSec ?? 900) > 0;
  const savedCheckpoint = course.checkpoints[session.id];
  const initialSegmentIndex = useMemo(() => {
    if (!savedCheckpoint) return 0;
    const idx = session.segments.findIndex((s) => s.id === savedCheckpoint.segmentId);
    return idx >= 0 ? idx : 0;
  }, [savedCheckpoint, session.segments]);

  const [viewPhase, setViewPhase] = useState<'watch' | 'exam'>(() => {
    if (initialViewPhase) return initialViewPhase;
    if (
      hasExamStage &&
      (session.state === 'exam_active' ||
        session.state === 'exam_ready' ||
        session.state === 'content_complete' ||
        session.state === 'completed')
    ) {
      return 'exam';
    }
    return 'watch';
  });

  const [conductRequested, setConductRequested] = useState(false);
  const [learningFinished, setLearningFinished] = useState(false);
  const [segmentIndex, setSegmentIndex] = useState(initialSegmentIndex);
  const activeSegment = session.segments[segmentIndex] ?? session.segments[0];
  const [segmentEndOverrideSec, setSegmentEndOverrideSec] = useState<number | null>(null);
  const effectiveSegEndSec = segmentEndOverrideSec ?? activeSegment?.endSec ?? 0;

  const [playerReady, setPlayerReady] = useState(false);
  const [playerReloadNonce, setPlayerReloadNonce] = useState(0);
  const [playerState, setPlayerState] = useState<number>(YT_PLAYER_STATE.UNSTARTED);
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(() => {
    if (savedCheckpoint && activeSegment && savedCheckpoint.segmentId === activeSegment.id) {
      return Math.max(
        activeSegment.startSec,
        Math.min(Math.max(activeSegment.startSec, activeSegment.endSec - 2), savedCheckpoint.positionSec)
      );
    }
    return activeSegment?.startSec ?? 0;
  });

  const targetQuotaSec =
    session.targetQuotaSec && session.targetQuotaSec > 0
      ? session.targetQuotaSec
      : session.totalDurationSec;

  const allowedMissingSec = useMemo(
    () => maxAllowedMissingSeconds(targetQuotaSec),
    [targetQuotaSec]
  );

  const [coveragePercent, setCoveragePercent] = useState(session.coveragePercent);
  const [verifiedSec, setVerifiedSec] = useState(
    session.uniqueCoveredSec ?? session.verifiedCoverageSec
  );
  const [missingSec, setMissingSec] = useState(() =>
    Math.max(0, targetQuotaSec - (session.uniqueCoveredSec ?? session.verifiedCoverageSec))
  );
  const [eligibleForCompletion, setEligibleForCompletion] = useState(
    () =>
      session.state === 'completed' ||
      session.state === 'content_complete' ||
      session.state === 'exam_ready' ||
      session.state === 'exam_active' ||
      (session.verifiedCoverageSec > 0 &&
        Math.max(0, targetQuotaSec - (session.uniqueCoveredSec ?? session.verifiedCoverageSec)) <=
          allowedMissingSec)
  );
  const [checkpointStatus, setCheckpointStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [playerError, setPlayerError] = useState<{ code: number; message: string } | null>(null);
  const [runtimeMismatch, setRuntimeMismatch] = useState<string | null>(null);
  const [completing, setCompleting] = useState(false);
  const [completeError, setCompleteError] = useState<string | null>(null);
  const [completionOutcome, setCompletionOutcome] = useState<CompleteSessionOutcome | null>(null);

  // Boundary recovery state (solves 1:55 / 2:00 deadlock cleanly)
  const [boundaryRecovery, setBoundaryRecovery] = useState<{
    mode: string;
    segmentId?: string;
    resumeTargetSec: number;
    missingSec: number;
    message: string;
  } | null>(null);

  // Skip popover state
  const [skipBudget, setSkipBudget] = useState<DailySkipBudgetRecord>(() =>
    createDailySkipBudget({
      courseId: course.id,
      civilDateLocal: getLocalTodayDateString(),
      timezoneId: course.timezoneId,
    })
  );
  const [skipMenuOpen, setSkipMenuOpen] = useState(false);
  const [customSkipMin, setCustomSkipMin] = useState('3');
  const [skipNotice, setSkipNotice] = useState<string | null>(null);
  const [skipBusy, setSkipBusy] = useState(false);

  // Secondary slide-over / collapsible Notes panel inside player
  const [notesOpen, setNotesOpen] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [sessionNotes, setSessionNotes] = useState(course.notes);

  const hostRef = useRef<HTMLDivElement | null>(null);
  const ytRef = useRef<YtPlayerInstance | null>(null);
  const writeSeqRef = useRef((savedCheckpoint?.writeSeq ?? 0) + 1);
  const latestPosRef = useRef(currentTimeSec);
  const playerStateRef = useRef<number>(YT_PLAYER_STATE.UNSTARTED);
  const lastSampleRef = useRef({
    playhead: currentTimeSec,
    perfMs: typeof performance !== 'undefined' ? performance.now() : 0,
    rate: 1,
  });
  const pendingIntervalsRef = useRef<
    Array<{ segmentId: string; startSec: number; endSec: number; elapsedSec: number; recordedAtUtc: string }>
  >([]);
  const flushChainRef = useRef<Promise<boolean>>(Promise.resolve(true));
  const fractionalElapsedRef = useRef(0);
  const mismatchReportedRef = useRef(false);
  const skipNoticeTimerRef = useRef<number | null>(null);
  const effectiveSegEndRef = useRef(effectiveSegEndSec);
  effectiveSegEndRef.current = effectiveSegEndSec;
  const recoveringGapRef = useRef(false);
  const recoveryStartRef = useRef<{ segmentId: string; positionSec: number } | null>(null);
  const initialRecoveryRef = useRef<string | null>(null);
  const skipBusyRef = useRef(false);
  const switchingSegmentRef = useRef(false);

  const onSessionUpdatedRef = useRef(onSessionUpdated);
  onSessionUpdatedRef.current = onSessionUpdated;
  const onExamResultRecordedRef = useRef(onExamResultRecorded);
  onExamResultRecordedRef.current = onExamResultRecorded;

  useEffect(() => {
    setSessionNotes(course.notes);
  }, [course.notes]);

  useEffect(() => {
    return () => {
      if (skipNoticeTimerRef.current !== null) {
        window.clearTimeout(skipNoticeTimerRef.current);
      }
      onPlayingStateChange?.(false);
    };
  }, [onPlayingStateChange]);

  const showTransientNotice = useCallback((msg: string) => {
    setSkipNotice(msg);
    if (skipNoticeTimerRef.current !== null) {
      window.clearTimeout(skipNoticeTimerRef.current);
    }
    skipNoticeTimerRef.current = window.setTimeout(() => {
      skipNoticeTimerRef.current = null;
      setSkipNotice(null);
    }, 4500);
  }, []);

  const flushWatchedQueue = useCallback(() => {
    const operation = flushChainRef.current.then(async () => {
    const batch = pendingIntervalsRef.current.splice(0, pendingIntervalsRef.current.length);
    if (batch.length === 0) return true;

    let latestSummary = null;
    for (let index = 0; index < batch.length; index += 1) {
      const item = batch[index];
      if (item.endSec <= item.startSec || item.elapsedSec <= 0) continue;
      const exactElapsed = item.elapsedSec + fractionalElapsedRef.current;
      const wholeElapsed = Math.floor(exactElapsed + 1e-9);
      try {
        latestSummary = await recordWatchedInterval({
          sessionId: session.id,
          segmentId: item.segmentId,
          startSec: item.startSec,
          endSec: item.endSec,
          addElapsedSec: wholeElapsed,
          recordedAtUtc: item.recordedAtUtc,
        });
        fractionalElapsedRef.current = Math.max(0, exactElapsed - wholeElapsed);
      } catch (err) {
        // Preserve unacknowledged intervals and stop the transition until saved.
        pendingIntervalsRef.current.unshift(...batch.slice(index));
        showTransientNotice('Could not save learning progress. ' + toUserFriendlyError(err));
        return false;
      }
    }
    if (latestSummary) {
      setCoveragePercent(latestSummary.coveragePercent);
      setVerifiedSec(latestSummary.uniqueCoveredSec ?? latestSummary.verifiedCoverageSec);
      setMissingSec(latestSummary.missingSec);
      setEligibleForCompletion(latestSummary.eligibleForCompletion);
    }
    return true;
    });
    flushChainRef.current = operation;
    return operation;
  }, [session.id, showTransientNotice]);

  const flushCheckpoint = useCallback(
    async (overridePlayerState?: number) => {
      if (!activeSegment) return;
      const st = overridePlayerState ?? playerStateRef.current;
      // Do not mark untouched future sessions as in_progress on initial unstarted passive mount
      if (st === YT_PLAYER_STATE.UNSTARTED && verifiedSec === 0) return;
      writeSeqRef.current += 1;
      setCheckpointStatus('saving');
      try {
        await savePlaybackCheckpoint({
          sessionId: session.id,
          courseId: course.id,
          segmentId: activeSegment.id,
          videoId: activeSegment.videoId,
          positionSec: latestPosRef.current,
          playbackRate: lastSampleRef.current.rate || 1,
          furthestReachedSec: latestPosRef.current,
          lastPlayerState: st,
          writeSeq: writeSeqRef.current,
        });
        setCheckpointStatus('saved');
      } catch {
        setCheckpointStatus('idle');
      }
    },
    [activeSegment, course.id, session.id, verifiedSec]
  );

  useEffect(() => {
    void getDailySkipBudget(course.id, course.timezoneId)
      .then((b) => setSkipBudget(b))
      .catch(() => {});
  }, [course.id, course.timezoneId]);

  useEffect(() => {
    setSegmentEndOverrideSec(null);
  }, [activeSegment?.id]);

  const handleIntentionalSkip = useCallback(
    async (
      fromSec: number,
      toSec: number,
      reason: 'explicit_skip_control' | 'native_seek_forward'
    ) => {
      if (!activeSegment || skipBusyRef.current || recoveringGapRef.current || switchingSegmentRef.current) return;
      skipBusyRef.current = true;
      setSkipBusy(true);
      setSkipMenuOpen(false);
      setBoundaryRecovery(null);
      try {
        if (!(await flushWatchedQueue())) throw new Error('Save your current progress before skipping.');
        const res = await acceptIntentionalSkip({
          courseId: course.id,
          sessionId: session.id,
          segmentId: activeSegment.id,
          sourceVideoId: activeSegment.sourceVideoId,
          videoId: activeSegment.videoId,
          timezoneId: course.timezoneId,
          fromSec,
          toSec,
          reason,
        });
        setSkipBudget(res.budget);
        setCoveragePercent(res.summary.coveragePercent);
        setVerifiedSec(res.summary.uniqueCoveredSec ?? res.summary.verifiedCoverageSec);
        setMissingSec(res.summary.missingSec);
        setEligibleForCompletion(res.summary.eligibleForCompletion);

        if (!res.accepted) {
          if (res.shouldSnapBack && ytRef.current) {
            try {
              ytRef.current.seekTo(res.snapBackSec, true);
            } catch {}
            lastSampleRef.current.playhead = res.snapBackSec;
            latestPosRef.current = res.snapBackSec;
            setCurrentTimeSec(res.snapBackSec);
          }
          showTransientNotice(res.message);
          return;
        }

        if (reason === 'explicit_skip_control' && ytRef.current) {
          try {
            ytRef.current.seekTo(res.targetSec, true);
          } catch {}
        }
        lastSampleRef.current.playhead = res.targetSec;
        lastSampleRef.current.perfMs = performance.now();
        latestPosRef.current = res.targetSec;
        setCurrentTimeSec(res.targetSec);
        showTransientNotice(res.message);

        // Immediately propagate reconciled future session boundaries & titles to Course / Today state
        const freshAgg = await getCourseAggregate(course.id);
        const freshSegment = freshAgg.sessions.find((s) => s.id === session.id)?.segments.find((s) => s.id === activeSegment.id);
        if (freshSegment) setSegmentEndOverrideSec(freshSegment.endSec);
        await onSessionUpdatedRef.current(freshAgg);
      } catch (err) {
        showTransientNotice(toUserFriendlyError(err));
      } finally {
        skipBusyRef.current = false;
        setSkipBusy(false);
      }
    },
    [activeSegment, course.id, course.timezoneId, session.id, showTransientNotice, flushWatchedQueue]
  );

  const runBoundaryRecoveryCheck = useCallback(async () => {
    if (recoveringGapRef.current || !activeSegment || skipBusyRef.current || switchingSegmentRef.current) return;
    recoveringGapRef.current = true;
    setCompleteError(null);
    try {
      ytRef.current?.pauseVideo();
      if (!(await flushWatchedQueue())) throw new Error('Learning progress has not been saved. Please retry.');
      await flushCheckpoint(YT_PLAYER_STATE.PAUSED);
      const rec = await recoverSessionBoundaryGap(course.id, session.id);
      if (rec.mode === 'eligible_for_content_complete') {
        setEligibleForCompletion(true);
        setBoundaryRecovery(null);
        const fresh = await getCourseAggregate(course.id);
        await onSessionUpdatedRef.current(fresh);
        if (hasExamStage) {
          // Pause at the verified boundary. The learner explicitly starts the exam.
          setLearningFinished(true);
        }
        return;
      }
      if (rec.mode === 'extended_boundary') {
        const fresh = await getCourseAggregate(course.id);
        const freshSegment = fresh.sessions.find((s) => s.id === session.id)?.segments.find((s) => s.id === activeSegment.id);
        if (freshSegment) setSegmentEndOverrideSec(freshSegment.endSec);
        await onSessionUpdatedRef.current(fresh);
        setBoundaryRecovery({
          mode: rec.mode,
          segmentId: rec.segmentId,
          resumeTargetSec: rec.resumeTargetSec,
          missingSec: rec.missingSec,
          message: rec.message,
        });
        return;
      }
      setBoundaryRecovery({
        mode: rec.mode,
        segmentId: rec.segmentId,
        resumeTargetSec: rec.resumeTargetSec,
        missingSec: rec.missingSec,
        message: rec.message,
      });
    } catch (err) {
      setCompleteError(toUserFriendlyError(err));
      showTransientNotice(toUserFriendlyError(err));
    } finally {
      recoveringGapRef.current = false;
    }
  }, [activeSegment, course.id, flushCheckpoint, flushWatchedQueue, hasExamStage, session.id, showTransientNotice]);

  // Recover a saved exhausted checkpoint only once per player segment.
  useEffect(() => {
    if (viewPhase !== 'watch' || !playerReady || !activeSegment || eligibleForCompletion) return;
    if (savedCheckpoint?.segmentId !== activeSegment.id || savedCheckpoint.positionSec < activeSegment.endSec - 3) return;
    const key = `${session.id}:${activeSegment.id}`;
    if (initialRecoveryRef.current === key) return;
    initialRecoveryRef.current = key;
    void runBoundaryRecoveryCheck();
  }, [viewPhase, playerReady, activeSegment, eligibleForCompletion, savedCheckpoint, session.id, runBoundaryRecoveryCheck]);

  const enqueueIntervalSample = useCallback(
    (
      segId: string,
      segStart: number,
      segEnd: number,
      nextPlayhead: number,
      nowPerf: number,
      rate: number,
      state: number
    ) => {
      const prev = lastSampleRef.current;
      const tick = evaluateWatchTick({
        previousPlayheadSec: prev.playhead,
        currentPlayheadSec: nextPlayhead,
        deltaWallMs: Math.max(0, nowPerf - prev.perfMs),
        playbackRate: rate,
        previousPlaybackRate: prev.rate,
        playerState: state,
        segmentStartSec: segStart,
        segmentEndSec: segEnd,
      });

      if (tick.classification === 'forward_seek_skipped' && nextPlayhead > prev.playhead + 15) {
        lastSampleRef.current = { playhead: nextPlayhead, perfMs: nowPerf, rate };
        void handleIntentionalSkip(prev.playhead, nextPlayhead, 'native_seek_forward');
        return;
      }

      if (tick.intervalToRecord && tick.creditElapsedSec > 0) {
        // Combine only genuinely contiguous samples. This reduces encrypted
        // SQLite transactions and avoids rounding 400ms ticks to zero XP time.
        const next = tick.intervalToRecord;
        const pending = pendingIntervalsRef.current;
        const previous = pending[pending.length - 1];
        if (previous && previous.segmentId === segId &&
            Math.abs(previous.endSec - next.startSec) <= 1e-6 &&
            previous.elapsedSec + tick.creditElapsedSec <= 15 &&
            next.endSec - previous.startSec <= 20) {
          previous.endSec = next.endSec;
          previous.elapsedSec += tick.creditElapsedSec;
        } else {
          pending.push({ segmentId: segId, startSec: next.startSec, endSec: next.endSec,
            elapsedSec: tick.creditElapsedSec, recordedAtUtc: new Date().toISOString() });
        }
      }
      lastSampleRef.current = { playhead: nextPlayhead, perfMs: nowPerf, rate };
    },
    [handleIntentionalSkip]
  );

  const latestCallbacksRef = useRef({
    flushWatchedQueue,
    flushCheckpoint,
    enqueueIntervalSample,
    onPlayingStateChange,
    onRequestRepair,
    runBoundaryRecoveryCheck,
    onSessionUpdated: (agg: LearningCourseAggregate) => onSessionUpdatedRef.current(agg),
    activeSegment,
    course,
    hasExamStage,
  });
  latestCallbacksRef.current = {
    flushWatchedQueue,
    flushCheckpoint,
    enqueueIntervalSample,
    onPlayingStateChange,
    onRequestRepair,
    runBoundaryRecoveryCheck,
    onSessionUpdated: (agg: LearningCourseAggregate) => onSessionUpdatedRef.current(agg),
    activeSegment,
    course,
    hasExamStage,
  };

  // Mount / swap YT.Player when active video changes inside Learning Watch phase
  useEffect(() => {
    if (viewPhase !== 'watch' || !activeSegment) return;
    let cancelled = false;
    setPlayerReady(false);
    setPlayerState(YT_PLAYER_STATE.UNSTARTED);
    playerStateRef.current = YT_PLAYER_STATE.UNSTARTED;
    setPlayerError(null);
    setBoundaryRecovery(null);

    const requestedStart = recoveryStartRef.current?.segmentId === activeSegment.id ? recoveryStartRef.current.positionSec : undefined;
    recoveryStartRef.current = null;
    const startAt = requestedStart !== undefined ? Math.max(activeSegment.startSec, Math.min(activeSegment.endSec - 0.1, requestedStart)) :
      savedCheckpoint &&
      savedCheckpoint.segmentId === activeSegment.id &&
      savedCheckpoint.positionSec >= activeSegment.startSec &&
      savedCheckpoint.positionSec < activeSegment.endSec - 2
        ? savedCheckpoint.positionSec
        : activeSegment.startSec;

    latestPosRef.current = startAt;
    setCurrentTimeSec(startAt);
    lastSampleRef.current = {
      playhead: startAt,
      perfMs: performance.now(),
      rate: 1,
    };

    void loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !hostRef.current) return;
        hostRef.current.innerHTML = '';
        const mountNode = document.createElement('div');
        mountNode.style.width = '100%';
        mountNode.style.height = '100%';
        hostRef.current.appendChild(mountNode);

        ytRef.current = new YT.Player(mountNode, {
          videoId: activeSegment.videoId,
          playerVars: {
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            start: Math.floor(startAt),
          },
          events: {
            onReady: (ev) => {
              if (cancelled) return;
              setPlayerReady(true);
              try {
                const dur = normalizePlayerDurationSeconds(ev.target.getDuration()) ?? 0;
                const expectedVid = latestCallbacksRef.current.course.videos.find(
                  (v) => v.id === activeSegment.sourceVideoId
                );
                if (
                  expectedVid &&
                  dur > 0 &&
                  expectedVid.durationSec > 0 &&
                  Math.abs(dur - expectedVid.durationSec) > Math.max(5, expectedVid.durationSec * 0.05) &&
                  !mismatchReportedRef.current
                ) {
                  mismatchReportedRef.current = true;
                  const reason = `Video length changed (${dur}s vs ${expectedVid.durationSec}s scheduled). Repair course before completing.`;
                  setRuntimeMismatch(reason);
                  void flagCourseRepairRequired(latestCallbacksRef.current.course.id, reason).then(
                    (updated) => {
                      void latestCallbacksRef.current.onSessionUpdated(updated);
                      latestCallbacksRef.current.onRequestRepair?.(updated);
                    }
                  );
                }
              } catch {}
            },
            onStateChange: (ev) => {
              if (cancelled) return;
              const nextSt = ev.data;
              playerStateRef.current = nextSt;
              setPlayerState(nextSt);
              latestCallbacksRef.current.onPlayingStateChange?.(nextSt === YT_PLAYER_STATE.PLAYING);
              try {
                const pos = ev.target.getCurrentTime();
                if (Number.isFinite(pos)) {
                  latestPosRef.current = pos;
                  setCurrentTimeSec(pos);
                  lastSampleRef.current = {
                    playhead: pos,
                    perfMs: performance.now(),
                    rate: ev.target.getPlaybackRate() || 1,
                  };
                }
              } catch {}

              if (nextSt === YT_PLAYER_STATE.PAUSED || nextSt === YT_PLAYER_STATE.ENDED) {
                void latestCallbacksRef.current.flushWatchedQueue().then(() =>
                  latestCallbacksRef.current.flushCheckpoint(nextSt)
                );
                if (nextSt === YT_PLAYER_STATE.ENDED) {
                  void latestCallbacksRef.current.runBoundaryRecoveryCheck();
                }
              }
            },
            onError: (ev) => {
              if (cancelled) return;
              setPlayerError({ code: ev.data, message: describeYouTubeErrorCode(ev.data) });
            },
          },
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setPlayerError({
            code: -1,
            message: err instanceof Error ? err.message : 'Unable to load YouTube player.',
          });
        }
      });

    return () => {
      cancelled = true;
      // Capture the old segment checkpoint before the next player initializes.
      void flushCheckpoint();
      void flushWatchedQueue();
      try {
        ytRef.current?.destroy();
      } catch {}
      ytRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSegment?.id, activeSegment?.videoId, viewPhase, playerReloadNonce]);

  // 400ms live polling & deterministic boundary check
  useEffect(() => {
    if (viewPhase !== 'watch' || playerState !== YT_PLAYER_STATE.PLAYING || !activeSegment || runtimeMismatch) {
      return;
    }

    let ticks = 0;
    const timer = window.setInterval(() => {
      ticks += 1;
      const {
        flushWatchedQueue: flushWatchFn,
        flushCheckpoint: flushCpFn,
        enqueueIntervalSample: sampleFn,
        runBoundaryRecoveryCheck: boundaryCheckFn,
        activeSegment: seg,
      } = latestCallbacksRef.current;
      const player = ytRef.current;
      if (!player || !seg) return;

      let st = playerStateRef.current;
      let nowPos = latestPosRef.current;
      let rate = 1;
      try {
        const s = player.getPlayerState();
        if (typeof s === 'number') st = s;
      } catch {}
      try {
        const t = player.getCurrentTime();
        if (typeof t === 'number' && Number.isFinite(t)) nowPos = t;
      } catch {}
      try {
        rate = player.getPlaybackRate() || 1;
      } catch {}

      if (st !== YT_PLAYER_STATE.PLAYING || !Number.isFinite(nowPos)) return;
      if (skipBusyRef.current || switchingSegmentRef.current || recoveringGapRef.current) {
        lastSampleRef.current = { playhead: nowPos, perfMs: performance.now(), rate };
        return;
      }
      latestPosRef.current = nowPos;
      setCurrentTimeSec(nowPos);

      const segEndBoundary = effectiveSegEndRef.current || seg.endSec;
      if (nowPos >= segEndBoundary - 0.35) {
        sampleFn(
          seg.id,
          seg.startSec,
          segEndBoundary,
          Math.min(nowPos, segEndBoundary),
          performance.now(),
          rate,
          YT_PLAYER_STATE.PLAYING
        );
        player.pauseVideo();
        playerStateRef.current = YT_PLAYER_STATE.PAUSED;
        setPlayerState(YT_PLAYER_STATE.PAUSED);
        void boundaryCheckFn();
        return;
      }

      sampleFn(seg.id, seg.startSec, segEndBoundary, nowPos, performance.now(), rate, YT_PLAYER_STATE.PLAYING);
      if (ticks % 6 === 0) {
        void flushWatchFn();
      }
      if (ticks % 12 === 0) {
        void flushCpFn(YT_PLAYER_STATE.PLAYING);
      }
    }, 400);

    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewPhase, playerState, activeSegment?.id, runtimeMismatch]);

  // Durability guards on tab hide / blur / close
  useEffect(() => {
    const flushNow = () => {
      void flushWatchedQueue().then(() => flushCheckpoint());
    };
    const onHidden = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('blur', flushNow);
    window.addEventListener('beforeunload', flushNow);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('blur', flushNow);
      window.removeEventListener('beforeunload', flushNow);
    };
  }, [flushCheckpoint, flushWatchedQueue]);

  const handleSaveInlineNote = async () => {
    if (!noteTitle.trim() && !noteBody.trim()) return;
    setSavingNote(true);
    try {
      const saved = await upsertCourseContentRef({
        id: createLearningId('note'),
        courseId: course.id,
        sessionId: session.id,
        sourceKind: 'user_notes',
        title: noteTitle.trim() || `Note at ${formatSecondsClock(currentTimeSec)}`,
        contentText: noteBody.trim(),
        anchorSec: Math.max(0, Math.floor(currentTimeSec)),
      });
      setSessionNotes((prev) => [saved, ...prev]);
      setNoteTitle('');
      setNoteBody('');
      showTransientNotice(`Note anchored at ${formatSecondsClock(saved.anchorSec ?? currentTimeSec)}.`);
      void getCourseAggregate(course.id).then((agg) => onSessionUpdatedRef.current(agg));
    } catch (err) {
      showTransientNotice(toUserFriendlyError(err));
    } finally {
      setSavingNote(false);
    }
  };

  const handleCompleteSession = async () => {
    setCompleting(true);
    setCompleteError(null);
    try {
      if (!(await flushWatchedQueue())) throw new Error('Learning progress has not been saved. Please retry.');
      await flushCheckpoint();
      const outcome = await completeLearningSession(course.id, session.id);
      try {
        ytRef.current?.pauseVideo();
        ytRef.current?.destroy();
      } catch {}
      ytRef.current = null;
      if (hostRef.current) hostRef.current.innerHTML = '';
      setCompletionOutcome(outcome);
      onSessionCompleted(outcome);
      await onSessionUpdated(course);
    } catch (err) {
      setCompleteError(toUserFriendlyError(err));
    } finally {
      setCompleting(false);
    }
  };

  const finalizeAfterExam = useCallback(
    async (action: 'continue' | 'finish', nextCursorLinearSec: number) => {
      try {
        let latestCourse = course;
        let outcome: CompleteSessionOutcome | null = null;
        if (session.state !== 'completed') {
          outcome = await completeLearningSession(course.id, session.id);
          onSessionCompleted(outcome);
          latestCourse = await getCourseAggregate(course.id);
        }

        const videoInputs = latestCourse.videos
          .filter((v) => v.availability === 'available')
          .map((v) => ({
            sourceVideoId: v.id,
            videoId: v.videoId,
            videoTitle: v.title,
            orderIndex: v.orderIndex,
            durationSec: v.durationSec,
          }));
        const { totalDurationSec } = buildLinearVideoExtents(videoInputs);
        const todayStr = getLocalTodayDateString();
        const nextScheduled = latestCourse.sessions.find((s) => s.state !== 'completed')?.scheduledDateLocal;
        const tomorrowDate = (() => {
          const d = new Date(`${todayStr}T12:00:00`);
          d.setDate(d.getDate() + 1);
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        })();
        const futureStartDate =
          nextScheduled && nextScheduled > todayStr ? nextScheduled : tomorrowDate;

        if (nextCursorLinearSec > 0 && nextCursorLinearSec < totalDurationSec) {
          const nextPlan = recalculateAdaptiveRemainingPlan({
            courseId: latestCourse.id,
            planId: `plan_${Date.now()}`,
            videos: videoInputs,
            cursorLinearSec: nextCursorLinearSec,
            nextSessionNumber: session.sessionNumber + 1,
            dailyMinutes: Math.max(30, latestCourse.dailyTargetMinutes),
            examDurationMinutes: latestCourse.examDurationMinutes ?? 15,
            config: {
              schedulingMode: latestCourse.schedulingMode,
              startDateLocal: futureStartDate,
              selectedWeekdays: latestCourse.selectedWeekdays,
              preferredTimeLocal: latestCourse.preferredStartTimeLocal,
              timezoneId: latestCourse.timezoneId,
              targetCompletionDateLocal: latestCourse.targetCompletionDateLocal,
              allowPastStartToday: true,
            },
          });
          if (nextPlan) {
            latestCourse = await regenerateFutureSessions(
              latestCourse.id,
              nextPlan,
              latestCourse.targetCompletionDateLocal
            );
          }
        }

        await onSessionUpdated(latestCourse);
        if (action === 'continue') {
          const nextReady =
            outcome?.nextReadySessionId ??
            latestCourse.sessions.find((s) => s.state === 'ready' || s.state === 'upcoming')?.id;
          if (nextReady && onOpenNextSession) {
            setViewPhase('watch');
            onOpenNextSession(nextReady);
            return;
          }
        }
        if (action === 'finish' && onFinishForToday) {
          onFinishForToday();
          return;
        }
        onBackToCourse();
      } catch (err) {
        setCompleteError(toUserFriendlyError(err));
      }
    },
    [
      course,
      session.id,
      session.state,
      session.sessionNumber,
      onSessionCompleted,
      onSessionUpdated,
      onOpenNextSession,
      onFinishForToday,
      onBackToCourse,
    ]
  );

  // Stable callback ref prevents ExamSessionView infinite preparation loops!
  const handleExamRecordedStable = useCallback(
    async (res: ExamResultRecord) => {
      await onExamResultRecordedRef.current?.(res);
      const fresh = await getCourseAggregate(course.id);
      await onSessionUpdatedRef.current(fresh);
    },
    [course.id]
  );

  if (viewPhase === 'exam') {
    return (
      <ExamSessionView
        autoStart={conductRequested}
        course={course}
        session={session}
        onBackToPlayer={(jumpSec) => {
          setConductRequested(false);
          setViewPhase('watch');
          if (typeof jumpSec === 'number' && Number.isFinite(jumpSec)) {
            setCurrentTimeSec(jumpSec);
            latestPosRef.current = jumpSec;
          }
        }}
        onExamExaminingStateChange={onExamStateChange}
        onExamResultRecorded={handleExamRecordedStable}
        onContinueNextSession={(cursorSec) => finalizeAfterExam('continue', cursorSec)}
        onFinishForToday={(cursorSec) => finalizeAfterExam('finish', cursorSec)}
      />
    );
  }

  if (completionOutcome) {
    return (
      <div
        data-testid="session-complete-panel"
        style={{
          maxWidth: '920px',
          margin: '0 auto',
          padding: '28px',
          borderRadius: 'var(--radius-major)',
          background: 'var(--notif-tint-mineral)',
          border: '1px solid rgba(111, 157, 131, 0.48)',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
      >
        <div className="type-kicker" style={{ color: 'var(--accent-complete)' }}>
          SESSION COMPLETE
        </div>
        <h2 className="type-wordmark" style={{ margin: 0, fontSize: '2.1rem' }}>
          {displayTitle}
        </h2>
        <div style={{ fontSize: '0.94rem', color: 'var(--ink-secondary)' }}>
          {formatHumanDuration(completionOutcome.verifiedContentSec)} studied · +{completionOutcome.xpEligibleMinutes} XP
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          {completionOutcome.nextReadySessionId && onOpenNextSession && (
            <MeButton variant="learn" onClick={() => onOpenNextSession(completionOutcome.nextReadySessionId!)}>
              Continue Learning
            </MeButton>
          )}
          <MeButton variant="secondary" onClick={onFinishForToday ?? onBackToCourse}>
            Finish for Today
          </MeButton>
        </div>
      </div>
    );
  }

  const relativeClock = formatSessionRelativeClock(verifiedSec, targetQuotaSec);
  const examUnlocked = hasExamStage && (learningFinished || eligibleForCompletion || ['content_complete','exam_ready','exam_active','completed'].includes(session.state));
  const conductExam = async () => {
    if (!examUnlocked || completing || runtimeMismatch || recoveringGapRef.current) return;
    setCompleting(true);
    setCompleteError(null);
    try {
      if (['completed','exam_active'].includes(session.state)) { setViewPhase('exam'); return; }
      ytRef.current?.pauseVideo();
      if (!(await flushWatchedQueue())) throw new Error('Your learning progress could not be saved. Try again.');
      await flushCheckpoint(YT_PLAYER_STATE.PAUSED);
      const rec = await recoverSessionBoundaryGap(course.id, session.id);
      if (rec.mode !== 'eligible_for_content_complete' && !['completed','exam_ready','exam_active'].includes(session.state)) {
        setLearningFinished(false);
        setEligibleForCompletion(false);
        setBoundaryRecovery({mode:rec.mode,segmentId:rec.segmentId,resumeTargetSec:rec.resumeTargetSec,missingSec:rec.missingSec,message:rec.message});
        return;
      }
      setConductRequested(session.state !== 'completed');
      setViewPhase('exam');
    } catch(err) { setCompleteError(toUserFriendlyError(err)); }
    finally { setCompleting(false); }
  };
  const availSkipMin = Math.floor(skipBudget.remainingSec / 60);
  const availSkipSec = skipBudget.remainingSec % 60;

  return (
    <div
      style={{
        width: '100%',
        maxWidth: '1040px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
      }}
    >
      {/* Unified Top Studio Header (Exact same width as stage & controls) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: '1 1 260px' }}>
          <MeButton variant="secondary" size="sm" icon="previous" onClick={onBackToCourse}>
            Course
          </MeButton>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div
              className="type-kicker"
              style={{
                color: 'var(--accent-learn)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {displayTitle} · SESSION {String(session.sessionNumber).padStart(2, '0')} OF{' '}
              {String(course.totalSessionsCount).padStart(2, '0')}
            </div>
            <h2
              className="type-title"
              style={{
                margin: '2px 0 0',
                fontSize: '1.12rem',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {session.title}
            </h2>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {checkpointStatus === 'saving' && (
            <span className="type-timer" style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
              Saving…
            </span>
          )}

          <MeButton
            variant={notesOpen ? 'learn' : 'secondary'}
            size="sm"
            data-testid="player-notes-toggle"
            onClick={() => setNotesOpen((v) => !v)}
          >
            Notes{sessionNotes.length > 0 ? ` (${sessionNotes.length})` : ''}
          </MeButton>


        </div>
      </div>

      {/* Repair Banner */}
      {(runtimeMismatch || course.integrityStatus !== 'ok') && (
        <div
          role="alert"
          data-testid="player-repair-banner"
          style={{
            padding: '12px 16px',
            borderRadius: '12px',
            background: 'rgba(255, 89, 52, 0.14)',
            border: '1px solid rgba(255, 89, 52, 0.35)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
            flexWrap: 'wrap',
          }}
        >
          <span className="type-caption" style={{ color: 'var(--me-vermilion)', fontWeight: 700 }}>
            {runtimeMismatch ?? course.integrityReason ?? 'Course length requires verification before continuing.'}
          </span>
          {onRequestRepair && (
            <MeButton variant="secondary" size="sm" onClick={() => onRequestRepair(course)}>
              Verify & Repair Course
            </MeButton>
          )}
        </div>
      )}

      {/* Multi-video part switcher */}
      {session.segments.length > 1 && (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {session.segments.map((seg, idx) => (
            <button
              key={seg.id}
              type="button"
              onClick={async () => {
                if (idx === segmentIndex || switchingSegmentRef.current || skipBusyRef.current || recoveringGapRef.current) return;
                switchingSegmentRef.current = true;
                try {
                  ytRef.current?.pauseVideo();
                  if (!(await flushWatchedQueue())) return;
                  await flushCheckpoint();
                  setSegmentEndOverrideSec(null);
                  setSegmentIndex(idx);
                } finally { switchingSegmentRef.current = false; }
              }}
              style={{
                padding: '6px 12px',
                borderRadius: '10px',
                border:
                  idx === segmentIndex
                    ? '1px solid var(--me-cobalt)'
                    : '1px solid var(--border-hairline)',
                background: idx === segmentIndex ? 'var(--me-cobalt)' : 'var(--surface-elevated)',
                color: idx === segmentIndex ? '#FFFFFF' : 'var(--ink-primary)',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Part {idx + 1}: {seg.videoTitle}
            </button>
          ))}
        </div>
      )}

      {/* Theatre Stage + Optional Side Notes Panel */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: notesOpen ? 'minmax(0, 1fr) 290px' : 'minmax(0, 1fr)',
          gap: '16px',
          alignItems: 'stretch',
        }}
      >
        <div
          className="me-yt-stage"
          style={{
            position: 'relative',
            width: '100%',
            aspectRatio: '16 / 9',
            minHeight: '250px',
            borderRadius: 'var(--radius-major)',
            overflow: 'hidden',
            background: '#0C0C0C',
            border: '1px solid var(--border-strong)',
          }}
        >
          <div ref={hostRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />

          {playerError && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: 'rgba(17, 17, 17, 0.94)',
                padding: '24px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                gap: '12px',
              }}
            >
              <MeIcon name="alert" size={28} color="#FF5934" />
              <div className="type-title" style={{ color: '#F2EFE6', fontSize: '1.1rem' }}>
                Playback Unavailable Inside App
              </div>
              <div style={{ maxWidth: '460px', color: '#B7B3A8', fontSize: '0.88rem' }}>
                {playerError.message}
              </div>
              {activeSegment && <MeButton variant="secondary" size="sm" onClick={() => {
                recoveryStartRef.current = { segmentId: activeSegment.id, positionSec: latestPosRef.current };
                setPlayerReloadNonce((n) => n + 1);
              }}>Retry Playback</MeButton>}
              {activeSegment && (
                <a
                  href={`https://www.youtube.com/watch?v=${activeSegment.videoId}&t=${Math.floor(currentTimeSec)}s`}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    padding: '10px 16px',
                    borderRadius: '10px',
                    background: '#FF5934',
                    color: '#111111',
                    fontWeight: 700,
                    textDecoration: 'none',
                    fontSize: '0.86rem',
                  }}
                >
                  Watch on YouTube
                </a>
              )}
            </div>
          )}
        </div>

        {notesOpen && (
          <aside
            data-testid="player-notes-drawer"
            style={{
              padding: '16px',
              borderRadius: 'var(--radius-major)',
              background: 'var(--surface-elevated)',
              border: '1px solid var(--border-hairline)',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              maxHeight: '560px',
              overflowY: 'auto',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="type-kicker" style={{ color: 'var(--accent-learn)' }}>
                NOTES · @ {formatSecondsClock(currentTimeSec)}
              </span>
              <button
                type="button"
                onClick={() => setNotesOpen(false)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--ink-muted)',
                  cursor: 'pointer',
                  fontSize: '0.8rem',
                }}
              >
                Close
              </button>
            </div>
            <input
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder="Topic title"
              style={{
                padding: '8px 10px',
                borderRadius: '9px',
                border: '1px solid var(--border-strong)',
                background: 'var(--surface-sunken)',
                color: 'var(--ink-primary)',
                fontSize: '0.84rem',
              }}
            />
            <textarea
              rows={3}
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              placeholder="Write key takeaways..."
              style={{
                padding: '8px 10px',
                borderRadius: '9px',
                border: '1px solid var(--border-strong)',
                background: 'var(--surface-sunken)',
                color: 'var(--ink-primary)',
                fontSize: '0.84rem',
                resize: 'vertical',
              }}
            />
            <MeButton
              variant="learn"
              size="sm"
              disabled={savingNote || (!noteTitle.trim() && !noteBody.trim())}
              onClick={() => void handleSaveInlineNote()}
            >
              {savingNote ? 'Saving…' : 'Save Note Here'}
            </MeButton>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '4px' }}>
              {sessionNotes.map((n) => (
                <div
                  key={n.id}
                  style={{
                    padding: '10px',
                    borderRadius: '10px',
                    background: 'var(--surface-sunken)',
                    border: '1px solid var(--border-hairline)',
                    fontSize: '0.82rem',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px' }}>
                    <strong>{n.title}</strong>
                    {n.anchorSec !== undefined && (
                      <button
                        type="button"
                        onClick={() => {
                          if (ytRef.current && playerReady) {
                            try {
                              ytRef.current.seekTo(n.anchorSec!, true);
                            } catch {}
                            setCurrentTimeSec(n.anchorSec!);
                          }
                        }}
                        className="type-mono"
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--accent-learn)',
                          fontSize: '0.72rem',
                          cursor: 'pointer',
                        }}
                      >
                        {formatSecondsClock(n.anchorSec)}
                      </button>
                    )}
                  </div>
                  {n.contentText && (
                    <div style={{ color: 'var(--ink-secondary)', marginTop: '3px', whiteSpace: 'pre-wrap' }}>
                      {n.contentText}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </aside>
        )}
      </div>

      {/* Deterministic Remaining-Seconds Recovery Card */}
      {boundaryRecovery && (
        <div
          data-testid="boundary-recovery-banner"
          style={{
            padding: '14px 18px',
            borderRadius: '14px',
            background: 'var(--notif-tint-cobalt)',
            border: '1px solid rgba(66, 99, 235, 0.35)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div className="type-title" style={{ fontSize: '0.96rem', color: 'var(--ink-primary)' }}>
              {boundaryRecovery.message}
            </div>
            <div className="type-caption" style={{ color: 'var(--ink-secondary)', marginTop: '2px' }}>
              {boundaryRecovery.missingSec}s left in this study session.
            </div>
          </div>
          <MeButton
            variant="learn"
            size="sm"
            data-testid="finish-remaining-content-btn"
            onClick={() => {
              const target = boundaryRecovery.resumeTargetSec;
              const targetIndex = boundaryRecovery.segmentId ? session.segments.findIndex((seg) => seg.id === boundaryRecovery.segmentId) : segmentIndex;
              if (targetIndex < 0) {
                showTransientNotice('The recovery segment changed. Reopen this session to refresh it.');
                return;
              }
              setBoundaryRecovery(null);
              if (targetIndex !== segmentIndex) {
                recoveryStartRef.current = { segmentId: session.segments[targetIndex].id, positionSec: target };
                setSegmentEndOverrideSec(null);
                setSegmentIndex(targetIndex);
                return;
              }
              latestPosRef.current = target;
              setCurrentTimeSec(target);
              lastSampleRef.current = {
                playhead: target,
                perfMs: performance.now(),
                rate: 1,
              };
              if (ytRef.current) {
                try {
                  ytRef.current.seekTo(target, true);
                  ytRef.current.playVideo();
                } catch {}
              }
            }}
          >
            Finish remaining content
          </MeButton>
        </div>
      )}

      {/* Session-local study controls stay outside the official YouTube iframe. */}
      <div
        style={{
          padding: '14px 18px',
          borderRadius: 'var(--radius-secondary)',
          background: 'var(--surface-elevated)',
          border: '1px solid var(--border-hairline)',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          position: 'relative',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <MeButton
              variant="learn"
              size="sm"
              data-testid="player-play-toggle"
              icon={playerState === YT_PLAYER_STATE.PLAYING ? 'pause' : 'play'}
              disabled={!playerReady || Boolean(playerError) || Boolean(runtimeMismatch) || learningFinished}
              onClick={() => {
                if (!ytRef.current) return;
                if (playerState === YT_PLAYER_STATE.PLAYING) {
                  ytRef.current.pauseVideo();
                } else {
                  setBoundaryRecovery(null);
                  ytRef.current.playVideo();
                }
              }}
            >
              {playerState === YT_PLAYER_STATE.PLAYING
                ? 'Pause'
                : currentTimeSec > (activeSegment?.startSec ?? 0) + 1
                ? 'Resume'
                : 'Play'}
            </MeButton>

            {activeSegment && (
              <div style={{ position: 'relative' }}>
                <MeButton
                  variant="secondary"
                  size="sm"
                  data-testid="player-skip-menu-btn"
                  disabled={skipBusy || skipBudget.remainingSec <= 0 || currentTimeSec >= effectiveSegEndSec - 5}
                  onClick={() => setSkipMenuOpen((o) => !o)}
                >
                  Skip · {availSkipMin}m {availSkipSec > 0 ? `${availSkipSec}s ` : ''}available
                </MeButton>

                {skipMenuOpen && (
                  <div
                    role="dialog"
                    aria-label="Skip forward inside daily allowance"
                    style={{
                      position: 'absolute',
                      bottom: 'calc(100% + 8px)',
                      left: 0,
                      zIndex: 30,
                      minWidth: '290px',
                      padding: '14px',
                      borderRadius: '14px',
                      background: 'var(--surface-elevated)',
                      border: '1px solid var(--border-strong)',
                      boxShadow: '0 14px 34px rgba(0,0,0,0.28)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                    }}
                  >
                    <div className="type-kicker" style={{ color: 'var(--accent-learn)' }}>
                      INTENTIONAL SKIP · {availSkipMin}M {availSkipSec}S LEFT TODAY
                    </div>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {[30, 60, 120, 300]
                        .filter((sec) => sec <= skipBudget.remainingSec)
                        .map((sec) => (
                          <button
                            key={sec}
                            type="button"
                            data-testid={`skip-preset-${sec}s`}
                            onClick={() => {
                              const target = Math.min(effectiveSegEndSec, Math.round(currentTimeSec + sec));
                              void handleIntentionalSkip(currentTimeSec, target, 'explicit_skip_control');
                            }}
                            style={{
                              padding: '6px 11px',
                              borderRadius: '8px',
                              border: '1px solid var(--border-strong)',
                              background: 'var(--surface-sunken)',
                              color: 'var(--ink-primary)',
                              fontWeight: 700,
                              fontSize: '0.8rem',
                              cursor: 'pointer',
                            }}
                          >
                            +{sec < 60 ? `${sec}s` : `${sec / 60}m`}
                          </button>
                        ))}
                    </div>
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                      <input
                        type="number"
                        min={1}
                        max={Math.max(1, Math.floor(skipBudget.remainingSec / 60))}
                        value={customSkipMin}
                        onChange={(e) => setCustomSkipMin(e.target.value)}
                        aria-label="Custom skip minutes"
                        style={{
                          width: '68px',
                          padding: '6px 8px',
                          borderRadius: '8px',
                          border: '1px solid var(--border-strong)',
                          background: 'var(--surface-sunken)',
                          color: 'var(--ink-primary)',
                        }}
                      />
                      <span className="type-caption">min</span>
                      <MeButton
                        variant="learn"
                        size="sm"
                        onClick={() => {
                          const reqSec = Math.min(
                            skipBudget.remainingSec,
                            Math.max(30, (Number.parseInt(customSkipMin, 10) || 1) * 60)
                          );
                          const target = Math.min(effectiveSegEndSec, Math.round(currentTimeSec + reqSec));
                          void handleIntentionalSkip(currentTimeSec, target, 'explicit_skip_control');
                        }}
                      >
                        Apply
                      </MeButton>
                    </div>
                    <div className="type-caption" style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                      Future sessions will adjust automatically so today stays at {Math.round(targetQuotaSec / 60)}m of learning.
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div style={{display:'flex',alignItems:'baseline',gap:8,flexWrap:'wrap'}}>
            <span className="type-caption" style={{color:'var(--ink-secondary)'}}>SESSION PROGRESS</span>
            <span className="type-mono" data-testid="player-session-clock" style={{fontSize:'clamp(1rem,2.2vw,1.5rem)',fontWeight:800,color:'var(--ink-primary)'}}>{relativeClock}</span>
          </div>
        </div>

        <div
          style={{
            height: '6px',
            width: '100%',
            borderRadius: '999px',
            background: 'var(--surface-sunken)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              height: '100%',
              width: `${Math.min(100, coveragePercent)}%`,
              background: eligibleForCompletion ? 'var(--me-mineral)' : 'var(--me-cobalt)',
              transition: 'width 240ms ease',
            }}
          />
        </div>

        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,flexWrap:'wrap'}}>
          <span className="type-caption" data-testid="player-coverage-pct" style={{color:'var(--ink-secondary)'}}>{Math.min(100,coveragePercent)}% studied · {examUnlocked ? 'Learning complete' : `${formatHumanDuration(missingSec)} remaining`}</span>
          {!hasExamStage && eligibleForCompletion && <MeButton variant="complete" data-testid="player-complete-btn" disabled={completing || Boolean(runtimeMismatch)} onClick={()=>void handleCompleteSession()}>{completing?'Finishing…':'Complete Session'}</MeButton>}
        </div>
        {examUnlocked && <div data-testid="lecture-complete-exam-cta" style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:10,padding:'12px 14px',borderRadius:12,background:'var(--notif-tint-mineral)',color:'var(--ink-primary)'}}><div><strong>Learning complete.</strong><div className="type-caption" style={{color:'var(--ink-secondary)'}}>30 questions · 15 minutes</div></div><MeButton variant="learn" data-testid="player-complete-btn" onClick={()=>void conductExam()} disabled={completing || Boolean(runtimeMismatch)}>{completing?'Opening…':session.state==='completed'?'View Result':session.state==='exam_active'?'Resume Exam':'Conduct Exam'}</MeButton></div>}
        {skipNotice && (
          <div style={{ fontSize: '0.82rem', color: 'var(--me-champagne)' }}>{skipNotice}</div>
        )}
        {completeError && (
          <div style={{ fontSize: '0.82rem', color: 'var(--me-vermilion)' }}>{completeError}</div>
        )}
      </div>
    </div>
  );
};
