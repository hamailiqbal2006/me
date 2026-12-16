import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { MeIcon } from '../icons/MeIcon';
import { isTauriRuntime, toUserFriendlyError } from '../learn/learningApi';
import {
  addDays,
  addPlanElapsed,
  clockValue,
  dateKey,
  deletePlanBlock,
  intersects,
  listPlanWindow,
  localDate,
  savePlanBlocks,
  setPlanCompleted,
  startAt,
  suggestions,
  timeLabel,
  weekStart,
  type PlanBlock,
  type PlanItem,
} from './planApi';
import { analyzeRoutine, planItemStatus, type RoutineIntelligence } from './planIntelligence';
import { buildPredictiveSchedule, type ForecastSlot } from './predictiveScheduling';
import './planWorkspace.css';

type Form = {
  id?: string;
  seriesId?: string | null;
  title: string;
  category: string;
  date: string;
  time: string;
  duration: number;
  repeat: 'none' | 'daily' | 'weekly';
  count: number;
};

const defaults = (day: Date, time = '09:00', category = 'Personal'): Form => ({
  title: '',
  category,
  date: dateKey(day),
  time,
  duration: 30,
  repeat: 'none',
  count: 4,
});

const fullDate = (day: Date) =>
  day.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
const shortDate = (day: Date) =>
  day.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const isExamReserved = (item: PlanItem) =>
  Boolean(item.lectureEndSec && item.endSec > item.lectureEndSec);

const statusLabel = (status: ReturnType<typeof planItemStatus>, isTrackingRunning: boolean) => {
  if (isTrackingRunning || status === 'in-progress') return 'Active';
  if (status === 'completed') return 'Completed';
  if (status === 'partial') return 'Partial target';
  if (status === 'missed') return 'Missed';
  if (status === 'exam-ready') return 'Exam ready';
  return 'Upcoming';
};

const elapsedLabel = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 60) {
    return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
  }
  if (minutes > 0) return `${minutes}m`;
  return `${Math.max(0, seconds)}s`;
};

const stopwatchLabel = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

const durationLabel = (item: PlanItem) => {
  const minutes = Math.max(1, Math.round((item.endSec - item.startSec) / 60));
  if (minutes >= 60 && minutes % 60 === 0) return `${minutes / 60}h`;
  if (minutes >= 60) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return `${minutes}m`;
};

export function PlanWorkspace({
  initialAdd,
  onOpenLearning,
  onChanged,
}: {
  initialAdd: boolean;
  onOpenLearning: (
    courseId: string,
    sessionId: string,
    state?: string | null,
    externalCourseId?: string | null,
    externalSessionId?: string | null
  ) => void;
  onChanged: () => void;
}) {
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [items, setItems] = useState<PlanItem[]>([]);
  const [historyItems, setHistoryItems] = useState<PlanItem[]>([]);
  const [forecastItems, setForecastItems] = useState<PlanItem[]>([]);
  const [forecastDuration, setForecastDuration] = useState(60);
  const [form, setForm] = useState<Form | null>(() => (initialAdd ? defaults(new Date()) : null));
  const [confirmDelete, setConfirmDelete] = useState<PlanItem | null>(null);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [alternatives, setAlternatives] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(Date.now());
  const requestRef = useRef(0);
  const trackingIdRef = useRef<string | null>(null);
  const trackingIntervalRef = useRef<number | null>(null);
  const trackingLastTickRef = useRef(0);
  const trackingPendingRef = useRef(0);
  const trackingFlushRef = useRef<Promise<void> | null>(null);
  const [trackingId, setTrackingId] = useState<string | null>(null);
  const [trackingRunning, setTrackingRunning] = useState(false);
  const [trackingElapsedSec, setTrackingElapsedSec] = useState(0);
  const [trackingBaseSec, setTrackingBaseSec] = useState(0);

  const weekFirst = useMemo(() => weekStart(selectedDate), [selectedDate]);
  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, index) => addDays(weekFirst, index)),
    [weekFirst]
  );
  const weekEnd = useMemo(() => addDays(weekFirst, 7), [weekFirst]);
  const today = useMemo(() => new Date(now), [now]);
  const todayKey = dateKey(today);
  const selectedKey = dateKey(selectedDate);
  const selectedIsToday = selectedKey === todayKey;

  const loadSchedule = useCallback(async () => {
    const request = ++requestRef.current;
    setLoading(true);
    setError('');
    try {
      if (!isTauriRuntime()) throw new Error('Plan requires the ME desktop application.');
      const visibleStart = Math.floor(weekFirst.getTime() / 1000);
      const visibleEnd = Math.floor(addDays(weekFirst, 35).getTime() / 1000);
      const historyEnd = Math.floor(Date.now() / 1000) + 1;
      const historyStart = historyEnd - 60 * 86400;
      const forecastStart = historyEnd - 1;
      const forecastToday = new Date(forecastStart * 1000);
      const forecastEnd = Math.floor(
        new Date(
          forecastToday.getFullYear(),
          forecastToday.getMonth(),
          forecastToday.getDate() + 7
        ).getTime() / 1000
      );
      const [nextItems, recentItems, nextWeekItems] = await Promise.all([
        listPlanWindow(visibleStart, visibleEnd),
        listPlanWindow(historyStart, historyEnd),
        listPlanWindow(forecastStart, forecastEnd),
      ]);
      if (request === requestRef.current) {
        setItems(nextItems);
        setHistoryItems(recentItems);
        setForecastItems(nextWeekItems);
      }
    } catch (reason) {
      if (request === requestRef.current) setError(toUserFriendlyError(reason));
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [weekFirst]);

  const flushTracking = useCallback(async (id: string) => {
    while (true) {
      if (trackingFlushRef.current) {
        await trackingFlushRef.current;
        continue;
      }
      const seconds = trackingPendingRef.current;
      if (seconds <= 0) return;
      trackingPendingRef.current = 0;
      const operation = addPlanElapsed(id, seconds);
      trackingFlushRef.current = operation;
      try {
        await operation;
      } catch (reason) {
        trackingPendingRef.current += seconds;
        throw reason;
      } finally {
        if (trackingFlushRef.current === operation) trackingFlushRef.current = null;
      }
    }
  }, []);

  const stopTracking = useCallback(
    async (refresh = true) => {
      const id = trackingIdRef.current;
      if (!id) return;
      if (trackingIntervalRef.current !== null) {
        window.clearInterval(trackingIntervalRef.current);
        trackingIntervalRef.current = null;
      }
      setTrackingRunning(false);
      try {
        await flushTracking(id);
        trackingIdRef.current = null;
        setTrackingId(null);
        setTrackingElapsedSec(0);
        setTrackingBaseSec(0);
        if (refresh) {
          onChanged();
          await loadSchedule();
        }
      } catch (reason) {
        setError(
          'Tracked time could not be saved. Resume the timer and pause again to retry. ' +
            toUserFriendlyError(reason)
        );
        throw reason;
      }
    },
    [flushTracking, loadSchedule, onChanged]
  );

  const startTracking = useCallback(
    async (item: PlanItem) => {
      if (item.completed || item.courseId || item.externalCourseId) return;
      if (trackingIdRef.current && trackingIdRef.current !== item.id) {
        try {
          await stopTracking(false);
        } catch {
          return;
        }
      }
      if (trackingIdRef.current === item.id && trackingIntervalRef.current !== null) {
        try {
          await stopTracking(true);
        } catch {
          /* Surface handled in stopTracking */
        }
        return;
      }
      if (trackingIdRef.current !== item.id) {
        trackingIdRef.current = item.id;
        trackingPendingRef.current = 0;
        setTrackingId(item.id);
        setTrackingElapsedSec(0);
        setTrackingBaseSec(item.actualElapsedSec);
      }
      trackingLastTickRef.current = performance.now();
      setTrackingRunning(true);
      const id = item.id;
      trackingIntervalRef.current = window.setInterval(() => {
        const current = performance.now();
        const elapsed = Math.floor((current - trackingLastTickRef.current) / 1000);
        if (elapsed < 1) return;
        const credited = Math.min(elapsed, 2);
        trackingLastTickRef.current = current;
        trackingPendingRef.current += credited;
        setTrackingElapsedSec((value) => value + credited);
        if (trackingPendingRef.current >= 5) {
          void flushTracking(id).catch((reason) => setError(toUserFriendlyError(reason)));
        }
      }, 1000);
    },
    [flushTracking, stopTracking]
  );

  useEffect(() => {
    const pauseWhenHidden = () => {
      if (document.visibilityState === 'hidden' && trackingIdRef.current) {
        void stopTracking(false).catch(() => undefined);
      }
    };
    document.addEventListener('visibilitychange', pauseWhenHidden);
    return () => document.removeEventListener('visibilitychange', pauseWhenHidden);
  }, [stopTracking]);

  useEffect(() => {
    return () => {
      const id = trackingIdRef.current;
      if (trackingIntervalRef.current !== null) window.clearInterval(trackingIntervalRef.current);
      trackingIntervalRef.current = null;
      if (id) void flushTracking(id).catch(() => undefined);
    };
  }, [flushTracking]);

  useEffect(() => {
    void loadSchedule();
    return () => {
      requestRef.current += 1;
    };
  }, [loadSchedule]);

  useEffect(() => {
    const clock = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(clock);
  }, []);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'hidden') {
        void loadSchedule();
      }
    };
    const interval = window.setInterval(refresh, 5 * 60 * 1000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [loadSchedule]);

  const weekItems = useMemo(() => {
    const start = Math.floor(weekFirst.getTime() / 1000);
    const end = Math.floor(weekEnd.getTime() / 1000);
    return items.filter((item) => item.startSec >= start && item.startSec < end);
  }, [items, weekFirst, weekEnd]);

  const selectedItems = useMemo(
    () =>
      items
        .filter((item) => dateKey(new Date(item.startSec * 1000)) === selectedKey)
        .sort((a, b) => a.startSec - b.startSec),
    [items, selectedKey]
  );

  const routine: RoutineIntelligence = useMemo(
    () => analyzeRoutine(historyItems, now),
    [historyItems, now]
  );

  const forecast = useMemo(
    () => buildPredictiveSchedule(historyItems, forecastItems, now, forecastDuration),
    [historyItems, forecastItems, now, forecastDuration]
  );

  const weekCompleted = weekItems.filter((item) => planItemStatus(item, now) === 'completed').length;
  const selectedCompleted = selectedItems.filter(
    (item) => planItemStatus(item, now) === 'completed'
  ).length;
  const selectedMissed = selectedItems.filter(
    (item) => planItemStatus(item, now) === 'missed'
  ).length;
  const weekLabel = `${shortDate(weekDays[0])} — ${shortDate(weekDays[6])}`;

  const moveWeek = (direction: number) =>
    setSelectedDate((current) => addDays(current, direction * 7));

  const openForm = (day: Date, time = '09:00', category = 'Personal') => {
    setForm(defaults(day, time, category));
    setFormError('');
    setAlternatives([]);
  };

  const useForecastSlot = (slot: ForecastSlot) => {
    const day = new Date(slot.startSec * 1000);
    setSelectedDate(day);
    setForm({
      ...defaults(day, clockValue(slot.startSec), 'Personal'),
      duration: slot.durationMinutes,
    });
    setFormError('');
    setAlternatives([]);
  };

  const edit = async (item: PlanItem) => {
    if (trackingIdRef.current === item.id) {
      try {
        await stopTracking(false);
      } catch {
        return;
      }
    }
    setSelectedDate(new Date(item.startSec * 1000));
    setForm({
      id: item.id,
      seriesId: item.seriesId,
      title: item.title,
      category: item.category,
      date: dateKey(new Date(item.startSec * 1000)),
      time: clockValue(item.startSec),
      duration: Math.max(1, Math.round((item.endSec - item.startSec) / 60)),
      repeat: 'none',
      count: 1,
    });
    setFormError('');
    setAlternatives([]);
  };

  const change = (patch: Partial<Form>) => {
    setForm((current) => (current ? { ...current, ...patch } : current));
    setFormError('');
    setAlternatives([]);
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form || busy) return;
    setBusy(true);
    setFormError('');
    setAlternatives([]);
    try {
      if (
        !form.title.trim() ||
        !form.category.trim() ||
        !Number.isInteger(form.duration) ||
        form.duration < 1 ||
        form.duration > 1440
      ) {
        throw new Error('Enter an activity, category and duration from 1 to 1440 minutes.');
      }
      const count = form.id || form.repeat === 'none' ? 1 : form.count;
      if (!Number.isInteger(count) || count < 1 || count > 52) {
        throw new Error('Choose between 1 and 52 occurrences.');
      }
      const seriesId = form.seriesId ?? (count > 1 ? crypto.randomUUID() : null);
      const blocks: PlanBlock[] = Array.from({ length: count }, (_, index) => {
        const day = addDays(localDate(form.date), index * (form.repeat === 'weekly' ? 7 : 1));
        const startSec = startAt(dateKey(day), form.time);
        return {
          id: form.id ?? crypto.randomUUID(),
          title: form.title.trim(),
          category: form.category.trim(),
          startSec,
          endSec: startSec + form.duration * 60,
          seriesId,
        };
      });
      const existing = await listPlanWindow(
        blocks[0].startSec - 86400,
        blocks[blocks.length - 1].endSec + 86400
      );
      const collision = blocks.find((block) =>
        existing.some(
          (item) => item.id !== block.id && item.dailyGoalDayEndSec===undefined && !(item.courseId && item.completed) && intersects(item, block)
        )
      );
      if (collision) {
        const clash = existing.find(
          (item) =>
            item.id !== collision.id &&
            item.dailyGoalDayEndSec===undefined &&
            !(item.courseId && item.completed) &&
            intersects(item, collision)
        );
        setAlternatives(suggestions(form.date, form.duration, existing, form.id));
        throw new Error(
          'Overlaps ' +
            (clash?.title ?? 'another commitment') +
            ' on ' +
            new Date(collision.startSec * 1000).toLocaleDateString('en-US', {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
            }) +
            '. Learning reservations include exam time.'
        );
      }
      await savePlanBlocks(blocks);
      const savedDate = localDate(form.date);
      setForm(null);
      setSelectedDate(savedDate);
      onChanged();
      await loadSchedule();
    } catch (reason) {
      setFormError(toUserFriendlyError(reason));
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (item: PlanItem) => {
    if (trackingIdRef.current === item.id) {
      try {
        await stopTracking(false);
      } catch {
        return;
      }
    }
    setBusy(true);
    setError('');
    try {
      await setPlanCompleted(item.id, !item.completed);
      onChanged();
      await loadSchedule();
    } catch (reason) {
      setError(toUserFriendlyError(reason));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!confirmDelete) return;
    if (trackingIdRef.current === confirmDelete.id) {
      try {
        await stopTracking(false);
      } catch {
        return;
      }
    }
    setBusy(true);
    setError('');
    try {
      await deletePlanBlock(confirmDelete.id);
      setConfirmDelete(null);
      onChanged();
      await loadSchedule();
    } catch (reason) {
      setError(toUserFriendlyError(reason));
    } finally {
      setBusy(false);
    }
  };

  const renderTask = (item: PlanItem) => {
    const status = planItemStatus(item, now);
    const learning = Boolean((item.courseId && item.sessionId) || item.externalCourseId);
    const isThisTracking = trackingId === item.id;
    const isRunning = isThisTracking && trackingRunning;
    const trackedSec = Math.max(
      item.actualElapsedSec,
      isThisTracking ? trackingBaseSec + trackingElapsedSec : 0
    );
    const effectiveStatus = isRunning ? 'in-progress' : status;

    return (
      <article
        className="me-plan-flow-task"
        data-status={effectiveStatus}
        data-tracking={isThisTracking ? (trackingRunning ? 'running' : 'paused') : 'none'}
        key={item.id}
      >
        <div className="me-plan-flow-time">
          <strong>{timeLabel(item.startSec)}</strong>
          <span>{timeLabel(item.endSec)}</span>
        </div>

        <div className="me-plan-flow-copy">
          <strong className="me-plan-flow-title">{item.title}</strong>
          <div className="me-plan-flow-submeta">
            <span
              className="me-plan-flow-category"
              data-kind={learning ? 'learning' : 'personal'}
            >
              {learning ? 'LEARNING' : item.category.toUpperCase()}
            </span>
            <span>{durationLabel(item)}</span>
            {isExamReserved(item) && <span>· Exam reserved</span>}
            {trackedSec > 0 && <span>· {elapsedLabel(trackedSec)} tracked</span>}
          </div>
        </div>

        <span className="me-plan-flow-status" data-status={effectiveStatus}>
          {isRunning
            ? `Active · ${stopwatchLabel(trackingElapsedSec)}`
            : item.courseraSessionStatus === 'partial'
              ? 'Partial target'
              : statusLabel(status, false)}
        </span>

        <div className="me-plan-flow-actions">
          {learning ? (
            <button
              type="button"
              className="me-plan-flow-action primary"
              data-learning="true"
              onClick={() =>
                onOpenLearning(
                  item.courseId ?? '',
                  item.sessionId ?? '',
                  item.state,
                  item.externalCourseId,
                  item.externalSessionId
                )
              }
            >
              {item.dailyGoalDayEndSec !== undefined ? 'Open course ↗' : 'Open session ↗'}
            </button>
          ) : (
            <>
              {!item.completed && (
                <button
                  type="button"
                  className="me-plan-flow-action primary"
                  aria-pressed={isRunning}
                  disabled={busy}
                  onClick={() => void startTracking(item)}
                >
                  {isThisTracking
                    ? trackingRunning
                      ? 'Pause'
                      : 'Resume'
                    : item.actualElapsedSec > 0
                      ? 'Track more'
                      : 'Start'}
                </button>
              )}
              <button
                type="button"
                className="me-plan-flow-action primary"
                disabled={busy}
                onClick={() => void toggle(item)}
              >
                {item.completed ? 'Undo' : 'Done'}
              </button>
              <button
                type="button"
                className="me-plan-flow-action"
                disabled={busy}
                onClick={() => void edit(item)}
              >
                Edit
              </button>
              <button
                type="button"
                className="me-plan-flow-action danger"
                disabled={busy}
                onClick={() => setConfirmDelete(item)}
              >
                Remove
              </button>
            </>
          )}
        </div>
      </article>
    );
  };

  const renderWeekDay = (day: Date) => {
    const key = dateKey(day);
    const temporal = key < todayKey ? 'past' : key > todayKey ? 'future' : 'today';
    const dayItems = weekItems.filter((item) => dateKey(new Date(item.startSec * 1000)) === key);
    const completed = dayItems.filter((item) => planItemStatus(item, now) === 'completed').length;
    const missed = dayItems.filter((item) => planItemStatus(item, now) === 'missed').length;

    const outcome =
      temporal === 'future' || dayItems.length === 0
        ? 'empty'
        : missed > 0
          ? 'missed'
          : completed === dayItems.length
            ? 'completed'
            : 'scheduled';

    return (
      <button
        type="button"
        className="me-plan-flow-day"
        data-selected={key === selectedKey}
        data-temporal={temporal}
        data-outcome={outcome}
        aria-pressed={key === selectedKey}
        key={key}
        onClick={() => setSelectedDate(day)}
      >
        <span className="me-plan-flow-weekday">
          {day.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase()}
        </span>
        <strong>{day.getDate()}</strong>
        <small>{dayItems.length > 0 ? `${completed}/${dayItems.length}` : '—'}</small>
      </button>
    );
  };

  return (
    <div className="me-plan-workspace">
      {/* A. HEADER */}
      <header className="me-plan-page-header">
        <div className="me-plan-header-copy">
          <p className="me-plan-eyebrow">ME. / YOUR TIME</p>
          <h1 className="me-plan-page-title">
            Plan<span>.</span>
          </h1>
        </div>
        <MeButton
          icon="add"
          data-testid="plan-add-activity-btn"
          onClick={() => openForm(selectedDate)}
        >
          Add activity
        </MeButton>
      </header>

      {/* B. WEEKLY TIMELINE */}
      <section className="me-plan-flow-weekbar" aria-label="Weekly schedule">
        <div className="me-plan-flow-weekbar-head">
          <div className="me-plan-flow-week-heading">
            <span className="me-plan-eyebrow">YOUR WEEK</span>
            <h2>{weekLabel}</h2>
          </div>

          <div className="me-plan-flow-week-actions">
            {weekItems.length > 0 && (
              <span className="me-plan-flow-week-count">
                {weekCompleted}/{weekItems.length} completed
              </span>
            )}
            <div className="me-plan-flow-week-controls">
              <button
                type="button"
                aria-label="Previous week"
                onClick={() => moveWeek(-1)}
              >
                <MeIcon name="previous" size={14} />
              </button>
              <button type="button" aria-label="Next week" onClick={() => moveWeek(1)}>
                <MeIcon name="next" size={14} />
              </button>
              <button type="button" onClick={() => setSelectedDate(new Date())}>
                Today
              </button>
            </div>
          </div>
        </div>

        <div className="me-plan-flow-weekdays">{weekDays.map(renderWeekDay)}</div>
      </section>

      {/* C. DAILY SCHEDULE — MAIN FOCUS */}
      <section className="me-plan-flow-agenda" aria-label="Selected day schedule">
        <header className="me-plan-flow-day-head">
          <div>
            <span className="me-plan-eyebrow">
              {selectedIsToday ? 'TODAY' : selectedKey < todayKey ? 'PAST DAY' : 'UPCOMING'}
            </span>
            <h2>{fullDate(selectedDate)}</h2>
          </div>

          <div className="me-plan-flow-day-counts">
            <span>
              <strong>{selectedItems.length}</strong> planned
            </span>
            {selectedItems.length > 0 && (
              <span data-status="completed">{selectedCompleted} completed</span>
            )}
            {selectedMissed > 0 && <span data-status="missed">{selectedMissed} missed</span>}
          </div>
        </header>

        {/* Discreet Predictive Scheduling Bar (natural, inline, non-dominant) */}
        {forecast.slots.length > 0 && (
          <section className="me-plan-flow-suggestion" aria-label="Suggested focus time">
            <div className="me-plan-flow-suggestion-info">
              <span className="me-plan-flow-suggestion-label">Next open window</span>
              <strong className="me-plan-flow-suggestion-slot">
                {forecast.slots[0].dayLabel} · {forecast.slots[0].timeLabel}
              </strong>
              <span className="me-plan-flow-suggestion-fit">
                {forecast.slots[0].durationMinutes}m
                {forecast.slots[0].score === null
                  ? ''
                  : ` · ${forecast.slots[0].score}% routine fit`}
              </span>
            </div>

            <div className="me-plan-flow-suggestion-controls">
              <select
                aria-label="Focus block duration"
                value={forecastDuration}
                onChange={(event) => setForecastDuration(Number(event.target.value))}
              >
                {[30, 45, 60, 90, 120].map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {minutes} min
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="me-plan-flow-suggestion-use"
                onClick={() => useForecastSlot(forecast.slots[0])}
              >
                Use window ↗
              </button>
            </div>
          </section>
        )}

        {error && (
          <div className="me-plan-flow-error" role="alert">
            <span>{error}</span>
            <button type="button" onClick={() => void loadSchedule()}>
              Retry
            </button>
          </div>
        )}

        {loading ? (
          <div className="me-plan-flow-empty" role="status">
            <strong>Loading day schedule…</strong>
          </div>
        ) : selectedItems.length > 0 ? (
          <div className="me-plan-flow-timeline">{selectedItems.map(renderTask)}</div>
        ) : (
          <div className="me-plan-flow-empty">
            <strong>No activities scheduled for this day.</strong>
            <button type="button" onClick={() => openForm(selectedDate)}>
              Add activity +
            </button>
          </div>
        )}
      </section>

      {/* Discreet Adaptive Routine Intelligence (collapsed by default) */}
      <details className="me-plan-flow-disclosure">
        <summary>
          <div className="me-plan-flow-disclosure-summary">
            <span className="me-plan-flow-disclosure-label">ROUTINE NOTES</span>
            <strong>
              {routine.completionRate === null
                ? 'Building baseline'
                : `${routine.completionRate}% completion rate`}
            </strong>
            {routine.bestWindow && <span>Best window {routine.bestWindow.label}</span>}
          </div>
        </summary>
        <div className="me-plan-flow-disclosure-content">
          <p>{routine.message}</p>
          <div className="me-plan-flow-insight-grid">
            <div>
              <span>BEST TIME</span>
              <strong>{routine.bestWindow ? routine.bestWindow.label : 'Learning'}</strong>
              {routine.bestWindow && <small>{routine.bestWindow.completionRate}% completion</small>}
            </div>
            <div>
              <span>STRONGEST DAY</span>
              <strong>{routine.bestDay ? routine.bestDay.label : 'Learning'}</strong>
              {routine.bestDay && <small>{routine.bestDay.completionRate}% completion</small>}
            </div>
            <div>
              <span>14-DAY TREND</span>
              <strong data-direction={routine.trend.direction}>
                {routine.trend.direction === 'improving'
                  ? `Improving +${routine.trend.deltaPoints} pts`
                  : routine.trend.direction === 'declining'
                    ? `Declining ${Math.abs(routine.trend.deltaPoints ?? 0)} pts`
                    : routine.trend.direction === 'steady'
                      ? 'Steady'
                      : 'Building baseline'}
              </strong>
              <small>{routine.trend.recentObservations} recent outcomes</small>
            </div>
            <div>
              <span>PLANNED VS ACTUAL</span>
              <strong>
                {routine.duration.trackedActivities >= 3
                  ? `${routine.duration.medianPlannedMinutes}m / ${routine.duration.medianActualMinutes}m`
                  : `${routine.duration.trackedActivities}/3 tracked`}
              </strong>
              <small>{routine.duration.message}</small>
            </div>
            <div>
              <span>WORKLOAD · 14 DAYS</span>
              <strong>
                {routine.workload.averagePlannedMinutes === null
                  ? 'Learning'
                  : `${elapsedLabel(routine.workload.averagePlannedMinutes * 60)} / active day`}
              </strong>
              <small>
                {routine.workload.peakDay
                  ? `Busiest: ${routine.workload.peakDay}`
                  : routine.workload.message}
              </small>
            </div>
          </div>
          {routine.recommendation && (
            <div className="me-plan-flow-routine-note">
              <span>{routine.recommendation}</span>
              {routine.bestWindow && (
                <button
                  type="button"
                  onClick={() => openForm(selectedDate, routine.bestWindow!.startTime, 'Personal')}
                >
                  Plan in {routine.bestWindow.label} ↗
                </button>
              )}
            </div>
          )}
        </div>
      </details>

      {/* Activity Creation / Editor Dialog */}
      {form && (
        <div
          className="me-plan-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy) setForm(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="me-plan-form-title"
            className="me-plan-editor"
          >
            <div className="me-plan-editor-heading">
              <div>
                <p className="me-plan-eyebrow">MAKE TIME FOR WHAT MATTERS</p>
                <h2 id="me-plan-form-title" className="type-workspace">
                  {form.id ? 'Edit activity' : 'New activity'}
                </h2>
              </div>
              <button
                type="button"
                className="me-plan-modal-close"
                aria-label="Close activity editor"
                onClick={() => setForm(null)}
                disabled={busy}
              >
                <MeIcon name="close" size={17} />
              </button>
            </div>

            <form onSubmit={save}>
              <label>
                Activity
                <input
                  autoFocus
                  required
                  maxLength={160}
                  data-testid="plan-title-input"
                  value={form.title}
                  onChange={(event) => change({ title: event.target.value })}
                  placeholder="What are you planning?"
                />
              </label>

              <label>
                Category
                <input
                  required
                  maxLength={64}
                  list="me-plan-categories"
                  value={form.category}
                  onChange={(event) => change({ category: event.target.value })}
                />
                <datalist id="me-plan-categories">
                  {[
                    'Personal',
                    'Work',
                    'Learning',
                    'Health',
                    'Faith',
                    'Routine',
                    'Entertainment',
                  ].map((category) => (
                    <option key={category} value={category} />
                  ))}
                </datalist>
              </label>

              <div className="me-plan-fields">
                <label>
                  Date
                  <input
                    type="date"
                    required
                    value={form.date}
                    onChange={(event) => change({ date: event.target.value })}
                  />
                </label>
                <label>
                  Start time
                  <input
                    type="time"
                    required
                    data-testid="plan-time-input"
                    value={form.time}
                    onChange={(event) => change({ time: event.target.value })}
                  />
                </label>
                <label>
                  Duration (minutes)
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    required
                    value={form.duration}
                    onChange={(event) => change({ duration: Number(event.target.value) })}
                  />
                </label>
              </div>

              {!form.id && (
                <div className="me-plan-fields">
                  <label>
                    Repeat
                    <select
                      value={form.repeat}
                      onChange={(event) =>
                        change({ repeat: event.target.value as Form['repeat'] })
                      }
                    >
                      <option value="none">Does not repeat</option>
                      <option value="daily">Every day</option>
                      <option value="weekly">Every week</option>
                    </select>
                  </label>
                  {form.repeat !== 'none' && (
                    <label>
                      Number of occurrences
                      <input
                        type="number"
                        min={1}
                        max={52}
                        value={form.count}
                        onChange={(event) => change({ count: Number(event.target.value) })}
                      />
                    </label>
                  )}
                </div>
              )}

              {form.id && form.seriesId && (
                <p className="me-plan-field-hint">
                  This changes this occurrence only. Other dates in the series stay unchanged.
                </p>
              )}

              <p className="me-plan-field-hint">
                Ends at{' '}
                {(() => {
                  try {
                    return timeLabel(startAt(form.date, form.time) + form.duration * 60);
                  } catch {
                    return '—';
                  }
                })()}
              </p>

              {formError && (
                <p role="alert" className="me-plan-error">
                  {formError}
                </p>
              )}

              {alternatives.length > 0 && (
                <div className="me-plan-suggestions">
                  <span>Available times:</span>
                  {alternatives.map((time) => (
                    <button key={time} type="button" onClick={() => change({ time })}>
                      {time}
                    </button>
                  ))}
                </div>
              )}

              <div className="me-plan-editor-actions">
                <MeButton
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setForm(null)}
                >
                  Cancel
                </MeButton>
                <MeButton
                  type="submit"
                  data-testid="plan-save-btn"
                  disabled={busy}
                >
                  {busy ? 'Saving…' : 'Save activity'}
                </MeButton>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {confirmDelete && (
        <div className="me-plan-modal-backdrop">
          <section
            className="me-plan-editor"
            role="alertdialog"
            aria-labelledby="me-plan-delete-title"
            aria-modal="true"
          >
            <p className="me-plan-eyebrow">REMOVE COMMITMENT</p>
            <h2 id="me-plan-delete-title" className="type-workspace">
              Delete {confirmDelete.title}?
            </h2>
            <p className="me-plan-field-hint">
              Only this occurrence will be removed. Other activities remain unchanged.
            </p>
            <div className="me-plan-editor-actions">
              <MeButton
                variant="secondary"
                onClick={() => setConfirmDelete(null)}
                disabled={busy}
              >
                Cancel
              </MeButton>
              <MeButton onClick={() => void remove()} disabled={busy}>
                Delete activity
              </MeButton>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
