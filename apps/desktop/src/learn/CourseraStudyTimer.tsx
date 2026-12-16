import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CourseraCourseAggregateDto,
  CourseraSessionStatus,
  CourseraStudySessionDto,
} from '@me/contracts';
import {
  finishCourseraSession,
  getCourseraActiveTimerState,
  pauseCourseraSession,
  resumeCourseraSession,
  startCourseraSession,
  switchCourseraActiveLesson,
} from './courseraApi';
import { toUserFriendlyError } from './learningApi';

export interface CourseraStudyTimerProps {
  readonly courseId: string;
  readonly session: CourseraStudySessionDto;
  readonly disabled?: boolean;
  readonly onStart?: () => void;
  readonly onLessonFocusChange?: (lessonId: string) => void;
  readonly onRunningChange?: (running: boolean) => void;
  readonly onCourseUpdated?: (course: CourseraCourseAggregateDto) => void;
  readonly onSaved?: () => void | Promise<void>;
  readonly sessionLabel?: string;
  readonly sessionDateLabel?: string;
}

function formatTimer(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function nextCheckpointId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function isTerminalStatus(status: CourseraSessionStatus): boolean {
  return status === 'completed' || status === 'partial' || status === 'cancelled';
}

export const CourseraStudyTimer: React.FC<CourseraStudyTimerProps> = ({
  courseId,
  session,
  disabled = false,
  onStart,
  onLessonFocusChange,
  onRunningChange,
  onCourseUpdated,
  onSaved,
  sessionLabel,
  sessionDateLabel,
}) => {
  const [status, setStatus] = useState<CourseraSessionStatus>(session.status);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(session.actualElapsedSeconds);
  const [activeLessonId, setActiveLessonId] = useState<string | null>(
    session.activeLessonId ?? session.allocations[0]?.lessonId ?? session.lessonIds[0] ?? null
  );
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setStatus(session.status);
    setElapsedSeconds((prev) =>
      session.status === 'running'
        ? Math.max(prev, session.actualElapsedSeconds)
        : session.actualElapsedSeconds
    );
    setActiveLessonId(
      session.activeLessonId ?? session.allocations[0]?.lessonId ?? session.lessonIds[0] ?? null
    );
  }, [
    session.id,
    session.status,
    session.actualElapsedSeconds,
    session.activeLessonId,
    session.allocations,
    session.lessonIds,
  ]);

  useEffect(() => {
    onRunningChange?.(status === 'running');
  }, [status, onRunningChange]);

  // Synchronize live display from the authoritative Rust CourseraTimerService clock.
  // Rust owns the unbiased monotonic clock, sleep exclusion, and 5-second checkpoints,
  // so navigating across ME workspaces never interrupts or pauses an active study timer.
  const syncActiveTimerSnapshot = useCallback(async () => {
    try {
      const snap = await getCourseraActiveTimerState();
      if (!mountedRef.current || !snap || snap.sessionId !== session.id) return;
      setElapsedSeconds(Math.max(0, snap.elapsedSeconds));
      if (snap.activeLessonId) {
        setActiveLessonId(snap.activeLessonId);
      }
      if (snap.state !== status) {
        setStatus(snap.state);
      }
    } catch {
      // Transient IPC lookup failure must not clear valid local display state.
    }
  }, [session.id, status]);

  useEffect(() => {
    if (status !== 'running') return;
    void syncActiveTimerSnapshot();
    const id = window.setInterval(() => {
      void syncActiveTimerSnapshot();
    }, 1000);
    return () => window.clearInterval(id);
  }, [status, syncActiveTimerSnapshot]);

  const applyUpdatedCourse = useCallback(
    async (updated: CourseraCourseAggregateDto) => {
      if (!mountedRef.current) return;
      const freshSession = updated.sessions.find((item) => item.id === session.id);
      if (freshSession) {
        setStatus(freshSession.status);
        setElapsedSeconds(freshSession.actualElapsedSeconds);
        setActiveLessonId(
          freshSession.activeLessonId ??
            freshSession.allocations[0]?.lessonId ??
            freshSession.lessonIds[0] ??
            null
        );
      }
      onCourseUpdated?.(updated);
      await onSaved?.();
    },
    [session.id, onCourseUpdated, onSaved]
  );

  const handleStartOrResume = async () => {
    if (disabled || busy || isTerminalStatus(status)) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated =
        status === 'paused' || status === 'interrupted'
          ? await resumeCourseraSession({
              courseId,
              sessionId: session.id,
              checkpointId: nextCheckpointId('resume'),
            })
          : await startCourseraSession({
              courseId,
              sessionId: session.id,
              initialLessonId: activeLessonId,
              checkpointId: nextCheckpointId('start'),
            });
      await applyUpdatedCourse(updated);
      onStart?.();
    } catch (err) {
      if (mountedRef.current) {
        setErrorMsg(toUserFriendlyError(err));
      }
    } finally {
      if (mountedRef.current) {
        setBusy(false);
      }
    }
  };

  const handlePause = async () => {
    if (busy || status !== 'running') return;
    setBusy(true);
    setErrorMsg(null);
    try {
      // Pass 0 when active in Rust so CourseraTimerService uses its authoritative unbiased elapsed time.
      const updated = await pauseCourseraSession({
        courseId,
        sessionId: session.id,
        cumulativeElapsedSeconds: 0,
        checkpointId: nextCheckpointId('pause'),
      });
      await applyUpdatedCourse(updated);
    } catch (err) {
      if (mountedRef.current) {
        setErrorMsg(toUserFriendlyError(err));
      }
    } finally {
      if (mountedRef.current) {
        setBusy(false);
      }
    }
  };

  const handleFinish = async () => {
    if (busy || isTerminalStatus(status)) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated = await finishCourseraSession({
        courseId,
        sessionId: session.id,
        cumulativeElapsedSeconds: status === 'running' ? 0 : elapsedSeconds,
        checkpointId: nextCheckpointId('finish'),
      });
      await applyUpdatedCourse(updated);
    } catch (err) {
      if (mountedRef.current) {
        setErrorMsg(toUserFriendlyError(err));
      }
    } finally {
      if (mountedRef.current) {
        setBusy(false);
      }
    }
  };

  const handleSwitchLesson = async (lessonId: string) => {
    if (busy || lessonId === activeLessonId || isTerminalStatus(status)) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated = await switchCourseraActiveLesson({
        courseId,
        sessionId: session.id,
        lessonId,
        checkpointId: nextCheckpointId('switch'),
      });
      await applyUpdatedCourse(updated);
      onLessonFocusChange?.(lessonId);
    } catch (err) {
      if (mountedRef.current) {
        setErrorMsg(toUserFriendlyError(err));
      }
    } finally {
      if (mountedRef.current) {
        setBusy(false);
      }
    }
  };

  const targetSeconds = Math.max(60, session.durationMinutes * 60);
  const progressPct = Math.min(100, Math.round((elapsedSeconds / targetSeconds) * 100));
  const targetReached = elapsedSeconds >= targetSeconds;
  const remainingSeconds = Math.max(0, targetSeconds - elapsedSeconds);
  const extraSeconds = Math.max(0, elapsedSeconds - targetSeconds);

  const allocationItems = useMemo(() => {
    if (session.allocations.length > 0) {
      return session.allocations.map((alloc, index) => ({
        lessonId: alloc.lessonId,
        title: alloc.lessonTitle || session.lessonTitles[index] || `Activity ${index + 1}`,
        allocatedMinutes: alloc.allocatedMinutes,
        loggedSeconds: alloc.recordedStudySeconds,
      }));
    }
    return session.lessonIds.map((lessonId, index) => ({
      lessonId,
      title: session.lessonTitles[index] ?? `Activity ${index + 1}`,
      allocatedMinutes: null as number | null,
      loggedSeconds: 0,
    }));
  }, [session.allocations, session.lessonIds, session.lessonTitles]);

  const statusBadge =
    status === 'running'
      ? 'Studying now'
      : status === 'paused'
        ? 'Paused'
        : status === 'interrupted'
          ? 'Interrupted — resume ready'
          : status === 'completed'
            ? 'Target achieved'
            : status === 'partial'
              ? 'Finished (partial target)'
              : status === 'missed'
                ? 'Missed — resume or recover'
                : status === 'cancelled'
                  ? 'Cancelled'
                  : session.isOverdue
                    ? 'Missed session'
                    : 'Scheduled';

  const canFinish =
    !disabled &&
    !isTerminalStatus(status) &&
    (status === 'running' || status === 'paused' || status === 'interrupted' || elapsedSeconds > 0);

  return (
    <section
      className="me-coursera-timer-card"
      data-testid="coursera-study-timer"
      aria-label="Coursera study session timer"
    >
      <div className="me-coursera-timer-heading">
        <div>
          <span className="me-coursera-timer-eyebrow">
            {sessionLabel ?? "TODAY'S STUDY SESSION"}
            {sessionDateLabel ? ` · ${sessionDateLabel}` : ''}
          </span>
          <h3>
            Session {String(session.sessionNumber).padStart(2, '0')} ·{' '}
            {session.lessonTitles.join(', ') || 'Coursera study block'}
          </h3>
          <p>
            Daily target: {session.durationMinutes} min · Background checkpoints save automatically every 5 seconds.
          </p>
        </div>
        <span
          className={`me-coursera-timer-state${
            status === 'running'
              ? ' is-running'
              : status === 'completed'
                ? ' is-finished'
                : ''
          }`}
        >
          {statusBadge}
        </span>
      </div>

      <div className="me-coursera-timer-readout">
        <strong>{formatTimer(elapsedSeconds)}</strong>
        <span>/ {formatTimer(targetSeconds)}</span>
      </div>

      <div className="me-coursera-timer-track" aria-hidden="true">
        <span style={{ width: `${progressPct}%` }} />
      </div>

      <div className="me-coursera-timer-meta">
        <span>
          {targetReached
            ? extraSeconds > 0
              ? `Daily target achieved · +${formatTimer(extraSeconds)} extra study`
              : 'Daily target achieved'
            : `${formatTimer(remainingSeconds)} left to reach today's target`}
        </span>
        <span>{progressPct}%</span>
      </div>

      {allocationItems.length > 1 && !isTerminalStatus(status) && (
        <div
          style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}
          aria-label="Focus activity inside this session"
        >
          <span className="me-coursera-timer-note" style={{ marginRight: '4px' }}>
            Active lesson:
          </span>
          {allocationItems.map((item) => {
            const isCurrent = item.lessonId === activeLessonId;
            return (
              <button
                key={item.lessonId}
                type="button"
                disabled={busy}
                onClick={() => void handleSwitchLesson(item.lessonId)}
                className={isCurrent ? 'me-coursera-timer-primary' : 'me-coursera-timer-secondary'}
                style={{ minHeight: '28px', padding: '4px 10px', fontSize: '0.74rem' }}
              >
                {item.title}
                {item.loggedSeconds > 0 ? ` (${Math.floor(item.loggedSeconds / 60)}m)` : ''}
              </button>
            );
          })}
        </div>
      )}

      <div className="me-coursera-timer-actions">
        {!isTerminalStatus(status) && status !== 'running' && (
          <button
            type="button"
            className="me-coursera-timer-primary"
            disabled={disabled || busy}
            onClick={() => void handleStartOrResume()}
          >
            {status === 'paused' || status === 'interrupted'
              ? 'Resume Study'
              : elapsedSeconds > 0
                ? 'Resume Study'
                : 'Start Study'}
          </button>
        )}

        {status === 'running' && (
          <button
            type="button"
            className="me-coursera-timer-secondary"
            disabled={busy}
            onClick={() => void handlePause()}
          >
            Pause Timer
          </button>
        )}

        {canFinish && (
          <button
            type="button"
            className={targetReached ? 'me-coursera-timer-primary' : 'me-coursera-timer-secondary'}
            disabled={busy}
            onClick={() => void handleFinish()}
          >
            {targetReached ? 'Finish Session (Target Met)' : 'Finish Session (Partial Target)'}
          </button>
        )}
      </div>

      {disabled && !isTerminalStatus(status) && (
        <p className="me-coursera-timer-note">
          Confirm access to this course in Coursera above before starting the timer.
        </p>
      )}

      {status === 'completed' && (
        <p className="me-coursera-timer-success">
          Session completed ({formatTimer(elapsedSeconds)} recorded). Mark individual lessons complete in ME only when finished in Coursera.
        </p>
      )}

      {status === 'partial' && (
        <p className="me-coursera-timer-note">
          Session ended early ({formatTimer(elapsedSeconds)} recorded · partial target). Remaining lesson work stays ready for your next session.
        </p>
      )}

      {errorMsg && <p className="me-coursera-timer-error">{errorMsg}</p>}
    </section>
  );
};
