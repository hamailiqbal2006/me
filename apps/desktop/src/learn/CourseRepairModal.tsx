import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  LearningCourseAggregate,
  MetadataProviderKind,
  SourceVideoDescriptor,
  WeekdayIndex,
} from '@me/contracts';
import {
  buildAuthoritativeLearningPlan,
  formatDisplayDate,
  formatHumanDuration,
  normalizePlayerDurationSeconds,
  parseAndNormalizeYouTubeUrl,
  YT_PLAYER_STATE,
} from '@me/learn';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { MeIcon } from '../icons/MeIcon';
import {
  createLearningId,
  fetchYouTubeMetadata,
  getLocalIanaTimezone,
  getLocalTodayDateString,
  repairCourseWithVerifiedMetadata,
  toUserFriendlyError,
} from './learningApi';
import {
  describeYouTubeErrorCode,
  loadYouTubeIframeApi,
  type YtPlayerInstance,
} from './youtubeIframeApi';

export interface CourseRepairModalProps {
  readonly open: boolean;
  readonly course: LearningCourseAggregate | null;
  readonly onClose: () => void;
  readonly onRepaired: (course: LearningCourseAggregate) => void;
}

export const CourseRepairModal: React.FC<CourseRepairModalProps> = ({
  open,
  course,
  onClose,
  onRepaired,
}) => {
  const [status, setStatus] = useState<'idle' | 'fetching' | 'verifying_player' | 'needs_gesture' | 'ready' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [verifiedVideos, setVerifiedVideos] = useState<SourceVideoDescriptor[]>([]);
  const [verifiedProvider, setVerifiedProvider] = useState<MetadataProviderKind>('youtube_player');
  const [resolvedTitle, setResolvedTitle] = useState('');
  const [resolvedChannel, setResolvedChannel] = useState('');
  const [resolvedThumb, setResolvedThumb] = useState<string | undefined>(undefined);
  const [dailyMinutes, setDailyMinutes] = useState(30);
  const [saving, setSaving] = useState(false);

  const playerHostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YtPlayerInstance | null>(null);
  const todayLocal = useMemo(() => getLocalTodayDateString(), []);

  const cleanupPlayer = useCallback(() => {
    try {
      playerRef.current?.destroy();
    } catch {}
    playerRef.current = null;
    if (playerHostRef.current) {
      playerHostRef.current.innerHTML = '';
    }
  }, []);

  useEffect(() => {
    if (!open || !course) {
      cleanupPlayer();
      setStatus('idle');
      setErrorMsg(null);
      setVerifiedVideos([]);
      return;
    }

    setResolvedTitle(course.title);
    setResolvedChannel(course.channelName);
    setResolvedThumb(course.thumbnailUrl);
    setDailyMinutes(Math.max(15, course.dailyTargetMinutes || 30));
    setStatus('fetching');
    setErrorMsg(null);

    let cancelled = false;
    const parsed = parseAndNormalizeYouTubeUrl(course.sourceUrl);
    const seedVideoId = parsed.videoId ?? course.videos[0]?.videoId;
    const playlistId = course.sourceKind === 'youtube_playlist' ? parsed.playlistId : undefined;

    void fetchYouTubeMetadata(seedVideoId, playlistId)
      .then((meta) => {
        if (cancelled) return;
        setResolvedTitle((curr) => (curr && curr !== 'Untitled' ? curr : meta.title));
        setResolvedChannel(meta.channelName);
        setResolvedThumb(meta.thumbnailUrl ?? course.thumbnailUrl);
        setVerifiedProvider(meta.provider);
        const list = [...meta.videos];
        setVerifiedVideos(list);
        const missing = list.some((v) => v.availability === 'available' && v.durationSec <= 0);
        setStatus(missing ? 'verifying_player' : 'ready');
      })
      .catch((err) => {
        if (cancelled) return;
        // Fall back directly to course.videos using YouTube player check
        if (course.videos.length > 0) {
          setVerifiedVideos(
            course.videos.map((v) => ({
              ...v,
              durationSec: 0,
              durationSource: 'youtube_player',
            }))
          );
          setVerifiedProvider('youtube_player');
          setStatus('verifying_player');
        } else {
          setStatus('error');
          setErrorMsg(toUserFriendlyError(err));
        }
      });

    return () => {
      cancelled = true;
      cleanupPlayer();
    };
  }, [open, course, cleanupPlayer]);

  const nextVideoNeedingPlayer = useMemo(() => {
    if (status !== 'verifying_player' && status !== 'needs_gesture') return null;
    return (
      verifiedVideos.find((v) => v.availability === 'available' && v.durationSec <= 0) ?? null
    );
  }, [status, verifiedVideos]);

  useEffect(() => {
    if (!open || !nextVideoNeedingPlayer || !playerHostRef.current) return;
    let cancelled = false;
    const vid = nextVideoNeedingPlayer.videoId;
    cleanupPlayer();

    const applyDur = (player: YtPlayerInstance): boolean => {
      if (cancelled) return false;
      const dur = normalizePlayerDurationSeconds(player.getDuration());
      if (dur === null) return false;
      try {
        player.pauseVideo();
        player.unMute();
      } catch {}
      setVerifiedProvider('youtube_player');
      setVerifiedVideos((prev) => {
        const updated = prev.map((v) =>
          v.videoId === vid ? { ...v, durationSec: dur, durationSource: 'youtube_player' as const } : v
        );
        const more = updated.some((v) => v.availability === 'available' && v.durationSec <= 0);
        if (!more) {
          setStatus('ready');
        } else {
          setStatus('verifying_player');
        }
        return updated;
      });
      return true;
    };

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !playerHostRef.current) return;
        const inner = document.createElement('div');
        playerHostRef.current.innerHTML = '';
        playerHostRef.current.appendChild(inner);
        const inst = new YT.Player(inner, {
          videoId: vid,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 0,
            controls: 1,
            modestbranding: 1,
            playsinline: 1,
            enablejsapi: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (ev) => {
              if (cancelled) return;
              playerRef.current = ev.target;
              if (applyDur(ev.target)) return;
              try {
                ev.target.mute();
                ev.target.playVideo();
              } catch {}
              window.setTimeout(() => {
                if (cancelled) return;
                if (!applyDur(ev.target)) {
                  try {
                    ev.target.pauseVideo();
                    ev.target.unMute();
                  } catch {}
                  setStatus('needs_gesture');
                }
              }, 1400);
            },
            onStateChange: (ev) => {
              if (cancelled) return;
              if (
                ev.data === YT_PLAYER_STATE.PLAYING ||
                ev.data === YT_PLAYER_STATE.PAUSED ||
                ev.data === YT_PLAYER_STATE.CUED
              ) {
                applyDur(ev.target);
              }
            },
            onError: (ev) => {
              if (cancelled) return;
              setStatus('error');
              setErrorMsg(describeYouTubeErrorCode(ev.data));
            },
          },
        });
        playerRef.current = inst;
      })
      .catch((err) => {
        if (!cancelled) {
          setStatus('error');
          setErrorMsg(toUserFriendlyError(err));
        }
      });

    return () => {
      cancelled = true;
      cleanupPlayer();
    };
  }, [open, nextVideoNeedingPlayer, cleanupPlayer]);

  useEffect(() => {
    if (status === 'ready') {
      cleanupPlayer();
    }
  }, [status, cleanupPlayer]);

  const availableVerified = useMemo(
    () =>
      verifiedVideos
        .filter((v) => v.availability === 'available' && v.durationSec > 0)
        .map((v, idx) => ({
          ...v,
          id: course ? `${course.id}_sv_r${idx}` : v.id,
          orderIndex: idx,
        })),
    [verifiedVideos, course]
  );

  const totalVerifiedSec = useMemo(
    () => availableVerified.reduce((acc, v) => acc + v.durationSec, 0),
    [availableVerified]
  );

  const previewPlan = useMemo(() => {
    if (!course || status !== 'ready' || availableVerified.length === 0 || totalVerifiedSec <= 0) {
      return null;
    }
    try {
      const weekdays: WeekdayIndex[] =
        course.selectedWeekdays.length > 0 ? [...course.selectedWeekdays] : [0, 1, 2, 3, 4, 5, 6];
      return buildAuthoritativeLearningPlan({
        courseId: course.id,
        planId: createLearningId('plan'),
        sources: availableVerified.map((v) => ({
          sourceVideoId: v.id,
          videoId: v.videoId,
          videoTitle: v.title,
          orderIndex: v.orderIndex,
          durationSec: v.durationSec,
          chapters: v.chapters,
        })),
        config: {
          schedulingMode: 'fixed_duration',
          startDateLocal: todayLocal,
          selectedWeekdays: weekdays,
          preferredTimeLocal: course.preferredStartTimeLocal || '19:30',
          timezoneId: course.timezoneId || getLocalIanaTimezone(),
          allowPastStartToday: true,
        },
        dailyMinutes: Math.max(5, dailyMinutes),
        nowLocalDate: todayLocal,
      });
    } catch {
      return null;
    }
  }, [course, status, availableVerified, totalVerifiedSec, todayLocal, dailyMinutes]);

  const handleApplyRepair = async () => {
    if (!course || !previewPlan || availableVerified.length === 0) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const repaired = await repairCourseWithVerifiedMetadata({
        courseId: course.id,
        title: resolvedTitle.trim() || course.title,
        channelName: resolvedChannel || course.channelName,
        thumbnailUrl: resolvedThumb,
        metadataProvider: verifiedProvider,
        metadataVerifiedAtUtc: new Date().toISOString(),
        videos: availableVerified,
        plan: previewPlan,
      });
      onRepaired(repaired);
      onClose();
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  if (!open || !course) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Verify and repair course"
      data-testid="course-repair-modal"
      style={{
        position: 'fixed',
        inset: 0,
        top: 32,
        background: 'rgba(11, 11, 13, 0.72)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        zIndex: 94,
      }}
    >
      <div
        style={{
          width: 'min(640px, 100%)',
          maxHeight: 'calc(100vh - 64px)',
          background: 'var(--surface-elevated)',
          border: '1px solid var(--border-strong)',
          borderRadius: 'var(--radius-major)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            padding: '18px 22px',
            borderBottom: '1px solid var(--border-hairline)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <div>
            <span className="type-timer" style={{ fontSize: '0.7rem', color: 'var(--me-vermilion)', fontWeight: 700 }}>
              SOURCE VERIFICATION
            </span>
            <h2 style={{ margin: '2px 0 0', fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: '1.28rem' }}>
              Repair Course Schedule.
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close repair dialog"
            onClick={onClose}
            style={{
              width: 32,
              height: 32,
              borderRadius: '10px',
              border: '1px solid var(--border-hairline)',
              background: 'var(--surface-interactive)',
              color: 'var(--ink-secondary)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <MeIcon name="close" size={15} />
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <p className="type-caption" style={{ margin: 0, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
            {course.integrityReason ?? 'We are re-reading the real video duration from YouTube so every session aligns accurately. All study notes stay preserved.'}
          </p>

          {(status === 'fetching' || status === 'verifying_player' || status === 'needs_gesture') && (
            <div style={{ padding: '12px', borderRadius: '12px', background: 'var(--surface-sunken)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <span className="type-caption" style={{ fontWeight: 700, color: 'var(--accent-learn)' }}>
                {status === 'fetching'
                  ? 'Checking YouTube details...'
                  : status === 'needs_gesture'
                    ? 'Click Play briefly below to read exact duration.'
                    : `Verifying real duration in player (${nextVideoNeedingPlayer?.title ?? 'video'})...`}
              </span>
              {(status === 'verifying_player' || status === 'needs_gesture') && (
                <div
                  ref={playerHostRef}
                  style={{
                    width: 'min(400px, 100%)',
                    aspectRatio: '16 / 9',
                    borderRadius: '10px',
                    overflow: 'hidden',
                    background: '#0B0B0D',
                  }}
                />
              )}
            </div>
          )}

          {status === 'ready' && previewPlan && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div style={{ padding: '12px', borderRadius: '12px', background: 'var(--surface-sunken)' }}>
                  <div className="type-caption" style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
                    Previously Stored
                  </div>
                  <div className="type-timer" style={{ fontWeight: 700, color: 'var(--me-vermilion)', marginTop: 2 }}>
                    {formatHumanDuration(course.totalDurationSec)} · {course.sessions.length} session(s)
                  </div>
                </div>
                <div style={{ padding: '12px', borderRadius: '12px', background: 'var(--notif-tint-mineral)' }}>
                  <div className="type-caption" style={{ fontSize: '0.72rem', color: 'var(--accent-complete)' }}>
                    Verified Real Length
                  </div>
                  <div className="type-timer" data-testid="repair-verified-summary" style={{ fontWeight: 700, marginTop: 2 }}>
                    {formatHumanDuration(totalVerifiedSec)} · {previewPlan.totalSessions} sessions
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <label className="type-caption" style={{ fontWeight: 700 }}>
                  Daily Study Pace:
                </label>
                {[15, 30, 45, 60].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setDailyMinutes(m)}
                    className="type-timer"
                    style={{
                      padding: '6px 12px',
                      borderRadius: '9px',
                      border: 'none',
                      background: dailyMinutes === m ? 'var(--accent-learn)' : 'var(--surface-sunken)',
                      color: dailyMinutes === m ? '#FFFFFF' : 'var(--ink-primary)',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {m}m
                  </button>
                ))}
                <span className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                  Finishes {formatDisplayDate(previewPlan.estimatedCompletionDateLocal)}
                </span>
              </div>
            </>
          )}

          {errorMsg && (
            <div
              role="alert"
              style={{
                padding: '10px 12px',
                borderRadius: '10px',
                background: 'rgba(255, 89, 52, 0.14)',
                color: 'var(--me-vermilion)',
                fontSize: '0.82rem',
              }}
            >
              {errorMsg}
            </div>
          )}
        </div>

        <div
          style={{
            padding: '14px 22px',
            borderTop: '1px solid var(--border-hairline)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <MeButton variant="ghost" size="md" onClick={onClose}>
            Cancel
          </MeButton>
          <MeButton
            variant="learn"
            size="md"
            data-testid="repair-apply-btn"
            disabled={saving || status !== 'ready' || !previewPlan}
            onClick={() => void handleApplyRepair()}
          >
            {saving ? 'Repairing...' : 'Repair & Rebuild Schedule'}
          </MeButton>
        </div>
      </div>
    </div>
  );
};
