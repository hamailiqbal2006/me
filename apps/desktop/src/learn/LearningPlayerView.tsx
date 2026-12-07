import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  LearningCourseAggregate,
  ScheduledLearningSession,
} from '@me/contracts';
import {
  evaluateWatchTick,
  formatSecondsClock,
  SESSION_COMPLETION_THRESHOLD_PERCENT,
  YT_PLAYER_STATE,
} from '@me/learn';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { MeIcon } from '../icons/MeIcon';
import {
  completeLearningSession,
  type CompleteSessionOutcome,
  recordWatchedInterval,
  savePlaybackCheckpoint,
} from './learningApi';

interface YtPlayerInstance {
  loadVideoById(opts: { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getPlayerState(): number;
  getPlaybackRate(): number;
  destroy(): void;
}

interface YtGlobal {
  Player: new (
    el: string | HTMLElement,
    options: {
      videoId: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (ev: { target: YtPlayerInstance }) => void;
        onStateChange?: (ev: { data: number; target: YtPlayerInstance }) => void;
        onError?: (ev: { data: number }) => void;
      };
    }
  ) => YtPlayerInstance;
}

function loadYouTubeIframeApi(): Promise<YtGlobal> {
  const win = window as unknown as {
    YT?: YtGlobal;
    onYouTubeIframeAPIReady?: () => void;
    __meYtPromise?: Promise<YtGlobal>;
  };

  if (win.YT && typeof win.YT.Player === 'function') {
    return Promise.resolve(win.YT);
  }
  if (win.__meYtPromise) {
    return win.__meYtPromise;
  }

  win.__meYtPromise = new Promise<YtGlobal>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      reject(new Error('YouTube IFrame API timed out. Check network connectivity.'));
    }, 15000);

    const prevCallback = win.onYouTubeIframeAPIReady;
    win.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout);
      prevCallback?.();
      if (win.YT) resolve(win.YT);
      else reject(new Error('YouTube IFrame API failed to initialize YT.Player.'));
    };

    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error('Failed loading official YouTube IFrame API script.'));
      };
      document.head.appendChild(script);
    }
  });

  return win.__meYtPromise;
}

export interface LearningPlayerViewProps {
  readonly course: LearningCourseAggregate;
  readonly session: ScheduledLearningSession;
  readonly onBackToCourse: () => void;
  readonly onSessionUpdated: (course: LearningCourseAggregate) => Promise<void> | void;
  readonly onSessionCompleted: (outcome: CompleteSessionOutcome) => void;
  readonly onOpenNextSession?: (nextSessionId: string) => void;
}

export const LearningPlayerView: React.FC<LearningPlayerViewProps> = ({
  course,
  session,
  onBackToCourse,
  onSessionUpdated,
  onSessionCompleted,
  onOpenNextSession,
}) => {
  const savedCheckpoint = course.checkpoints[session.id];
  const initialSegmentIndex = useMemo(() => {
    if (!savedCheckpoint) return 0;
    const idx = session.segments.findIndex((s) => s.id === savedCheckpoint.segmentId);
    return idx >= 0 ? idx : 0;
  }, [savedCheckpoint, session.segments]);

  const [segmentIndex, setSegmentIndex] = useState(initialSegmentIndex);
  const activeSegment = session.segments[segmentIndex] ?? session.segments[0];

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

  const [coveragePercent, setCoveragePercent] = useState(session.coveragePercent);
  const [verifiedSec, setVerifiedSec] = useState(session.verifiedCoverageSec);
  const [elapsedSec, setElapsedSec] = useState(session.actualElapsedSec);
  const [eligibleForCompletion, setEligibleForCompletion] = useState(
    session.coveragePercent >= SESSION_COMPLETION_THRESHOLD_PERCENT
  );
  const [segmentBoundaryPaused, setSegmentBoundaryPaused] = useState(false);
  const [completionOutcome, setCompletionOutcome] = useState<CompleteSessionOutcome | null>(null);
  const [skipNotice, setSkipNotice] = useState<string | null>(null);
  const [playerError, setPlayerError] = useState<{ code?: number; message: string } | null>(null);
  const [completing, setCompleting] = useState(false);
  const [completeError, setCompleteError] = useState<string | null>(null);

  const hostRef = useRef<HTMLDivElement | null>(null);
  const ytRef = useRef<YtPlayerInstance | null>(null);
  const playerStateRef = useRef<number>(YT_PLAYER_STATE.UNSTARTED);
  const pendingResumeSeekRef = useRef<number | null>(null);
  const lastSampleRef = useRef<{ playhead: number; wallMs: number }>({
    playhead: currentTimeSec,
    wallMs: Date.now(),
  });
  const latestPosRef = useRef<number>(currentTimeSec);
  const furthestRef = useRef<number>(savedCheckpoint?.furthestReachedSec ?? currentTimeSec);
  const pendingFlushRef = useRef<{
    segmentId: string;
    startSec: number;
    endSec: number;
    elapsedSec: number;
  } | null>(null);

  const flushCheckpoint = useCallback(
    async (explicitState?: number) => {
      if (!activeSegment) return;
      const player = ytRef.current;
      let pos = latestPosRef.current;
      let rate = 1;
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
          // Player may already be tearing down
        }
      }
      latestPosRef.current = pos;
      furthestRef.current = Math.max(furthestRef.current, pos);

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
        });
      } catch {
        // Non-fatal during rapid blur/unmount
      }
    },
    [activeSegment, course.id, session.id]
  );

  const enqueueIntervalSample = useCallback(
    (segId: string, segStart: number, segEnd: number, nextPlayhead: number, nowWall: number, rate: number, state: number) => {
      const deltaWallMs = nowWall - lastSampleRef.current.wallMs;
      const outcome = evaluateWatchTick({
        previousPlayheadSec: lastSampleRef.current.playhead,
        currentPlayheadSec: nextPlayhead,
        deltaWallMs,
        playbackRate: rate,
        playerState: state,
        segmentStartSec: segStart,
        segmentEndSec: segEnd,
      });

      if (outcome.classification === 'forward_seek_skipped') {
        setSkipNotice('Forward seek jump detected — skipped minutes are not counted toward completion.');
      } else if (outcome.intervalToRecord) {
        setSkipNotice(null);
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

      lastSampleRef.current = { playhead: nextPlayhead, wallMs: nowWall };
    },
    []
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
      setVerifiedSec(summary.verifiedCoverageSec);
      setElapsedSec(summary.actualElapsedSec);
      setEligibleForCompletion(summary.eligibleForCompletion);
    } catch {
      // Ignored if transient during close
    }
  }, [session.id]);

  // Mount / re-mount YT.Player for current segment's videoId cleanly
  useEffect(() => {
    if (!activeSegment || !hostRef.current) return;
    let cancelled = false;
    setPlayerReady(false);
    setPlayerError(null);
    setSegmentBoundaryPaused(false);

    const startPoint =
      savedCheckpoint && savedCheckpoint.segmentId === activeSegment.id
        ? Math.max(
            activeSegment.startSec,
            Math.min(activeSegment.endSec - 1, Math.floor(savedCheckpoint.positionSec))
          )
        : activeSegment.startSec;

    latestPosRef.current = startPoint;
    setCurrentTimeSec(startPoint);
    lastSampleRef.current = { playhead: startPoint, wallMs: Date.now() };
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
            },
            onStateChange: (ev) => {
              if (cancelled) return;
              ytRef.current = ev.target;
              const prevState = playerStateRef.current;
              playerStateRef.current = ev.data;
              setPlayerState(ev.data);
              const t = ev.target.getCurrentTime();
              const validT = Number.isFinite(t) ? t : latestPosRef.current;
              latestPosRef.current = validT;
              setCurrentTimeSec(validT);

              if (ev.data === YT_PLAYER_STATE.PLAYING) {
                setSegmentBoundaryPaused(false);
                lastSampleRef.current = {
                  playhead: validT,
                  wallMs: Date.now(),
                };
              } else if (
                ev.data === YT_PLAYER_STATE.PAUSED ||
                ev.data === YT_PLAYER_STATE.ENDED
              ) {
                if (prevState === YT_PLAYER_STATE.PLAYING) {
                  let rate = 1;
                  try {
                    rate = ev.target.getPlaybackRate?.() || 1;
                  } catch {
                    rate = 1;
                  }
                  enqueueIntervalSample(
                    activeSegment.id,
                    activeSegment.startSec,
                    activeSegment.endSec,
                    validT,
                    Date.now(),
                    rate,
                    YT_PLAYER_STATE.PLAYING
                  );
                }
                void flushWatchedQueue().then(() => flushCheckpoint(ev.data));
              }
            },
            onError: (ev) => {
              if (cancelled) return;
              const code = ev.data;
              const message =
                code === 101 || code === 150
                  ? 'The video owner restricted embedded playback outside YouTube (Error 101/150).'
                  : code === 100
                  ? 'Video unavailable or removed on YouTube (Error 100).'
                  : `YouTube player reported error code ${code}.`;
              setPlayerError({ code, message });
            },
          },
        });
        ytRef.current = instance;
      })
      .catch((err) => {
        if (!cancelled) {
          setPlayerError({
            message: err instanceof Error ? err.message : 'Unable to initialize YouTube player.',
          });
        }
      });

    return () => {
      cancelled = true;
      void flushWatchedQueue().then(() => flushCheckpoint());
      try {
        ytRef.current?.destroy();
      } catch {
        // ignore cleanup failure
      }
      ytRef.current = null;
    };
    // Intentionally keyed to activeSegment.id & videoId
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSegment?.id, activeSegment?.videoId]);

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

  // 400ms playback telemetry, boundary guard, and periodic SQLCipher checkpoint loop (mirrors proven S02 spike)
  useEffect(() => {
    if (!activeSegment || playerState !== YT_PLAYER_STATE.PLAYING) return;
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
        if (typeof player.getPlayerState === 'function') {
          const s = player.getPlayerState();
          if (typeof s === 'number') st = s;
        }
      } catch {}
      try {
        if (typeof player.getCurrentTime === 'function') {
          const t = player.getCurrentTime();
          if (typeof t === 'number' && Number.isFinite(t)) nowPos = t;
        }
      } catch {}
      try {
        if (typeof player.getPlaybackRate === 'function') {
          rate = player.getPlaybackRate() || 1;
        }
      } catch {}

      if (st !== YT_PLAYER_STATE.PLAYING || !Number.isFinite(nowPos)) return;
      latestPosRef.current = nowPos;
      setCurrentTimeSec(nowPos);

      if (nowPos >= seg.endSec - 0.35) {
        sampleFn(
          seg.id,
          seg.startSec,
          seg.endSec,
          seg.endSec,
          Date.now(),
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

      sampleFn(seg.id, seg.startSec, seg.endSec, nowPos, Date.now(), rate, YT_PLAYER_STATE.PLAYING);
      if (ticks % 4 === 0) {
        void flushWatchFn();
      }
      if (ticks % 12 === 0) {
        void flushCpFn(YT_PLAYER_STATE.PLAYING);
      }
    }, 400);

    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerState, activeSegment?.id]);

  // Visibility & window close durability guards
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === 'hidden') {
        void flushWatchedQueue().then(() => flushCheckpoint());
      }
    };
    const onUnload = () => {
      void flushWatchedQueue().then(() => flushCheckpoint());
    };
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [flushCheckpoint, flushWatchedQueue]);

  const handleCompleteSession = async () => {
    setCompleting(true);
    setCompleteError(null);
    try {
      await flushWatchedQueue();
      await flushCheckpoint();
      const outcome = await completeLearningSession(course.id, session.id);
      setCompletionOutcome(outcome);
      onSessionCompleted(outcome);
      await onSessionUpdated(course);
    } catch (err) {
      setCompleteError(err instanceof Error ? err.message : String(err));
    } finally {
      setCompleting(false);
    }
  };

  if (completionOutcome) {
    return (
      <div
        style={{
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
          VERIFIED SESSION RECORDED · SQLCIPHER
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
            <div className="type-kicker">DISCIPLINE XP ELIGIBLE</div>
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Top Studio Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
          <MeButton variant="secondary" size="sm" icon="previous" onClick={onBackToCourse}>
            Course
          </MeButton>
          <div style={{ minWidth: 0 }}>
            <div className="type-kicker" style={{ color: 'var(--accent-learn)' }}>
              {course.title} · SESSION {String(session.sessionNumber).padStart(2, '0')} OF{' '}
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
          <span className="type-mono" style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
            {activeSegment
              ? `${formatSecondsClock(currentTimeSec)} / ${formatSecondsClock(activeSegment.endSec)}`
              : ''}
          </span>
          <MeButton
            variant={eligibleForCompletion ? 'complete' : 'secondary'}
            size="sm"
            disabled={!eligibleForCompletion || completing || session.state === 'completed'}
            onClick={() => void handleCompleteSession()}
          >
            {session.state === 'completed'
              ? 'Completed'
              : completing
              ? 'Completing...'
              : eligibleForCompletion
              ? 'Complete Session'
              : `Watch ${SESSION_COMPLETION_THRESHOLD_PERCENT}% to Complete`}
          </MeButton>
        </div>
      </div>

      {/* Playlist / Multi-segment Switcher */}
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

      {/* Official YouTube Player Stage */}
      <div
        className="me-yt-stage"
        style={{
          position: 'relative',
          width: '100%',
          aspectRatio: '16 / 9',
          minHeight: '270px',
          maxHeight: '540px',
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

        {/* Error 101/150 or network error overlay */}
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
                Open Segment on YouTube
              </a>
            )}
          </div>
        )}

        {/* Segment boundary stop banner */}
        {segmentBoundaryPaused && !playerError && (
          <div
            style={{
              position: 'absolute',
              inset: 'auto 16px 16px 16px',
              padding: '14px 16px',
              borderRadius: '14px',
              background: 'rgba(17, 17, 17, 0.92)',
              border: '1px solid rgba(120, 148, 255, 0.45)',
              backdropFilter: 'blur(8px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div>
              <div className="type-kicker" style={{ color: '#7894FF' }}>
                SEGMENT BOUNDARY REACHED
              </div>
              <div style={{ color: '#F2EFE6', fontSize: '0.88rem', marginTop: '2px' }}>
                Paused at {formatSecondsClock(activeSegment.endSec)} so daily pacing stays controlled.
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
                    Finish & Complete Session
                  </MeButton>
                )
              )}
            </div>
          </div>
        )}
      </div>

      {/* Controls & Live Coverage Telemetry Strip */}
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
              icon={playerState === YT_PLAYER_STATE.PLAYING ? 'pause' : 'play'}
              disabled={!playerReady || Boolean(playerError)}
              onClick={() => {
                if (!ytRef.current) return;
                if (playerState === YT_PLAYER_STATE.PLAYING) {
                  ytRef.current.pauseVideo();
                } else {
                  setSegmentBoundaryPaused(false);
                  const resumeSeek = pendingResumeSeekRef.current;
                  pendingResumeSeekRef.current = null;
                  ytRef.current.playVideo();
                  if (resumeSeek !== null && resumeSeek > 0) {
                    lastSampleRef.current = { playhead: resumeSeek, wallMs: Date.now() };
                    window.setTimeout(() => {
                      try {
                        ytRef.current?.seekTo(resumeSeek, true);
                      } catch {
                        // ignore if unmounted
                      }
                    }, 180);
                  }
                }
              }}
            >
              {playerState === YT_PLAYER_STATE.PLAYING
                ? 'Pause'
                : currentTimeSec > (activeSegment?.startSec ?? 0) + 1
                ? 'Resume Study'
                : 'Start Study'}
            </MeButton>
            <MeButton
              variant="ghost"
              size="sm"
              onClick={() => void flushWatchedQueue().then(() => flushCheckpoint())}
            >
              Save Checkpoint
            </MeButton>
          </div>

          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '0.82rem' }}>
            <span>
              Coverage: <strong className="type-mono">{coveragePercent}%</strong> (
              {formatSecondsClock(verifiedSec)} / {formatSecondsClock(session.totalDurationSec)})
            </span>
            <span>
              Wall Time: <strong className="type-mono">{formatSecondsClock(elapsedSec)}</strong>
            </span>
          </div>
        </div>

        {/* Verified coverage progress track */}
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
