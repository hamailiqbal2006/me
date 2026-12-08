import React, { useState } from 'react';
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
  getCourseDisplayTitle,
  sanitizeShortCourseTitle,
  suggestShortCourseTitle,
} from '@me/learn';
import { MeButton } from '../components/primitives/BrandAndButtons';
import {
  createLearningId,
  deleteCourseAtomic,
  deleteCourseContentRef,
  getLocalIanaTimezone,
  getLocalTodayDateString,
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
  readonly onOpenSession: (session: ScheduledLearningSession) => void;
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
    case 'exam_ready':
      return { label: 'EXAM READY', bg: 'var(--notif-tint-mineral)', color: 'var(--accent-complete)' };
    case 'exam_active':
      return { label: 'EXAM ACTIVE', bg: 'var(--notif-tint-champagne)', color: 'var(--accent-prestige)' };
    case 'ready':
      return { label: 'READY', bg: 'var(--notif-tint-cobalt)', color: 'var(--accent-learn)' };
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
  const [planDailyMin, setPlanDailyMin] = useState(course.dailyTargetMinutes);
  const [planWeekdays, setPlanWeekdays] = useState<WeekdayIndex[]>([...course.selectedWeekdays]);
  const [planTime, setPlanTime] = useState(course.preferredStartTimeLocal);
  const [showAllSessions, setShowAllSessions] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [noteAnchorMin, setNoteAnchorMin] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const needsRepair =
    course.integrityStatus !== 'ok' || course.metadataVerificationState !== 'verified';

  const nextActionableSession =
    course.sessions.find((s) => s.state === 'exam_active' || s.state === 'exam_ready') ??
    course.sessions.find((s) => s.state === 'in_progress' || s.state === 'ready') ??
    course.sessions.find((s) => s.state === 'missed' || s.state === 'upcoming');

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
      const completed = course.sessions.filter((s) => s.state === 'completed');
      const remainingSources = computeRemainingSourceBoundaries(
        course.videos.map((v) => ({
          sourceVideoId: v.id,
          videoId: v.videoId,
          videoTitle: v.title,
          orderIndex: v.orderIndex,
          durationSec: v.durationSec,
          chapters: v.chapters,
        })),
        completed
      );

      if (remainingSources.length === 0) {
        setEditingPlan(false);
        return;
      }

      const startNumber = completed.length + 1;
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
        dailyMinutes: Math.max(5, planDailyMin),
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
        sessionId: nextActionableSession?.id,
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

  const visibleSessions = showAllSessions ? course.sessions : course.sessions.slice(0, 12);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Clean Decluttered Top Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <MeButton variant="secondary" size="sm" icon="previous" data-testid="detail-back-btn" onClick={onBack}>
          All Courses
        </MeButton>

        <div style={{ position: 'relative', display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          {needsRepair && onRequestRepair ? (
            <MeButton
              variant="primary"
              size="sm"
              data-testid="detail-repair-btn"
              onClick={() => onRequestRepair(course)}
            >
              Verify & Repair Course
            </MeButton>
          ) : (
            nextActionableSession && (
              <MeButton
                variant="learn"
                size="sm"
                icon="play"
                data-testid="detail-primary-study-btn"
                onClick={() => onOpenSession(nextActionableSession)}
              >
                {nextActionableSession.state === 'exam_active'
                  ? 'Resume 15m Exam'
                  : nextActionableSession.state === 'exam_ready'
                    ? 'Start 15m Exam'
                    : course.checkpoints[nextActionableSession.id]
                      ? 'Resume Study'
                      : 'Start Next Session'}
              </MeButton>
            )
          )}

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
                width: 196,
                background: 'var(--surface-elevated)',
                border: '1px solid var(--border-strong)',
                borderRadius: '14px',
                padding: '6px',
                display: 'flex',
                flexDirection: 'column',
                gap: '2px',
                zIndex: 60,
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
            {course.integrityReason ?? 'Course source duration must be verified before tracking completion or XP.'}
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
            Permanently delete <strong>{course.title}</strong> and all scheduled sessions?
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
              {busyAction ? 'Deleting...' : 'Confirm Delete'}
            </MeButton>
          </div>
        </div>
      )}

      {errorMsg && (
        <div style={{ color: 'var(--me-vermilion)', fontSize: '0.85rem' }}>{errorMsg}</div>
      )}

      {/* Hero Course Summary Card */}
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
                alt={course.title}
                style={{ width: 92, height: 52, borderRadius: '10px', objectFit: 'cover', flexShrink: 0 }}
              />
            )}
            <div style={{ minWidth: 0 }}>
              <div className="type-kicker" style={{ color: 'var(--accent-learn)' }}>
                {course.channelName} · {course.dailyTargetMinutes}M + {course.examDurationMinutes ?? 15}M EXAM ({course.dailyTargetMinutes + (course.examDurationMinutes ?? 15)}M TOTAL)
              </div>
              <h2 className="type-title" style={{ margin: '4px 0', fontSize: '1.42rem' }}>
                {getCourseDisplayTitle(course)}
              </h2>
              <div className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                {course.shortTitle && course.shortTitle !== course.title
                  ? `${course.title} · ${formatHumanDuration(course.totalDurationSec)}`
                  : `${formatHumanDuration(course.totalDurationSec)} total`}
              </div>
            </div>
          </div>

          <div style={{ textAlign: 'right' }}>
            <div className="type-title" style={{ fontSize: '1.7rem', color: 'var(--accent-learn)' }}>
              {course.completionPercent}%
            </div>
            <div className="type-mono" style={{ fontSize: '0.76rem', color: 'var(--ink-secondary)' }}>
              {course.completedSessionsCount}/{course.totalSessionsCount} sessions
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

      {/* Inline Commitment Rescheduler */}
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
            Adjust Remaining Study Schedule
          </div>
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span className="type-caption">Daily Minutes</span>
              <input
                type="number"
                min={5}
                max={360}
                value={planDailyMin}
                onChange={(e) => setPlanDailyMin(Math.max(5, Number.parseInt(e.target.value || '30', 10) || 30))}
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
              <input
                type="time"
                value={planTime}
                onChange={(e) => setPlanTime(e.target.value)}
                style={{
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  background: 'var(--surface-sunken)',
                  color: 'var(--ink-primary)',
                }}
              />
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
              Regenerate Future Sessions
            </MeButton>
          </div>
        </div>
      )}

      {/* Sessions & Study Notes Responsive Split */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
          gap: '20px',
          alignItems: 'start',
        }}
      >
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
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <div className="type-title" style={{ fontSize: '1.02rem' }}>
              Scheduled Sessions ({course.sessions.length})
            </div>
            {course.sessions.length > 12 && (
              <button
                type="button"
                onClick={() => setShowAllSessions((v) => !v)}
                className="type-caption"
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--accent-learn)',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {showAllSessions ? 'Show fewer' : `Show all ${course.sessions.length}`}
              </button>
            )}
          </div>

          {visibleSessions.map((sess) => {
            const meta = sessionStatusLabel(sess.state);
            const firstSeg = sess.segments[0];
            const lastSeg = sess.segments[sess.segments.length - 1];
            const cp = course.checkpoints[sess.id];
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
                <div style={{ minWidth: 0, flex: '1 1 190px' }}>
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
                    <span style={{ fontWeight: 600, fontSize: '0.88rem' }}>{sess.title}</span>
                  </div>
                  <div className="type-mono" style={{ fontSize: '0.73rem', color: 'var(--ink-muted)', marginTop: '4px' }}>
                    {formatDisplayDate(sess.scheduledDateLocal)} · {formatHumanDuration(sess.totalDurationSec)}
                    {firstSeg && lastSeg
                      ? ` · ${formatSecondsClock(firstSeg.startSec)}–${formatSecondsClock(lastSeg.endSec)}`
                      : ''}
                    {cp ? ` · Paused at ${formatSecondsClock(cp.positionSec)}` : ''}
                  </div>
                </div>
                <MeButton
                  variant={sess.state === 'completed' ? 'ghost' : 'learn'}
                  size="sm"
                  disabled={needsRepair}
                  onClick={() => onOpenSession(sess)}
                >
                  {sess.state === 'completed'
                    ? 'Review'
                    : cp
                    ? 'Resume'
                    : sess.state === 'upcoming'
                    ? 'Study Early'
                    : 'Open'}
                </MeButton>
              </div>
            );
          })}
        </div>

        {/* Course Notes Drawer */}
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
          <div className="type-title" style={{ fontSize: '1.02rem' }}>
            Study Notes ({course.notes.length})
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <input
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder="Note heading"
              style={{
                padding: '9px 11px',
                borderRadius: '9px',
                border: '1px solid var(--border-strong)',
                background: 'var(--surface-sunken)',
                color: 'var(--ink-primary)',
                fontSize: '0.85rem',
              }}
            />
            <textarea
              rows={3}
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              placeholder="Write timestamped study notes..."
              style={{
                padding: '9px 11px',
                borderRadius: '9px',
                border: '1px solid var(--border-strong)',
                background: 'var(--surface-sunken)',
                color: 'var(--ink-primary)',
                fontSize: '0.85rem',
              }}
            />
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input
                type="number"
                min={0}
                value={noteAnchorMin}
                onChange={(e) => setNoteAnchorMin(e.target.value)}
                placeholder="Minute"
                style={{
                  width: '104px',
                  padding: '7px 9px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  background: 'var(--surface-sunken)',
                  color: 'var(--ink-primary)',
                  fontSize: '0.8rem',
                }}
              />
              <MeButton
                variant="secondary"
                size="sm"
                disabled={savingNote || (!noteTitle.trim() && !noteBody.trim())}
                onClick={() => void handleSaveNote()}
              >
                {savingNote ? 'Saving...' : 'Add Note'}
              </MeButton>
            </div>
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
      </div>
    </div>
  );
};
