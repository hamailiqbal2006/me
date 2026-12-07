import React, { useState } from 'react';
import type {
  LearningCourseAggregate,
  ScheduledLearningSession,
  WeekdayIndex,
} from '@me/contracts';
import {
  computeRemainingSourceBoundaries,
  formatSecondsClock,
  generateLearningSchedule,
  segmentOrderedVideos,
} from '@me/learn';
import { MeButton } from '../components/primitives/BrandAndButtons';
import {
  createLearningId,
  deleteCourseAtomic,
  deleteCourseContentRef,
  getLocalIanaTimezone,
  getLocalTodayDateString,
  regenerateFutureSessions,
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
  onCourseChanged,
  onCourseDeleted,
}) => {
  const [renaming, setRenaming] = useState(false);
  const [draftTitle, setDraftTitle] = useState(course.title);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editingPlan, setEditingPlan] = useState(false);
  const [planDailyMin, setPlanDailyMin] = useState(course.dailyTargetMinutes);
  const [planWeekdays, setPlanWeekdays] = useState<WeekdayIndex[]>([...course.selectedWeekdays]);
  const [planTime, setPlanTime] = useState(course.preferredStartTimeLocal);
  const [busyAction, setBusyAction] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Notes state
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [noteAnchorMin, setNoteAnchorMin] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const nextActionableSession =
    course.sessions.find((s) => s.state === 'in_progress' || s.state === 'ready') ??
    course.sessions.find((s) => s.state === 'missed' || s.state === 'upcoming');

  const handleRename = async () => {
    if (!draftTitle.trim()) return;
    setBusyAction(true);
    setErrorMsg(null);
    try {
      const updated = await updateCourseMetaOrStatus(course.id, { title: draftTitle.trim() });
      setRenaming(false);
      await onCourseChanged(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleStatus = async (status: LearningCourseAggregate['status']) => {
    setBusyAction(true);
    setErrorMsg(null);
    try {
      const updated = await updateCourseMetaOrStatus(course.id, { status });
      await onCourseChanged(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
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
      setErrorMsg(err instanceof Error ? err.message : String(err));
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
      const planned = segmentOrderedVideos(remainingSources, {
        dailyTargetMinutes: Math.max(1, planDailyMin),
        startSessionNumber: startNumber,
      });

      const generated = generateLearningSchedule(
        course.id,
        createLearningId('plan'),
        planned,
        {
          startDateLocal: getLocalTodayDateString(),
          selectedWeekdays: planWeekdays,
          preferredTimeLocal: planTime,
          timezoneId: course.timezoneId || getLocalIanaTimezone(),
        },
        {
          dailyMinutes: Math.max(1, planDailyMin),
          nowLocalDate: getLocalTodayDateString(),
        }
      );

      const updated = await regenerateFutureSessions(course.id, generated);
      setEditingPlan(false);
      await onCourseChanged(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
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
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingNote(false);
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    try {
      await deleteCourseContentRef(noteId);
      await onCourseChanged(course);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Top Bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <MeButton variant="secondary" size="sm" icon="previous" onClick={onBack}>
          All Courses
        </MeButton>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {nextActionableSession && (
            <MeButton
              variant="learn"
              size="sm"
              icon="play"
              onClick={() => onOpenSession(nextActionableSession)}
            >
              {course.checkpoints[nextActionableSession.id] ? 'Resume Study' : 'Start Next Session'}
            </MeButton>
          )}
          <MeButton
            variant="secondary"
            size="sm"
            onClick={() => setEditingPlan((v) => !v)}
          >
            {editingPlan ? 'Cancel Schedule Edit' : 'Adjust Schedule'}
          </MeButton>
          <MeButton
            variant="ghost"
            size="sm"
            onClick={() => setRenaming((v) => !v)}
          >
            Rename
          </MeButton>
          {course.status === 'active' && (
            <MeButton
              variant="ghost"
              size="sm"
              disabled={busyAction}
              onClick={() => void handleToggleStatus('paused')}
            >
              Pause
            </MeButton>
          )}
          {(course.status === 'paused' || course.status === 'archived') && (
            <MeButton
              variant="ghost"
              size="sm"
              disabled={busyAction}
              onClick={() => void handleToggleStatus('active')}
            >
              Resume Active
            </MeButton>
          )}
          {course.status !== 'archived' && (
            <MeButton
              variant="ghost"
              size="sm"
              disabled={busyAction}
              onClick={() => void handleToggleStatus('archived')}
            >
              Archive
            </MeButton>
          )}
          <MeButton
            variant="ghost"
            size="sm"
            onClick={() => setConfirmDelete((v) => !v)}
            style={{ color: 'var(--me-vermilion)' }}
          >
            Delete
          </MeButton>
        </div>
      </div>

      {/* Inline Rename or Delete Confirmation */}
      {renaming && (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <input
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            style={{
              flex: '1 1 260px',
              padding: '10px 12px',
              borderRadius: '10px',
              border: '1px solid var(--border-strong)',
              background: 'var(--surface-sunken)',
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
            Permanently delete <strong>{course.title}</strong> and all scheduled sessions & checkpoints?
          </span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <MeButton variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
              Cancel
            </MeButton>
            <MeButton variant="primary" size="sm" disabled={busyAction} onClick={() => void handleDelete()}>
              {busyAction ? 'Deleting...' : 'Confirm Delete'}
            </MeButton>
          </div>
        </div>
      )}

      {errorMsg && (
        <div style={{ color: 'var(--me-vermilion)', fontSize: '0.85rem' }}>{errorMsg}</div>
      )}

      {/* Hero Course Overview Card */}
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
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '14px', flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <div style={{ minWidth: 0, flex: '1 1 300px' }}>
            <div className="type-kicker" style={{ color: 'var(--accent-learn)' }}>
              {course.channelName} · {course.status.toUpperCase()} · {course.dailyTargetMinutes}M/DAY
            </div>
            <h2 className="type-title" style={{ margin: '6px 0 4px', fontSize: '1.5rem' }}>
              {course.title}
            </h2>
            <div className="type-mono" style={{ fontSize: '0.76rem', color: 'var(--ink-muted)', wordBreak: 'break-all' }}>
              {course.sourceUrl}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="type-title" style={{ fontSize: '1.8rem', color: 'var(--accent-learn)' }}>
              {course.completionPercent}%
            </div>
            <div className="type-mono" style={{ fontSize: '0.76rem', color: 'var(--ink-secondary)' }}>
              {course.completedSessionsCount}/{course.totalSessionsCount} sessions ·{' '}
              {formatSecondsClock(course.totalDurationSec)}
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
            Regenerate Uncompleted Sessions (Completed History Preserved)
          </div>
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span className="type-caption">Daily Minutes</span>
              <input
                type="number"
                min={1}
                max={240}
                value={planDailyMin}
                onChange={(e) => setPlanDailyMin(Math.max(1, Number.parseInt(e.target.value || '15', 10) || 15))}
                style={{
                  width: '90px',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  background: 'var(--surface-sunken)',
                }}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span className="type-caption">Preferred Time</span>
              <input
                type="time"
                value={planTime}
                onChange={(e) => setPlanTime(e.target.value)}
                style={{
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  background: 'var(--surface-sunken)',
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
              Regenerate Remaining Plan
            </MeButton>
          </div>
        </div>
      )}

      {/* Sessions & Study Notes Split */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
          gap: '20px',
          alignItems: 'start',
        }}
      >
        {/* Sessions List */}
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
            Scheduled Sessions ({course.sessions.length})
          </div>
          {course.sessions.map((sess) => {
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
                    <span style={{ fontWeight: 600, fontSize: '0.88rem' }}>{sess.title}</span>
                  </div>
                  <div className="type-mono" style={{ fontSize: '0.73rem', color: 'var(--ink-muted)', marginTop: '4px' }}>
                    {sess.scheduledDateLocal} ·{' '}
                    {firstSeg && lastSeg
                      ? `${formatSecondsClock(firstSeg.startSec)} -> ${formatSecondsClock(lastSeg.endSec)}`
                      : ''}
                    {cp ? ` · Checkpoint ${formatSecondsClock(cp.positionSec)}` : ''}
                  </div>
                </div>
                <MeButton
                  variant={sess.state === 'completed' ? 'ghost' : 'learn'}
                  size="sm"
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
            Course Notes & References ({course.notes.length})
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <input
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder="Note heading (e.g. Async State Machine)"
              style={{
                padding: '9px 11px',
                borderRadius: '9px',
                border: '1px solid var(--border-strong)',
                background: 'var(--surface-sunken)',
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
                fontSize: '0.85rem',
              }}
            />
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input
                type="number"
                min={0}
                value={noteAnchorMin}
                onChange={(e) => setNoteAnchorMin(e.target.value)}
                placeholder="Min anchor"
                style={{
                  width: '104px',
                  padding: '7px 9px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-strong)',
                  background: 'var(--surface-sunken)',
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
