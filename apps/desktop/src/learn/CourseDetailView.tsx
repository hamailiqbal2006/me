import { StudyMaterialPanel } from './StudyMaterialPanel';
import { StudyTimePicker } from './StudyTimePicker';
import { formatStudyTime12h } from '@me/learn';
import React, { useMemo, useState } from 'react';
import type {
  LearningCourseAggregate,
  ScheduledLearningSession,
  WeekdayIndex,
} from '@me/contracts';
import {
  buildAuthoritativeLearningPlan,
  computeRemainingSourceBoundaries,
  formatDisplayDate,
  formatHumanDuration,
  formatSecondsClock,
  formatSessionRelativeClock,
  getCourseDisplayTitle,
  resolveLearningAction,
  sanitizeShortCourseTitle,
  suggestShortCourseTitle,
} from '@me/learn';
import { MeButton } from '../components/primitives/BrandAndButtons';
import {
  applyLegacyShortPlanUpgrade,
  createLearningId,
  type Cs50DiscoveryResult,
  deleteCourseAtomic,
  deleteCourseContentRef,
  discoverOfficialCs50Resources,
  getLocalIanaTimezone,
  getLocalTodayDateString,
  importCs50LectureSrtWithMapping,
  type LegacyShortPlanUpgradePreview,
  previewLegacyShortPlanUpgrade,
  regenerateFutureSessions,
  toUserFriendlyError,
  updateCourseMetaOrStatus,
  upsertCourseContentRef,
} from './learningApi';

const WEEKDAYS: ReadonlyArray<{ readonly day: WeekdayIndex; readonly short: string }> = [
  { day: 1, short: 'Mon' },
  { day: 2, short: 'Tue' },
  { day: 3, short: 'Wed' },
  { day: 4, short: 'Thu' },
  { day: 5, short: 'Fri' },
  { day: 6, short: 'Sat' },
  { day: 0, short: 'Sun' },
];

export interface CourseDetailViewProps {
  readonly course: LearningCourseAggregate;
  readonly onBack: () => void;
  readonly onOpenSession: (session: ScheduledLearningSession, preferPhase?: 'watch' | 'exam') => void;
  readonly onRequestRepair?: (course: LearningCourseAggregate) => void;
  readonly onCourseChanged: (updated: LearningCourseAggregate) => Promise<void> | void;
  readonly onCourseDeleted: (courseId: string, courseTitle: string) => Promise<void> | void;
}

function sessionStatusLabel(state: ScheduledLearningSession['state']): {
  label: string;
  bg: string;
  color: string;
} {
  switch (state) {
    case 'completed':
      return { label: 'COMPLETED', bg: 'var(--notif-tint-mineral)', color: 'var(--accent-complete)' };
    case 'in_progress':
      return { label: 'IN PROGRESS', bg: 'var(--notif-tint-cobalt)', color: 'var(--accent-learn)' };
    case 'content_complete':
      return { label: 'CONTENT COMPLETE', bg: 'var(--notif-tint-mineral)', color: 'var(--accent-complete)' };
    case 'exam_ready':
      return { label: 'EXAM READY', bg: 'var(--notif-tint-mineral)', color: 'var(--accent-complete)' };
    case 'exam_active':
      return { label: 'EXAM IN PROGRESS', bg: 'var(--notif-tint-champagne)', color: 'var(--accent-prestige)' };
    case 'ready':
      return { label: 'TODAY', bg: 'var(--notif-tint-cobalt)', color: 'var(--accent-learn)' };
    case 'missed':
      return { label: 'MISSED', bg: 'var(--notif-tint-vermilion)', color: 'var(--me-vermilion)' };
    case 'paused':
      return { label: 'PAUSED', bg: 'var(--notif-tint-champagne)', color: 'var(--accent-prestige)' };
    default:
      return { label: 'UPCOMING', bg: 'var(--surface-sunken)', color: 'var(--ink-secondary)' };
  }
}

export const CourseDetailView: React.FC<CourseDetailViewProps> = ({
  course,
  onBack,
  onOpenSession,
  onRequestRepair,
  onCourseChanged,
  onCourseDeleted,
}) => {
  const [manageOpen, setManageOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [draftTitle, setDraftTitle] = useState(course.title);
  const [draftShortTitle, setDraftShortTitle] = useState(
    course.shortTitle ?? suggestShortCourseTitle(course.title)
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editingPlan, setEditingPlan] = useState(false);
  const [planDailyMin, setPlanDailyMin] = useState(Math.max(30, course.dailyTargetMinutes));
  const [planWeekdays, setPlanWeekdays] = useState<WeekdayIndex[]>([...course.selectedWeekdays]);
  const [planTime, setPlanTime] = useState(course.preferredStartTimeLocal);

  // Clean collapsible secondary panels (Notes closed by default!)
  const [notesOpen, setNotesOpen] = useState(false);
  const [studyMaterialSession,setStudyMaterialSession]=useState<string|null>(null);
  const [fullPlanOpen, setFullPlanOpen] = useState(false);
  const [fullPlanLimit, setFullPlanLimit] = useState(24);
  const [materialOpen, setMaterialOpen] = useState(false);
  const [cs50Catalog, setCs50Catalog] = useState<Cs50DiscoveryResult | null>(null);
  const [cs50Busy, setCs50Busy] = useState<string | null>(null);

  // Legacy <30m upgrade preview
  const [upgradePreview, setUpgradePreview] = useState<LegacyShortPlanUpgradePreview | null>(null);
  const [upgradeTime, setUpgradeTime] = useState(course.preferredStartTimeLocal);
  const [busyAction, setBusyAction] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [noteAnchorMin, setNoteAnchorMin] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const needsRepair =
    course.integrityStatus !== 'ok' || course.metadataVerificationState !== 'verified';
  const isLegacyShortPlan = course.dailyTargetMinutes < 30 && course.status !== 'completed';
  const resolution = useMemo(() => resolveLearningAction(course), [course]);

  const upcomingSessions = useMemo(
    () =>
      course.sessions.filter(
        (s) => s.state !== 'completed' && s.id !== resolution.sessionId
      ),
    [course.sessions, resolution.sessionId]
  );
  const completedSessions = useMemo(
    () => course.sessions.filter((s) => s.state === 'completed'),
    [course.sessions]
  );
  const currentSessionObj = useMemo(
    () => course.sessions.find((s) => s.id === resolution.sessionId),
    [course.sessions, resolution.sessionId]
  );

  const handleRename = async () => {
    if (!draftTitle.trim()) return;
    setBusyAction(true);
    setErrorMsg(null);
    try {
      const updated = await updateCourseMetaOrStatus(course.id, {
        title: draftTitle.trim(),
        shortTitle: sanitizeShortCourseTitle(draftShortTitle, draftTitle.trim()),
      });
      setRenaming(false);
      await onCourseChanged(updated);
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleStatus = async (status: LearningCourseAggregate['status']) => {
    setBusyAction(true);
    setManageOpen(false);
    setErrorMsg(null);
    try {
      const updated = await updateCourseMetaOrStatus(course.id, { status });
      await onCourseChanged(updated);
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusyAction(false);
    }
  };

  const handleDelete = async () => {
    setBusyAction(true);
    setErrorMsg(null);
    try {
      await deleteCourseAtomic(course.id);
      await onCourseDeleted(course.id, course.title);
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
      setBusyAction(false);
    }
  };

  const handleRegeneratePlan = async () => {
    if (planWeekdays.length === 0) return;
    setBusyAction(true);
    setErrorMsg(null);
    try {
      const preserved = course.sessions.filter((s) =>
        ['completed', 'content_complete', 'exam_ready', 'exam_active'].includes(s.state)
      );
      const remainingSources = computeRemainingSourceBoundaries(
        course.videos.map((v) => ({
          sourceVideoId: v.id,
          videoId: v.videoId,
          videoTitle: v.title,
          orderIndex: v.orderIndex,
          durationSec: v.durationSec,
          chapters: v.chapters,
        })),
        preserved
      );
      if (remainingSources.length === 0) {
        setEditingPlan(false);
        return;
      }

      const startNumber = preserved.length + 1;
      const generated = buildAuthoritativeLearningPlan({
        courseId: course.id,
        planId: createLearningId('plan'),
        sources: remainingSources,
        config: {
          schedulingMode: 'fixed_duration',
          startDateLocal: getLocalTodayDateString(),
          selectedWeekdays: planWeekdays,
          preferredTimeLocal: planTime,
          timezoneId: course.timezoneId || getLocalIanaTimezone(),
          allowPastStartToday: true,
        },
        dailyMinutes: Math.max(30, planDailyMin),
        startSessionNumber: startNumber,
        nowLocalDate: getLocalTodayDateString(),
      });

      const updated = await regenerateFutureSessions(course.id, generated);
      setEditingPlan(false);
      await onCourseChanged(updated);
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusyAction(false);
    }
  };

  const handlePreviewShortPlanUpgrade = async () => {
    setBusyAction(true);
    setErrorMsg(null);
    try {
      const p = await previewLegacyShortPlanUpgrade(course.id);
      setUpgradePreview(p);
      setUpgradeTime(course.preferredStartTimeLocal);
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusyAction(false);
    }
  };

  const handleApplyShortPlanUpgrade = async () => {
    setBusyAction(true);
    setErrorMsg(null);
    try {
      const updated = await applyLegacyShortPlanUpgrade(course.id, upgradeTime);
      setUpgradePreview(null);
      await onCourseChanged(updated);
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveNote = async () => {
    if (!noteTitle.trim() && !noteBody.trim()) return;
    setSavingNote(true);
    setErrorMsg(null);
    try {
      const parsedAnchor = noteAnchorMin.trim()
        ? Math.max(0, Math.round(Number.parseFloat(noteAnchorMin) * 60))
        : undefined;
      await upsertCourseContentRef({
        courseId: course.id,
        sessionId: currentSessionObj?.id,
        sourceKind: 'user_notes',
        title: noteTitle.trim() || 'Study Note',
        contentText: noteBody.trim() || noteTitle.trim(),
        anchorSec: parsedAnchor,
      });
      setNoteTitle('');
      setNoteBody('');
      setNoteAnchorMin('');
      await onCourseChanged(course);
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    try {
      await deleteCourseContentRef(noteId);
      await onCourseChanged(course);
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    }
  };

  const openCurrentAction = () => {
    if (!currentSessionObj) return;
    const isExamDest =
      resolution.action === 'START_EXAM' ||
      resolution.action === 'RESUME_EXAM' ||
      resolution.action === 'PREPARE_EXAM' ||
      resolution.action === 'ADD_LEARNING_MATERIAL' ||
      resolution.action === 'VIEW_RESULT';
    onOpenSession(currentSessionObj, isExamDest ? 'exam' : 'watch');
  };

  const displayName = getCourseDisplayTitle(course);
  const fullPlanSlice = course.sessions.slice(0, fullPlanLimit);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '960px' }}>
      {/* Clean Header Bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <MeButton variant="secondary" size="sm" icon="previous" data-testid="detail-back-btn" onClick={onBack}>
          All Courses
        </MeButton>

        <div style={{ position: 'relative', display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <MeButton variant="learn" size="md" onClick={()=>setStudyMaterialSession(currentSessionObj?.id??course.sessions[0]?.id??null)}>Study Material & Tutor</MeButton>
          <MeButton
            variant="secondary"
            size="sm"
            data-testid="detail-notes-toggle"
            onClick={() => setNotesOpen((v) => !v)}
          >
            Notes ({course.notes.length})
          </MeButton>

          <MeButton
            variant="secondary"
            size="sm"
            data-testid="detail-manage-toggle"
            onClick={() => setManageOpen((v) => !v)}
          >
            Manage ▾
          </MeButton>

          {manageOpen && (
            <div
              role="menu"
              style={{
                position: 'absolute',
                top: 'calc(100% + 6px)',
                right: 0,
                width: 210,
                background: 'var(--surface-elevated)',
                border: '1px solid var(--border-strong)',
                borderRadius: '14px',
                padding: '6px',
                display: 'flex',
                flexDirection: 'column',
                gap: '2px',
                zIndex: 60,
                boxShadow: '0 14px 32px rgba(0,0,0,0.24)',
              }}
            >
              {!needsRepair && (
                <button
                  type="button"
                  onClick={() => {
                    setManageOpen(false);
                    setEditingPlan((v) => !v);
                  }}
                  className="type-caption"
                  style={{
                    textAlign: 'left',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--ink-primary)',
                    cursor: 'pointer',
                  }}
                >
                  {editingPlan ? 'Close Schedule Editor' : 'Adjust Schedule'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setManageOpen(false);
                  setMaterialOpen((v) => !v);
                  if (!cs50Catalog) {
                    void discoverOfficialCs50Resources(course.id)
                      .then((r) => setCs50Catalog(r))
                      .catch(() => {});
                  }
                }}
                className="type-caption"
                style={{
                  textAlign: 'left',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--ink-primary)',
                  cursor: 'pointer',
                }}
              >
                Learning Material & Captions
              </button>
              <button
                type="button"
                onClick={() => {
                  setManageOpen(false);
                  setRenaming((v) => !v);
                }}
                className="type-caption"
                style={{
                  textAlign: 'left',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--ink-primary)',
                  cursor: 'pointer',
                }}
              >
                Rename Course
              </button>
              {course.status === 'active' && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleToggleStatus('paused')}
                  className="type-caption"
                  style={{
                    textAlign: 'left',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--ink-primary)',
                    cursor: 'pointer',
                  }}
                >
                  Pause Course
                </button>
              )}
              {(course.status === 'paused' || course.status === 'archived') && !needsRepair && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleToggleStatus('active')}
                  className="type-caption"
                  style={{
                    textAlign: 'left',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--ink-primary)',
                    cursor: 'pointer',
                  }}
                >
                  Resume Active
                </button>
              )}
              {course.status !== 'archived' && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleToggleStatus('archived')}
                  className="type-caption"
                  style={{
                    textAlign: 'left',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--ink-primary)',
                    cursor: 'pointer',
                  }}
                >
                  Archive Course
                </button>
              )}
              <button
                type="button"
                data-testid="detail-delete-menu-btn"
                onClick={() => {
                  setManageOpen(false);
                  setConfirmDelete((v) => !v);
                }}
                className="type-caption"
                style={{
                  textAlign: 'left',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--me-vermilion)',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Delete Course
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Legacy < 30m Short Plan Upgrade Card */}
      {isLegacyShortPlan && (
        <div
          data-testid="legacy-short-plan-banner"
          style={{
            padding: '16px 18px',
            borderRadius: '14px',
            background: 'var(--notif-tint-champagne)',
            border: '1px solid rgba(255, 209, 92, 0.45)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <div>
              <div className="type-kicker" style={{ color: 'var(--me-champagne)' }}>
                LEGACY SHORT PLAN ({course.dailyTargetMinutes}M / DAY · {course.totalSessionsCount} SESSIONS)
              </div>
              <div style={{ fontSize: '0.9rem', marginTop: '4px' }}>
                Ordinary learning plans now use at least 30 minutes per session. Upgrade remaining sessions while preserving 100% of completed work?
              </div>
            </div>
            {!upgradePreview && (
              <MeButton
                variant="learn"
                size="sm"
                data-testid="preview-short-plan-upgrade-btn"
                disabled={busyAction}
                onClick={() => void handlePreviewShortPlanUpgrade()}
              >
                Preview 30m Upgrade
              </MeButton>
            )}
          </div>

          {upgradePreview && (
            <div
              style={{
                padding: '14px',
                borderRadius: '12px',
                background: 'var(--surface-elevated)',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div className="type-caption" style={{ fontSize: '0.86rem' }}>
                Preserves <strong>{upgradePreview.completedSessionsPreserved}</strong> completed sessions ·{' '}
                Rebuilds remaining {formatHumanDuration(upgradePreview.remainingSourceSec)} into{' '}
                <strong>{upgradePreview.estimatedRemainingSessions}</strong> × 30m sessions · Estimated finish{' '}
                <strong>{formatDisplayDate(upgradePreview.updatedCompletionDateLocal)}</strong>.
              </div>
              {upgradePreview.conflictSummary && (
                <div className="type-caption" style={{ color: 'var(--me-champagne)' }}>
                  {upgradePreview.conflictSummary} — choose another study time below if needed:
                </div>
              )}
              <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                <StudyTimePicker value={upgradeTime} onChange={setUpgradeTime} label="Study time"/>
                <MeButton
                  variant="complete"
                  size="sm"
                  data-testid="apply-short-plan-upgrade-btn"
                  disabled={busyAction}
                  onClick={() => void handleApplyShortPlanUpgrade()}
                >
                  Upgrade Remaining Sessions to 30m
                </MeButton>
                <MeButton variant="ghost" size="sm" onClick={() => setUpgradePreview(null)}>
                  Keep Legacy Plan
                </MeButton>
              </div>
            </div>
          )}
        </div>
      )}

      {needsRepair && (
        <div
          role="alert"
          data-testid="detail-repair-banner"
          style={{
            padding: '14px 16px',
            borderRadius: '14px',
            background: 'rgba(255, 89, 52, 0.14)',
            border: '1px solid rgba(255, 89, 52, 0.35)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <span className="type-caption" style={{ color: 'var(--me-vermilion)', fontWeight: 700 }}>
            {course.integrityReason ?? 'Course length must be verified before tracking completion.'}
          </span>
          {onRequestRepair && (
            <MeButton variant="secondary" size="sm" onClick={() => onRequestRepair(course)}>
              Verify & Repair Now
            </MeButton>
          )}
        </div>
      )}

      {renaming && (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            aria-label="Course full title"
            placeholder="Full source title"
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            style={{
              flex: '1 1 240px',
              padding: '10px 12px',
              borderRadius: '10px',
              border: '1px solid var(--border-strong)',
              background: 'var(--surface-sunken)',
              color: 'var(--ink-primary)',
            }}
          />
          <input
            aria-label="Short display name"
            data-testid="detail-short-title-input"
            placeholder="Short display name"
            value={draftShortTitle}
            onChange={(e) => setDraftShortTitle(e.target.value)}
            style={{
              flex: '1 1 180px',
              padding: '10px 12px',
              borderRadius: '10px',
              border: '1px solid var(--border-strong)',
              background: 'var(--surface-sunken)',
              color: 'var(--ink-primary)',
            }}
          />
          <MeButton variant="learn" size="sm" disabled={busyAction} onClick={() => void handleRename()}>
            Save Name
          </MeButton>
        </div>
      )}

      {confirmDelete && (
        <div
          style={{
            padding: '14px 16px',
            borderRadius: '14px',
            background: 'var(--notif-tint-vermilion)',
            border: '1px solid rgba(255, 89, 52, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <span style={{ fontSize: '0.88rem' }}>
            Delete <strong>{displayName}</strong> and its scheduled history permanently?
          </span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <MeButton variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
              Cancel
            </MeButton>
            <MeButton
              variant="primary"
              size="sm"
              data-testid="detail-confirm-delete-btn"
              disabled={busyAction}
              onClick={() => void handleDelete()}
            >
              {busyAction ? 'Deleting…' : 'Confirm Delete'}
            </MeButton>
          </div>
        </div>
      )}

      {errorMsg && (
        <div style={{ color: 'var(--me-vermilion)', fontSize: '0.85rem' }}>{errorMsg}</div>
      )}

      {/* 1. Course Overview Card */}
      <div
        style={{
          padding: '22px',
          borderRadius: 'var(--radius-major)',
          background: 'var(--surface-elevated)',
          border: '1px solid var(--border-hairline)',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ display: 'flex', gap: '14px', alignItems: 'center', minWidth: 0, flex: '1 1 280px' }}>
            {course.thumbnailUrl && (
              <img
                src={course.thumbnailUrl}
                alt={displayName}
                style={{ width: 108, height: 61, borderRadius: '10px', objectFit: 'cover', flexShrink: 0 }}
              />
            )}
            <div style={{ minWidth: 0 }}>
              <div className="type-kicker" style={{ color: 'var(--accent-learn)' }}>
                {course.channelName} · {course.dailyTargetMinutes}M + {course.examDurationMinutes ?? 15}M EXAM · {formatStudyTime12h(course.preferredStartTimeLocal)}
              </div>
              <h1 className="type-title" style={{ margin: '4px 0', fontSize: '1.45rem' }}>
                {displayName}
              </h1>
              <div className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                {formatHumanDuration(course.totalDurationSec)} total · {course.completedSessionsCount}/{course.totalSessionsCount} sessions complete
              </div>
            </div>
          </div>

          <div style={{ textAlign: 'right' }}>
            <div className="type-title" style={{ fontSize: '1.7rem', color: 'var(--accent-learn)' }}>
              {course.completionPercent}%
            </div>
            <div className="type-mono" style={{ fontSize: '0.75rem', color: 'var(--ink-secondary)' }}>
              {course.targetCompletionDateLocal
                ? `Finish ${formatDisplayDate(course.targetCompletionDateLocal)}`
                : `Started ${formatDisplayDate(course.startDateLocal)}`}
            </div>
          </div>
        </div>

        <div
          style={{
            height: '6px',
            borderRadius: '999px',
            background: 'var(--surface-sunken)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              height: '100%',
              width: `${Math.min(100, course.completionPercent)}%`,
              background: course.status === 'completed' ? 'var(--me-mineral)' : 'var(--me-cobalt)',
            }}
          />
        </div>
      </div>

      {/* Inline Schedule Editor (Closed unless triggered) */}
      {editingPlan && (
        <div
          style={{
            padding: '18px',
            borderRadius: 'var(--radius-secondary)',
            background: 'var(--surface-elevated)',
            border: '1px solid var(--border-strong)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div className="type-title" style={{ fontSize: '1rem' }}>
            Adjust Remaining Study Schedule (min 30m/day)
          </div>
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span className="type-caption">Daily Minutes</span>
              <input
                type="number"
                min={30}
                max={360}
                value={planDailyMin}
                onChange={(e) => setPlanDailyMin(Math.max(30, Number.parseInt(e.target.value || '30', 10) || 30))}
                style={{
                  width: '90px',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  background: 'var(--surface-sunken)',
                  color: 'var(--ink-primary)',
                }}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span className="type-caption">Study Time</span>
              <StudyTimePicker value={planTime} onChange={setPlanTime} label="Study time"/>
            </label>
          </div>

          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {WEEKDAYS.map((wd) => {
              const active = planWeekdays.includes(wd.day);
              return (
                <button
                  key={wd.day}
                  type="button"
                  onClick={() =>
                    setPlanWeekdays((prev) =>
                      prev.includes(wd.day)
                        ? prev.length > 1
                          ? prev.filter((d) => d !== wd.day)
                          : prev
                        : [...prev, wd.day].sort((a, b) => a - b)
                    )
                  }
                  style={{
                    padding: '6px 11px',
                    borderRadius: '8px',
                    border: active ? '1px solid var(--me-cobalt)' : '1px solid var(--border-hairline)',
                    background: active ? 'var(--me-cobalt)' : 'var(--surface-sunken)',
                    color: active ? '#FFFFFF' : 'var(--ink-secondary)',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {wd.short}
                </button>
              );
            })}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <MeButton variant="ghost" size="sm" onClick={() => setEditingPlan(false)}>
              Cancel
            </MeButton>
            <MeButton variant="learn" size="sm" disabled={busyAction} onClick={() => void handleRegeneratePlan()}>
              Regenerate Remaining Plan
            </MeButton>
          </div>
        </div>
      )}

      {/* Optional Material & CS50 Drawer */}
      {materialOpen && cs50Catalog && (
        <div
          style={{
            padding: '18px',
            borderRadius: 'var(--radius-secondary)',
            background: 'var(--surface-elevated)',
            border: '1px solid rgba(66, 99, 235, 0.3)',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div className="type-title" style={{ fontSize: '1rem' }}>
              Official CS50 Lecture Transcripts
            </div>
            <MeButton variant="ghost" size="sm" onClick={() => setMaterialOpen(false)}>
              Close
            </MeButton>
          </div>
          {cs50Catalog.lectures.slice(0, 6).map((lec) => (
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
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{lec.title}</div>
                <div className="type-mono" style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
                  {formatSecondsClock(lec.suggestedCompilationStartSec)}–
                  {formatSecondsClock(lec.suggestedCompilationEndSec)} ·{' '}
                  {lec.alreadyImported ? 'Imported' : 'Ready to import'}
                </div>
              </div>
              <MeButton
                variant={lec.alreadyImported ? 'secondary' : 'learn'}
                size="sm"
                disabled={cs50Busy === lec.lectureKey}
                onClick={async () => {
                  const vid = course.videos[0];
                  if (!vid) return;
                  setCs50Busy(lec.lectureKey);
                  try {
                    await importCs50LectureSrtWithMapping({
                      courseId: course.id,
                      sourceVideoId: vid.id,
                      videoId: vid.videoId,
                      lectureKey: lec.lectureKey,
                      lectureTitle: lec.title,
                      srtUrl: lec.srtUrl,
                      compilationStartSec: lec.suggestedCompilationStartSec,
                      compilationEndSec: lec.suggestedCompilationEndSec,
                      verifiedStatus: 'verified',
                    });
                    await onCourseChanged(course);
                  } catch (e) {
                    setErrorMsg(toUserFriendlyError(e));
                  } finally {
                    setCs50Busy(null);
                  }
                }}
              >
                {cs50Busy === lec.lectureKey ? 'Importing…' : lec.alreadyImported ? 'Re-sync' : 'Import .SRT'}
              </MeButton>
            </div>
          ))}
        </div>
      )}

      {/* Collapsible Study Notes Drawer (Closed by default!) */}
      {notesOpen && (
        <div
          data-testid="detail-notes-drawer"
          style={{
            padding: '18px',
            borderRadius: 'var(--radius-secondary)',
            background: 'var(--surface-elevated)',
            border: '1px solid var(--border-hairline)',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div className="type-title" style={{ fontSize: '1.02rem' }}>
              Study Notes ({course.notes.length})
            </div>
            <MeButton variant="ghost" size="sm" onClick={() => setNotesOpen(false)}>
              Hide
            </MeButton>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <input
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder="Heading"
              style={{
                flex: '1 1 180px',
                padding: '9px 11px',
                borderRadius: '9px',
                border: '1px solid var(--border-strong)',
                background: 'var(--surface-sunken)',
                color: 'var(--ink-primary)',
                fontSize: '0.85rem',
              }}
            />
            <input
              type="number"
              min={0}
              value={noteAnchorMin}
              onChange={(e) => setNoteAnchorMin(e.target.value)}
              placeholder="Minute"
              style={{
                width: '100px',
                padding: '9px 11px',
                borderRadius: '9px',
                border: '1px solid var(--border-strong)',
                background: 'var(--surface-sunken)',
                color: 'var(--ink-primary)',
                fontSize: '0.85rem',
              }}
            />
          </div>
          <textarea
            rows={2}
            value={noteBody}
            onChange={(e) => setNoteBody(e.target.value)}
            placeholder="Key takeaways or review notes..."
            style={{
              padding: '9px 11px',
              borderRadius: '9px',
              border: '1px solid var(--border-strong)',
              background: 'var(--surface-sunken)',
              color: 'var(--ink-primary)',
              fontSize: '0.85rem',
            }}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <MeButton
              variant="learn"
              size="sm"
              disabled={savingNote || (!noteTitle.trim() && !noteBody.trim())}
              onClick={() => void handleSaveNote()}
            >
              {savingNote ? 'Saving…' : 'Save Note'}
            </MeButton>
          </div>
          {course.notes.map((n) => (
            <div
              key={n.id}
              style={{
                padding: '10px 12px',
                borderRadius: '10px',
                background: 'var(--surface-sunken)',
                border: '1px solid var(--border-hairline)',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <strong style={{ fontSize: '0.86rem' }}>{n.title}</strong>
                <button
                  type="button"
                  onClick={() => void handleDeleteNote(n.id)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--ink-muted)',
                    cursor: 'pointer',
                    fontSize: '0.75rem',
                  }}
                >
                  Remove
                </button>
              </div>
              {n.anchorSec !== undefined && (
                <div className="type-mono" style={{ fontSize: '0.72rem', color: 'var(--accent-learn)' }}>
                  @ {formatSecondsClock(n.anchorSec)}
                </div>
              )}
              <div style={{ fontSize: '0.83rem', color: 'var(--ink-secondary)', whiteSpace: 'pre-wrap' }}>
                {n.contentText}
              </div>
            </div>
          ))}
        </div>
      )}

      {studyMaterialSession&&<StudyMaterialPanel key={studyMaterialSession} course={course} sessionId={studyMaterialSession} onClose={()=>setStudyMaterialSession(null)} onChanged={()=>onCourseChanged(course)}/>}
      {/* 2. Dominant Current Session Card */}
      {currentSessionObj && (
        <div
          style={{
            padding: '22px',
            borderRadius: 'var(--radius-major)',
            background: 'var(--me-cobalt)',
            color: '#FFFFFF',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '16px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ minWidth: 0, flex: '1 1 280px' }}>
            <div className="type-kicker" style={{ color: 'rgba(255,255,255,0.82)' }}>
              CURRENT SESSION · {formatDisplayDate(currentSessionObj.scheduledDateLocal)}
            </div>
            <div className="type-title" style={{ margin: '4px 0', fontSize: '1.25rem', color: '#FFFFFF' }}>
              {currentSessionObj.title}
            </div>
            <div className="type-caption" style={{ color: 'rgba(255,255,255,0.88)' }}>
              {resolution.secondaryLabel}
            </div>
          </div>
          <button
            type="button"
            data-testid="detail-primary-study-btn"
            disabled={needsRepair}
            onClick={openCurrentAction}
            style={{
              padding: '11px 20px',
              borderRadius: '12px',
              border: 'none',
              background: '#FFFFFF',
              color: '#111111',
              fontWeight: 800,
              cursor: needsRepair ? 'not-allowed' : 'pointer',
            }}
          >
            {['PREPARE_EXAM','START_EXAM'].includes(resolution.action) ? 'Conduct Exam' : resolution.primaryLabel}
          </button>
        </div>
      )}

      {/* 3. Next 3 Upcoming Sessions + View Full Learning Plan */}
      <div
        style={{
          padding: '18px',
          borderRadius: 'var(--radius-secondary)',
          background: 'var(--surface-elevated)',
          border: '1px solid var(--border-hairline)',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <div className="type-title" style={{ fontSize: '1.02rem' }}>
            {fullPlanOpen
              ? `Full Learning Plan (${course.sessions.length} sessions)`
              : 'Up Next'}
          </div>
          <button
            type="button"
            data-testid="detail-full-plan-toggle"
            onClick={() => setFullPlanOpen((v) => !v)}
            className="type-caption"
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--accent-learn)',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {fullPlanOpen ? 'Show Compact View' : `View Full Learning Plan (${course.sessions.length})`}
          </button>
        </div>

        {(fullPlanOpen ? fullPlanSlice : upcomingSessions.slice(0, 3)).map((sess) => {
          const meta = sessionStatusLabel(sess.state);
          const cp = course.checkpoints[sess.id];
          const isExamTarget =
            sess.state === 'exam_active' || sess.state === 'exam_ready' || sess.state === 'content_complete';
          return (
            <div
              key={sess.id}
              style={{
                padding: '12px',
                borderRadius: '12px',
                background: 'var(--surface-sunken)',
                border: '1px solid var(--border-hairline)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span
                    className="type-mono"
                    style={{
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      padding: '2px 7px',
                      borderRadius: '6px',
                      background: meta.bg,
                      color: meta.color,
                    }}
                  >
                    {meta.label}
                  </span>
                  <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>{sess.title}</span>
                </div>
                <div className="type-mono" style={{ fontSize: '0.73rem', color: 'var(--ink-muted)', marginTop: '4px' }}>
                  {formatDisplayDate(sess.scheduledDateLocal)} · {formatHumanDuration(sess.totalDurationSec)}
                  {cp ? ` · ${formatSessionRelativeClock(sess.uniqueCoveredSec ?? sess.verifiedCoverageSec, sess.targetQuotaSec || sess.totalDurationSec)} studied` : ''}
                </div>
              </div>
              <MeButton variant="ghost" size="sm" onClick={()=>setStudyMaterialSession(sess.id)}>Material</MeButton>
              <MeButton
                variant={sess.state === 'completed' ? 'complete' : 'learn'}
                size="sm"
                disabled={needsRepair}
                onClick={() => onOpenSession(sess, isExamTarget || sess.state==='completed' ? 'exam' : 'watch')}
              >
                {sess.state === 'completed'
                  ? 'Completed'
                  : isExamTarget
                    ? sess.state === 'exam_active'
                      ? 'Resume Exam'
                      : 'Conduct Exam'
                    : cp
                      ? 'Resume'
                      : 'Open'}
              </MeButton>
            </div>
          );
        })}

        {fullPlanOpen && course.sessions.length > fullPlanLimit && (
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: '6px' }}>
            <MeButton
              variant="secondary"
              size="sm"
              onClick={() => setFullPlanLimit((n) => n + 40)}
            >
              Load 40 more ({course.sessions.length - fullPlanLimit} remaining)
            </MeButton>
          </div>
        )}
      </div>

      {/* 4. Completed History */}
      {completedSessions.length > 0 && !fullPlanOpen && (
        <div
          style={{
            padding: '18px',
            borderRadius: 'var(--radius-secondary)',
            background: 'var(--surface-elevated)',
            border: '1px solid var(--border-hairline)',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <div className="type-kicker" style={{ color: 'var(--accent-complete)' }}>
            COMPLETED HISTORY ({completedSessions.length})
          </div>
          {completedSessions.slice(-4).reverse().map((sess) => (
            <div
              key={sess.id}
              style={{
                padding: '10px 12px',
                borderRadius: '10px',
                background: 'var(--surface-sunken)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '10px',
              }}
            >
              <div>
                <div style={{ fontWeight: 600, fontSize: '0.88rem' }}>{sess.title}</div>
                <div className="type-mono" style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
                  {formatDisplayDate(sess.scheduledDateLocal)} · {sess.coveragePercent}% verified · Exam {sess.assessmentStatus}
                </div>
              </div>
              <MeButton variant="ghost" size="sm" onClick={()=>setStudyMaterialSession(sess.id)}>Material</MeButton>
              <MeButton variant="complete" size="sm" onClick={() => onOpenSession(sess, 'exam')}>
                Completed
              </MeButton>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
