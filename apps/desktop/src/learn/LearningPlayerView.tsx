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
  flagCourseRepairRequired,
  getCourseAggregate,
  getDailySkipBudget,
  getLocalTodayDateString,
  recordWatchedInterval,
  regenerateFutureSessions,
  savePlaybackCheckpoint,
  toUserFriendlyError,
} from './learningApi';
import {
  describeYouTubeErrorCode,
  loadYouTubeIframeApi,
  type YtPlayerInstance,
} from './youtubeIframeApi';

export interface LearningPlayerViewProps {
  readonly course: LearningCourseAggregate;
  readonly session: ScheduledLearningSession;
  readonly onBackToCourse: () => void;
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
  onBackToCourse,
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

  const [viewPhase, setViewPhase] = useState<'watch' | 'exam'>(() =>
    session.state === 'exam_active' || session.state === 'exam_ready' ? 'exam' : 'watch'
  );
  const [segmentIndex, setSegmentIndex] = useState(initialSegmentIndex);
  const activeSegment = session.segments[segmentIndex] ?? session.segments[0];
  const [segmentEndOverrideSec, setSegmentEndOverrideSec] = useState<number | null>(null);
  const effectiveSegEndSec = segmentEndOverrideSec ?? activeSegment?.endSec ?? 0;

  const [playerReady, setPlayerReady] = useState(false);
  const [playerState, setPlayerState] = useState<number>(YT_PLAYER_STATE.UNSTARTED);
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(() => {
    if (savedCheckpoint && activeSegment && savedCheckpoint.segmentId === activeSegment.id) {
      return Math.max(
        activeSegment.startSec,
        Math.min(activeSegment.endSec - 1, savedCheckpoint.positionSec)
      );
    }
    return activeSegment?.startSec ?? 0;
  });

  const targetQuotaSec = session.targetQuotaSec && session.targetQuotaSec > 0
    ? session.targetQuotaSec
    : session.totalDurationSec;

  const allowedMissingSec = useMemo(
    () => maxAllowedMissingSeconds(targetQuotaSec),
    [targetQuotaSec]
  );

  const [coveragePercent, setCoveragePercent] = useState(session.coveragePercent);
  const [verifiedSec, setVerifiedSec] = useState(session.uniqueCoveredSec ?? session.verifiedCoverageSec);
  const [missingSec, setMissingSec] = useState(() =>
    Math.max(0, targetQuotaSec - (session.uniqueCoveredSec ?? session.verifiedCoverageSec))
  );
  const [elapsedSec, setElapsedSec] = useState(session.actualElapsedSec);
  const [eligibleForCompletion, setEligibleForCompletion] = useState(
    () =>
      course.integrityStatus === 'ok' &&
      course.metadataVerificationState === 'verified' &&
      (session.uniqueCoveredSec ?? session.verifiedCoverageSec) > 0 &&
      targetQuotaSec - (session.uniqueCoveredSec ?? session.verifiedCoverageSec) <= allowedMissingSec
  );

  const [skipBudget, setSkipBudget] = useState<DailySkipBudgetRecord>(() =>
    course.todaySkipAllowance ??
    createDailySkipBudget({
      courseId: course.id,
      civilDateLocal: getLocalTodayDateString(),
      timezoneId: course.timezoneId,
    })
  );
  const [skipBusy, setSkipBusy] = useState(false);

  const [checkpointStatus, setCheckpointStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [segmentBoundaryPaused, setSegmentBoundaryPaused] = useState(false);
  const [completionOutcome, setCompletionOutcome] = useState<CompleteSessionOutcome | null>(null);
  const [skipNotice, setSkipNotice] = useState<string | null>(null);
  const [runtimeMismatch, setRuntimeMismatch] = useState<string | null>(null);
  const [playerError, setPlayerError] = useState<{ code?: number; message: string } | null>(null);
  const [completing, setCompleting] = useState(false);
  const [completeError, setCompleteError] = useState<string | null>(null);

  const hostRef = useRef<HTMLDivElement | null>(null);
  const ytRef = useRef<YtPlayerInstance | null>(null);
  const playerStateRef = useRef<number>(YT_PLAYER_STATE.UNSTARTED);
  const pendingResumeSeekRef = useRef<number | null>(null);
  const writeSeqRef = useRef<number>(savedCheckpoint?.writeSeq ?? 0);
  const lastSampleRef = useRef<{
    playhead: number;
    perfMs: number;
    rate: number;
  }>({
    playhead: currentTimeSec,
    perfMs: performance.now(),
    rate: savedCheckpoint?.playbackRate ?? 1,
  });
  const latestPosRef = useRef<number>(currentTimeSec);
  const furthestRef = useRef<number>(savedCheckpoint?.furthestReachedSec ?? currentTimeSec);
  const skipNoticeTimerRef = useRef<number | null>(null);
  const pendingFlushRef = useRef<{
    segmentId: string;
    startSec: number;
    endSec: number;
    elapsedSec: number;
  } | null>(null);

  useEffect(() => {
    onPlayingStateChange?.(playerState === YT_PLAYER_STATE.PLAYING);
  }, [playerState, onPlayingStateChange]);

  useEffect(() => {
    return () => {
      onPlayingStateChange?.(false);
    };
  }, [onPlayingStateChange]);

  const flushCheckpoint = useCallback(
    async (explicitState?: number) => {
      if (!activeSegment) return;
      const player = ytRef.current;
      let pos = latestPosRef.current;
      let rate = lastSampleRef.current.rate || 1;
      let st = explicitState ?? playerStateRef.current;
      if (player) {
        try {
          const t = player.getCurrentTime();
          if (Number.isFinite(t)) pos = t;
          try {
            rate = player.getPlaybackRate?.() || 1;
          } catch {
            rate = 1;
          }
          st = explicitState ?? player.getPlayerState();
        } catch {
          // Player already tearing down
        }
      }
      latestPosRef.current = pos;
      furthestRef.current = Math.max(furthestRef.current, pos);
      writeSeqRef.current += 1;
      const nextSeq = writeSeqRef.current;

      setCheckpointStatus('saving');
      try {
        await savePlaybackCheckpoint({
          sessionId: session.id,
          courseId: course.id,
          segmentId: activeSegment.id,
          videoId: activeSegment.videoId,
          positionSec: Math.max(0, Number(pos.toFixed(2))),
          playbackRate: rate,
          furthestReachedSec: Math.max(0, Number(furthestRef.current.toFixed(2))),
          lastPlayerState: st,
          writeSeq: nextSeq,
        });
        setCheckpointStatus('saved');
      } catch {
        setCheckpointStatus('idle');
      }
    },
    [activeSegment, course.id, session.id]
  );

  useEffect(() => {
    void getDailySkipBudget(course.id, course.timezoneId)
      .then((b) => setSkipBudget(b))
      .catch(() => {});
  }, [course.id, course.timezoneId]);

  useEffect(() => {
    setSegmentEndOverrideSec(null);
  }, [activeSegment?.id]);

  const showTransientSkipNotice = useCallback((msg: string) => {
    setSkipNotice(msg);
    if (skipNoticeTimerRef.current !== null) {
      window.clearTimeout(skipNoticeTimerRef.current);
    }
    skipNoticeTimerRef.current = window.setTimeout(() => {
      skipNoticeTimerRef.current = null;
      setSkipNotice(null);
    }, 4500);
  }, []);

  const handleIntentionalSkip = useCallback(
    async (
      fromSec: number,
      toSec: number,
      reason: 'explicit_skip_control' | 'native_seek_forward'
    ) => {
      if (!activeSegment || skipBusy) return;
      setSkipBusy(true);
      try {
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
        setElapsedSec(res.summary.actualElapsedSec);

        if (!res.accepted) {
          if (res.shouldSnapBack && ytRef.current) {
            try {
              ytRef.current.seekTo(res.snapBackSec, true);
            } catch {}
            lastSampleRef.current.playhead = res.snapBackSec;
            latestPosRef.current = res.snapBackSec;
            setCurrentTimeSec(res.snapBackSec);
          }
          showTransientSkipNotice(res.message);
          return;
        }

        if (res.adaptiveExtendedEndSec > effectiveSegEndSec) {
          setSegmentEndOverrideSec(res.adaptiveExtendedEndSec);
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
        showTransientSkipNotice(res.message);

        void getCourseAggregate(course.id)
          .then((agg) => onSessionUpdated(agg))
          .catch(() => {});
      } catch (err) {
        showTransientSkipNotice(toUserFriendlyError(err));
      } finally {
        setSkipBusy(false);
      }
    },
    [
      activeSegment,
      skipBusy,
      course.id,
      course.timezoneId,
      session.id,
      effectiveSegEndSec,
      showTransientSkipNotice,
      onSessionUpdated,
    ]
  );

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
      const deltaWallMs = nowPerf - lastSampleRef.current.perfMs;
      const outcome = evaluateWatchTick({
        previousPlayheadSec: lastSampleRef.current.playhead,
        currentPlayheadSec: nextPlayhead,
        deltaWallMs,
        playbackRate: rate,
        previousPlaybackRate: lastSampleRef.current.rate,
        playerState: state,
        segmentStartSec: segStart,
        segmentEndSec: segEnd,
      });

      if (outcome.classification === 'forward_seek_skipped') {
        const fromSec = lastSampleRef.current.playhead;
        lastSampleRef.current = { playhead: nextPlayhead, perfMs: nowPerf, rate };
        void handleIntentionalSkip(fromSec, nextPlayhead, 'native_seek_forward');
        return;
      } else if (outcome.intervalToRecord) {
        const q = pendingFlushRef.current;
        if (!q || q.segmentId !== segId) {
          pendingFlushRef.current = {
            segmentId: segId,
            startSec: outcome.intervalToRecord.startSec,
            endSec: outcome.intervalToRecord.endSec,
            elapsedSec: outcome.creditElapsedSec,
          };
        } else if (outcome.intervalToRecord.startSec <= q.endSec + 1.5) {
          pendingFlushRef.current = {
            segmentId: segId,
            startSec: Math.min(q.startSec, outcome.intervalToRecord.startSec),
            endSec: Math.max(q.endSec, outcome.intervalToRecord.endSec),
            elapsedSec: q.elapsedSec + outcome.creditElapsedSec,
          };
        }
      }

      lastSampleRef.current = {
        playhead: nextPlayhead,
        perfMs: nowPerf,
        rate,
      };
    },
    [handleIntentionalSkip]
  );

  const flushWatchedQueue = useCallback(async () => {
    const queued = pendingFlushRef.current;
    if (!queued) return;
    pendingFlushRef.current = null;
    try {
      const summary = await recordWatchedInterval({
        sessionId: session.id,
        segmentId: queued.segmentId,
        startSec: queued.startSec,
        endSec: queued.endSec,
        addElapsedSec: queued.elapsedSec,
      });
      setCoveragePercent(summary.coveragePercent);
      setVerifiedSec(summary.uniqueCoveredSec ?? summary.verifiedCoverageSec);
      setMissingSec(summary.missingSec);
      setElapsedSec(summary.actualElapsedSec);
      const canFinish =
        summary.eligibleForCompletion &&
        course.integrityStatus === 'ok' &&
        !runtimeMismatch;
      setEligibleForCompletion(canFinish);
      if (canFinish && hasExamStage) {
        try {
          ytRef.current?.pauseVideo();
        } catch {}
        await flushCheckpoint(YT_PLAYER_STATE.PAUSED);
        setViewPhase('exam');
      }
    } catch {
      // Transient flush failure
    }
  }, [session.id, course.integrityStatus, runtimeMismatch, hasExamStage, flushCheckpoint]);

  // Mount & cross-check YT.Player
  useEffect(() => {
    if (viewPhase === 'exam' || !activeSegment || !hostRef.current) return;
    let cancelled = false;
    setPlayerReady(false);
    setPlayerError(null);
    setSegmentBoundaryPaused(false);
    setRuntimeMismatch(null);

    const startPoint =
      savedCheckpoint && savedCheckpoint.segmentId === activeSegment.id
        ? Math.max(
            activeSegment.startSec,
            Math.min(activeSegment.endSec - 1, Math.floor(savedCheckpoint.positionSec))
          )
        : activeSegment.startSec;

    latestPosRef.current = startPoint;
    setCurrentTimeSec(startPoint);
    lastSampleRef.current = {
      playhead: startPoint,
      perfMs: performance.now(),
      rate: savedCheckpoint?.playbackRate ?? 1,
    };
    pendingResumeSeekRef.current = startPoint > 0 ? startPoint : null;

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !hostRef.current) return;
        const inner = document.createElement('div');
        hostRef.current.innerHTML = '';
        hostRef.current.appendChild(inner);

        const instance = new YT.Player(inner, {
          videoId: activeSegment.videoId,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 0,
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            enablejsapi: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (ev) => {
              if (cancelled) return;
              ytRef.current = ev.target;
              setPlayerReady(true);

              // Runtime integrity verification against stored source duration
              const sourceVid = course.videos.find((v) => v.id === activeSegment.sourceVideoId);
              const observedDur = normalizePlayerDurationSeconds(ev.target.getDuration());
              if (sourceVid && observedDur !== null && Math.abs(observedDur - sourceVid.durationSec) > 2) {
                const msg = `Video length on YouTube (${formatHumanDuration(observedDur)}) differs from stored plan (${formatHumanDuration(sourceVid.durationSec)}).`;
                setRuntimeMismatch(msg);
                setEligibleForCompletion(false);
                try {
                  ev.target.pauseVideo();
                } catch {}
                void flagCourseRepairRequired(course.id, msg).then((updated) => {
                  void onSessionUpdated(updated);
                });
              }
            },
            onStateChange: (ev) => {
              if (cancelled) return;
              ytRef.current = ev.target;
              const prevState = playerStateRef.current;
              playerStateRef.current = ev.data;
              setPlayerState(ev.data);

              let rate = 1;
              try {
                rate = ev.target.getPlaybackRate?.() || 1;
              } catch {
                rate = 1;
              }
              const t = ev.target.getCurrentTime();
              const validT = Number.isFinite(t) ? t : latestPosRef.current;
              latestPosRef.current = validT;
              setCurrentTimeSec(validT);

              if (ev.data === YT_PLAYER_STATE.PLAYING) {
                setSegmentBoundaryPaused(false);
                // Detect seeks that went through BUFFERING before returning to PLAYING
                const prevWallSec = Math.max(0.05, (performance.now() - lastSampleRef.current.perfMs) / 1000);
                const jumpAhead = validT - lastSampleRef.current.playhead;
                const isFirstResumeSeek =
                  pendingResumeSeekRef.current !== null && pendingResumeSeekRef.current > 0;
                if (!isFirstResumeSeek && jumpAhead > prevWallSec * rate + 2.5) {
                  void handleIntentionalSkip(
                    lastSampleRef.current.playhead,
                    validT,
                    'native_seek_forward'
                  );
                }

                // Perform seek if queued on first play
                if (pendingResumeSeekRef.current !== null && pendingResumeSeekRef.current > 0) {
                  const target = pendingResumeSeekRef.current;
                  pendingResumeSeekRef.current = null;
                  if (Math.abs(validT - target) > 2) {
                    lastSampleRef.current = { playhead: target, perfMs: performance.now(), rate };
                    window.setTimeout(() => {
                      try {
                        ev.target.seekTo(target, true);
                      } catch {}
                    }, 120);
                    return;
                  }
                }
                lastSampleRef.current = {
                  playhead: validT,
                  perfMs: performance.now(),
                  rate,
                };
              } else if (
                ev.data === YT_PLAYER_STATE.PAUSED ||
                ev.data === YT_PLAYER_STATE.ENDED
              ) {
                if (prevState === YT_PLAYER_STATE.PLAYING) {
                  enqueueIntervalSample(
                    activeSegment.id,
                    activeSegment.startSec,
                    effectiveSegEndSec,
                    validT,
                    performance.now(),
                    rate,
                    YT_PLAYER_STATE.PLAYING
                  );
                }
                void flushWatchedQueue().then(() => flushCheckpoint(ev.data));
              }
            },
            onError: (ev) => {
              if (cancelled) return;
              setPlayerError({
                code: ev.data,
                message: describeYouTubeErrorCode(ev.data),
              });
            },
          },
        });
        ytRef.current = instance;
      })
      .catch((err) => {
        if (!cancelled) {
          setPlayerError({ message: toUserFriendlyError(err) });
        }
      });

    return () => {
      cancelled = true;
      void flushWatchedQueue().then(() => flushCheckpoint());
      try {
        ytRef.current?.destroy();
      } catch {}
      ytRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSegment?.id, activeSegment?.videoId, viewPhase]);

  const latestCallbacksRef = useRef({
    enqueueIntervalSample,
    flushCheckpoint,
    flushWatchedQueue,
    activeSegment,
  });
  latestCallbacksRef.current = {
    enqueueIntervalSample,
    flushCheckpoint,
    flushWatchedQueue,
    activeSegment,
  };

  // High-precision 400ms monotonic polling loop (auto-checkpoints every ~5s)
  useEffect(() => {
    if (!activeSegment || playerState !== YT_PLAYER_STATE.PLAYING || runtimeMismatch) return;
    let ticks = 0;

    const timer = window.setInterval(() => {
      ticks += 1;
      const {
        enqueueIntervalSample: sampleFn,
        flushCheckpoint: flushCpFn,
        flushWatchedQueue: flushWatchFn,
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
      latestPosRef.current = nowPos;
      setCurrentTimeSec(nowPos);

      const segEndBoundary = effectiveSegEndSec || seg.endSec;
      if (nowPos >= segEndBoundary - 0.35) {
        sampleFn(
          seg.id,
          seg.startSec,
          segEndBoundary,
          segEndBoundary,
          performance.now(),
          rate,
          YT_PLAYER_STATE.PLAYING
        );
        player.pauseVideo();
        playerStateRef.current = YT_PLAYER_STATE.PAUSED;
        setPlayerState(YT_PLAYER_STATE.PAUSED);
        setSegmentBoundaryPaused(true);
        void flushWatchFn().then(() => flushCpFn(YT_PLAYER_STATE.PAUSED));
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
  }, [playerState, activeSegment?.id, runtimeMismatch]);

  // Blur, visibility change & beforeunload durability guards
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

  const handleCompleteSession = async () => {
    setCompleting(true);
    setCompleteError(null);
    try {
      await flushWatchedQueue();
      await flushCheckpoint();
      const outcome = await completeLearningSession(course.id, session.id);
      try {
        ytRef.current?.pauseVideo();
        ytRef.current?.destroy();
      } catch {}
      ytRef.current = null;
      if (hostRef.current) {
        hostRef.current.innerHTML = '';
      }
      await new Promise<void>((resolve) => {
        window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
      });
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

        // Synchronize adaptive remaining sessions to start cleanly at the furthest watched/skipped cursor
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
        if (nextCursorLinearSec > 0 && nextCursorLinearSec < totalDurationSec) {
          const nextPlan = recalculateAdaptiveRemainingPlan({
            courseId: latestCourse.id,
            planId: `plan_${Date.now()}`,
            videos: videoInputs,
            cursorLinearSec: nextCursorLinearSec,
            nextSessionNumber: session.sessionNumber + 1,
            dailyMinutes: latestCourse.dailyTargetMinutes,
            examDurationMinutes: latestCourse.examDurationMinutes ?? 15,
            config: {
              schedulingMode: latestCourse.schedulingMode,
              startDateLocal: latestCourse.sessions.find((s) => s.state !== 'completed')?.scheduledDateLocal ?? getLocalTodayDateString(),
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
        onBackToCourse();
      } catch (err) {
        setCompleteError(toUserFriendlyError(err));
      }
    },
    [course, session.id, session.state, session.sessionNumber, onSessionCompleted, onSessionUpdated, onOpenNextSession, onBackToCourse]
  );

  if (viewPhase === 'exam') {
    return (
      <ExamSessionView
        course={course}
        session={session}
        onBackToPlayer={(jumpSec) => {
          setViewPhase('watch');
          if (typeof jumpSec === 'number' && Number.isFinite(jumpSec)) {
            setCurrentTimeSec(jumpSec);
          }
        }}
        onExamExaminingStateChange={onExamStateChange}
        onExamResultRecorded={async (res) => {
          await onExamResultRecorded?.(res);
          const fresh = await getCourseAggregate(course.id);
          await onSessionUpdated(fresh);
        }}
        onContinueNextSession={(cursorSec) => finalizeAfterExam('continue', cursorSec)}
        onFinishForToday={(cursorSec) => finalizeAfterExam('finish', cursorSec)}
      />
    );
  }

  if (completionOutcome) {
    return (
      <div
        key="player-complete"
        data-testid="session-complete-panel"
        style={{
          position: 'relative',
          zIndex: 2,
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
          SESSION RECORDED · VERIFIED STUDY
        </div>
        <h2
          className="type-wordmark"
          style={{ margin: 0, fontSize: '2.1rem', color: 'var(--ink-primary)' }}
        >
          SESSION COMPLETE.
        </h2>
        <div style={{ fontSize: '0.96rem', color: 'var(--ink-secondary)' }}>
          {course.title} — {session.title}
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
            gap: '12px',
          }}
        >
          <div style={{ padding: '12px', borderRadius: '12px', background: 'var(--surface-elevated)' }}>
            <div className="type-kicker">VERIFIED COVERAGE</div>
            <div className="type-title" style={{ fontSize: '1.25rem', marginTop: '4px' }}>
              {completionOutcome.sourceCoveragePercent}%
            </div>
          </div>
          <div style={{ padding: '12px', borderRadius: '12px', background: 'var(--surface-elevated)' }}>
            <div className="type-kicker">ELAPSED STUDY TIME</div>
            <div className="type-title" style={{ fontSize: '1.25rem', marginTop: '4px' }}>
              {formatSecondsClock(completionOutcome.actualElapsedSec)}
            </div>
          </div>
          <div style={{ padding: '12px', borderRadius: '12px', background: 'var(--surface-elevated)' }}>
            <div className="type-kicker">DISCIPLINE XP</div>
            <div className="type-title" style={{ fontSize: '1.25rem', marginTop: '4px', color: 'var(--accent-complete)' }}>
              +{completionOutcome.xpEligibleMinutes} XP
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '6px' }}>
          {completionOutcome.nextReadySessionId && onOpenNextSession && (
            <MeButton
              variant="learn"
              onClick={() => onOpenNextSession(completionOutcome.nextReadySessionId!)}
            >
              Open Next Session
            </MeButton>
          )}
          <MeButton variant="secondary" onClick={onBackToCourse}>
            Back to Course Overview
          </MeButton>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* Clean Player Studio Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: '1 1 280px' }}>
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
                fontSize: '1.15rem',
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
          {checkpointStatus !== 'idle' && (
            <span className="type-timer" style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
              {checkpointStatus === 'saving' ? 'Saving…' : 'Saved'}
            </span>
          )}
          <span className="type-mono" data-testid="player-time-readout" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
            {activeSegment
              ? `${formatSecondsClock(currentTimeSec)} / ${formatSecondsClock(effectiveSegEndSec)}`
              : ''}
          </span>
          <MeButton
            variant={eligibleForCompletion ? 'complete' : 'secondary'}
            size="sm"
            data-testid="player-complete-btn"
            disabled={(!eligibleForCompletion && session.assessmentStatus !== 'ready') || completing || Boolean(runtimeMismatch)}
            onClick={() => (hasExamStage ? setViewPhase('exam') : void handleCompleteSession())}
          >
            {session.state === 'completed'
              ? hasExamStage
                ? 'View Exam Result'
                : 'Completed'
              : completing
              ? 'Completing...'
              : eligibleForCompletion || session.assessmentStatus === 'ready'
              ? hasExamStage
                ? 'Exam Ready · Start'
                : 'Complete Session'
              : missingSec > 0
              ? `${formatHumanDuration(missingSec)} left`
              : 'Watch to Unlock Exam'}
          </MeButton>
        </div>
      </div>

      {/* Runtime Metadata Mismatch Alert */}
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
            {runtimeMismatch ?? course.integrityReason ?? 'This course needs verification before study can complete.'}
          </span>
          {onRequestRepair && (
            <MeButton variant="secondary" size="sm" onClick={() => onRequestRepair(course)}>
              Verify & Repair Course
            </MeButton>
          )}
        </div>
      )}

      {/* Multi-segment Switcher */}
      {session.segments.length > 1 && (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {session.segments.map((seg, idx) => (
            <button
              key={seg.id}
              type="button"
              onClick={() => {
                void flushWatchedQueue().then(() => flushCheckpoint());
                setSegmentIndex(idx);
              }}
              style={{
                padding: '7px 12px',
                borderRadius: '10px',
                border:
                  idx === segmentIndex
                    ? '1px solid var(--me-cobalt)'
                    : '1px solid var(--border-hairline)',
                background:
                  idx === segmentIndex ? 'var(--me-cobalt)' : 'var(--surface-elevated)',
                color: idx === segmentIndex ? '#FFFFFF' : 'var(--ink-primary)',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Part {idx + 1}: {seg.videoTitle} ({formatSecondsClock(seg.startSec)}–
              {formatSecondsClock(seg.endSec)})
            </button>
          ))}
        </div>
      )}

      {/* Responsive Official 16:9 YouTube Player Stage (Maximizes usable viewport cleanly) */}
      <div
        className="me-yt-stage"
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: '1120px',
          aspectRatio: '16 / 9',
          minHeight: '260px',
          maxHeight: 'clamp(280px, calc(100vh - 250px), 680px)',
          borderRadius: 'var(--radius-major)',
          overflow: 'hidden',
          background: '#0C0C0C',
          border: '1px solid var(--border-strong)',
        }}
      >
        <div
          ref={hostRef}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
        />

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
              Video Playback Unavailable Inside App
            </div>
            <div style={{ maxWidth: '460px', color: '#B7B3A8', fontSize: '0.88rem' }}>
              {playerError.message}
            </div>
            {activeSegment && (
              <a
                href={`https://www.youtube.com/watch?v=${activeSegment.videoId}&t=${activeSegment.startSec}s`}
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
                Open Video on YouTube
              </a>
            )}
          </div>
        )}
      </div>

      {/* Segment Boundary Paused Card (Cleanly BELOW player, never overlapping iframe) */}
      {segmentBoundaryPaused && !playerError && activeSegment && (
        <div
          data-testid="segment-boundary-banner"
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
            <div className="type-kicker" style={{ color: 'var(--accent-learn)' }}>
              SEGMENT BOUNDARY REACHED
            </div>
            <div className="type-caption" style={{ fontSize: '0.86rem', marginTop: '2px' }}>
              Paused cleanly at {formatSecondsClock(activeSegment.endSec)} so daily pacing stays controlled.
            </div>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {segmentIndex + 1 < session.segments.length ? (
              <MeButton
                variant="learn"
                size="sm"
                onClick={() => setSegmentIndex(segmentIndex + 1)}
              >
                Continue to Part {segmentIndex + 2}
              </MeButton>
            ) : (
              eligibleForCompletion && (
                <MeButton
                  variant="complete"
                  size="sm"
                  onClick={() => void handleCompleteSession()}
                >
                  Complete Session
                </MeButton>
              )
            )}
          </div>
        </div>
      )}

      {/* Controls & Live Coverage Bar */}
      <div
        style={{
          padding: '16px 18px',
          borderRadius: 'var(--radius-secondary)',
          background: 'var(--surface-elevated)',
          border: '1px solid var(--border-hairline)',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <MeButton
              variant="learn"
              size="sm"
              data-testid="player-play-toggle"
              icon={playerState === YT_PLAYER_STATE.PLAYING ? 'pause' : 'play'}
              disabled={!playerReady || Boolean(playerError) || Boolean(runtimeMismatch)}
              onClick={() => {
                if (!ytRef.current) return;
                if (playerState === YT_PLAYER_STATE.PLAYING) {
                  ytRef.current.pauseVideo();
                } else {
                  setSegmentBoundaryPaused(false);
                  ytRef.current.playVideo();
                }
              }}
            >
              {playerState === YT_PLAYER_STATE.PLAYING
                ? 'Pause'
                : currentTimeSec > (activeSegment?.startSec ?? 0) + 1
                ? 'Resume Study'
                : 'Start Study'}
            </MeButton>
            {activeSegment && (
              <MeButton
                variant="secondary"
                size="sm"
                data-testid="player-skip-60s-btn"
                disabled={skipBusy || skipBudget.remainingSec <= 0 || currentTimeSec >= effectiveSegEndSec - 10}
                onClick={() => {
                  const target = Math.min(effectiveSegEndSec, Math.round(currentTimeSec + 60));
                  void handleIntentionalSkip(currentTimeSec, target, 'explicit_skip_control');
                }}
              >
                Skip +1m · {Math.max(0, Math.floor(skipBudget.remainingSec / 60))}m {skipBudget.remainingSec % 60}s left
              </MeButton>
            )}
          </div>

          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '0.82rem' }}>
            <span>
              Quota: <strong className="type-mono" data-testid="player-coverage-pct">{coveragePercent}%</strong> (
              {formatSecondsClock(verifiedSec)} / {formatSecondsClock(targetQuotaSec)})
            </span>
            <span>
              Elapsed: <strong className="type-mono">{formatSecondsClock(elapsedSec)}</strong>
            </span>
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

        {skipNotice && (
          <div style={{ fontSize: '0.8rem', color: 'var(--me-champagne)' }}>{skipNotice}</div>
        )}
        {completeError && (
          <div style={{ fontSize: '0.8rem', color: 'var(--me-vermilion)' }}>{completeError}</div>
        )}
      </div>
    </div>
  );
};
