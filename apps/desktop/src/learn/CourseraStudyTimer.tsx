import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { CourseraStudySessionDto } from '@me/contracts';
import { advanceCourseraTimerClock } from '@me/learn';
import { addPlanElapsed } from '../plan/planApi';

type TimerStatus = 'idle' | 'running' | 'paused' | 'finished';

// Serialize elapsed-time writes across quick route changes/remounts so a pending
// flush cannot be credited twice by a newly mounted timer component.
const persistedSecondsByPlanBlock = new Map<string, number>();
let courseraPlanFlushQueue: Promise<void> = Promise.resolve();

interface TimerState {
  elapsedSeconds: number;
  status: TimerStatus;
  lastTickAtMs?: number;
}

interface CourseraStudyTimerProps {
  readonly courseId: string;
  readonly session: CourseraStudySessionDto;
  readonly disabled?: boolean;
  readonly onStart?: () => void;
  readonly onRunningChange?: (running: boolean) => void;
  readonly onSaved?: () => void | Promise<void>;
  readonly sessionLabel?: string;
  readonly sessionDateLabel?: string;
}

function formatTimer(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const remainder = safe % 60;
  return [hours, minutes, remainder].map((part) => String(part).padStart(2, '0')).join(':');
}

function readTimerState(key: string, databaseSeconds: number): TimerState {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { elapsedSeconds: Math.max(0, databaseSeconds), status: 'idle' };
    const parsed = JSON.parse(raw) as Partial<TimerState>;
    const validStatus: TimerStatus =
      parsed.status === 'running' || parsed.status === 'paused' || parsed.status === 'finished'
        ? parsed.status
        : 'idle';
    return {
      elapsedSeconds: Math.max(databaseSeconds, Number.isFinite(parsed.elapsedSeconds) ? Number(parsed.elapsedSeconds) : 0),
      // Never resume a running clock after a crash/restart. Recover its saved seconds, then pause.
      status: validStatus === 'running' ? 'paused' : validStatus,
    };
  } catch {
    return { elapsedSeconds: Math.max(0, databaseSeconds), status: 'idle' };
  }
}

export const CourseraStudyTimer: React.FC<CourseraStudyTimerProps> = ({
  courseId,
  session,
  disabled = false,
  onStart,
  onRunningChange,
  onSaved,
  sessionLabel = "TODAY'S STUDY SESSION",
  sessionDateLabel,
}) => {
  const storageKey = `me.coursera.study-timer.v1:${courseId}:${session.id}`;
  const [timer, setTimer] = useState<TimerState>(() =>
    readTimerState(storageKey, session.actualElapsedSeconds)
  );
  const [error, setError] = useState<string | null>(null);
  const stateRef = useRef(timer);
  const mountedRef = useRef(true);
  const persistedSecondsRef = useRef(Math.max(0, session.actualElapsedSeconds));
  const flushRef = useRef<Promise<void> | null>(null);
  const recoveredRef = useRef(false);

  const persist = useCallback((next: TimerState) => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // SQLCipher remains the durable source of truth for already-flushed seconds.
    }
  }, [storageKey]);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    stateRef.current = timer;
    persist(timer);
  }, [timer, persist]);

  useEffect(() => {
    persistedSecondsRef.current = Math.max(persistedSecondsRef.current, session.actualElapsedSeconds);
    if (session.planBlockId) {
      persistedSecondsByPlanBlock.set(
        session.planBlockId,
        Math.max(persistedSecondsByPlanBlock.get(session.planBlockId) ?? 0, session.actualElapsedSeconds)
      );
    }
    setTimer((previous) => ({
      ...previous,
      elapsedSeconds: Math.max(previous.elapsedSeconds, session.actualElapsedSeconds),
    }));
  }, [session.actualElapsedSeconds]);

  const flushPending = useCallback(async (requestedTarget?: number) => {
    const target = Math.max(
      persistedSecondsRef.current,
      Math.floor(requestedTarget ?? stateRef.current.elapsedSeconds)
    );
    if (target <= persistedSecondsRef.current) return;
    if (!session.planBlockId) {
      throw new Error('This study block is no longer linked to ME Plan. Rebuild your study schedule to save time.');
    }

    if (flushRef.current) await flushRef.current;
    const planBlockId = session.planBlockId;
    const operation = courseraPlanFlushQueue.then(async () => {
      persistedSecondsRef.current = Math.max(
        persistedSecondsRef.current,
        persistedSecondsByPlanBlock.get(planBlockId) ?? 0
      );
      while (persistedSecondsRef.current < target) {
        const chunk = Math.min(60, target - persistedSecondsRef.current);
        await addPlanElapsed(planBlockId, chunk);
        persistedSecondsRef.current += chunk;
        persistedSecondsByPlanBlock.set(planBlockId, persistedSecondsRef.current);
      }
    });
    courseraPlanFlushQueue = operation.catch(() => undefined);
    flushRef.current = operation;
    try {
      await operation;
      setError(null);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Study time could not be saved.';
      if (mountedRef.current) setError(message);
      throw reason;
    } finally {
      if (flushRef.current === operation) flushRef.current = null;
    }
  }, [session.planBlockId]);

  useEffect(() => {
    if (recoveredRef.current) return;
    recoveredRef.current = true;
    if (timer.elapsedSeconds > session.actualElapsedSeconds) {
      onRunningChange?.(true);
      void flushPending(timer.elapsedSeconds)
        .then(() => onRunningChange?.(false))
        .catch(() => undefined);
    }
  }, [flushPending, onRunningChange, session.actualElapsedSeconds, timer.elapsedSeconds]);

  useEffect(() => {
    if (timer.status !== 'running') return;
    const interval = window.setInterval(() => {
      const now = Date.now();
      setTimer((previous) => {
        if (previous.status !== 'running') return previous;
        const clock = advanceCourseraTimerClock(
          previous.elapsedSeconds,
          previous.lastTickAtMs ?? now,
          now
        );
        return { ...previous, ...clock };
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [timer.status]);

  useEffect(() => {
    if (timer.status !== 'running') return;
    const interval = window.setInterval(() => {
      void flushPending().catch(() => undefined);
    }, 15_000);
    return () => window.clearInterval(interval);
  }, [flushPending, timer.status]);

  const pauseAndFlush = useCallback(async (nextStatus: 'paused' | 'finished', notify = true) => {
    const current = stateRef.current;
    if (current.status !== 'running' && current.status !== 'paused' && current.status !== 'finished') return;
    const elapsedSeconds = current.status === 'running' && current.lastTickAtMs != null
      ? advanceCourseraTimerClock(current.elapsedSeconds, current.lastTickAtMs, Date.now()).elapsedSeconds
      : current.elapsedSeconds;
    const next: TimerState = { elapsedSeconds, status: nextStatus };
    stateRef.current = next;
    setTimer(next);
    persist(next);
    try {
      await flushPending(next.elapsedSeconds);
      onRunningChange?.(false);
      if (notify) await onSaved?.();
    } catch {
      // The pending delta remains in local storage and is retried when the view opens.
    }
  }, [flushPending, onRunningChange, onSaved, persist]);

  useEffect(() => {
    const handlePageHide = () => {
      const current = stateRef.current;
      if (current.status !== 'running') return;
      const elapsedSeconds = current.lastTickAtMs != null
        ? advanceCourseraTimerClock(current.elapsedSeconds, current.lastTickAtMs, Date.now()).elapsedSeconds
        : current.elapsedSeconds;
      const next: TimerState = { elapsedSeconds, status: 'paused' };
      stateRef.current = next;
      persist(next);
      void flushPending(next.elapsedSeconds)
        .then(() => onRunningChange?.(false))
        .catch(() => undefined);
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
      handlePageHide();
    };
  }, [flushPending, onRunningChange, persist]);

  const start = () => {
    if (disabled) return;
    if (!session.planBlockId) {
      setError('This study block is no longer linked to ME Plan. Rebuild your study schedule.');
      return;
    }
    const next: TimerState = { ...stateRef.current, status: 'running', lastTickAtMs: Date.now() };
    stateRef.current = next;
    setTimer(next);
    setError(null);
    onRunningChange?.(true);
    onStart?.();
  };

  const targetSeconds = Math.max(60, session.durationMinutes * 60);
  const progress = Math.min(100, (timer.elapsedSeconds / targetSeconds) * 100);
  const remainingSeconds = Math.max(0, targetSeconds - timer.elapsedSeconds);
  const sessionTitle = session.lessonTitles[0] ?? 'Course study session';

  return (
    <section className="me-coursera-timer-card" data-testid="coursera-study-timer">
      <div className="me-coursera-timer-heading">
        <div>
          <span className="me-coursera-timer-eyebrow">{sessionLabel}</span>
          <h3>{sessionTitle}</h3>
          <p>{sessionDateLabel ? `${sessionDateLabel} · ` : ''}{session.durationMinutes} min target · {session.lessonIds.length} learning item{session.lessonIds.length === 1 ? '' : 's'}</p>
        </div>
        <span className={`me-coursera-timer-state is-${timer.status}`}>
          {timer.status === 'running' ? 'In progress' : timer.status === 'paused' ? 'Paused' : timer.status === 'finished' ? 'Finished' : 'Ready'}
        </span>
      </div>

      <div className="me-coursera-timer-readout" aria-live="off">
        <strong>{formatTimer(timer.elapsedSeconds)}</strong>
        <span>/ {formatTimer(targetSeconds)}</span>
      </div>
      <div className="me-coursera-timer-track" role="progressbar" aria-label="Daily study target" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}>
        <span style={{ width: `${progress}%` }} />
      </div>
      <div className="me-coursera-timer-meta">
        <span>{remainingSeconds > 0 ? `${formatTimer(remainingSeconds)} remaining` : 'Daily target reached'}</span>
        <span>{Math.round(progress)}%</span>
      </div>

      <div className="me-coursera-timer-actions">
        {timer.status === 'running' ? (
          <button type="button" className="me-coursera-timer-secondary" onClick={() => void pauseAndFlush('paused')}>
            Pause
          </button>
        ) : (
          <button type="button" className="me-coursera-timer-primary" disabled={disabled} onClick={start}>
            {disabled ? 'Confirm Coursera access first' : timer.elapsedSeconds > 0 ? 'Resume study' : 'Start today’s study'}
          </button>
        )}
        <button
          type="button"
          className="me-coursera-timer-secondary"
          disabled={timer.elapsedSeconds === 0 || timer.status === 'finished'}
          onClick={() => void pauseAndFlush('finished')}
        >
          Finish session
        </button>
      </div>

      {timer.elapsedSeconds >= targetSeconds && timer.status === 'running' && (
        <p className="me-coursera-timer-success">Your daily target is complete. Keep studying or finish this session.</p>
      )}
      {error && <p className="me-coursera-timer-error" role="alert">{error} Time remains saved locally and will retry on the next open.</p>}
      <p className="me-coursera-timer-note">ME records active study time in your encrypted Plan. Completing the timer does not mark the Coursera lesson complete.</p>
    </section>
  );
};
