import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { MeIcon } from '../icons/MeIcon';
import { isTauriRuntime, toUserFriendlyError } from '../learn/learningApi';
import {
  addDays, addPlanElapsed, clockValue, dateKey, deletePlanBlock, intersects, listPlanWindow,
  localDate, savePlanBlocks, setPlanCompleted, startAt, suggestions, timeLabel, weekStart,
  type PlanBlock, type PlanItem,
} from './planApi';
import { analyzeRoutine, planItemStatus, type RoutineIntelligence } from './planIntelligence';
import { buildPredictiveSchedule, type ForecastSlot } from './predictiveScheduling';
import { loadPlanCalendarEvents, type PlanCalendarEvent, type PlanEventSnapshot } from './planEvents';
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

const EMPTY_EVENTS: PlanEventSnapshot = { events: [], hijriByDate: {}, lastSyncedAt: null, stale: true, warnings: [] };
const defaults = (day: Date, time = '09:00', category = 'Personal'): Form => ({
  title: '', category, date: dateKey(day), time, duration: 30, repeat: 'none', count: 4,
});
const fullDate = (day: Date) => day.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
const shortDate = (day: Date) => day.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const isExamReserved = (item: PlanItem) => Boolean(item.lectureEndSec && item.endSec > item.lectureEndSec);
const statusLabel = (status: ReturnType<typeof planItemStatus>) => {
  if (status === 'in-progress') return 'In progress';
  if (status === 'exam-ready') return 'Exam ready';
  if (status === 'scheduled') return 'Upcoming';
  return status.charAt(0).toUpperCase() + status.slice(1);
};
const elapsedLabel = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 60) return Math.floor(minutes / 60) + 'h ' + String(minutes % 60).padStart(2, '0') + 'm';
  if (minutes > 0) return minutes + 'm';
  return Math.max(0, seconds) + 's';
};
const stopwatchLabel = (seconds: number) => String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
const durationLabel = (item: PlanItem) => {
  const minutes = Math.max(1, Math.round((item.endSec - item.startSec) / 60));
  if (minutes >= 60 && minutes % 60 === 0) return (minutes / 60) + 'h';
  if (minutes >= 60) return Math.floor(minutes / 60) + 'h ' + (minutes % 60) + 'm';
  return minutes + 'm';
};

export function PlanWorkspace({ initialAdd, onOpenLearning, onChanged }: {
  initialAdd: boolean;
  onOpenLearning: (courseId: string, sessionId: string, state?: string | null) => void;
  onChanged: () => void;
}) {
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [items, setItems] = useState<PlanItem[]>([]);
  const [historyItems, setHistoryItems] = useState<PlanItem[]>([]);
  const [forecastItems, setForecastItems] = useState<PlanItem[]>([]);
  const [forecastDuration, setForecastDuration] = useState(60);
  const [form, setForm] = useState<Form | null>(() => initialAdd ? defaults(new Date()) : null);
  const [confirmDelete, setConfirmDelete] = useState<PlanItem | null>(null);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [alternatives, setAlternatives] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(Date.now());
  const [eventsSnapshot, setEventsSnapshot] = useState<PlanEventSnapshot>(EMPTY_EVENTS);
  const [eventLoading, setEventLoading] = useState(false);
  const requestRef = useRef(0);
  const eventRequestRef = useRef(0);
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
  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(weekFirst, index)), [weekFirst]);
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
      const forecastEnd = Math.floor(new Date(forecastToday.getFullYear(), forecastToday.getMonth(), forecastToday.getDate() + 7).getTime() / 1000);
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

  const stopTracking = useCallback(async (refresh = true) => {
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
      setError('Tracked time could not be saved. Resume the timer and pause again to retry. ' + toUserFriendlyError(reason));
      throw reason;
    }
  }, [flushTracking, loadSchedule, onChanged]);

  const startTracking = useCallback(async (item: PlanItem) => {
    if (item.completed || item.courseId) return;
    if (trackingIdRef.current && trackingIdRef.current !== item.id) {
      try {
        await stopTracking(false);
      } catch {
        return;
      }
    }
    if (trackingIdRef.current === item.id && trackingIntervalRef.current !== null) {
      try { await stopTracking(true); } catch { /* The error is surfaced by stopTracking. */ }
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
  }, [flushTracking, stopTracking]);

  useEffect(() => {
    const pauseWhenHidden = () => {
      if (document.visibilityState === 'hidden' && trackingIdRef.current) {
        void stopTracking(false).catch(() => undefined);
      }
    };
    document.addEventListener('visibilitychange', pauseWhenHidden);
    return () => document.removeEventListener('visibilitychange', pauseWhenHidden);
  }, [stopTracking]);

  useEffect(() => () => {
    const id = trackingIdRef.current;
    if (trackingIntervalRef.current !== null) window.clearInterval(trackingIntervalRef.current);
    trackingIntervalRef.current = null;
    if (id) void flushTracking(id).catch(() => undefined);
  }, [flushTracking]);

  const loadEvents = useCallback(async (force = false) => {
    const request = ++eventRequestRef.current;
    setEventLoading(true);
    try {
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      const selectedEnd = addDays(weekFirst, 35);
      const currentEnd = addDays(todayStart, 35);
      const rangeStart = weekFirst < todayStart ? weekFirst : todayStart;
      const rangeEnd = selectedEnd > currentEnd ? selectedEnd : currentEnd;
      const next = await loadPlanCalendarEvents(rangeStart, rangeEnd, force);
      if (request === eventRequestRef.current) setEventsSnapshot(next);
    } catch {
      if (request === eventRequestRef.current) {
        setEventsSnapshot((previous) => ({ ...previous, stale: true, warnings: ['Public dates are temporarily unavailable.'] }));
      }
    } finally {
      if (request === eventRequestRef.current) setEventLoading(false);
    }
  }, [weekFirst]);

  useEffect(() => {
    void loadSchedule();
    return () => { requestRef.current += 1; };
  }, [loadSchedule]);

  useEffect(() => {
    void loadEvents(false);
    return () => { eventRequestRef.current += 1; };
  }, [loadEvents]);

  useEffect(() => {
    const clock = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(clock);
  }, []);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'hidden') {
        void loadSchedule();
        void loadEvents(false);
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
  }, [loadSchedule, loadEvents]);

  const weekItems = useMemo(() => {
    const start = Math.floor(weekFirst.getTime() / 1000);
    const end = Math.floor(weekEnd.getTime() / 1000);
    return items.filter((item) => item.startSec >= start && item.startSec < end);
  }, [items, weekFirst, weekEnd]);

  const selectedItems = useMemo(() => items
    .filter((item) => dateKey(new Date(item.startSec * 1000)) === selectedKey)
    .sort((a, b) => a.startSec - b.startSec), [items, selectedKey]);

  const upcomingItems = useMemo(() => {
    const nowSec = Math.floor(now / 1000);
    return items
      .filter((item) => item.endSec > nowSec && planItemStatus(item, now) !== 'completed')
      .sort((a, b) => a.startSec - b.startSec)
      .slice(0, 5);
  }, [items, now]);

  const selectedEvents = useMemo(
    () => eventsSnapshot.events.filter((event) => event.date === selectedKey),
    [eventsSnapshot.events, selectedKey],
  );

  const upcomingEvents = useMemo(() => {
    const endKey = dateKey(addDays(today, 35));
    return eventsSnapshot.events
      .filter((event) => event.date >= todayKey && event.date <= endKey)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 4);
  }, [eventsSnapshot.events, today, todayKey]);

  const routine: RoutineIntelligence = useMemo(
    () => analyzeRoutine(historyItems, now),
    [historyItems, now],
  );
  const forecast = useMemo(
    () => buildPredictiveSchedule(historyItems, forecastItems, now, forecastDuration),
    [historyItems, forecastItems, now, forecastDuration],
  );

  const weekCompleted = weekItems.filter((item) => planItemStatus(item, now) === 'completed').length;
  const weekMissed = weekItems.filter((item) => planItemStatus(item, now) === 'missed').length;
  const weekProgress = weekItems.length ? Math.round((weekCompleted / weekItems.length) * 100) : 0;
  const selectedCompleted = selectedItems.filter((item) => planItemStatus(item, now) === 'completed').length;
  const selectedMissed = selectedItems.filter((item) => planItemStatus(item, now) === 'missed').length;
  const weekLabel = shortDate(weekDays[0]) + ' — ' + shortDate(weekDays[6]);

  const moveWeek = (direction: number) => setSelectedDate((current) => addDays(current, direction * 7));
  const openForm = (day: Date, time = '09:00', category = 'Personal') => {
    setForm(defaults(day, time, category));
    setFormError('');
    setAlternatives([]);
  };

  const useForecastSlot = (slot: ForecastSlot) => {
    const day = new Date(slot.startSec * 1000);
    setSelectedDate(day);
    setForm({ ...defaults(day, clockValue(slot.startSec), 'Personal'), duration: slot.durationMinutes });
    setFormError('');
    setAlternatives([]);
  };

  const edit = async (item: PlanItem) => {
    if (trackingIdRef.current === item.id) {
      try { await stopTracking(false); } catch { return; }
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
    setForm((current) => current ? { ...current, ...patch } : current);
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
      if (!form.title.trim() || !form.category.trim() || !Number.isInteger(form.duration) || form.duration < 1 || form.duration > 1440) {
        throw new Error('Enter an activity, category and duration from 1 to 1440 minutes.');
      }
      const count = form.id || form.repeat === 'none' ? 1 : form.count;
      if (!Number.isInteger(count) || count < 1 || count > 52) throw new Error('Choose between 1 and 52 occurrences.');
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
      const existing = await listPlanWindow(blocks[0].startSec - 86400, blocks[blocks.length - 1].endSec + 86400);
      const collision = blocks.find((block) => existing.some((item) =>
        item.id !== block.id && !(item.courseId && item.completed) && intersects(item, block)));
      if (collision) {
        const clash = existing.find((item) =>
          item.id !== collision.id && !(item.courseId && item.completed) && intersects(item, collision));
        setAlternatives(suggestions(form.date, form.duration, existing, form.id));
        throw new Error('Overlaps ' + (clash?.title ?? 'another commitment') + ' on ' +
          new Date(collision.startSec * 1000).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) +
          '. Learning reservations include exam time.');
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
      try { await stopTracking(false); } catch { return; }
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
      try { await stopTracking(false); } catch { return; }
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
    const learning = Boolean(item.courseId && item.sessionId);
    const trackedSec = Math.max(item.actualElapsedSec, trackingId === item.id ? trackingBaseSec + trackingElapsedSec : 0);
    return (
      <article className="me-plan-flow-task" data-status={status} data-tracking={trackingId === item.id ? (trackingRunning ? 'running' : 'paused') : 'none'} key={item.id}>
        <div className="me-plan-flow-time">
          <strong>{timeLabel(item.startSec)}</strong>
          <span>{timeLabel(item.endSec)}</span>
        </div>
        <div className="me-plan-flow-rail" aria-hidden="true"><i /></div>
        <div className="me-plan-flow-copy">
          <div className="me-plan-flow-meta">
            <span className="me-plan-flow-category" data-kind={learning ? 'learning' : 'personal'}>
              {learning ? 'LEARN' : item.category.toUpperCase()}
            </span>
            <span className="me-plan-flow-status" data-status={status}>{statusLabel(status)}</span>
          </div>
          <strong className="me-plan-flow-title">{item.title}</strong>
          <span className="me-plan-flow-detail">
            {durationLabel(item)}
            {isExamReserved(item) ? ' · Exam time reserved' : learning ? ' · Learning session' : ' · Personal activity'}
            {trackedSec > 0 ? ' · Tracked ' + elapsedLabel(trackedSec) : ''}
            {learning && item.verifiedCoverageSec > 0 ? ' · Verified ' + elapsedLabel(item.verifiedCoverageSec) : ''}
          </span>
        </div>
        <div className="me-plan-flow-actions">
          {learning
            ? <button type="button" className="me-plan-flow-action primary" onClick={() => onOpenLearning(item.courseId!, item.sessionId!, item.state)}>Open session ↗</button>
            : <>
              {!item.completed && <button type="button" className="me-plan-flow-action primary" aria-pressed={trackingId === item.id && trackingRunning} disabled={busy} onClick={() => void startTracking(item)}>
                {trackingId === item.id ? trackingRunning ? 'Pause ' + stopwatchLabel(trackingElapsedSec) : 'Resume timer' : item.actualElapsedSec > 0 ? 'Track more' : 'Start timer'}
              </button>}
              <button type="button" className="me-plan-flow-action primary" disabled={busy} onClick={() => void toggle(item)}>
                {item.completed ? 'Undo' : 'Done'}
              </button>
              <button type="button" className="me-plan-flow-action" disabled={busy} onClick={() => edit(item)}>Edit</button>
              <button type="button" className="me-plan-flow-action subtle" disabled={busy} onClick={() => setConfirmDelete(item)}>Remove</button>
            </>}
        </div>
      </article>
    );
  };

  const renderWeekDay = (day: Date) => {
    const key = dateKey(day);
    const dayItems = weekItems.filter((item) => dateKey(new Date(item.startSec * 1000)) === key);
    const completed = dayItems.filter((item) => planItemStatus(item, now) === 'completed').length;
    const missed = dayItems.filter((item) => planItemStatus(item, now) === 'missed').length;
    const status = dayItems.length === 0 ? 'empty'
      : missed > 0 ? 'missed'
      : completed === dayItems.length ? 'completed'
      : 'scheduled';
    return (
      <button
        type="button"
        className="me-plan-flow-day"
        data-selected={key === selectedKey}
        data-today={key === todayKey}
        data-status={status}
        aria-pressed={key === selectedKey}
        key={key}
        onClick={() => setSelectedDate(day)}
      >
        <span className="me-plan-flow-weekday">{day.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase()}</span>
        <strong>{day.getDate()}</strong>
        <small>{dayItems.length ? completed + '/' + dayItems.length + ' done' : 'Open'}</small>
        <i aria-hidden="true"><b style={{ width: dayItems.length ? (completed / dayItems.length * 100) + '%' : '0%' }} /></i>
      </button>
    );
  };

  const renderUpcomingItem = (item: PlanItem) => {
    const status = planItemStatus(item, now);
    return (
      <div className="me-plan-upcoming-row" key={item.id}>
        <span className="me-plan-upcoming-time">{shortDate(new Date(item.startSec * 1000))}<br />{timeLabel(item.startSec)}</span>
        <div className="me-plan-upcoming-copy">
          <strong>{item.title}</strong>
          <small>{item.courseId ? 'Learning' : item.category} · {durationLabel(item)}{item.actualElapsedSec > 0 ? ' · ' + elapsedLabel(item.actualElapsedSec) + ' tracked' : ''}</small>
        </div>
        {item.courseId && item.sessionId
          ? <button type="button" onClick={() => onOpenLearning(item.courseId!, item.sessionId!, item.state)}>Open</button>
          : <button type="button" onClick={() => edit(item)}>Edit</button>}
        <span className="me-plan-upcoming-status" data-status={status} aria-label={statusLabel(status)} />
      </div>
    );
  };

  const renderPublicEvent = (event: PlanCalendarEvent) => (
    <a className="me-plan-public-event" href={event.sourceUrl} target="_blank" rel="noreferrer" key={event.id} title={event.detail}>
      <span className="me-plan-public-event-date">{new Date(event.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
      <span className="me-plan-public-event-copy">
        <strong>{event.title}</strong>
        <small>{event.category === 'pakistan' ? 'PAKISTAN' : event.category === 'islamic' ? 'ISLAMIC' : 'GLOBAL'} · {eventConfidenceLabel(event)}</small>
      </span>
      <span aria-hidden="true">↗</span>
    </a>
  );

  const eventConfidenceLabel = (event: PlanCalendarEvent) =>
    event.confidence === 'estimated' ? 'Estimated' : event.confidence === 'community' ? 'Dataset' : 'Observance';

  return (
    <div className="me-plan-workspace me-plan-timeflow">
      <header className="me-plan-page-header">
        <div>
          <p className="me-plan-eyebrow">ME. / TIMEFLOW</p>
          <h1 className="me-plan-page-title">Plan<span>.</span></h1>
          <p className="me-plan-page-subtitle">A clear view of your commitments and the time ahead.</p>
        </div>
        <MeButton icon="add" onClick={() => openForm(selectedDate)}>Add activity</MeButton>
      </header>

      <section className="me-plan-flow-weekbar" aria-label="Weekly schedule">
        <div className="me-plan-flow-weekbar-head">
          <div>
            <span className="me-plan-eyebrow">YOUR WEEK</span>
            <h2>{weekLabel}</h2>
          </div>
          <div className="me-plan-flow-week-controls">
            <button type="button" aria-label="Previous week" onClick={() => moveWeek(-1)}><MeIcon name="previous" size={15} /></button>
            <button type="button" aria-label="Next week" onClick={() => moveWeek(1)}><MeIcon name="next" size={15} /></button>
            <button type="button" onClick={() => setSelectedDate(new Date())}>Today</button>
          </div>
        </div>
        <div className="me-plan-flow-weekdays">{weekDays.map(renderWeekDay)}</div>
      </section>

      <div className="me-plan-flow-layout">
        <main className="me-plan-flow-primary">
          <section className="me-plan-flow-agenda">
            <header className="me-plan-flow-day-head">
              <div>
                <span className="me-plan-eyebrow">{selectedIsToday ? 'TODAY' : 'DAILY PLAN'}</span>
                <h2>{fullDate(selectedDate)}</h2>
                <p>
                  {selectedItems.length} {selectedItems.length === 1 ? 'commitment' : 'commitments'}
                  <span>{selectedCompleted} completed</span>
                  {selectedMissed > 0 && <span data-status="missed">{selectedMissed} missed</span>}
                </p>
              </div>
              <button type="button" className="me-plan-flow-add" onClick={() => openForm(selectedDate)} aria-label="Add activity to selected day">
                <MeIcon name="add" size={16} />
              </button>
            </header>

            {error && <div className="me-plan-flow-error" role="alert">{error}<button type="button" onClick={() => void loadSchedule()}>Retry</button></div>}
            {loading
              ? <div className="me-plan-flow-empty" role="status">Loading your day…</div>
              : selectedItems.length
                ? <div className="me-plan-flow-timeline">{selectedItems.map(renderTask)}</div>
                : <div className="me-plan-flow-empty">
                  <strong>No commitments for this day.</strong>
                  <span>Keep the space open or add something intentional.</span>
                  <button type="button" onClick={() => openForm(selectedDate)}>Add an activity</button>
                </div>}

            {selectedEvents.length > 0 && (
              <section className="me-plan-flow-day-events">
                <div className="me-plan-flow-section-head"><span>ON THIS DATE</span><small>{selectedEvents.length}</small></div>
                {selectedEvents.map(renderPublicEvent)}
              </section>
            )}
          </section>
        </main>

        <aside className="me-plan-flow-aside">
          <section className="me-plan-flow-card me-plan-flow-forecast" aria-label="Predictive scheduling">
            <div className="me-plan-flow-card-head">
              <span className="me-plan-eyebrow">LOOKING AHEAD</span>
              <span className="me-plan-flow-forecast-badge" data-confidence={forecast.confidence}>
                {forecast.confidence === 'established' ? 'PATTERN-LED' : forecast.confidence === 'emerging' ? 'EARLY PATTERN' : 'LEARNING'}
              </span>
            </div>
            <div className="me-plan-flow-forecast-duration">
              <label htmlFor="me-plan-forecast-duration">FOCUS BLOCK</label>
              <select id="me-plan-forecast-duration" value={forecastDuration} onChange={(event) => setForecastDuration(Number(event.target.value))}>
                {[30, 45, 60, 90, 120].map((minutes) => <option key={minutes} value={minutes}>{minutes} min</option>)}
              </select>
            </div>
            <div className="me-plan-flow-forecast-baseline">
              <span>TYPICAL COMPLETED DAY</span>
              <strong>{forecast.typicalCompletedMinutes === null
                ? 'Learning your pace'
                : elapsedLabel(forecast.typicalCompletedMinutes * 60)}</strong>
            </div>
            <div className="me-plan-flow-forecast-days" aria-label="Daily workload outlook">
              {forecast.days.map((day) => (
                <div className="me-plan-flow-forecast-day" data-load={day.load} key={day.dateKey}>
                  <span>{day.label.split(',')[0]}</span>
                  <strong>{day.plannedMinutes > 0 ? elapsedLabel(day.plannedMinutes * 60) : 'Open'}</strong>
                  <small>{day.load === 'heavy' ? 'Heavy' : day.load === 'balanced' ? 'Balanced' : day.load === 'light' ? 'Light' : day.load === 'learning' ? 'Learning' : 'Open'}</small>
                </div>
              ))}
            </div>
            <div className="me-plan-flow-forecast-slots">
              <div className="me-plan-flow-section-head">
                <span>BEST OPEN WINDOWS</span>
                <small>{forecast.slots.length} found</small>
              </div>
              {loading
                ? <div className="me-plan-flow-card-empty">Checking your calendar…</div>
                : forecast.slots.length
                  ? forecast.slots.map((slot) => (
                    <article className="me-plan-flow-forecast-slot" key={slot.startSec}>
                      <div className="me-plan-flow-forecast-slot-copy">
                        <strong>{slot.dayLabel}</strong>
                        <span>{slot.timeLabel} · {slot.durationMinutes} min</span>
                        <small>{slot.score === null ? 'OPEN SLOT' : slot.score + '% HISTORICAL FIT'}</small>
                      </div>
                      <button type="button" onClick={() => useForecastSlot(slot)}>Use slot</button>
                      <p>{slot.reason}</p>
                    </article>
                  ))
                  : <div className="me-plan-flow-card-empty">No open slot fits this duration in the next seven days.</div>}
            </div>
            <p className="me-plan-flow-forecast-note">{forecast.message} Suggestions only — ME never moves a commitment without your approval.</p>
          </section>

          <section className="me-plan-flow-card me-plan-flow-routine" aria-label="Adaptive routine intelligence">
            <div className="me-plan-flow-card-head">
              <span className="me-plan-eyebrow">ADAPTIVE ROUTINE</span>
              <span className="me-plan-flow-live"><i /> {routine.confidence === 'established' ? 'PATTERN FOUND' : routine.confidence === 'emerging' ? 'EMERGING' : 'LEARNING'}</span>
            </div>
            <div className="me-plan-flow-routine-score">
              <strong>{routine.completionRate === null ? '—' : routine.completionRate + '%'}</strong>
              <span>completion</span>
            </div>
            <p className="me-plan-flow-routine-message">{routine.message}</p>
            {routine.bestWindow && (
              <div className="me-plan-flow-best-window">
                <div><span>YOUR MOST RELIABLE WINDOW</span><strong>{routine.bestWindow.label}</strong></div>
                <b>{routine.bestWindow.completionRate}%</b>
              </div>
            )}
            {routine.bestDay && (
              <div className="me-plan-flow-best-day">
                <span>STRONGEST DAY</span><strong>{routine.bestDay.label}</strong>
              </div>
            )}
            <div className="me-plan-flow-intelligence">
              <div className="me-plan-flow-signal">
                <div><span>14-DAY HABIT SHIFT</span><strong data-direction={routine.trend.direction}>
                  {routine.trend.direction === 'improving' ? 'Improving +' + routine.trend.deltaPoints + ' pts'
                    : routine.trend.direction === 'declining' ? 'Declining ' + routine.trend.deltaPoints + ' pts'
                      : routine.trend.direction === 'steady' ? 'Steady'
                        : 'Building a baseline'}
                </strong></div>
                <p>{routine.trend.message}</p>
              </div>
              <div className="me-plan-flow-signal">
                <div><span>PLANNED VS ACTUAL</span><strong>
                  {routine.duration.trackedActivities >= 3
                    ? routine.duration.medianPlannedMinutes + 'm / ' + routine.duration.medianActualMinutes + 'm'
                    : routine.duration.trackedActivities + '/3 tracked'}
                </strong></div>
                <p>{routine.duration.message}</p>
                {routine.duration.recommendation && <small>{routine.duration.recommendation}</small>}
              </div>
              <div className="me-plan-flow-signal">
                <div><span>WORKLOAD · LAST 14 DAYS</span><strong>
                  {routine.workload.averagePlannedMinutes === null
                    ? 'Learning'
                    : elapsedLabel(routine.workload.averagePlannedMinutes * 60) + ' / active day'}
                </strong></div>
                <p>{routine.workload.peakDay
                  ? 'Busiest: ' + routine.workload.peakDay + ' · ' + elapsedLabel((routine.workload.peakPlannedMinutes ?? 0) * 60)
                  : routine.workload.message}</p>
                {routine.workload.recommendation && <small>{routine.workload.recommendation}</small>}
              </div>
            </div>
            {routine.recommendation && (
              <div className="me-plan-flow-recommendation">
                <strong>ME noticed</strong>
                <p>{routine.recommendation}</p>
                {routine.bestWindow && (
                  <button type="button" onClick={() => openForm(selectedDate, routine.bestWindow!.startTime, 'Personal')}>
                    Plan in this window
                  </button>
                )}
              </div>
            )}
            <footer>{routine.observations} outcomes · Last 60 days · Plan + Learn</footer>
          </section>

          <section className="me-plan-flow-card" aria-label="Weekly progress">
            <div className="me-plan-flow-card-head">
              <span className="me-plan-eyebrow">THIS WEEK</span>
              <span className="me-plan-flow-card-period">{weekLabel}</span>
            </div>
            <div className="me-plan-flow-week-score">
              <strong>{weekCompleted}<small>/{weekItems.length}</small></strong>
              <span>completed</span>
            </div>
            <div className="me-plan-flow-progress"><i style={{ width: weekProgress + '%' }} /></div>
            <div className="me-plan-flow-week-meta">
              <span data-status="missed">{weekMissed} missed</span>
              <span>{Math.max(0, weekItems.length - weekCompleted - weekMissed)} remaining</span>
            </div>
          </section>

          <section className="me-plan-flow-card" aria-label="Upcoming commitments">
            <div className="me-plan-flow-card-head">
              <span className="me-plan-eyebrow">COMING UP</span>
              <span className="me-plan-flow-card-period">IN THIS VIEW</span>
            </div>
            {upcomingItems.length
              ? <div className="me-plan-upcoming-list">{upcomingItems.map(renderUpcomingItem)}</div>
              : <div className="me-plan-flow-card-empty">Nothing upcoming. Your time is open.</div>}
          </section>

          <section className="me-plan-flow-card" aria-label="Public dates">
            <div className="me-plan-flow-card-head">
              <span className="me-plan-eyebrow">DATES TO REMEMBER</span>
              <button type="button" className="me-plan-flow-refresh" onClick={() => void loadEvents(true)} disabled={eventLoading}>
                {eventLoading ? 'Updating…' : 'Refresh'}
              </button>
            </div>
            {upcomingEvents.length
              ? <div className="me-plan-public-list">{upcomingEvents.map(renderPublicEvent)}</div>
              : <div className="me-plan-flow-card-empty">{eventsSnapshot.stale ? 'Public dates will appear when the calendar feed is available.' : 'No notable dates in the next few weeks.'}</div>}
            {eventsSnapshot.warnings.length > 0 && <p className="me-plan-flow-source-note">Some public sources could not refresh. Saved dates remain available where cached.</p>}
          </section>
        </aside>
      </div>

      {form && <div className="me-plan-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setForm(null); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="me-plan-form-title" className="me-plan-editor">
          <div className="me-plan-editor-heading">
            <div><p className="me-plan-eyebrow">MAKE TIME FOR WHAT MATTERS</p><h2 id="me-plan-form-title" className="type-workspace">{form.id ? 'Edit activity' : 'New activity'}</h2></div>
            <button type="button" className="me-plan-modal-close" aria-label="Close activity editor" onClick={() => setForm(null)} disabled={busy}><MeIcon name="close" size={17} /></button>
          </div>
          <form onSubmit={save}>
            <label>Activity<input autoFocus required maxLength={160} value={form.title} onChange={(event) => change({ title: event.target.value })} placeholder="What are you planning?" /></label>
            <label>Category<input required maxLength={64} list="me-plan-categories" value={form.category} onChange={(event) => change({ category: event.target.value })} /><datalist id="me-plan-categories">{['Personal', 'Work', 'Learning', 'Health', 'Faith', 'Routine', 'Entertainment'].map((category) => <option key={category} value={category} />)}</datalist></label>
            <div className="me-plan-fields">
              <label>Date<input type="date" required value={form.date} onChange={(event) => change({ date: event.target.value })} /></label>
              <label>Start time<input type="time" required value={form.time} onChange={(event) => change({ time: event.target.value })} /></label>
              <label>Duration (minutes)<input type="number" min={1} max={1440} required value={form.duration} onChange={(event) => change({ duration: Number(event.target.value) })} /></label>
            </div>
            {!form.id && <div className="me-plan-fields">
              <label>Repeat<select value={form.repeat} onChange={(event) => change({ repeat: event.target.value as Form['repeat'] })}><option value="none">Does not repeat</option><option value="daily">Every day</option><option value="weekly">Every week</option></select></label>
              {form.repeat !== 'none' && <label>Number of occurrences<input type="number" min={1} max={52} value={form.count} onChange={(event) => change({ count: Number(event.target.value) })} /></label>}
            </div>}
            {form.id && form.seriesId && <p className="me-plan-field-hint">This changes this occurrence only. Other dates in the series stay unchanged.</p>}
            <p className="me-plan-field-hint">Ends at {(() => { try { return timeLabel(startAt(form.date, form.time) + form.duration * 60); } catch { return '—'; } })()}</p>
            {formError && <p role="alert" className="me-plan-error">{formError}</p>}
            {alternatives.length > 0 && <div className="me-plan-suggestions"><span>Available times:</span>{alternatives.map((time) => <button key={time} type="button" onClick={() => change({ time })}>{time}</button>)}</div>}
            <div className="me-plan-editor-actions"><MeButton type="button" variant="secondary" disabled={busy} onClick={() => setForm(null)}>Cancel</MeButton><MeButton type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save activity'}</MeButton></div>
          </form>
        </section>
      </div>}

      {confirmDelete && <div className="me-plan-modal-backdrop">
        <section className="me-plan-editor" role="alertdialog" aria-labelledby="me-plan-delete-title" aria-modal="true">
          <p className="me-plan-eyebrow">REMOVE COMMITMENT</p>
          <h2 id="me-plan-delete-title" className="type-workspace">Delete {confirmDelete.title}?</h2>
          <p className="me-plan-field-hint">Only this occurrence will be removed. Other activities remain unchanged.</p>
          <div className="me-plan-editor-actions">
            <MeButton variant="secondary" onClick={() => setConfirmDelete(null)} disabled={busy}>Cancel</MeButton>
            <MeButton onClick={() => void remove()} disabled={busy}>Delete activity</MeButton>
          </div>
        </section>
      </div>}
    </div>
  );
}
