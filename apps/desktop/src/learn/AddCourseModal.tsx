import React, { useMemo, useState } from 'react';
import type {
  ChapterMarker,
  GeneratedLearningPlan,
  LearningCourseAggregate,
  LearningSourceKind,
  SourceVideoDescriptor,
  WeekdayIndex,
  YouTubeMetadataResult,
} from '@me/contracts';
import {
  addDaysToLocalDate,
  formatSecondsClock,
  generateLearningSchedule,
  parseAndNormalizeYouTubeUrl,
  segmentOrderedVideos,
} from '@me/learn';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { MeIcon } from '../icons/MeIcon';
import {
  createCourseWithPlan,
  createLearningId,
  fetchYouTubeMetadata,
  getLocalIanaTimezone,
  getLocalTodayDateString,
  type LearningStorageStatus,
  setYouTubeApiKey,
} from './learningApi';

const WEEKDAY_LABELS: ReadonlyArray<{ readonly day: WeekdayIndex; readonly short: string }> = [
  { day: 1, short: 'Mon' },
  { day: 2, short: 'Tue' },
  { day: 3, short: 'Wed' },
  { day: 4, short: 'Thu' },
  { day: 5, short: 'Fri' },
  { day: 6, short: 'Sat' },
  { day: 0, short: 'Sun' },
];

const DAILY_PRESETS = [2, 15, 25, 30, 45, 60] as const;

export interface AddCourseModalProps {
  readonly open: boolean;
  readonly existingCourses: readonly LearningCourseAggregate[];
  readonly storageStatus: LearningStorageStatus | null;
  readonly onClose: () => void;
  readonly onCreated: (
    course: LearningCourseAggregate,
    action: 'open_course' | 'start_session_1'
  ) => void;
  readonly onStorageStatusChange?: (status: LearningStorageStatus) => void;
}

interface EditableSourceVideo {
  id: string;
  videoId: string;
  title: string;
  channelName?: string;
  durationMinutesText: string;
  durationSecondsText: string;
  thumbnailUrl?: string;
  included: boolean;
  availability: SourceVideoDescriptor['availability'];
}

function parseChapterLines(raw: string, totalDurationSec: number): ChapterMarker[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const parsed: Array<{ startSec: number; title: string }> = [];
  for (const line of lines) {
    const match = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\s+(.+)$/.exec(line);
    if (!match) continue;
    const h = match[1] ? Number.parseInt(match[1], 10) : 0;
    const m = Number.parseInt(match[2], 10);
    const s = Number.parseInt(match[3], 10);
    const startSec = h * 3600 + m * 60 + s;
    const title = match[4].trim();
    if (title && startSec < totalDurationSec) {
      parsed.push({ startSec, title });
    }
  }
  parsed.sort((a, b) => a.startSec - b.startSec);
  const out: ChapterMarker[] = [];
  for (let i = 0; i < parsed.length; i += 1) {
    const startSec = parsed[i].startSec;
    const endSec = i + 1 < parsed.length ? parsed[i + 1].startSec : totalDurationSec;
    if (endSec > startSec) {
      out.push({ title: parsed[i].title, startSec, endSec });
    }
  }
  return out;
}

export const AddCourseModal: React.FC<AddCourseModalProps> = ({
  open,
  existingCourses,
  storageStatus,
  onClose,
  onCreated,
  onStorageStatusChange,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [urlInput, setUrlInput] = useState('');
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [fetchedMeta, setFetchedMeta] = useState<YouTubeMetadataResult | null>(null);

  // Step 2 editable course metadata & videos
  const [courseTitle, setCourseTitle] = useState('');
  const [channelName, setChannelName] = useState('');
  const [editableVideos, setEditableVideos] = useState<EditableSourceVideo[]>([]);
  const [manualVideoUrl, setManualVideoUrl] = useState('');
  const [manualVideoTitle, setManualVideoTitle] = useState('');
  const [manualVideoMins, setManualVideoMins] = useState('15');
  const [chapterLines, setChapterLines] = useState('');
  const [showChapterBox, setShowChapterBox] = useState(false);

  // Optional inline API key input if user wants auto playlist expansion
  const [inlineApiKey, setInlineApiKey] = useState('');
  const [savingApiKey, setSavingApiKey] = useState(false);

  // Step 3 commitment
  const [dailyMinutes, setDailyMinutes] = useState(30);
  const [selectedWeekdays, setSelectedWeekdays] = useState<WeekdayIndex[]>([1, 2, 3, 4, 5]);
  const [preferredTimeLocal, setPreferredTimeLocal] = useState('19:30');
  const [startDateLocal, setStartDateLocal] = useState(getLocalTodayDateString());
  const [timezoneId] = useState(getLocalIanaTimezone());
  const [preferChapters, setPreferChapters] = useState(false);
  const [targetDateLocal, setTargetDateLocal] = useState('');

  // Step 4/5 saving
  const [courseId] = useState(() => createLearningId('course'));
  const [savingCourse, setSavingCourse] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedCourse, setSavedCourse] = useState<LearningCourseAggregate | null>(null);

  const parsedUrl = useMemo(() => parseAndNormalizeYouTubeUrl(urlInput), [urlInput]);
  const duplicateCourse = useMemo(() => {
    if (!parsedUrl.valid || !parsedUrl.normalizedSourceKey) return null;
    return (
      existingCourses.find(
        (c) => c.normalizedSourceKey === parsedUrl.normalizedSourceKey
      ) ?? null
    );
  }, [existingCourses, parsedUrl]);

  const resolvedVideos = useMemo<SourceVideoDescriptor[]>(() => {
    const out: SourceVideoDescriptor[] = [];
    let order = 0;
    for (const v of editableVideos) {
      if (!v.included) continue;
      const mins = Math.max(0, Number.parseInt(v.durationMinutesText || '0', 10) || 0);
      const secs = Math.max(0, Math.min(59, Number.parseInt(v.durationSecondsText || '0', 10) || 0));
      const totalSec = mins * 60 + secs;
      if (totalSec <= 0) continue;
      const chapters =
        editableVideos.length === 1 && chapterLines.trim()
          ? parseChapterLines(chapterLines, totalSec)
          : undefined;
      out.push({
        id: v.id,
        orderIndex: order,
        videoId: v.videoId,
        title: v.title.trim() || 'YouTube Video',
        channelName: v.channelName,
        durationSec: totalSec,
        thumbnailUrl: v.thumbnailUrl,
        availability: v.availability === 'unavailable' || v.availability === 'private' ? 'available' : v.availability,
        chapters,
      });
      order += 1;
    }
    return out;
  }, [editableVideos, chapterLines]);

  const totalSelectedDurationSec = useMemo(
    () => resolvedVideos.reduce((acc, v) => acc + v.durationSec, 0),
    [resolvedVideos]
  );

  const existingCommitments = useMemo(() => {
    const slots: Array<{ courseId: string; title: string; startUtc: string; endUtc: string }> = [];
    for (const c of existingCourses) {
      if (c.status !== 'active') continue;
      for (const s of c.sessions) {
        if (s.state === 'completed' || s.state === 'paused') continue;
        slots.push({
          courseId: c.id,
          title: `${c.title} · ${s.title}`,
          startUtc: s.scheduledStartUtc,
          endUtc: s.scheduledEndUtc,
        });
      }
    }
    return slots;
  }, [existingCourses]);

  const planPreview = useMemo<{ plan?: GeneratedLearningPlan; error?: string }>(() => {
    if (resolvedVideos.length === 0 || selectedWeekdays.length === 0) {
      return { error: 'Ensure at least one included video with valid duration and one selected weekday.' };
    }
    try {
      const planned = segmentOrderedVideos(
        resolvedVideos.map((v) => ({
          sourceVideoId: v.id,
          videoId: v.videoId,
          videoTitle: v.title,
          orderIndex: v.orderIndex,
          durationSec: v.durationSec,
          chapters: v.chapters,
        })),
        {
          dailyTargetMinutes: Math.max(1, dailyMinutes),
          preferChapterBoundaries: preferChapters,
        }
      );
      const plan = generateLearningSchedule(
        courseId,
        createLearningId('plan'),
        planned,
        {
          startDateLocal,
          selectedWeekdays,
          preferredTimeLocal,
          timezoneId,
          targetCompletionDateLocal: targetDateLocal || undefined,
        },
        {
          dailyMinutes: Math.max(1, dailyMinutes),
          segmentationMode: preferChapters ? 'chapter_assisted' : 'fixed_duration',
          existingCommitments,
          nowLocalDate: getLocalTodayDateString(),
        }
      );
      return { plan };
    } catch (err) {
      return { error: err instanceof Error ? err.message : 'Unable to compute schedule.' };
    }
  }, [
    courseId,
    dailyMinutes,
    existingCommitments,
    preferChapters,
    preferredTimeLocal,
    resolvedVideos,
    selectedWeekdays,
    startDateLocal,
    targetDateLocal,
    timezoneId,
  ]);

  if (!open) return null;

  const handleFetchMetadata = async () => {
    if (!parsedUrl.valid) return;
    setLoadingMeta(true);
    setMetaError(null);
    try {
      const meta = await fetchYouTubeMetadata(parsedUrl.videoId, parsedUrl.playlistId);
      setFetchedMeta(meta);
      setCourseTitle(meta.title);
      setChannelName(meta.channelName);
      setEditableVideos(
        meta.videos.map((v) => {
          const defaultDur = v.durationSec > 0 ? v.durationSec : 0;
          return {
            id: v.id,
            videoId: v.videoId,
            title: v.title,
            channelName: v.channelName,
            durationMinutesText: defaultDur > 0 ? String(Math.floor(defaultDur / 60)) : '',
            durationSecondsText: defaultDur > 0 ? String(defaultDur % 60) : '0',
            thumbnailUrl: v.thumbnailUrl,
            included: v.availability === 'available',
            availability: v.availability,
          };
        })
      );
      setStep(2);
    } catch (err) {
      setMetaError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingMeta(false);
    }
  };

  const handleSaveInlineKey = async () => {
    if (!inlineApiKey.trim()) return;
    setSavingApiKey(true);
    try {
      const nextStatus = await setYouTubeApiKey(inlineApiKey.trim());
      setInlineApiKey('');
      onStorageStatusChange?.(nextStatus);
      if (parsedUrl.valid) {
        await handleFetchMetadata();
      }
    } catch (err) {
      setMetaError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingApiKey(false);
    }
  };

  const handleAddManualVideo = () => {
    const check = parseAndNormalizeYouTubeUrl(manualVideoUrl);
    if (!check.valid || !check.videoId) {
      setMetaError('Enter a valid HTTPS YouTube video link to add it.');
      return;
    }
    const mins = Math.max(1, Number.parseInt(manualVideoMins || '15', 10) || 15);
    setEditableVideos((prev) => [
      ...prev,
      {
        id: createLearningId('sv'),
        videoId: check.videoId!,
        title: manualVideoTitle.trim() || `Video ${prev.length + 1} (${check.videoId})`,
        channelName: channelName || 'YouTube',
        durationMinutesText: String(mins),
        durationSecondsText: '0',
        thumbnailUrl: `https://i.ytimg.com/vi/${check.videoId}/hqdefault.jpg`,
        included: true,
        availability: 'available',
      },
    ]);
    setManualVideoUrl('');
    setManualVideoTitle('');
    setMetaError(null);
  };

  const handleApplyTargetPace = () => {
    if (!targetDateLocal || totalSelectedDurationSec <= 0 || selectedWeekdays.length === 0) return;
    // Estimate active study days between startDateLocal and targetDateLocal
    let cursor = startDateLocal;
    let studyDays = 0;
    const weekdaySet = new Set(selectedWeekdays);
    for (let i = 0; i < 365; i += 1) {
      const [y, m, d] = cursor.split('-').map(Number);
      const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay() as WeekdayIndex;
      if (weekdaySet.has(day)) {
        studyDays += 1;
      }
      if (cursor >= targetDateLocal) break;
      cursor = addDaysToLocalDate(cursor, 1);
    }
    if (studyDays > 0) {
      const neededMin = Math.max(2, Math.ceil(totalSelectedDurationSec / 60 / studyDays));
      setDailyMinutes(Math.min(180, neededMin));
    }
  };

  const toggleWeekday = (day: WeekdayIndex) => {
    setSelectedWeekdays((prev) => {
      if (prev.includes(day)) {
        return prev.length > 1 ? prev.filter((d) => d !== day) : prev;
      }
      return [...prev, day].sort((a, b) => a - b);
    });
  };

  const handleCreateCourse = async () => {
    if (!planPreview.plan || !parsedUrl.valid) return;
    setSavingCourse(true);
    setSaveError(null);
    try {
      const sourceKind: LearningSourceKind =
        resolvedVideos.length > 1 || parsedUrl.playlistId ? 'youtube_playlist' : 'youtube_video';
      const created = await createCourseWithPlan({
        id: courseId,
        title: courseTitle.trim() || 'Untitled Course',
        sourceKind,
        sourceUrl: parsedUrl.canonicalUrl ?? urlInput.trim(),
        normalizedSourceKey: parsedUrl.normalizedSourceKey ?? `yt:custom:${courseId}`,
        channelName: channelName.trim() || 'YouTube',
        thumbnailUrl: fetchedMeta?.thumbnailUrl ?? resolvedVideos[0]?.thumbnailUrl,
        videos: resolvedVideos,
        plan: planPreview.plan,
        targetCompletionDateLocal: targetDateLocal || undefined,
      });
      setSavedCourse(created);
      setStep(5);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingCourse(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add YouTube Learning Course"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 'var(--z-modal)',
        background: 'var(--drawer-scrim)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !savingCourse) onClose();
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '720px',
          maxHeight: 'calc(100vh - 36px)',
          overflowY: 'auto',
          background: 'var(--surface-elevated)',
          border: '1px solid var(--border-strong)',
          borderRadius: 'var(--radius-major)',
          padding: '24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '18px',
        }}
      >
        {/* Modal Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div>
            <div className="type-kicker" style={{ color: 'var(--accent-learn)' }}>
              STEP {step} OF 5 · YOUTUBE COURSE BUILDER
            </div>
            <h2
              className="type-title"
              style={{ margin: '4px 0 0', fontSize: '1.35rem', color: 'var(--ink-primary)' }}
            >
              {step === 1 && 'Import YouTube Course'}
              {step === 2 && 'Verify Course Scope & Durations'}
              {step === 3 && 'Set Learning Commitment'}
              {step === 4 && 'Review Segmented Plan'}
              {step === 5 && 'Course Scheduled & Saved'}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close wizard"
            onClick={onClose}
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '10px',
              border: '1px solid var(--border-hairline)',
              background: 'var(--surface-interactive)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <MeIcon name="close" size={16} />
          </button>
        </div>

        {/* Step Indicator Bar */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '6px' }}>
          {[1, 2, 3, 4, 5].map((idx) => (
            <div
              key={idx}
              style={{
                height: '4px',
                borderRadius: '999px',
                background: idx <= step ? 'var(--me-cobalt)' : 'var(--border-hairline)',
                transition: 'background-color 180ms ease',
              }}
            />
          ))}
        </div>

        {/* STEP 1: URL VALIDATION */}
        {step === 1 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <span className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                YouTube Video or Playlist HTTPS URL
              </span>
              <input
                type="url"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  setMetaError(null);
                }}
                placeholder="https://www.youtube.com/watch?v=... or https://www.youtube.com/playlist?list=..."
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-button)',
                  border: '1px solid var(--border-strong)',
                  background: 'var(--surface-sunken)',
                  color: 'var(--ink-primary)',
                  fontSize: '0.92rem',
                }}
              />
            </label>

            {urlInput.trim().length > 0 && !parsedUrl.valid && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: '10px',
                  background: 'var(--notif-tint-vermilion)',
                  border: '1px solid rgba(255, 89, 52, 0.3)',
                  color: 'var(--ink-primary)',
                  fontSize: '0.84rem',
                }}
              >
                {parsedUrl.rejectionReason}
              </div>
            )}

            {parsedUrl.valid && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: '10px',
                  background: 'var(--surface-interactive)',
                  border: '1px solid var(--border-hairline)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <span className="type-kicker" style={{ color: 'var(--accent-complete)' }}>
                  DETECTED · {parsedUrl.detectedKind?.replace(/_/g, ' ').toUpperCase()}
                </span>
                <span className="type-mono" style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)', wordBreak: 'break-all' }}>
                  {parsedUrl.canonicalUrl}
                </span>
              </div>
            )}

            {duplicateCourse && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: '10px',
                  background: 'var(--notif-tint-champagne)',
                  border: '1px solid rgba(217, 189, 134, 0.45)',
                  fontSize: '0.84rem',
                }}
              >
                Already in library as <strong>{duplicateCourse.title}</strong> ({duplicateCourse.status}). Delete or open that existing course instead of creating duplicates.
              </div>
            )}

            {metaError && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: '10px',
                  background: 'var(--notif-tint-vermilion)',
                  fontSize: '0.84rem',
                }}
              >
                {metaError}
              </div>
            )}

            <div
              style={{
                padding: '12px',
                borderRadius: '12px',
                background: 'var(--surface-sunken)',
                border: '1px solid var(--border-hairline)',
                fontSize: '0.82rem',
                color: 'var(--ink-secondary)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div>
                <strong>Metadata Mode:</strong>{' '}
                {storageStatus?.apiKeyConfigured
                  ? 'YouTube Data API v3 key active (Windows DPAPI sealed) — exact durations & full playlist items enabled.'
                  : 'Zero-key YouTube oEmbed active — fetches real titles cleanly; durations or full playlist lists can be entered manually or via an optional API key.'}
              </div>
              {!storageStatus?.apiKeyConfigured && (
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <input
                    type="password"
                    value={inlineApiKey}
                    onChange={(e) => setInlineApiKey(e.target.value)}
                    placeholder="Optional YouTube Data API v3 key (sealed in Windows DPAPI)"
                    style={{
                      flex: '1 1 220px',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-strong)',
                      background: 'var(--surface-elevated)',
                      fontSize: '0.82rem',
                    }}
                  />
                  <MeButton
                    variant="secondary"
                    size="sm"
                    disabled={!inlineApiKey.trim() || savingApiKey}
                    onClick={() => void handleSaveInlineKey()}
                  >
                    {savingApiKey ? 'Sealing...' : 'Save Key'}
                  </MeButton>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <MeButton variant="ghost" onClick={onClose}>
                Cancel
              </MeButton>
              <MeButton
                variant="learn"
                disabled={!parsedUrl.valid || Boolean(duplicateCourse) || loadingMeta}
                onClick={() => void handleFetchMetadata()}
              >
                {loadingMeta ? 'Fetching YouTube Metadata...' : 'Fetch Source Details'}
              </MeButton>
            </div>
          </div>
        )}

        {/* STEP 2: VERIFY METADATA, MANUAL DURATIONS & PLAYLIST ITEMS */}
        {step === 2 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {fetchedMeta?.warningMessage && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: '10px',
                  background: 'var(--notif-tint-champagne)',
                  border: '1px solid rgba(217, 189, 134, 0.35)',
                  fontSize: '0.83rem',
                }}
              >
                {fetchedMeta.warningMessage}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 1fr)', gap: '10px' }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                  Course Title
                </span>
                <input
                  value={courseTitle}
                  onChange={(e) => setCourseTitle(e.target.value)}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: '1px solid var(--border-strong)',
                    background: 'var(--surface-sunken)',
                  }}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                  Creator / Channel
                </span>
                <input
                  value={channelName}
                  onChange={(e) => setChannelName(e.target.value)}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: '1px solid var(--border-strong)',
                    background: 'var(--surface-sunken)',
                  }}
                />
              </label>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                Source Videos ({editableVideos.length}) — Total {formatSecondsClock(totalSelectedDurationSec)}
              </div>
              {editableVideos.map((v, idx) => (
                <div
                  key={v.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '12px',
                    border: '1px solid var(--border-hairline)',
                    background: 'var(--surface-sunken)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    flexWrap: 'wrap',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={v.included}
                    onChange={(e) =>
                      setEditableVideos((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, included: e.target.checked } : item
                        )
                      )
                    }
                    aria-label={`Include ${v.title}`}
                  />
                  <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: '0.88rem',
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {idx + 1}. {v.title}
                    </div>
                    <div className="type-mono" style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
                      {v.videoId} · {v.availability}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <input
                      type="number"
                      min={0}
                      max={2000}
                      value={v.durationMinutesText}
                      placeholder="min"
                      aria-label={`Minutes for ${v.title}`}
                      onChange={(e) =>
                        setEditableVideos((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, durationMinutesText: e.target.value } : item
                          )
                        )
                      }
                      style={{
                        width: '68px',
                        padding: '6px 8px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-strong)',
                        background: 'var(--surface-elevated)',
                      }}
                    />
                    <span className="type-mono" style={{ fontSize: '0.78rem' }}>m</span>
                    <input
                      type="number"
                      min={0}
                      max={59}
                      value={v.durationSecondsText}
                      placeholder="sec"
                      aria-label={`Seconds for ${v.title}`}
                      onChange={(e) =>
                        setEditableVideos((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, durationSecondsText: e.target.value } : item
                          )
                        )
                      }
                      style={{
                        width: '60px',
                        padding: '6px 8px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-strong)',
                        background: 'var(--surface-elevated)',
                      }}
                    />
                    <span className="type-mono" style={{ fontSize: '0.78rem' }}>s</span>
                  </div>
                </div>
              ))}

              {/* Manual playlist / fallback video adder */}
              {parsedUrl.playlistId && !storageStatus?.apiKeyConfigured && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: '12px',
                    border: '1px dashed var(--border-strong)',
                    display: 'flex',
                    gap: '8px',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                  }}
                >
                  <input
                    value={manualVideoUrl}
                    onChange={(e) => setManualVideoUrl(e.target.value)}
                    placeholder="Paste playlist video URL"
                    style={{
                      flex: '2 1 180px',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-strong)',
                      background: 'var(--surface-sunken)',
                      fontSize: '0.82rem',
                    }}
                  />
                  <input
                    value={manualVideoTitle}
                    onChange={(e) => setManualVideoTitle(e.target.value)}
                    placeholder="Optional video title"
                    style={{
                      flex: '1 1 130px',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-strong)',
                      background: 'var(--surface-sunken)',
                      fontSize: '0.82rem',
                    }}
                  />
                  <input
                    type="number"
                    min={1}
                    max={600}
                    value={manualVideoMins}
                    onChange={(e) => setManualVideoMins(e.target.value)}
                    style={{
                      width: '64px',
                      padding: '8px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-strong)',
                      background: 'var(--surface-sunken)',
                      fontSize: '0.82rem',
                    }}
                  />
                  <MeButton variant="secondary" size="sm" onClick={handleAddManualVideo}>
                    Add Video
                  </MeButton>
                </div>
              )}

              {/* Optional user-provided chapter lines for single video */}
              {editableVideos.length === 1 && (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowChapterBox((v) => !v)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      padding: 0,
                      color: 'var(--accent-learn)',
                      cursor: 'pointer',
                      fontSize: '0.82rem',
                      fontWeight: 600,
                    }}
                  >
                    {showChapterBox ? 'Hide Optional Chapters' : '+ Paste YouTube Description Chapters (Optional)'}
                  </button>
                  {showChapterBox && (
                    <textarea
                      rows={4}
                      value={chapterLines}
                      onChange={(e) => setChapterLines(e.target.value)}
                      placeholder={'00:00 Introduction\n12:45 Architecture Overview\n29:10 Deep Implementation'}
                      style={{
                        marginTop: '8px',
                        width: '100%',
                        padding: '10px',
                        borderRadius: '10px',
                        border: '1px solid var(--border-strong)',
                        background: 'var(--surface-sunken)',
                        fontFamily: 'var(--font-mono)',
                        fontSize: '0.8rem',
                      }}
                    />
                  )}
                </div>
              )}
            </div>

            {metaError && (
              <div style={{ color: 'var(--me-vermilion)', fontSize: '0.83rem' }}>{metaError}</div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px' }}>
              <MeButton variant="ghost" onClick={() => setStep(1)}>
                Back
              </MeButton>
              <MeButton
                variant="learn"
                disabled={resolvedVideos.length === 0 || !courseTitle.trim()}
                onClick={() => setStep(3)}
              >
                Continue to Commitment
              </MeButton>
            </div>
          </div>
        )}

        {/* STEP 3: LEARNING COMMITMENT */}
        {step === 3 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <div className="type-caption" style={{ color: 'var(--ink-secondary)', marginBottom: '8px' }}>
                Daily Study Duration ({dailyMinutes} min / session)
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                {DAILY_PRESETS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setDailyMinutes(m)}
                    style={{
                      padding: '8px 14px',
                      borderRadius: '10px',
                      border:
                        dailyMinutes === m
                          ? '1px solid var(--me-cobalt)'
                          : '1px solid var(--border-strong)',
                      background:
                        dailyMinutes === m ? 'var(--me-cobalt)' : 'var(--surface-interactive)',
                      color: dailyMinutes === m ? '#FFFFFF' : 'var(--ink-primary)',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {m}m
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={240}
                  value={dailyMinutes}
                  aria-label="Custom daily minutes"
                  onChange={(e) => setDailyMinutes(Math.max(1, Number.parseInt(e.target.value || '15', 10) || 15))}
                  style={{
                    width: '82px',
                    padding: '8px 10px',
                    borderRadius: '10px',
                    border: '1px solid var(--border-strong)',
                    background: 'var(--surface-sunken)',
                  }}
                />
              </div>
            </div>

            <div>
              <div className="type-caption" style={{ color: 'var(--ink-secondary)', marginBottom: '8px' }}>
                Study Days Per Week
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {WEEKDAY_LABELS.map((wd) => {
                  const active = selectedWeekdays.includes(wd.day);
                  return (
                    <button
                      key={wd.day}
                      type="button"
                      onClick={() => toggleWeekday(wd.day)}
                      style={{
                        padding: '8px 12px',
                        borderRadius: '10px',
                        border: active
                          ? '1px solid var(--me-cobalt)'
                          : '1px solid var(--border-hairline)',
                        background: active ? 'var(--notif-tint-cobalt)' : 'var(--surface-sunken)',
                        color: active ? 'var(--accent-learn)' : 'var(--ink-secondary)',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {wd.short}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                  Preferred Start Time ({timezoneId})
                </span>
                <input
                  type="time"
                  value={preferredTimeLocal}
                  onChange={(e) => setPreferredTimeLocal(e.target.value)}
                  style={{
                    padding: '9px 11px',
                    borderRadius: '10px',
                    border: '1px solid var(--border-strong)',
                    background: 'var(--surface-sunken)',
                  }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                  Start Date
                </span>
                <input
                  type="date"
                  value={startDateLocal}
                  onChange={(e) => setStartDateLocal(e.target.value)}
                  style={{
                    padding: '9px 11px',
                    borderRadius: '10px',
                    border: '1px solid var(--border-strong)',
                    background: 'var(--surface-sunken)',
                  }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                  Optional Target Date
                </span>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <input
                    type="date"
                    value={targetDateLocal}
                    onChange={(e) => setTargetDateLocal(e.target.value)}
                    style={{
                      flex: 1,
                      padding: '9px 11px',
                      borderRadius: '10px',
                      border: '1px solid var(--border-strong)',
                      background: 'var(--surface-sunken)',
                    }}
                  />
                  {targetDateLocal && (
                    <MeButton variant="secondary" size="sm" onClick={handleApplyTargetPace}>
                      Fit
                    </MeButton>
                  )}
                </div>
              </label>
            </div>

            {resolvedVideos.some((v) => v.chapters && v.chapters.length > 0) && (
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.86rem' }}>
                <input
                  type="checkbox"
                  checked={preferChapters}
                  onChange={(e) => setPreferChapters(e.target.checked)}
                />
                Snap session endings cleanly to entered chapter boundaries when within daily target
              </label>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px' }}>
              <MeButton variant="ghost" onClick={() => setStep(2)}>
                Back
              </MeButton>
              <MeButton
                variant="learn"
                disabled={!planPreview.plan}
                onClick={() => setStep(4)}
              >
                Preview Generated Plan
              </MeButton>
            </div>
          </div>
        )}

        {/* STEP 4: PLAN REVIEW & CONFLICTS */}
        {step === 4 && planPreview.plan && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                gap: '10px',
              }}
            >
              <div
                style={{
                  padding: '12px',
                  borderRadius: '12px',
                  background: 'var(--surface-sunken)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                <div className="type-kicker">SESSIONS</div>
                <div className="type-title" style={{ fontSize: '1.2rem', marginTop: '4px' }}>
                  {planPreview.plan.totalSessions}
                </div>
              </div>
              <div
                style={{
                  padding: '12px',
                  borderRadius: '12px',
                  background: 'var(--surface-sunken)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                <div className="type-kicker">DAILY COMMITMENT</div>
                <div className="type-title" style={{ fontSize: '1.2rem', marginTop: '4px' }}>
                  {planPreview.plan.dailyMinutes}m
                </div>
              </div>
              <div
                style={{
                  padding: '12px',
                  borderRadius: '12px',
                  background: 'var(--surface-sunken)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                <div className="type-kicker">FINISHES BY</div>
                <div className="type-title" style={{ fontSize: '1.05rem', marginTop: '6px' }}>
                  {planPreview.plan.estimatedCompletionDateLocal}
                </div>
              </div>
            </div>

            {planPreview.plan.conflicts.length > 0 && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: '10px',
                  background: 'var(--notif-tint-vermilion)',
                  border: '1px solid rgba(255, 89, 52, 0.35)',
                  fontSize: '0.83rem',
                }}
              >
                <strong>Schedule Overlap Detected:</strong> {planPreview.plan.conflicts.length}{' '}
                session(s) overlap with existing active courses (e.g.{' '}
                {planPreview.plan.conflicts[0].scheduledDateLocal} with{' '}
                {planPreview.plan.conflicts[0].conflictingTitle}). Adjust your time or save anyway.
              </div>
            )}

            <div
              style={{
                maxHeight: '220px',
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              {planPreview.plan.sessions.map((sess) => {
                const firstSeg = sess.segments[0];
                const lastSeg = sess.segments[sess.segments.length - 1];
                return (
                  <div
                    key={sess.id}
                    style={{
                      padding: '9px 12px',
                      borderRadius: '10px',
                      background: 'var(--surface-sunken)',
                      border: '1px solid var(--border-hairline)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: '10px',
                      alignItems: 'center',
                      fontSize: '0.84rem',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>{sess.title}</div>
                      <div className="type-mono" style={{ fontSize: '0.73rem', color: 'var(--ink-muted)' }}>
                        {firstSeg && lastSeg
                          ? `${formatSecondsClock(firstSeg.startSec)} -> ${formatSecondsClock(lastSeg.endSec)} (${sess.segments.length} seg)`
                          : ''}
                      </div>
                    </div>
                    <div className="type-mono" style={{ fontSize: '0.76rem', color: 'var(--ink-secondary)', whiteSpace: 'nowrap' }}>
                      {sess.scheduledDateLocal} · {preferredTimeLocal}
                    </div>
                  </div>
                );
              })}
            </div>

            {saveError && (
              <div style={{ color: 'var(--me-vermilion)', fontSize: '0.84rem' }}>{saveError}</div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px' }}>
              <MeButton variant="ghost" onClick={() => setStep(3)}>
                Adjust Schedule
              </MeButton>
              <MeButton
                variant="learn"
                disabled={savingCourse}
                onClick={() => void handleCreateCourse()}
              >
                {savingCourse ? 'Encrypting & Saving...' : 'Confirm & Save Plan'}
              </MeButton>
            </div>
          </div>
        )}

        {/* STEP 5: CONFIRMATION */}
        {step === 5 && savedCourse && (
          <div
            style={{
              padding: '18px',
              borderRadius: '16px',
              background: 'var(--notif-tint-mineral)',
              border: '1px solid rgba(111, 157, 131, 0.4)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div className="type-kicker" style={{ color: 'var(--accent-complete)' }}>
              ENCRYPTED SQLCIPHER PLAN CREATED
            </div>
            <div className="type-title" style={{ fontSize: '1.2rem' }}>
              {savedCourse.title}
            </div>
            <div style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
              {savedCourse.totalSessionsCount} sessions scheduled starting {savedCourse.startDateLocal} at{' '}
              {savedCourse.preferredStartTimeLocal}. First session is ready inside ME.
            </div>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '4px' }}>
              <MeButton
                variant="learn"
                onClick={() => onCreated(savedCourse, 'start_session_1')}
              >
                Start Session 01 Now
              </MeButton>
              <MeButton
                variant="secondary"
                onClick={() => onCreated(savedCourse, 'open_course')}
              >
                View Course Plan
              </MeButton>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
