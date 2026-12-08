import './learnStudio.css';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  GeneratedLearningPlan,
  LearningCourseAggregate,
  SchedulingMode,
  SourceVideoDescriptor,
  WeekdayIndex,
} from '@me/contracts';
import {
  analyzeDeadlineFeasibility,
  buildAuthoritativeLearningPlan,
  createInitialImportContext,
  DEFAULT_EXAM_DURATION_MINUTES,
  formatDisplayDate,
  formatHumanDuration,
  formatSecondsClock,
  getCourseDisplayTitle,
  normalizePlayerDurationSeconds,
  parseAndNormalizeYouTubeUrl,
  parseManualHmsDuration,
  PRACTICAL_DAILY_WARNING_MINUTES,
  sanitizeShortCourseTitle,
  suggestConflictFreeTimeSlots,
  suggestShortCourseTitle,
  transitionImportState,
  YT_PLAYER_STATE,
  type ExistingCommitmentSlot,
  type ImportVerificationContext,
} from '@me/learn';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { MeIcon } from '../icons/MeIcon';
import {
  createCourseWithPlan,
  createLearningId,
  fetchYouTubeMetadata,
  getLocalIanaTimezone,
  getLocalTodayDateString,
  toUserFriendlyError,
} from './learningApi';
import {
  describeYouTubeErrorCode,
  loadYouTubeIframeApi,
  type YtPlayerInstance,
} from './youtubeIframeApi';

export interface AddCourseModalProps {
  readonly open: boolean;
  readonly existingCourses: readonly LearningCourseAggregate[];
  readonly onClose: () => void;
  readonly onCreated: (course: LearningCourseAggregate) => void;
  readonly onOpenLearningSettings?: () => void;
}

const WEEKDAYS: ReadonlyArray<{ readonly day: WeekdayIndex; readonly short: string }> = [
  { day: 1, short: 'Mon' },
  { day: 2, short: 'Tue' },
  { day: 3, short: 'Wed' },
  { day: 4, short: 'Thu' },
  { day: 5, short: 'Fri' },
  { day: 6, short: 'Sat' },
  { day: 0, short: 'Sun' },
];

type WizardStage = 'import' | 'commit' | 'confirm';

function currentLocalHHMM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export const AddCourseModal: React.FC<AddCourseModalProps> = ({
  open,
  existingCourses,
  onClose,
  onCreated,
  onOpenLearningSettings,
}) => {
  const [stage, setStage] = useState<WizardStage>('import');
  const [sourceDetailsOpen, setSourceDetailsOpen] = useState(false);
  const [planningOptionsOpen, setPlanningOptionsOpen] = useState(false);

  // Stage 1: Source & Automatic Verification State Machine
  const [urlInput, setUrlInput] = useState('');
  const [importCtx, setImportCtx] = useState<ImportVerificationContext>(() =>
    createInitialImportContext('')
  );
  const [playlistImportScope, setPlaylistImportScope] = useState<'playlist' | 'single_video'>('playlist');
  const [startFromTimestamp, setStartFromTimestamp] = useState(false);
  const [courseTitle, setCourseTitle] = useState('');
  const [shortTitle, setShortTitle] = useState('');
  const [includedVideoIds, setIncludedVideoIds] = useState<Record<string, boolean>>({});
  const [manualFallbackOpen, setManualFallbackOpen] = useState(false);
  const [manualHmsInput, setManualHmsInput] = useState('');

  // Stage 2: Mutually Exclusive Authoritative Commit Modes
  const [schedulingMode, setSchedulingMode] = useState<SchedulingMode>('fixed_duration');
  const [dailyMinutes, setDailyMinutes] = useState<number>(30);
  const [customMinutesText, setCustomMinutesText] = useState('30');
  const [compareDeadlineEnabled, setCompareDeadlineEnabled] = useState(false);
  const [selectedWeekdays, setSelectedWeekdays] = useState<WeekdayIndex[]>([0, 1, 2, 3, 4, 5, 6]);
  const [startDateLocal, setStartDateLocal] = useState<string>(() => getLocalTodayDateString());
  const [targetDateLocal, setTargetDateLocal] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [preferredTimeLocal, setPreferredTimeLocal] = useState('19:30');
  const [allowPastStartToday, setAllowPastStartToday] = useState(false);
  const [preferChapters, setPreferChapters] = useState(false);

  // Stage 3 & Save
  const [advancedScheduleOpen, setAdvancedScheduleOpen] = useState(false);
  const [conflictAcknowledged, setConflictAcknowledged] = useState(false);
  const [showAllSessions, setShowAllSessions] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  const activeRequestIdRef = useRef(0);
  const playerHostRef = useRef<HTMLDivElement | null>(null);
  const verifyPlayerRef = useRef<YtPlayerInstance | null>(null);
  const timezoneId = useMemo(() => getLocalIanaTimezone(), []);
  const todayLocal = useMemo(() => getLocalTodayDateString(), []);

  const parsedUrl = useMemo(() => parseAndNormalizeYouTubeUrl(urlInput), [urlInput]);

  const cleanupVerifyPlayer = useCallback(() => {
    try {
      verifyPlayerRef.current?.destroy();
    } catch {
      // Ignore cleanup error
    }
    verifyPlayerRef.current = null;
    if (playerHostRef.current) {
      playerHostRef.current.innerHTML = '';
    }
  }, []);

  // Reset cleanly on open/close
  useEffect(() => {
    if (!open) {
      cleanupVerifyPlayer();
      setStage('import');
      setSourceDetailsOpen(false);
      setPlanningOptionsOpen(false);
      setUrlInput('');
      setImportCtx(createInitialImportContext(''));
      setPlaylistImportScope('playlist');
      setStartFromTimestamp(false);
      setCourseTitle('');
      setShortTitle('');
      setIncludedVideoIds({});
      setManualFallbackOpen(false);
      setManualHmsInput('');
      setSchedulingMode('fixed_duration');
      setDailyMinutes(30);
      setCustomMinutesText('30');
      setCompareDeadlineEnabled(false);
      setSelectedWeekdays([0, 1, 2, 3, 4, 5, 6]);
      setStartDateLocal(getLocalTodayDateString());
      setPreferredTimeLocal('19:30');
      setAllowPastStartToday(false);
      setPreferChapters(false);
      setAdvancedScheduleOpen(false);
      setConflictAcknowledged(false);
      setShowAllSessions(false);
      setSubmitError(null);
    }
  }, [open, cleanupVerifyPlayer]);

  useEffect(() => cleanupVerifyPlayer, [cleanupVerifyPlayer]);

  // Trigger real YT.Player metadata verification for any video needing duration check
  const nextVideoNeedingPlayer = useMemo(() => {
    if (
      importCtx.state !== 'WAITING_FOR_PLAYER' &&
      importCtx.state !== 'WAITING_FOR_USER_GESTURE' &&
      importCtx.state !== 'VERIFYING_DURATION'
    ) {
      return null;
    }
    return (
      importCtx.verifiedVideos.find(
        (v) => v.availability === 'available' && v.durationSec <= 0
      ) ?? null
    );
  }, [importCtx.state, importCtx.verifiedVideos]);

  useEffect(() => {
    if (!open || !nextVideoNeedingPlayer || !playerHostRef.current) {
      return;
    }
    let cancelled = false;
    const reqId = activeRequestIdRef.current;
    const vid = nextVideoNeedingPlayer.videoId;

    cleanupVerifyPlayer();
    setImportCtx((prev) =>
      transitionImportState(prev, { type: 'PLAYER_VERIFYING', requestId: reqId })
    );

    const resolveFromPlayer = (player: YtPlayerInstance): boolean => {
      if (cancelled || activeRequestIdRef.current !== reqId) return false;
      try {
        const dur = normalizePlayerDurationSeconds(player.getDuration());
        const data = player.getVideoData?.();
        const isLive = Boolean(data?.isLive);
        if (isLive) {
          try {
            player.pauseVideo();
          } catch {}
          setImportCtx((prev) =>
            transitionImportState(prev, {
              type: 'PLAYER_DURATION_RESOLVED',
              requestId: reqId,
              videoId: vid,
              durationSec: 0,
              isLive: true,
            })
          );
          return true;
        }
        if (dur !== null) {
          try {
            player.pauseVideo();
            player.unMute();
          } catch {}
          setImportCtx((prev) =>
            transitionImportState(prev, {
              type: 'PLAYER_DURATION_RESOLVED',
              requestId: reqId,
              videoId: vid,
              durationSec: dur,
              isLive: false,
              isPlayable: true,
            })
          );
          return true;
        }
      } catch {
        // Ignore transient call error before player readiness finishes
      }
      return false;
    };

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !playerHostRef.current || activeRequestIdRef.current !== reqId) return;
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
            rel: 0,
            playsinline: 1,
            enablejsapi: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (ev) => {
              if (cancelled || activeRequestIdRef.current !== reqId) return;
              verifyPlayerRef.current = ev.target;
              if (resolveFromPlayer(ev.target)) return;
              // Some embeddable videos need one brief muted metadata read or gesture
              try {
                ev.target.mute();
                ev.target.playVideo();
              } catch {
                // Fall back to explicit user gesture prompt
              }
              window.setTimeout(() => {
                if (cancelled || activeRequestIdRef.current !== reqId) return;
                if (!resolveFromPlayer(ev.target)) {
                  try {
                    ev.target.pauseVideo();
                    ev.target.unMute();
                  } catch {}
                  setImportCtx((prev) =>
                    transitionImportState(prev, {
                      type: 'PLAYER_NEEDS_GESTURE',
                      requestId: reqId,
                    })
                  );
                }
              }, 1400);
            },
            onStateChange: (ev) => {
              if (cancelled || activeRequestIdRef.current !== reqId) return;
              if (
                ev.data === YT_PLAYER_STATE.PLAYING ||
                ev.data === YT_PLAYER_STATE.PAUSED ||
                ev.data === YT_PLAYER_STATE.CUED
              ) {
                resolveFromPlayer(ev.target);
              }
            },
            onError: (ev) => {
              if (cancelled || activeRequestIdRef.current !== reqId) return;
              setImportCtx((prev) =>
                transitionImportState(prev, {
                  type: 'MARK_UNAVAILABLE',
                  requestId: reqId,
                  reason: describeYouTubeErrorCode(ev.data),
                })
              );
            },
          },
        });
        verifyPlayerRef.current = inst;
      })
      .catch((err) => {
        if (cancelled || activeRequestIdRef.current !== reqId) return;
        setImportCtx((prev) =>
          transitionImportState(prev, {
            type: 'MARK_FAILED',
            requestId: reqId,
            reason: toUserFriendlyError(err),
          })
        );
      });

    return () => {
      cancelled = true;
      cleanupVerifyPlayer();
    };
  }, [open, nextVideoNeedingPlayer, cleanupVerifyPlayer]);

  // Execute fetch whenever user submits Check Link (or toggles playlist/single video scope)
  const runImportFetch = useCallback(
    async (scopeOverride?: 'playlist' | 'single_video') => {
      const effectiveScope = scopeOverride ?? playlistImportScope;
      requestSeqRef.current += 1;
      const reqId = requestSeqRef.current;
      activeRequestIdRef.current = reqId;
      cleanupVerifyPlayer();
      setManualFallbackOpen(false);
      setSubmitError(null);

      let ctx = transitionImportState(createInitialImportContext(urlInput), {
        type: 'URL_CHANGED',
        urlInput,
        nextRequestId: reqId,
      });
      ctx = transitionImportState(ctx, { type: 'BEGIN_VALIDATE', requestId: reqId });
      setImportCtx(ctx);

      const parsed = parseAndNormalizeYouTubeUrl(urlInput);
      if (!parsed.valid) {
        setImportCtx(
          transitionImportState(ctx, {
            type: 'MARK_FAILED',
            requestId: reqId,
            reason: parsed.rejectionReason ?? 'Enter a valid HTTPS YouTube URL.',
          })
        );
        return;
      }

      const fetchVideoId =
        parsed.detectedKind === 'video_with_playlist' && effectiveScope === 'single_video'
          ? parsed.videoId
          : parsed.videoId;
      const fetchPlaylistId =
        parsed.detectedKind === 'video_with_playlist' && effectiveScope === 'single_video'
          ? undefined
          : parsed.playlistId;

      const canonical =
        parsed.detectedKind === 'video_with_playlist' && effectiveScope === 'single_video' && parsed.videoId
          ? `https://www.youtube.com/watch?v=${parsed.videoId}`
          : (parsed.canonicalUrl ?? urlInput.trim());

      ctx = transitionImportState(ctx, {
        type: 'BEGIN_FETCH',
        requestId: reqId,
        canonicalUrl: canonical,
      });
      setImportCtx(ctx);

      try {
        const meta = await fetchYouTubeMetadata(fetchVideoId, fetchPlaylistId);
        if (activeRequestIdRef.current !== reqId) return;

        setCourseTitle(meta.title);
        setShortTitle(suggestShortCourseTitle(meta.title));
        const includeMap: Record<string, boolean> = {};
        for (const v of meta.videos) {
          includeMap[v.id] = v.availability === 'available';
        }
        setIncludedVideoIds(includeMap);

        setImportCtx((prev) =>
          transitionImportState(prev, {
            type: 'METADATA_RECEIVED',
            requestId: reqId,
            metadata: meta,
          })
        );
      } catch (err) {
        if (activeRequestIdRef.current !== reqId) return;
        setImportCtx((prev) =>
          transitionImportState(prev, {
            type: 'MARK_FAILED',
            requestId: reqId,
            reason: toUserFriendlyError(err),
          })
        );
      }
    },
    [urlInput, playlistImportScope, cleanupVerifyPlayer]
  );

  // Stop verify player once VERIFIED
  useEffect(() => {
    if (importCtx.state === 'VERIFIED' || importCtx.state === 'PROVISIONAL') {
      cleanupVerifyPlayer();
    }
  }, [importCtx.state, cleanupVerifyPlayer]);

  const activeVideos = useMemo<SourceVideoDescriptor[]>(() => {
    return importCtx.verifiedVideos
      .filter((v) => v.availability === 'available' && includedVideoIds[v.id] !== false)
      .map((v, idx) => ({ ...v, orderIndex: idx }));
  }, [importCtx.verifiedVideos, includedVideoIds]);

  const totalSelectedDurationSec = useMemo(
    () => activeVideos.reduce((acc, v) => acc + v.durationSec, 0),
    [activeVideos]
  );

  const effectiveStartOffsetSec = useMemo(() => {
    if (
      !startFromTimestamp ||
      !parsedUrl.startTimestampSec ||
      activeVideos.length !== 1 ||
      parsedUrl.startTimestampSec >= activeVideos[0].durationSec
    ) {
      return 0;
    }
    return parsedUrl.startTimestampSec;
  }, [startFromTimestamp, parsedUrl.startTimestampSec, activeVideos]);

  const remainingStudySec = Math.max(0, totalSelectedDurationSec - effectiveStartOffsetSec);

  const hasAnyChapters = useMemo(
    () => activeVideos.some((v) => Boolean(v.chapters && v.chapters.length > 0)),
    [activeVideos]
  );

  const existingCommitments = useMemo<ExistingCommitmentSlot[]>(() => {
    const out: ExistingCommitmentSlot[] = [];
    for (const c of existingCourses) {
      if (c.status !== 'active') continue;
      for (const s of c.sessions) {
        if (s.state === 'completed') continue;
        out.push({
          courseId: c.id,
          title: `${getCourseDisplayTitle(c)} · ${s.title}`,
          startUtc: s.scheduledStartUtc,
          endUtc: s.reservedEndUtc ?? s.scheduledEndUtc,
          kind: 'course_overlap',
        });
      }
    }
    return out;
  }, [existingCourses]);

  const todayTimeAlreadyPassed = useMemo(() => {
    if (startDateLocal !== todayLocal) return false;
    return preferredTimeLocal <= currentLocalHHMM();
  }, [startDateLocal, todayLocal, preferredTimeLocal]);

  const deadlineAnalysis = useMemo(() => {
    if (remainingStudySec <= 0) return null;
    if (schedulingMode !== 'target_deadline' && !compareDeadlineEnabled) return null;
    return analyzeDeadlineFeasibility({
      totalDurationSec: remainingStudySec,
      startDateLocal,
      targetDateLocal,
      selectedWeekdays,
      preferredTimeLocal,
      timezoneId,
    });
  }, [
    remainingStudySec,
    schedulingMode,
    compareDeadlineEnabled,
    startDateLocal,
    targetDateLocal,
    selectedWeekdays,
    preferredTimeLocal,
    timezoneId,
  ]);

  const authoritativePlanResult = useMemo<{
    plan: GeneratedLearningPlan | null;
    error: string | null;
  }>(() => {
    if (activeVideos.length === 0 || remainingStudySec <= 0 || selectedWeekdays.length === 0) {
      return { plan: null, error: null };
    }
    if (!courseTitle.trim()) {
      return { plan: null, error: 'Enter a course title.' };
    }
    if (schedulingMode === 'target_deadline' && deadlineAnalysis && !deadlineAnalysis.feasible) {
      return {
        plan: null,
        error: deadlineAnalysis.infeasibilityReason ?? 'Chosen deadline is not feasible.',
      };
    }
    try {
      const plan = buildAuthoritativeLearningPlan({
        courseId: 'preview_course',
        planId: 'preview_plan',
        sources: activeVideos.map((v, idx) => ({
          sourceVideoId: v.id,
          videoId: v.videoId,
          videoTitle: v.title,
          orderIndex: v.orderIndex,
          durationSec: v.durationSec,
          startOffsetSec: idx === 0 ? effectiveStartOffsetSec : 0,
          chapters: v.chapters,
        })),
        config: {
          schedulingMode,
          startDateLocal,
          selectedWeekdays,
          preferredTimeLocal,
          timezoneId,
          targetCompletionDateLocal:
            schedulingMode === 'target_deadline' || compareDeadlineEnabled
              ? targetDateLocal
              : undefined,
          allowPastStartToday: allowPastStartToday || startDateLocal === todayLocal,
        },
        dailyMinutes: dailyMinutes,
        segmentationMode: preferChapters && hasAnyChapters ? 'chapter_assisted' : 'fixed_duration',
        existingCommitments,
        nowLocalDate: todayLocal,
      });
      return { plan, error: null };
    } catch (err) {
      return { plan: null, error: toUserFriendlyError(err) };
    }
  }, [
    activeVideos,
    remainingStudySec,
    selectedWeekdays,
    courseTitle,
    schedulingMode,
    deadlineAnalysis,
    startDateLocal,
    preferredTimeLocal,
    timezoneId,
    compareDeadlineEnabled,
    targetDateLocal,
    allowPastStartToday,
    todayLocal,
    dailyMinutes,
    preferChapters,
    hasAnyChapters,
    existingCommitments,
    effectiveStartOffsetSec,
  ]);

  const canProceedToCommit =
    (importCtx.state === 'VERIFIED' || importCtx.state === 'PROVISIONAL') &&
    activeVideos.length > 0 &&
    totalSelectedDurationSec > 0 &&
    courseTitle.trim().length > 0;

  const canProceedToConfirm = Boolean(authoritativePlanResult.plan && !authoritativePlanResult.error);

  const handleApplyManualFallback = () => {
    const secs = parseManualHmsDuration(manualHmsInput);
    if (secs === null) {
      setSubmitError('Enter a valid duration as HH:MM:SS or MM:SS (greater than 00:00).');
      return;
    }
    setSubmitError(null);
    const reqId = activeRequestIdRef.current;
    const baseVideos =
      importCtx.verifiedVideos.length > 0
        ? importCtx.verifiedVideos
        : parsedUrl.videoId
          ? [
              {
                id: `sv_${parsedUrl.videoId}_0`,
                orderIndex: 0,
                videoId: parsedUrl.videoId,
                title: courseTitle.trim() || 'Manual Draft Course',
                durationSec: secs,
                availability: 'available' as const,
                durationSource: 'manual' as const,
              },
            ]
          : [];
    if (baseVideos.length === 0) return;

    const updated = baseVideos.map((v, idx) =>
      idx === 0 ? { ...v, durationSec: secs, durationSource: 'manual' as const } : v
    );
    const includeMap: Record<string, boolean> = {};
    for (const v of updated) includeMap[v.id] = v.availability === 'available';
    setIncludedVideoIds(includeMap);

    setImportCtx((prev) =>
      transitionImportState(prev, {
        type: 'APPLY_PROVISIONAL_MANUAL',
        requestId: reqId,
        videos: updated,
      })
    );
  };

  const handleCreateCourse = async () => {
    if (!authoritativePlanResult.plan || !canProceedToCommit) return;
    setSaving(true);
    setSubmitError(null);
    try {
      const courseId = createLearningId('course');
      const planId = createLearningId('plan');
      const scopedVideos = activeVideos.map((v, idx) => ({
        ...v,
        id: `${courseId}_sv_${idx}`,
        orderIndex: idx,
      }));
      const finalPlan = buildAuthoritativeLearningPlan({
        courseId,
        planId,
        sources: scopedVideos.map((v, idx) => ({
          sourceVideoId: v.id,
          videoId: v.videoId,
          videoTitle: v.title,
          orderIndex: v.orderIndex,
          durationSec: v.durationSec,
          startOffsetSec: idx === 0 ? effectiveStartOffsetSec : 0,
          chapters: v.chapters,
        })),
        config: {
          schedulingMode,
          startDateLocal,
          selectedWeekdays,
          preferredTimeLocal,
          timezoneId,
          targetCompletionDateLocal:
            schedulingMode === 'target_deadline' || compareDeadlineEnabled
              ? targetDateLocal
              : undefined,
          allowPastStartToday: true,
        },
        dailyMinutes,
        segmentationMode: preferChapters && hasAnyChapters ? 'chapter_assisted' : 'fixed_duration',
        existingCommitments,
        nowLocalDate: todayLocal,
      });

      const isSingleOverride =
        parsedUrl.detectedKind === 'video_with_playlist' && playlistImportScope === 'single_video';
      const sourceKind =
        isSingleOverride || importCtx.metadata?.sourceKind !== 'youtube_playlist'
          ? 'youtube_video'
          : 'youtube_playlist';
      const normalizedSourceKey =
        isSingleOverride && parsedUrl.videoId
          ? `yt:video:${parsedUrl.videoId}`
          : importCtx.metadata?.normalizedSourceKey ?? parsedUrl.normalizedSourceKey ?? `yt:video:${scopedVideos[0].videoId}`;
      const sourceUrl =
        isSingleOverride && parsedUrl.videoId
          ? `https://www.youtube.com/watch?v=${parsedUrl.videoId}`
          : importCtx.canonicalUrl ?? parsedUrl.canonicalUrl ?? urlInput.trim();

      const verificationState = importCtx.state === 'PROVISIONAL' ? 'provisional' : 'verified';
      const provider =
        importCtx.state === 'PROVISIONAL'
          ? 'manual'
          : importCtx.metadata?.provider ?? 'youtube_player';

      const created = await createCourseWithPlan({
        id: courseId,
        title: courseTitle.trim(),
        shortTitle: sanitizeShortCourseTitle(shortTitle, courseTitle.trim()),
        sourceKind,
        sourceUrl,
        normalizedSourceKey,
        channelName: importCtx.metadata?.channelName ?? scopedVideos[0]?.channelName ?? 'YouTube Creator',
        thumbnailUrl: importCtx.metadata?.thumbnailUrl ?? scopedVideos[0]?.thumbnailUrl,
        metadataVerificationState: verificationState,
        metadataProvider: provider,
        metadataVerifiedAtUtc:
          verificationState === 'verified' ? new Date().toISOString() : undefined,
        videos: scopedVideos,
        plan: finalPlan,
        targetCompletionDateLocal:
          schedulingMode === 'target_deadline' || compareDeadlineEnabled
            ? targetDateLocal
            : undefined,
      });

      onCreated(created);
      onClose();
    } catch (err) {
      setSubmitError(toUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  const isVerifying =
    importCtx.state === 'VALIDATING_URL' ||
    importCtx.state === 'FETCHING_METADATA' ||
    importCtx.state === 'WAITING_FOR_PLAYER' ||
    importCtx.state === 'VERIFYING_DURATION';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add YouTube course"
      data-testid="add-course-modal"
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
        zIndex: 92,
      }}
    >
      <div className="me-import-shell"
        style={{
          width: 'min(980px, 100%)',
          maxHeight: 'calc(100vh - 64px)',
          background: 'var(--surface-elevated)',
          border: '1px solid var(--border-strong)',
          borderRadius: 'var(--radius-major)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div className="me-import-layout">
          <aside className="me-import-aside" aria-hidden="true">
            <span className="me-import-step">ME. / LEARNING STUDIO</span>
            <strong>{stage === 'import' ? <>YOUR<br/>NEXT<br/>CHAPTER.</> : stage === 'commit' ? <>MAKE<br/>IT<br/>DAILY.</> : <>LOCK<br/>IT<br/>IN.</>}</strong>
            <small>{stage === 'import' ? 'One lecture. A little progress every day.' : stage === 'commit' ? 'Choose a pace you can keep.' : 'Your next learning commitment.'}</small>
          </aside>
          <div style={{display:'flex',flexDirection:'column',minHeight:0,minWidth:0}}>
        {/* Fixed Header & Step Rhythm */}
        <div
          style={{
            padding: '20px 24px 16px',
            borderBottom: '1px solid var(--border-hairline)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {(['import', 'commit', 'confirm'] as const).map((step, i) => {
                const active = stage === step;
                const done =
                  (stage === 'commit' && step === 'import') ||
                  (stage === 'confirm' && step !== 'confirm');
                return (
                  <React.Fragment key={step}>
                    <span
                      className="type-timer"
                      style={{
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        letterSpacing: '0.06em',
                        color: active
                          ? 'var(--accent-learn)'
                          : done
                            ? 'var(--accent-complete)'
                            : 'var(--ink-muted)',
                      }}
                    >
                      {i + 1}. {step === 'import' ? 'LINK' : step === 'commit' ? 'SCHEDULE' : 'REVIEW'}
                    </span>
                    {i < 2 && <span style={{ color: 'var(--border-strong)' }}>·</span>}
                  </React.Fragment>
                );
              })}
            </div>
            <h2
              style={{
                margin: 0,
                fontFamily: 'var(--font-display)',
                fontWeight: 800,
                fontSize: 'clamp(1.4rem,2.8vw,2rem)',
                letterSpacing: '-0.045em',
              }}
            >
              {stage === 'import'
                ? 'Add a lecture.'
                : stage === 'commit'
                  ? 'Make time to learn.'
                  : 'Review your plan.'}
            </h2>
          </div>

          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            style={{
              width: 34,
              height: 34,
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
            <MeIcon name="close" size={16} />
          </button>
        </div>

        {/* Scrollable Content Region */}
        <div className="me-import-form"
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '20px 24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
          }}
        >
          {stage === 'import' && (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <label className="type-caption" style={{ fontWeight: 700, color: 'var(--ink-secondary)' }}>
                  YouTube link
                </label>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <input
                    type="url"
                    data-testid="add-course-url-input"
                    value={urlInput}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !isVerifying && urlInput.trim()) {
                        e.preventDefault();
                        void runImportFetch();
                      }
                    }}
                    onChange={(e) => {
                      const next = e.target.value;
                      setUrlInput(next);
                      requestSeqRef.current += 1;
                      activeRequestIdRef.current = requestSeqRef.current;
                      cleanupVerifyPlayer();
                      setImportCtx(
                        transitionImportState(createInitialImportContext(next), {
                          type: 'URL_CHANGED',
                          urlInput: next,
                          nextRequestId: requestSeqRef.current,
                        })
                      );
                    }}
                    placeholder="Paste a video or playlist link"
                    style={{
                      flex: '1 1 260px',
                      padding: '11px 14px',
                      borderRadius: '12px',
                      border: '1px solid var(--border-strong)',
                      background: 'var(--surface-sunken)',
                      color: 'var(--ink-primary)',
                      fontSize: '0.9rem',
                    }}
                  />
                  <MeButton
                    variant="learn"
                    size="md"
                    data-testid="add-course-fetch-btn"
                    disabled={isVerifying || !urlInput.trim()}
                    onClick={() => void runImportFetch()}
                  >
                    {isVerifying ? 'Finding lecture…' : 'Load Lecture'}
                  </MeButton>
                </div>
              </div>

              {/* Explicit Video vs Playlist Choice for watch?v=...&list=... URLs */}
              {parsedUrl.valid && parsedUrl.detectedKind === 'video_with_playlist' && (
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: '12px',
                    background: 'var(--surface-sunken)',
                    border: '1px solid var(--border-hairline)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <span className="type-caption" style={{ fontWeight: 700 }}>
                    This link points to a video inside a playlist. Choose what to import:
                  </span>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {(
                      [
                        { id: 'playlist', label: 'Import full playlist' },
                        { id: 'single_video', label: 'Import this single video only' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setPlaylistImportScope(opt.id);
                          void runImportFetch(opt.id);
                        }}
                        className="type-caption"
                        style={{
                          padding: '7px 12px',
                          borderRadius: '10px',
                          border:
                            playlistImportScope === opt.id
                              ? '1px solid var(--accent-learn)'
                              : '1px solid var(--border-hairline)',
                          background:
                            playlistImportScope === opt.id
                              ? 'var(--notif-tint-cobalt)'
                              : 'var(--surface-elevated)',
                          color: 'var(--ink-primary)',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Embedded Player Verification Frame (only visible while verifying duration or gesture) */}
              {(importCtx.state === 'WAITING_FOR_PLAYER' ||
                importCtx.state === 'WAITING_FOR_USER_GESTURE' ||
                importCtx.state === 'VERIFYING_DURATION') && (
                <div
                  style={{
                    padding: '14px',
                    borderRadius: '14px',
                    background: 'var(--surface-sunken)',
                    border: '1px solid var(--border-strong)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <span className="type-caption" style={{ fontWeight: 700, color: 'var(--accent-learn)' }}>
                      {importCtx.state === 'WAITING_FOR_USER_GESTURE'
                        ? 'Click Play once below to read the exact video duration.'
                        : `Reading exact YouTube duration (${nextVideoNeedingPlayer?.title ?? 'video'})...`}
                    </span>
                    <span className="type-timer" style={{ fontSize: '0.7rem', color: 'var(--ink-muted)' }}>
                      AUTO CHECK
                    </span>
                  </div>
                  <div
                    ref={playerHostRef}
                    style={{
                      width: 'min(420px, 100%)',
                      aspectRatio: '16 / 9',
                      borderRadius: '10px',
                      overflow: 'hidden',
                      background: '#0B0B0D',
                    }}
                  />
                </div>
              )}

              {/* API Key Guidance for Playlists when unconfigured */}
              {importCtx.metadata?.sourceKind === 'youtube_playlist' &&
                !importCtx.metadata.apiKeyConfigured &&
                playlistImportScope === 'playlist' && (
                  <div
                    style={{
                      padding: '12px 14px',
                      borderRadius: '12px',
                      background: 'var(--notif-tint-champagne)',
                      border: '1px solid var(--border-hairline)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span className="type-caption" style={{ color: 'var(--ink-primary)', fontSize: '0.8rem' }}>
                      Multi-video playlists use a YouTube API key in Settings. Single videos work automatically without a key.
                    </span>
                    {onOpenLearningSettings && (
                      <MeButton
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          onClose();
                          onOpenLearningSettings();
                        }}
                      >
                        Open Learning Settings
                      </MeButton>
                    )}
                  </div>
                )}

              {/* Verified / Provisional Summary Card */}
              {(importCtx.state === 'VERIFIED' || importCtx.state === 'PROVISIONAL') && (
                <div
                  data-testid="add-course-verified-card"
                  style={{
                    padding: '16px',
                    borderRadius: '14px',
                    background: 'var(--surface-sunken)',
                    border: '1px solid var(--border-strong)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                  }}
                >
                  <div style={{ display: 'flex', gap: '14px', alignItems: 'center', flexWrap: 'wrap' }}>
                    {importCtx.metadata?.thumbnailUrl && (
                      <img
                        src={importCtx.metadata.thumbnailUrl}
                        alt={courseTitle}
                        style={{
                          width: 96,
                          height: 54,
                          borderRadius: '10px',
                          objectFit: 'cover',
                          flexShrink: 0,
                        }}
                      />
                    )}
                    <div style={{ flex: 1, minWidth: 180, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span
                          className="type-timer"
                          data-testid="verified-duration-badge"
                          style={{
                            padding: '3px 8px',
                            borderRadius: '7px',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            background:
                              importCtx.state === 'VERIFIED'
                                ? 'var(--notif-tint-mineral)'
                                : 'var(--notif-tint-champagne)',
                            color:
                              importCtx.state === 'VERIFIED'
                                ? 'var(--accent-complete)'
                                : 'var(--accent-prestige)',
                          }}
                        >
                          {importCtx.state === 'VERIFIED' ? 'VERIFIED' : 'PROVISIONAL DRAFT'} ·{' '}
                          {formatHumanDuration(totalSelectedDurationSec)}
                        </span>
                      </div>
                      <span className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                        {importCtx.metadata?.channelName ?? 'YouTube'} · {activeVideos.length}{' '}
                        {activeVideos.length === 1 ? 'video' : 'videos'}
                      </span>
                    </div>
                  </div>

                  <div style={{minWidth:0,display:'grid',gap:8}}>
                    <label className="type-caption" style={{fontWeight:700}}>Course name</label>
                    <input type="text" data-testid="add-course-short-title-input" value={shortTitle} onChange={e=>setShortTitle(e.target.value)} placeholder={suggestShortCourseTitle(courseTitle)} style={{width:'100%',boxSizing:'border-box',padding:'11px 12px',borderRadius:10,border:'1px solid var(--border-strong)',background:'var(--surface-elevated)',color:'var(--ink-primary)',fontSize:'1rem',fontWeight:700}}/>
                    <button type="button" onClick={()=>setSourceDetailsOpen(v=>!v)} className="type-caption" style={{textAlign:'left',border:0,background:'transparent',color:'var(--ink-secondary)',padding:0,cursor:'pointer'}}>{sourceDetailsOpen?'Hide source details':'Source details ▾'}</button>
                    {sourceDetailsOpen && <div><div>
                      <label className="type-caption" style={{ display: 'block', marginBottom: 4, fontWeight: 700 }}>
                        Full Source Title
                      </label>
                      <input
                        type="text"
                        data-testid="add-course-title-input"
                        value={courseTitle}
                        onChange={(e) => setCourseTitle(e.target.value)}
                        style={{
                          width: '100%',
                          padding: '9px 12px',
                          borderRadius: '10px',
                          border: '1px solid var(--border-strong)',
                          background: 'var(--surface-elevated)',
                          color: 'var(--ink-primary)',
                          fontSize: '0.88rem',
                          boxSizing: 'border-box',
                        }}
                      />
                    </div></div>}
                  </div>

                  {/* Start-from-timestamp prompt if URL contained ?t=... */}
                  {parsedUrl.startTimestampSec &&
                    parsedUrl.startTimestampSec > 0 &&
                    activeVideos.length === 1 &&
                    parsedUrl.startTimestampSec < activeVideos[0].durationSec && (
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                        <span className="type-caption" style={{ fontWeight: 600 }}>
                          Start from:
                        </span>
                        <button
                          type="button"
                          onClick={() => setStartFromTimestamp(false)}
                          className="type-caption"
                          style={{
                            padding: '5px 10px',
                            borderRadius: '8px',
                            border: '1px solid var(--border-hairline)',
                            background: !startFromTimestamp ? 'var(--notif-tint-cobalt)' : 'transparent',
                            color: 'var(--ink-primary)',
                            cursor: 'pointer',
                          }}
                        >
                          Beginning (00:00:00)
                        </button>
                        <button
                          type="button"
                          onClick={() => setStartFromTimestamp(true)}
                          className="type-caption"
                          style={{
                            padding: '5px 10px',
                            borderRadius: '8px',
                            border: '1px solid var(--border-hairline)',
                            background: startFromTimestamp ? 'var(--notif-tint-cobalt)' : 'transparent',
                            color: 'var(--ink-primary)',
                            cursor: 'pointer',
                          }}
                        >
                          Timestamp ({formatSecondsClock(parsedUrl.startTimestampSec)})
                        </button>
                      </div>
                    )}

                  {/* Playlist Video Selection Check-list */}
                  {importCtx.verifiedVideos.length > 1 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: 160, overflowY: 'auto' }}>
                      {importCtx.verifiedVideos.map((v) => (
                        <label
                          key={v.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '8px',
                            padding: '6px 10px',
                            borderRadius: '8px',
                            background: 'var(--surface-elevated)',
                            opacity: v.availability === 'available' ? 1 : 0.55,
                          }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                            <input
                              type="checkbox"
                              disabled={v.availability !== 'available'}
                              checked={v.availability === 'available' && includedVideoIds[v.id] !== false}
                              onChange={(e) =>
                                setIncludedVideoIds((prev) => ({ ...prev, [v.id]: e.target.checked }))
                              }
                            />
                            <span className="type-caption" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {v.orderIndex + 1}. {v.title}
                            </span>
                          </span>
                          <span className="type-timer" style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
                            {v.availability === 'available' ? formatHumanDuration(v.durationSec) : v.availability.toUpperCase()}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Error or Unavailable Card */}
              {(importCtx.state === 'FAILED' || importCtx.state === 'UNAVAILABLE') && (
                <div
                  role="alert"
                  style={{
                    padding: '12px 14px',
                    borderRadius: '12px',
                    background: 'rgba(255, 89, 52, 0.14)',
                    color: 'var(--me-vermilion)',
                    fontSize: '0.84rem',
                  }}
                >
                  {importCtx.errorMessage}
                </div>
              )}

              {/* Hidden Advanced Manual Fallback (Creates Provisional Unverified Draft Only) */}
              {parsedUrl.valid &&
                (importCtx.state === 'WAITING_FOR_USER_GESTURE' ||
                  importCtx.state === 'FAILED' ||
                  importCtx.state === 'UNAVAILABLE') && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => setManualFallbackOpen((v) => !v)}
                      className="type-caption"
                      style={{
                        alignSelf: 'flex-start',
                        background: 'transparent',
                        border: 'none',
                        padding: 0,
                        color: 'var(--ink-secondary)',
                        textDecoration: 'underline',
                        cursor: 'pointer',
                      }}
                    >
                      Advanced fallback: Enter duration manually (unverified draft)
                    </button>

                    {manualFallbackOpen && (
                      <div
                        style={{
                          padding: '12px',
                          borderRadius: '12px',
                          background: 'var(--surface-sunken)',
                          display: 'flex',
                          gap: '8px',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                        }}
                      >
                        <input
                          type="text"
                          value={manualHmsInput}
                          onChange={(e) => setManualHmsInput(e.target.value)}
                          placeholder="HH:MM:SS (e.g. 27:31:52)"
                          style={{
                            flex: '1 1 180px',
                            padding: '8px 10px',
                            borderRadius: '9px',
                            border: '1px solid var(--border-strong)',
                            background: 'var(--surface-elevated)',
                            color: 'var(--ink-primary)',
                            fontFamily: 'var(--font-mono)',
                          }}
                        />
                        <MeButton variant="secondary" size="sm" onClick={handleApplyManualFallback}>
                          Create Draft Estimate
                        </MeButton>
                      </div>
                    )}
                  </div>
                )}
            </>
          )}

          {stage === 'commit' && (
            <>
              <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,flexWrap:'wrap'}}><div><strong>{shortTitle || suggestShortCourseTitle(courseTitle)}</strong><div className="type-caption" style={{color:'var(--ink-secondary)'}}>{formatHumanDuration(totalSelectedDurationSec)} of learning</div></div><button type="button" className="type-caption" onClick={()=>setPlanningOptionsOpen(v=>!v)} style={{border:0,background:'transparent',color:'var(--accent-learn)',cursor:'pointer'}}>{planningOptionsOpen?'Hide planning options':'Planning options ▾'}</button></div>
              {/* Alternate planning mode is secondary to the default study pace. */}
              {planningOptionsOpen && <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <span className="type-caption" style={{ fontWeight: 700, color: 'var(--ink-secondary)' }}>
                  How should your sessions be planned?
                </span>
                <div
                  role="radiogroup"
                  aria-label="Scheduling mode"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                    gap: '10px',
                  }}
                >
                  {(
                    [
                      {
                        mode: 'fixed_duration',
                        title: 'Daily Study Pace',
                        desc: 'Choose fixed minutes per session; calculates finish date automatically.',
                      },
                      {
                        mode: 'target_deadline',
                        title: 'Finish by Target Date',
                        desc: 'Pick a deadline; calculates the exact daily session duration required.',
                      },
                    ] as const
                  ).map((opt) => {
                    const active = schedulingMode === opt.mode;
                    return (
                      <button
                        key={opt.mode}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-testid={`mode-${opt.mode}`}
                        onClick={() => setSchedulingMode(opt.mode)}
                        style={{
                          textAlign: 'left',
                          padding: '12px 14px',
                          borderRadius: '12px',
                          border: active
                            ? '1.5px solid var(--accent-learn)'
                            : '1px solid var(--border-hairline)',
                          background: active ? 'var(--notif-tint-cobalt)' : 'var(--surface-sunken)',
                          cursor: 'pointer',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '4px',
                        }}
                      >
                        <span className="type-caption" style={{ fontWeight: 800, color: 'var(--ink-primary)' }}>
                          {opt.title}
                        </span>
                        <span className="type-caption" style={{ fontSize: '0.76rem', color: 'var(--ink-secondary)' }}>
                          {opt.desc}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>}

              {/* Mode A: Fixed Daily Duration (Minimum 30m ordinary policy) */}
              {schedulingMode === 'fixed_duration' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div className="type-kicker" style={{color:'var(--ink-secondary)'}}>DAILY LECTURE</div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                    {[30, 45, 60, 90, 120].map((m) => (
                      <button
                        key={m}
                        type="button"
                        data-testid={`pace-preset-${m}`}
                        onClick={() => {
                          setDailyMinutes(m);
                          setCustomMinutesText(String(m));
                        }}
                        className="type-timer"
                        style={{
                          padding: '8px 13px',
                          borderRadius: '10px',
                          border:
                            dailyMinutes === m
                              ? '1.5px solid var(--accent-learn)'
                              : '1px solid var(--border-hairline)',
                          background: dailyMinutes === m ? 'var(--accent-learn)' : 'var(--surface-sunken)',
                          color: dailyMinutes === m ? '#FFFFFF' : 'var(--ink-primary)',
                          fontSize: '0.8rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        {m}m
                      </button>
                    ))}
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <input
                        type="number"
                        min={30}
                        max={720}
                        aria-label="Custom daily minutes"
                        data-testid="pace-custom-input"
                        value={customMinutesText}
                        onChange={(e) => {
                          setCustomMinutesText(e.target.value);
                          const n = Number.parseInt(e.target.value, 10);
                          if (Number.isFinite(n) && n >= 30 && n <= 720) {
                            setDailyMinutes(n);
                          }
                        }}
                        style={{
                          width: 72,
                          padding: '7px 10px',
                          borderRadius: '10px',
                          border: '1px solid var(--border-strong)',
                          background: 'var(--surface-sunken)',
                          color: 'var(--ink-primary)',
                          fontFamily: 'var(--font-mono)',
                        }}
                      />
                      <span className="type-caption">min</span>
                    </div>
                  </div>

                  {dailyMinutes > PRACTICAL_DAILY_WARNING_MINUTES && (
                    <div
                      style={{
                        padding: '10px 12px',
                        borderRadius: '10px',
                        background: 'var(--notif-tint-champagne)',
                        fontSize: '0.8rem',
                      }}
                    >
                      Heavy daily commitment ({dailyMinutes} min/day exceeds 4 hours). Consider spreading sessions across more days.
                    </div>
                  )}

                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={compareDeadlineEnabled}
                      onChange={(e) => setCompareDeadlineEnabled(e.target.checked)}
                    />
                    <span className="type-caption">Compare finish date against a target deadline (keeps {dailyMinutes}m/day fixed)</span>
                  </label>

                  {compareDeadlineEnabled && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <input
                        type="date"
                        min={startDateLocal}
                        value={targetDateLocal}
                        onChange={(e) => setTargetDateLocal(e.target.value)}
                        style={{
                          alignSelf: 'flex-start',
                          padding: '8px 10px',
                          borderRadius: '10px',
                          border: '1px solid var(--border-strong)',
                          background: 'var(--surface-sunken)',
                          color: 'var(--ink-primary)',
                        }}
                      />
                      {authoritativePlanResult.plan?.exceedsTargetDeadline && deadlineAnalysis && (
                        <div
                          style={{
                            padding: '10px 12px',
                            borderRadius: '10px',
                            background: 'var(--notif-tint-champagne)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '8px',
                            flexWrap: 'wrap',
                          }}
                        >
                          <span className="type-caption" style={{ fontSize: '0.8rem' }}>
                            At {dailyMinutes} min/day you finish {formatDisplayDate(authoritativePlanResult.plan.estimatedCompletionDateLocal)}, after {formatDisplayDate(targetDateLocal)} (would need {deadlineAnalysis.requiredDailyMinutes} min/day).
                          </span>
                          {deadlineAnalysis.feasible && (
                            <MeButton
                              variant="secondary"
                              size="sm"
                              onClick={() => setSchedulingMode('target_deadline')}
                            >
                              Switch to Target Deadline ({deadlineAnalysis.requiredDailyMinutes}m/day)
                            </MeButton>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                /* Mode B: Target Deadline */
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <label className="type-caption" style={{ fontWeight: 700 }}>
                      Target Completion Date
                    </label>
                    <input
                      type="date"
                      data-testid="target-deadline-input"
                      min={startDateLocal}
                      value={targetDateLocal}
                      onChange={(e) => setTargetDateLocal(e.target.value)}
                      style={{
                        padding: '8px 12px',
                        borderRadius: '10px',
                        border: '1px solid var(--border-strong)',
                        background: 'var(--surface-sunken)',
                        color: 'var(--ink-primary)',
                      }}
                    />
                  </div>
                  {deadlineAnalysis && (
                    <div
                      style={{
                        padding: '10px 12px',
                        borderRadius: '10px',
                        background: deadlineAnalysis.feasible
                          ? deadlineAnalysis.exceedsPracticalWarning
                            ? 'var(--notif-tint-champagne)'
                            : 'var(--notif-tint-mineral)'
                          : 'rgba(255, 89, 52, 0.14)',
                        color: deadlineAnalysis.feasible ? 'var(--ink-primary)' : 'var(--me-vermilion)',
                        fontSize: '0.82rem',
                      }}
                    >
                      {deadlineAnalysis.feasible
                        ? `${deadlineAnalysis.eligibleStudyDatesCount} study days between ${formatDisplayDate(startDateLocal)} and ${formatDisplayDate(targetDateLocal)} -> ${deadlineAnalysis.requiredDailyMinutes} min/day required.${
                            deadlineAnalysis.exceedsPracticalWarning ? ' Heavy pace (>4h/day).' : ''
                          }`
                        : deadlineAnalysis.infeasibilityReason}
                    </div>
                  )}
                </div>
              )}

              <div style={{display:'flex',alignItems:'center',gap:12,justifyContent:'space-between',flexWrap:'wrap'}}><div><strong>Study time</strong><div className="type-caption" style={{color:'var(--ink-secondary)'}}>15-minute exam follows each lecture.</div></div><input aria-label="Daily study time" type="time" value={preferredTimeLocal} onChange={e=>{setPreferredTimeLocal(e.target.value);setConflictAcknowledged(false);}} style={{padding:'10px 12px',borderRadius:10,border:'1px solid var(--border-strong)',background:'var(--surface-sunken)',color:'var(--ink-primary)',fontSize:'1rem'}}/></div>
              {/* Clean Collapsible Advanced Scheduling (Days, Start Date, Study Time, Chapters) */}
              <div
                style={{
                  borderRadius: '12px',
                  border: '1px solid var(--border-hairline)',
                  background: 'var(--surface-sunken)',
                  padding: '10px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                  <span className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                    Schedule: <strong>{selectedWeekdays.length === 7 ? 'Every day' : `${selectedWeekdays.length} days/wk`}</strong> ·{' '}
                    <strong>{preferredTimeLocal}</strong> · Starts {formatDisplayDate(startDateLocal)}
                  </span>
                  <button
                    type="button"
                    data-testid="add-course-advanced-schedule-toggle"
                    onClick={() => setAdvancedScheduleOpen((v) => !v)}
                    className="type-caption"
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: 'var(--accent-learn)',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {advancedScheduleOpen ? 'Hide options' : 'Days & start date ▾'}
                  </button>
                </div>

                {advancedScheduleOpen && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', paddingTop: '4px' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <label className="type-caption" style={{ fontWeight: 700 }}>
                        Study Days
                      </label>
                      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                        {WEEKDAYS.map((wd) => {
                          const active = selectedWeekdays.includes(wd.day);
                          return (
                            <button
                              key={wd.day}
                              type="button"
                              onClick={() => {
                                setSelectedWeekdays((prev) =>
                                  prev.includes(wd.day)
                                    ? prev.filter((d) => d !== wd.day)
                                    : [...prev, wd.day]
                                );
                              }}
                              className="type-caption"
                              style={{
                                padding: '6px 9px',
                                borderRadius: '8px',
                                border: 'none',
                                background: active ? 'var(--ink-primary)' : 'var(--surface-elevated)',
                                color: active ? 'var(--ink-inverse)' : 'var(--ink-secondary)',
                                fontWeight: 700,
                                fontSize: '0.74rem',
                                cursor: 'pointer',
                              }}
                            >
                              {wd.short}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '10px' }}>
                      <div style={{ flex: 1 }}>
                        <label className="type-caption" style={{ display: 'block', marginBottom: 4, fontWeight: 700 }}>
                          Start Date
                        </label>
                        <input
                          type="date"
                          min={todayLocal}
                          value={startDateLocal}
                          onChange={(e) => setStartDateLocal(e.target.value)}
                          style={{
                            width: '100%',
                            padding: '8px 10px',
                            borderRadius: '10px',
                            border: '1px solid var(--border-strong)',
                            background: 'var(--surface-elevated)',
                            color: 'var(--ink-primary)',
                            boxSizing: 'border-box',
                          }}
                        />
                      </div>
                      <div style={{ flex: 1 }}>
                        <label className="type-caption" style={{ display: 'block', marginBottom: 4, fontWeight: 700 }}>
                          Study Time
                        </label>
                        <input
                          type="time"
                          value={preferredTimeLocal}
                          onChange={(e) => {
                            setPreferredTimeLocal(e.target.value);
                            setConflictAcknowledged(false);
                          }}
                          style={{
                            width: '100%',
                            padding: '8px 10px',
                            borderRadius: '10px',
                            border: '1px solid var(--border-strong)',
                            background: 'var(--surface-elevated)',
                            color: 'var(--ink-primary)',
                            boxSizing: 'border-box',
                          }}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {todayTimeAlreadyPassed && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: '10px',
                    background: 'var(--surface-sunken)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '8px',
                    flexWrap: 'wrap',
                  }}
                >
                  <span className="type-caption" style={{ fontSize: '0.78rem' }}>
                    {preferredTimeLocal} has already passed today. Start anyway or shift first session to tomorrow?
                  </span>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <MeButton
                      variant={allowPastStartToday ? 'learn' : 'secondary'}
                      size="sm"
                      onClick={() => setAllowPastStartToday(true)}
                    >
                      Start Today
                    </MeButton>
                    <MeButton
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        const d = new Date();
                        d.setDate(d.getDate() + 1);
                        setStartDateLocal(
                          `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
                        );
                      }}
                    >
                      Start Tomorrow
                    </MeButton>
                  </div>
                </div>
              )}

              {hasAnyChapters && (
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={preferChapters}
                    onChange={(e) => setPreferChapters(e.target.checked)}
                  />
                  <span className="type-caption">Snap session breaks near chapter markers</span>
                </label>
              )}

              {authoritativePlanResult.plan && (
                <div
                  data-testid="commit-live-summary"
                  style={{
                    padding: '12px 14px',
                    borderRadius: '12px',
                    background: 'var(--surface-sunken)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                    flexWrap: 'wrap',
                  }}
                >
                  <span className="type-caption" style={{ fontWeight: 700 }}>
                    {authoritativePlanResult.plan.totalSessions} sessions ·{' '}
                    {authoritativePlanResult.plan.dailyMinutes} min learning + {DEFAULT_EXAM_DURATION_MINUTES} min exam = {authoritativePlanResult.plan.dailyMinutes + DEFAULT_EXAM_DURATION_MINUTES} min total
                  </span>
                  <span className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                    Estimated Finish: {formatDisplayDate(authoritativePlanResult.plan.estimatedCompletionDateLocal)}
                  </span>
                </div>
              )}
            </>
          )}

          {stage === 'confirm' && authoritativePlanResult.plan && (
            <>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                  gap: '10px',
                }}
              >
                {[
                  { label: 'Course Length', value: formatHumanDuration(authoritativePlanResult.plan.totalDurationSec) },
                  {
                    label: 'Total Sessions',
                    value: `${authoritativePlanResult.plan.totalSessions} ${
                      authoritativePlanResult.plan.totalSessions === 1 ? 'session' : 'sessions'
                    }`,
                  },
                  {
                    label: schedulingMode === 'target_deadline' ? 'Required Pace' : 'Daily Block',
                    value: `${authoritativePlanResult.plan.dailyMinutes}m + ${DEFAULT_EXAM_DURATION_MINUTES}m exam (${authoritativePlanResult.plan.dailyMinutes + DEFAULT_EXAM_DURATION_MINUTES}m)`,
                  },
                  {
                    label: 'Estimated Finish',
                    value: formatDisplayDate(authoritativePlanResult.plan.estimatedCompletionDateLocal),
                  },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    style={{
                      padding: '12px',
                      borderRadius: '12px',
                      background: 'var(--surface-sunken)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '3px',
                    }}
                  >
                    <span className="type-caption" style={{ color: 'var(--ink-muted)', fontSize: '0.72rem' }}>
                      {stat.label}
                    </span>
                    <span className="type-timer" style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                      {stat.value}
                    </span>
                  </div>
                ))}
              </div>

              {authoritativePlanResult.plan.conflicts.length > 0 && (() => {
                const freeSuggestions = suggestConflictFreeTimeSlots({
                  sampleDatesLocal: authoritativePlanResult.plan.sessions.map((s) => s.scheduledDateLocal),
                  timezoneId,
                  blockDurationSec:
                    (authoritativePlanResult.plan.dailyMinutes + DEFAULT_EXAM_DURATION_MINUTES) * 60,
                  existingCommitments,
                  preferredTimeLocal,
                });
                return (
                  <div
                    data-testid="add-course-conflict-banner"
                    style={{
                      padding: '12px 14px',
                      borderRadius: '12px',
                      background: 'var(--notif-tint-champagne)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <span className="type-caption" style={{ fontSize: '0.82rem', fontWeight: 700 }}>
                        {authoritativePlanResult.plan.conflicts.length}{' '}
                        {authoritativePlanResult.plan.conflicts.length === 1
                          ? 'schedule conflict'
                          : 'schedule conflicts'}{' '}
                        — overlaps {authoritativePlanResult.plan.conflicts[0].conflictingTitle} (
                        {formatDisplayDate(authoritativePlanResult.plan.conflicts[0].scheduledDateLocal)})
                      </span>
                      {freeSuggestions.length > 0 && (
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                          <span className="type-caption" style={{ fontSize: '0.74rem', color: 'var(--ink-secondary)' }}>
                            Move to free slot:
                          </span>
                          {freeSuggestions.map((slot) => (
                            <button
                              key={slot}
                              type="button"
                              onClick={() => {
                                setPreferredTimeLocal(slot);
                                setConflictAcknowledged(false);
                              }}
                              style={{
                                padding: '3px 9px',
                                borderRadius: '8px',
                                border: '1px solid var(--me-cobalt)',
                                background: 'var(--surface-elevated)',
                                color: 'var(--accent-learn)',
                                fontSize: '0.76rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              {slot}
                            </button>
                          ))}
                        </div>
                      )}
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', marginTop: '4px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          data-testid="add-course-ack-conflict"
                          checked={conflictAcknowledged}
                          onChange={(e) => setConflictAcknowledged(e.target.checked)}
                        />
                        <span className="type-caption" style={{ fontSize: '0.78rem' }}>
                          Keep overlapping slot anyway
                        </span>
                      </label>
                    </div>
                    <MeButton variant="secondary" size="sm" onClick={() => setStage('commit')}>
                      Adjust Schedule
                    </MeButton>
                  </div>
                );
              })()}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="type-caption" style={{ fontWeight: 700 }}>
                    Session Schedule Preview
                  </span>
                  {authoritativePlanResult.plan.sessions.length > 8 && (
                    <button
                      type="button"
                      onClick={() => setShowAllSessions((v) => !v)}
                      className="type-caption"
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--accent-learn)',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {showAllSessions
                        ? 'Show compact preview'
                        : `Show all ${authoritativePlanResult.plan.sessions.length} sessions`}
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {(showAllSessions
                    ? authoritativePlanResult.plan.sessions
                    : [
                        ...authoritativePlanResult.plan.sessions.slice(0, 3),
                        ...(authoritativePlanResult.plan.sessions.length > 8
                          ? [
                              authoritativePlanResult.plan.sessions[
                                authoritativePlanResult.plan.sessions.length - 1
                              ],
                            ]
                          : []),
                      ]
                  ).map((sess, idx, arr) => (
                    <React.Fragment key={sess.id}>
                      {!showAllSessions &&
                        authoritativePlanResult.plan!.sessions.length > 8 &&
                        idx === arr.length - 1 && (
                          <div className="type-caption" style={{ textAlign: 'center', color: 'var(--ink-muted)', padding: '2px 0' }}>
                            ··· {authoritativePlanResult.plan!.sessions.length - 4} more sessions ···
                          </div>
                        )}
                      <div
                        style={{
                          padding: '9px 12px',
                          borderRadius: '10px',
                          background: 'var(--surface-sunken)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '10px',
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div className="type-caption" style={{ fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {sess.title}
                          </div>
                          <div className="type-caption" style={{ fontSize: '0.74rem', color: 'var(--ink-secondary)' }}>
                            {formatDisplayDate(sess.scheduledDateLocal)} · {preferredTimeLocal}
                          </div>
                        </div>
                        <span className="type-timer" style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)', flexShrink: 0 }}>
                          {formatHumanDuration(sess.totalDurationSec)}
                        </span>
                      </div>
                    </React.Fragment>
                  ))}
                </div>
              </div>
            </>
          )}

          {submitError && (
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
              {submitError}
            </div>
          )}
        </div>

        </div></div>
        {/* Sticky Bottom Bar (Never Off-Screen or Overlapped) */}
        <div
          style={{
            padding: '14px 24px',
            borderTop: '1px solid var(--border-hairline)',
            background: 'var(--surface-elevated)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <MeButton
            variant="ghost"
            size="md"
            onClick={() => {
              if (stage === 'import') onClose();
              else if (stage === 'commit') setStage('import');
              else setStage('commit');
            }}
          >
            {stage === 'import' ? 'Cancel' : 'Back'}
          </MeButton>

          {stage === 'import' && (
            <MeButton
              variant="learn"
              size="md"
              data-testid="add-course-next-commit"
              disabled={!canProceedToCommit}
              onClick={() => setStage('commit')}
            >
              Continue
            </MeButton>
          )}
          {stage === 'commit' && (<div style={{display:'flex',gap:8,flexWrap:'wrap',justifyContent:'flex-end'}}>
            <MeButton variant="ghost" size="sm" data-testid="add-course-next-confirm" disabled={!canProceedToConfirm || saving} onClick={()=>setStage('confirm')}>Preview plan</MeButton>
            <MeButton variant="learn" size="md" data-testid="add-course-quick-create" disabled={!canProceedToConfirm || saving} onClick={()=>{if(authoritativePlanResult.plan?.conflicts.length){setStage('confirm');return;}void handleCreateCourse();}}>{saving?'Adding…':authoritativePlanResult.plan?.conflicts.length?'Review conflict':'Add Course'}</MeButton>
          </div>)}
          {stage === 'confirm' && (
            <MeButton
              variant="learn"
              size="md"
              data-testid="add-course-submit-btn"
              disabled={
                saving ||
                !authoritativePlanResult.plan ||
                (authoritativePlanResult.plan.conflicts.length > 0 && !conflictAcknowledged)
              }
              onClick={() => void handleCreateCourse()}
            >
              {saving ? 'Adding…' : 'Add Course'}
            </MeButton>
          )}
        </div>
      </div>
    </div>
  );
};
