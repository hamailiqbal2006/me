import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { MeIcon } from '../icons/MeIcon';
import { isTauriRuntime, toUserFriendlyError } from '../learn/learningApi';
import {
  addDays, clockValue, dateKey, dayBounds, deletePlanBlock, intersects, listPlanWindow,
  localDate, savePlanBlocks, setPlanCompleted, startAt, suggestions, timeLabel, weekStart,
  type PlanBlock, type PlanItem,
} from './planApi';
import {
  loadPlanCalendarEvents, PLAN_EVENT_SOURCES,
  type HijriDay, type PlanCalendarEvent, type PlanEventCategory, type PlanEventSnapshot,
} from './planEvents';
import './planWorkspace.css';

type View = 'month' | 'week' | 'day' | 'year' | 'events';
type Form = { id?: string; seriesId?: string | null; title: string; category: string; date: string; time: string; duration: number; repeat: 'none' | 'daily' | 'weekly'; count: number };
type EventGroup = { startSec: number; endSec: number; items: PlanItem[] };
type FilterKey = 'personal' | 'learning' | PlanEventCategory;

const FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: 'personal', label: 'Personal' },
  { key: 'learning', label: 'Learning' },
  { key: 'pakistan', label: 'Pakistan' },
  { key: 'islamic', label: 'Islamic' },
  { key: 'global', label: 'Global' },
];

const MONTH_THEMES = [
  { label: 'A QUIET BEGINNING', note: 'Start the year with intention.', accent: 'var(--accent-learn)', wash: 'var(--notif-tint-cobalt)' },
  { label: 'A LITTLE WARMTH', note: 'Make space for the people and work that matter.', accent: 'var(--me-champagne)', wash: 'var(--notif-tint-champagne)' },
  { label: 'THE FIRST GREEN', note: 'A season for momentum and fresh starts.', accent: 'var(--accent-complete)', wash: 'var(--notif-tint-mineral)' },
  { label: 'IN FULL BLOOM', note: 'Give good routines room to grow.', accent: 'var(--accent-complete)', wash: 'var(--notif-tint-mineral)' },
  { label: 'LONGER DAYS', note: 'Protect your energy. Make your time count.', accent: 'var(--me-champagne)', wash: 'var(--notif-tint-champagne)' },
  { label: 'HIGH SUMMER', note: 'Keep your priorities clear and your pace steady.', accent: 'var(--me-vermilion)', wash: 'var(--notif-tint-vermilion)' },
  { label: 'MONSOON NOTES', note: 'A slower rhythm, with room to reset.', accent: 'var(--accent-learn)', wash: 'var(--notif-tint-cobalt)' },
  { label: 'A NATIONAL MOMENT', note: 'Remember where you come from. Decide where you are going.', accent: 'var(--accent-complete)', wash: 'var(--notif-tint-mineral)' },
  { label: 'THE TURNING SEASON', note: 'Return to focus. Build consistency.', accent: 'var(--me-champagne)', wash: 'var(--notif-tint-champagne)' },
  { label: 'GOLDEN HOURS', note: 'Make deliberate progress before the year closes.', accent: 'var(--me-vermilion)', wash: 'var(--notif-tint-vermilion)' },
  { label: 'A CALMER PACE', note: 'Review, refine and finish what you started.', accent: 'var(--accent-learn)', wash: 'var(--notif-tint-cobalt)' },
  { label: 'THE LAST CHAPTER', note: 'Look back with clarity. Move forward with purpose.', accent: 'var(--me-champagne)', wash: 'var(--notif-tint-champagne)' },
];

const EMPTY_EVENTS: PlanEventSnapshot = { events: [], hijriByDate: {}, lastSyncedAt: null, stale: true, warnings: [] };
const defaults = (d: Date): Form => ({ title: '', category: 'Personal', date: dateKey(d), time: '09:00', duration: 30, repeat: 'none', count: 4 });
const fullDate = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const shortDate = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

const rangeFor = (d: Date, view: View): [Date, Date] => {
  if (view === 'day') return [new Date(d.getFullYear(), d.getMonth(), d.getDate()), addDays(d, 1)];
  if (view === 'week') {
    const start = weekStart(d);
    return [start, addDays(start, 7)];
  }
  if (view === 'year') return [new Date(d.getFullYear(), 0, 1), new Date(d.getFullYear() + 1, 0, 1)];
  const first = new Date(d.getFullYear(), d.getMonth(), 1);
  const start = addDays(first, -first.getDay());
  const daysInMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const weekCount = Math.ceil((first.getDay() + daysInMonth) / 7);
  return [start, addDays(start, weekCount * 7)];
};

function groupOverlaps(items: PlanItem[]): EventGroup[] {
  const sorted = [...items].sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
  const groups: EventGroup[] = [];
  for (const item of sorted) {
    const current = groups[groups.length - 1];
    if (current && item.startSec < current.endSec) {
      current.items.push(item);
      current.endSec = Math.max(current.endSec, item.endSec);
    } else groups.push({ startSec: item.startSec, endSec: item.endSec, items: [item] });
  }
  return groups;
}

const statusOf = (item: PlanItem, now: number) => {
  if (item.completed || item.state === 'completed') return 'Completed';
  if (item.state === 'missed') return 'Missed';
  if (item.state === 'in_progress') return 'In progress';
  if (item.state === 'exam_ready' || item.state === 'exam_active' || item.state === 'content_complete') return 'Exam ready';
  return item.endSec * 1000 < now ? 'Overdue' : 'Scheduled';
};
const isExamReserved = (item: PlanItem) => Boolean(item.lectureEndSec && item.endSec > item.lectureEndSec);
const eventConfidenceLabel = (event: PlanCalendarEvent) => event.confidence === 'estimated' ? 'Estimated' : event.confidence === 'community' ? 'Dataset' : 'Observance';

export function PlanWorkspace({ initialAdd, onOpenLearning, onChanged }: { initialAdd: boolean; onOpenLearning: (courseId: string, sessionId: string, state?: string | null) => void; onChanged: () => void }) {
  const [date, setDate] = useState(() => new Date());
  const [view, setView] = useState<View>(initialAdd ? 'day' : 'month');
  const [items, setItems] = useState<PlanItem[]>([]);
  const [form, setForm] = useState<Form | null>(() => initialAdd ? defaults(new Date()) : null);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [alternatives, setAlternatives] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [eventLoading, setEventLoading] = useState(false);
  const [eventsSnapshot, setEventsSnapshot] = useState<PlanEventSnapshot>(EMPTY_EVENTS);
  const [confirmDelete, setConfirmDelete] = useState<PlanItem | null>(null);
  const [now, setNow] = useState(Date.now());
  const [filters, setFilters] = useState<Set<FilterKey>>(() => new Set(FILTERS.map((filter) => filter.key)));
  const requestRef = useRef(0);
  const eventRequestRef = useRef(0);
  const [from, to] = useMemo(() => rangeFor(date, view), [date, view]);

  const load = useCallback(async () => {
    const request = ++requestRef.current;
    setLoading(true);
    setError('');
    try {
      if (!isTauriRuntime()) throw new Error('Plan requires the ME desktop application.');
      const next = await listPlanWindow(Math.floor(from.getTime() / 1000), Math.floor(to.getTime() / 1000));
      if (request === requestRef.current) setItems(next);
    } catch (e) {
      if (request === requestRef.current) setError(toUserFriendlyError(e));
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [from, to]);

  const loadEvents = useCallback(async (force = false) => {
    const request = ++eventRequestRef.current;
    setEventLoading(true);
    try {
      const next = await loadPlanCalendarEvents(from, to, force);
      if (request === eventRequestRef.current) setEventsSnapshot(next);
    } catch {
      if (request === eventRequestRef.current) {
        setEventsSnapshot((previous) => ({ ...previous, stale: true, warnings: ['Calendar event feeds are temporarily unavailable.'] }));
      }
    } finally {
      if (request === eventRequestRef.current) setEventLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    void load();
    return () => { requestRef.current += 1; };
  }, [load]);

  useEffect(() => {
    void loadEvents(false);
    return () => { eventRequestRef.current += 1; };
  }, [loadEvents]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => { void loadEvents(true); }, 6 * 60 * 60 * 1000);
    const onFocus = () => {
      if (document.visibilityState === 'visible' && (!eventsSnapshot.lastSyncedAt || Date.now() - eventsSnapshot.lastSyncedAt > 60 * 60 * 1000)) {
        void loadEvents(false);
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [loadEvents, eventsSnapshot.lastSyncedAt]);

  const days = useMemo(() => {
    const count = view === 'day' ? 1 : view === 'week' ? 7
      : Math.round((to.getTime() - from.getTime()) / 86400000);
    return Array.from({ length: count }, (_, index) => addDays(from, index));
  }, [from, to, view]);

  const groupsByDay = useMemo(() => {
    const result = new Map<string, EventGroup[]>();
    for (const day of days) {
      const [startSec, endSec] = dayBounds(day);
      result.set(dateKey(day), groupOverlaps(items.filter((item) => intersects(item, { startSec, endSec }))));
    }
    return result;
  }, [days, items]);

  const allGroups = useMemo(() => Array.from(groupsByDay.values()).flat(), [groupsByDay]);
  const overlappingGroups = allGroups.filter((group) => group.items.length > 1);
  const overlapIds = useMemo(() => new Set(overlappingGroups.flatMap((group) => group.items.map((item) => item.id))), [overlappingGroups]);
  const overlapEventCount = new Set(overlappingGroups.flatMap((group) => group.items.map((item) => item.id))).size;
  const completedCount = items.filter((item) => item.completed || item.state === 'completed').length;
  const learningCourseCount = new Set(items.map((item) => item.courseId).filter(Boolean)).size;

  const eventsByDate = useMemo(() => {
    const result = new Map<string, PlanCalendarEvent[]>();
    for (const event of eventsSnapshot.events) {
      const current = result.get(event.date) ?? [];
      current.push(event);
      result.set(event.date, current);
    }
    return result;
  }, [eventsSnapshot.events]);

  const rawItemsForDay = (day: Date) => (groupsByDay.get(dateKey(day)) ?? []).flatMap((group) => group.items);
  const visibleItemsForDay = (day: Date) => rawItemsForDay(day).filter((item) => filters.has(item.courseId ? 'learning' : 'personal'));
  const visibleEventsForDay = (day: Date) => (eventsByDate.get(dateKey(day)) ?? []).filter((event) => filters.has(event.category));
  const groupsForDay = (day: Date) => groupOverlaps(visibleItemsForDay(day));
  const toggleFilter = (key: FilterKey) => setFilters((previous) => {
    const next = new Set(previous);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });

  const move = (direction: number) => setDate((current) => {
    if (view === 'year') return new Date(current.getFullYear() + direction, current.getMonth(), 1);
    if (view === 'month' || view === 'events') return new Date(current.getFullYear(), current.getMonth() + direction, 1);
    if (view === 'week') return addDays(current, direction * 7);
    return addDays(current, direction);
  });

  const openForm = (day: Date) => {
    setDate(day);
    setForm(defaults(day));
    setFormError('');
    setAlternatives([]);
  };

  const edit = (item: PlanItem) => {
    setForm({
      id: item.id,
      seriesId: item.seriesId,
      title: item.title,
      category: item.category,
      date: dateKey(new Date(item.startSec * 1000)),
      time: clockValue(item.startSec),
      duration: Math.round((item.endSec - item.startSec) / 60),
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

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form || busy) return;
    setBusy(true);
    setFormError('');
    setAlternatives([]);
    try {
      if (!form.title.trim() || !form.category.trim() || !Number.isInteger(form.duration) || form.duration < 1 || form.duration > 1440) {
        throw new Error('Enter a title, category and duration from 1 to 1440 minutes.');
      }
      const count = form.id || form.repeat === 'none' ? 1 : form.count;
      if (!Number.isInteger(count) || count < 1 || count > 52) throw new Error('Choose 1–52 occurrences.');
      const seriesId = form.seriesId ?? (count > 1 ? crypto.randomUUID() : null);
      const blocks: PlanBlock[] = Array.from({ length: count }, (_, index) => {
        const day = addDays(localDate(form.date), index * (form.repeat === 'weekly' ? 7 : 1));
        const startSec = startAt(dateKey(day), form.time);
        return { id: form.id ?? crypto.randomUUID(), title: form.title.trim(), category: form.category.trim(), startSec, endSec: startSec + form.duration * 60, seriesId };
      });
      const existing = await listPlanWindow(blocks[0].startSec - 86400, blocks[blocks.length - 1].endSec + 86400);
      const collision = blocks.find((block) => existing.some((item) => item.id !== block.id && !(item.courseId && item.completed) && intersects(item, block)));
      if (collision) {
        const clash = existing.find((item) => item.id !== collision.id && !(item.courseId && item.completed) && intersects(item, collision));
        setAlternatives(suggestions(form.date, form.duration, existing, form.id));
        throw new Error('Overlaps ' + (clash?.title ?? 'another activity') + ' on ' + fullDate(new Date(collision.startSec * 1000)) + '. Learning reservations include exam time.');
      }
      await savePlanBlocks(blocks);
      setForm(null);
      setDate(localDate(form.date));
      onChanged();
      await load();
    } catch (err) {
      setFormError(toUserFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (item: PlanItem) => {
    setBusy(true);
    setError('');
    try {
      await setPlanCompleted(item.id, !item.completed);
      onChanged();
      await load();
    } catch (e) {
      setError(toUserFriendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!confirmDelete) return;
    setBusy(true);
    try {
      await deletePlanBlock(confirmDelete.id);
      setConfirmDelete(null);
      onChanged();
      await load();
    } catch (e) {
      setError(toUserFriendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const heading = view === 'year' ? String(date.getFullYear())
    : view === 'day' ? fullDate(date)
    : view === 'week' ? shortDate(from) + ' – ' + fullDate(addDays(to, -1))
    : date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const monthTheme = MONTH_THEMES[date.getMonth()];
  const monthPrefix = dateKey(new Date(date.getFullYear(), date.getMonth(), 1)).slice(0, 7);
  const monthHijri = eventsSnapshot.hijriByDate[dateKey(new Date(date.getFullYear(), date.getMonth(), 1))];
  const themeStyle = { '--plan-month-accent': monthTheme.accent } as React.CSSProperties;
  const rangeEventCount = eventsSnapshot.events.filter((event) => filters.has(event.category) && (view === 'year' || event.date.slice(0, 7) === monthPrefix)).length;
  const selectedItems = visibleItemsForDay(date);
  const selectedEvents = visibleEventsForDay(date);
  const selectedCompleted = selectedItems.filter((item) => item.completed || item.state === 'completed').length;
  const syncLabel = eventLoading ? 'Updating event feeds' : eventsSnapshot.lastSyncedAt
    ? (eventsSnapshot.stale ? 'Saved event data' : 'Event feeds synced')
    : 'Event feeds not synced';
  const syncTime = eventsSnapshot.lastSyncedAt
    ? new Date(eventsSnapshot.lastSyncedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    : '';

  const renderEvent = (item: PlanItem, compact = false) => (
    <div key={item.id} className="me-plan-activity" data-completed={item.completed || item.state === 'completed'} data-conflict={overlapIds.has(item.id)} data-compact={compact}>
      <div className="me-plan-activity-time"><strong>{timeLabel(item.startSec)}</strong><span>{timeLabel(item.endSec)}</span></div>
      <div className="me-plan-activity-copy">
        <div className="me-plan-activity-title">
          <span className="me-plan-kind" data-kind={item.courseId ? 'learning' : 'personal'}>{item.courseId ? 'LEARN' : item.category.toUpperCase()}</span>
          <strong>{item.title}</strong>
        </div>
        <span className="me-plan-activity-subtitle">{item.courseId ? (isExamReserved(item) ? 'Study session · exam time reserved' : 'Learning session') : item.category + ' activity'}</span>
      </div>
      <div className="me-plan-activity-actions">
        <span className="me-plan-activity-status" data-status={statusOf(item, now).toLowerCase().replaceAll(' ', '-')}>{statusOf(item, now)}</span>
        {item.courseId && item.sessionId
          ? <button type="button" className="me-plan-text-action" onClick={() => onOpenLearning(item.courseId!, item.sessionId!, item.state)}>Open session <span aria-hidden="true">↗</span></button>
          : <div className="me-plan-action-set">
            <button type="button" disabled={busy} onClick={() => void toggle(item)}>{item.completed ? 'Undo' : 'Done'}</button>
            <button type="button" disabled={busy} onClick={() => edit(item)}>Edit</button>
            <button type="button" disabled={busy} onClick={() => setConfirmDelete(item)}>Delete</button>
          </div>}
      </div>
    </div>
  );

  const renderGroups = (day: Date, compact = false) => {
    const groups = groupsForDay(day);
    if (!groups.length) return <div className="me-plan-empty-agenda"><MeIcon name="complete" size={16} /><span>Nothing scheduled. Keep this time open or add something intentional.</span></div>;
    return <div className="me-plan-activity-list" data-compact={compact}>
      {groups.map((group) => group.items.length > 1
        ? <section className="me-plan-conflict" key={group.items.map((item) => item.id).join(':')}>
          <header><MeIcon name="alert" size={14} /><strong>{group.items.length} overlapping commitments</strong><span>{timeLabel(group.startSec)} – {timeLabel(group.endSec)}</span></header>
          {group.items.map((item) => renderEvent(item, compact))}
        </section>
        : <div className="me-plan-activity-slot" key={group.items[0].id}>{renderEvent(group.items[0], compact)}</div>)}
    </div>;
  };

  const renderCalendarEvent = (event: PlanCalendarEvent, compact = false) => (
    <button type="button" className="me-plan-calendar-event" data-category={event.category} data-compact={compact} key={event.id} onClick={() => setDate(localDate(event.date))}>
      <span className="me-plan-event-mark" />
      <span className="me-plan-calendar-event-copy"><strong>{event.title}</strong><small>{eventConfidenceLabel(event)} · {event.sourceName}</small></span>
      <span className="me-plan-calendar-event-date">{new Date(event.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
    </button>
  );

  const renderDayPanel = (compact = false) => {
    const hijri: HijriDay | undefined = eventsSnapshot.hijriByDate[dateKey(date)];
    return <aside className="me-plan-day-panel" data-compact={compact}>
      <header className="me-plan-day-panel-header">
        <div>
          <p className="me-plan-eyebrow">SELECTED DAY</p>
          <h2>{date.toLocaleDateString('en-US', { weekday: 'long' })}<span>{date.getDate()}</span></h2>
          <p>{date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</p>
          {hijri && <div className="me-plan-hijri-date">{hijri.label}</div>}
        </div>
        <button type="button" className="me-plan-round-add" aria-label="Add activity on selected date" onClick={() => openForm(date)}><MeIcon name="add" size={17} /></button>
      </header>

      <div className="me-plan-day-stats">
        <div><strong>{selectedCompleted}<span>/{selectedItems.length}</span></strong><small>Completed</small></div>
        <div><strong>{selectedEvents.length}</strong><small>Important dates</small></div>
      </div>

      <section className="me-plan-day-section">
        <header><h3>On this date</h3><span>{selectedEvents.length}</span></header>
        {selectedEvents.length
          ? <div className="me-plan-important-list">{selectedEvents.map((event) => (
            <article className="me-plan-important-event" data-category={event.category} key={event.id}>
              <div className="me-plan-important-event-top"><span>{event.category === 'pakistan' ? 'PAKISTAN' : event.category === 'islamic' ? 'ISLAMIC' : 'GLOBAL'}</span><small>{eventConfidenceLabel(event)}</small></div>
              <strong>{event.title}</strong>
              <p>{event.detail}</p>
              <a href={event.sourceUrl} target="_blank" rel="noreferrer">{event.sourceName} <span aria-hidden="true">↗</span></a>
            </article>
          ))}</div>
          : <div className="me-plan-panel-empty">No public or religious observances listed for this date.</div>}
      </section>

      <section className="me-plan-day-section">
        <header><h3>Your schedule</h3><span>{selectedItems.length}</span></header>
        {renderGroups(date, true)}
      </section>

      <footer className="me-plan-source-note">
        <p>Islamic dates are calculated estimates. Pakistan’s official moon-sighting announcement takes precedence.</p>
        <div>
          <a href={PLAN_EVENT_SOURCES.cabinet} target="_blank" rel="noreferrer">Cabinet Division <span>↗</span></a>
          <a href={PLAN_EVENT_SOURCES.mora} target="_blank" rel="noreferrer">Ruet-e-Hilal notices <span>↗</span></a>
        </div>
      </footer>
    </aside>;
  };


  const renderMonthDay = (day: Date) => {
    const key = dateKey(day);
    const eventList = visibleEventsForDay(day);
    const dayItems = [...visibleItemsForDay(day)].sort((a, b) => a.startSec - b.startSec);
    const conflicts = groupsForDay(day).filter((group) => group.items.length > 1).length;
    const hijri = eventsSnapshot.hijriByDate[key];
    const selected = key === dateKey(date);
    const outside = day.getMonth() !== date.getMonth();
    const previews = [
      ...eventList.map((event) => ({ type: 'event' as const, event })),
      ...dayItems.map((item) => ({ type: 'activity' as const, item })),
    ].slice(0, 2);
    const hiddenCount = eventList.length + dayItems.length - previews.length;
    return <div
      key={key}
      className="me-plan-month-day"
      data-outside={outside}
      data-today={key === dateKey(new Date(now))}
      data-selected={selected}
      aria-label={fullDate(day) + ', ' + dayItems.length + ' commitments, ' + eventList.length + ' notable dates'}
    >
      <div className="me-plan-month-day-top">
        <button type="button" className="me-plan-month-day-date" aria-pressed={selected} onClick={() => setDate(day)}>
          {day.getDate()}
        </button>
        {hijri && <small className="me-plan-month-day-hijri">{hijri.day} {hijri.monthName.slice(0, 3)}</small>}
        <button type="button" className="me-plan-month-day-add" aria-label={'Add activity on ' + fullDate(day)} onClick={() => openForm(day)}>+</button>
      </div>
      <div className="me-plan-month-day-content">
        {previews.map((entry) => entry.type === 'event'
          ? <button
            type="button"
            className="me-plan-month-event"
            data-category={entry.event.category}
            key={'event-' + entry.event.id}
            title={entry.event.title}
            onClick={() => setDate(day)}
          >
            <i />
            <span className="me-plan-month-preview-copy">
              <span className="me-plan-month-preview-title">{entry.event.title}</span>
              <small>{entry.event.category === 'pakistan' ? 'PAKISTAN' : entry.event.category === 'islamic' ? 'ISLAMIC' : 'GLOBAL'}</small>
            </span>
          </button>
          : <button
            type="button"
            className="me-plan-month-activity"
            data-kind={entry.item.courseId ? 'learning' : 'personal'}
            data-completed={entry.item.completed || entry.item.state === 'completed'}
            key={'activity-' + entry.item.id}
            title={entry.item.title}
            onClick={() => entry.item.courseId && entry.item.sessionId ? onOpenLearning(entry.item.courseId, entry.item.sessionId, entry.item.state) : edit(entry.item)}
          >
            <i />
            <span className="me-plan-month-preview-copy">
              <time>{timeLabel(entry.item.startSec)}</time>
              <span className="me-plan-month-preview-title">{entry.item.title}</span>
            </span>
          </button>)}
        {hiddenCount > 0 && <button type="button" className="me-plan-month-more" onClick={() => setDate(day)}>+{hiddenCount} more</button>}
      </div>
      {conflicts > 0 && <div className="me-plan-month-day-foot">
        <span className="me-plan-month-conflict" title={conflicts + ' overlapping time slots'} aria-label={conflicts + ' overlapping time slots'}><MeIcon name="alert" size={11} /></span>
      </div>}
    </div>;
  };

  const renderWeekDay = (day: Date) => {
    const dayItems = visibleItemsForDay(day);
    const dayEvents = visibleEventsForDay(day);
    const selected = dateKey(day) === dateKey(date);
    return <button type="button" className="me-plan-week-day" data-selected={selected} data-today={dateKey(day) === dateKey(new Date(now))} key={dateKey(day)} onClick={() => setDate(day)}>
      <span>{day.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase()}</span>
      <strong>{day.getDate()}</strong>
      <small>{dayItems.length ? dayItems.length + ' planned' : 'Open day'}</small>
      <i data-events={dayEvents.length > 0} />
    </button>;
  };

  const renderYearMonth = (monthIndex: number) => {
    const year = date.getFullYear();
    const first = new Date(year, monthIndex, 1);
    const start = addDays(first, -first.getDay());
    const miniDays = Array.from({ length: 42 }, (_, index) => addDays(start, index));
    const monthEvents = eventsSnapshot.events.filter((event) => event.date.slice(0, 7) === dateKey(first).slice(0, 7) && filters.has(event.category));
    return <section className="me-plan-year-month" key={monthIndex}>
      <button type="button" className="me-plan-year-month-heading" onClick={() => { setDate(first); setView('month'); }}>
        <strong>{first.toLocaleDateString('en-US', { month: 'long' })}</strong><span>{monthEvents.length} events ↗</span>
      </button>
      <div className="me-plan-year-mini-grid">
        {miniDays.map((day) => {
          const inMonth = day.getMonth() === monthIndex;
          const hasEvent = visibleEventsForDay(day).length > 0;
          const hasActivity = visibleItemsForDay(day).length > 0;
          return <button type="button" key={dateKey(day)} data-outside={!inMonth} data-today={dateKey(day) === dateKey(new Date(now))} data-has-event={hasEvent} data-has-activity={hasActivity} onClick={() => { setDate(day); setView('month'); }} aria-label={fullDate(day)}>
            {day.getDate()}
          </button>;
        })}
      </div>
    </section>;
  };

  const eventListForView = eventsSnapshot.events.filter((event) => filters.has(event.category) && (view === 'year' || event.date.slice(0, 7) === monthPrefix));
  const eventFeedByMonth = useMemo(() => {
    const grouped = new Map<string, PlanCalendarEvent[]>();
    for (const event of eventListForView) {
      const key = event.date.slice(0, 7);
      const current = grouped.get(key) ?? [];
      current.push(event);
      grouped.set(key, current);
    }
    return [...grouped.entries()];
  }, [eventListForView]);

  return <div className="me-plan-workspace" style={themeStyle}>
    <header className="me-plan-page-header">
      <div>
        <p className="me-plan-eyebrow">ME. / YOUR TIME</p>
        <h1 className="me-plan-page-title">Plan<span>.</span></h1>
        <p className="me-plan-page-subtitle">Your commitments, learning sessions and the dates worth remembering.</p>
      </div>
      <MeButton icon="add" onClick={() => openForm(date)}>Add activity</MeButton>
    </header>

    <section className="me-plan-stage" aria-label="Calendar workspace">
    <section className="me-plan-toolbar" aria-label="Calendar controls">
      <div className="me-plan-period">
        <div className="me-plan-period-title">
          <span>YOUR CALENDAR</span>
          <h2>{heading}</h2>
          {view === 'month' && <small>{monthHijri ? monthHijri.monthName + ' ' + monthHijri.year + ' AH · calculated' : monthTheme.label}</small>}
        </div>
        <div className="me-plan-date-controls">
          {view !== 'year' && <label className="me-plan-select-wrap"><span className="sr-only">Select month</span><select aria-label="Select month" value={date.getMonth()} onChange={(e) => setDate(new Date(date.getFullYear(), Number(e.target.value), 1))}>
            {Array.from({ length: 12 }, (_, month) => <option value={month} key={month}>{new Date(2026, month, 1).toLocaleDateString('en-US', { month: 'long' })}</option>)}
          </select></label>}
          <label className="me-plan-select-wrap"><span className="sr-only">Select year</span><select aria-label="Select year" value={date.getFullYear()} onChange={(e) => setDate(new Date(Number(e.target.value), date.getMonth(), 1))}>
            {Array.from({ length: 21 }, (_, index) => date.getFullYear() - 10 + index).map((year) => <option value={year} key={year}>{year}</option>)}
          </select></label>
          <div className="me-plan-period-arrows">
            <button type="button" aria-label="Previous period" onClick={() => move(-1)}><MeIcon name="previous" size={16} /></button>
            <button type="button" aria-label="Next period" onClick={() => move(1)}><MeIcon name="next" size={16} /></button>
          </div>
          <button type="button" className="me-plan-today-button" onClick={() => setDate(new Date())}>Today</button>
        </div>
      </div>
      <div className="me-plan-toolbar-lower">
        <div className="me-plan-views" role="group" aria-label="Calendar view">
          {(['month', 'week', 'day', 'year', 'events'] as const).map((mode) => (
            <button key={mode} type="button" aria-pressed={view === mode} onClick={() => setView(mode)}>{mode === 'events' ? 'Events' : mode === 'year' ? 'Year' : mode.charAt(0).toUpperCase() + mode.slice(1)}</button>
          ))}
        </div>
        <div className="me-plan-summary" aria-label="Schedule summary">
          <span><strong>{items.length}</strong><small>scheduled</small></span>
          <span><strong>{learningCourseCount}</strong><small>courses</small></span>
          <span><strong>{completedCount}</strong><small>completed</small></span>
          <span><strong>{rangeEventCount}</strong><small>public dates</small></span>
          <span className="me-plan-timezone">PKT · UTC+05</span>
        </div>
      </div>
    </section>

    <div className="me-plan-control-row">
      <div className="me-plan-filters" role="group" aria-label="Show calendar categories">
        {FILTERS.map((filter) => <button key={filter.key} type="button" data-active={filters.has(filter.key)} aria-pressed={filters.has(filter.key)} onClick={() => toggleFilter(filter.key)}><i data-category={filter.key} />{filter.label}</button>)}
      </div>
      <button type="button" className="me-plan-sync" onClick={() => void loadEvents(true)} disabled={eventLoading}>
        <span className="me-plan-sync-indicator" data-stale={eventsSnapshot.stale} data-loading={eventLoading} />
        {syncLabel}{syncTime ? ' · ' + syncTime : ''}
        <MeIcon name="replay" size={13} />
      </button>
    </div>

    {(overlappingGroups.length > 0 || eventsSnapshot.warnings.length > 0 || error) && <div className="me-plan-status-row">
      {overlappingGroups.length > 0 && !loading && <div className="me-plan-overlap-notice"><MeIcon name="alert" size={13} /><span><strong>{overlappingGroups.length} overlaps</strong><span className="me-plan-status-detail"> · {overlapEventCount} commitments</span></span></div>}
      {eventsSnapshot.warnings.length > 0 && <div className="me-plan-feed-warning"><span>Some event sources are unavailable</span><button type="button" onClick={() => void loadEvents(true)}>Retry</button></div>}
      {error && <div className="me-plan-error" role="alert">{error}<MeButton size="sm" variant="secondary" onClick={() => void load()}>Retry schedule</MeButton></div>}
    </div>}

    {view === 'month' && <main className="me-plan-calendar-surface" aria-label="Monthly calendar">
      {loading
        ? <div className="me-plan-loading" role="status">Loading your schedule…</div>
        : <div className="me-plan-calendar-scroll">
          <div className="me-plan-month-weekdays">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((label) => <span key={label}>{label}</span>)}</div>
          <div className="me-plan-month-grid">{days.map(renderMonthDay)}</div>
        </div>}
    </main>}

    {view === 'week' && <div className="me-plan-week-layout">
      <section className="me-plan-week-strip" aria-label="Week at a glance">
        <div className="me-plan-week-strip-heading"><span>THE WEEK</span><strong>Select a date to review its commitments</strong></div>
        <div className="me-plan-week-strip-days">{days.map(renderWeekDay)}</div>
      </section>
    </div>}

    {view === 'day' && <div className="me-plan-day-view">
      <div className="me-plan-day-view-heading"><div><span>DAILY AGENDA</span><strong>{fullDate(date)}</strong></div><button type="button" onClick={() => setView('month')}>Back to month ↗</button></div>
    </div>}

    {view === 'year' && <div className="me-plan-year-layout">
      <main className="me-plan-year-grid" aria-label="Year overview">
        {Array.from({ length: 12 }, (_, monthIndex) => renderYearMonth(monthIndex))}
      </main>
    </div>}

    {view === 'events' && <div className="me-plan-events-layout">
      <main className="me-plan-events-feed">
        <header><div><span>EVENTS & OBSERVANCES</span><h2>{date.getFullYear()} · {date.toLocaleDateString('en-US', { month: 'long' })}</h2></div><span>{eventListForView.length} dates</span></header>
        {eventListForView.length
          ? eventFeedByMonth.map(([monthKey, monthEvents]) => <section className="me-plan-events-month" key={monthKey}>
            <h3>{new Date(monthKey + '-01T12:00:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</h3>
            {monthEvents.map((event) => renderCalendarEvent(event))}
          </section>)
          : <div className="me-plan-empty-agenda"><MeIcon name="calendar" size={18} /><span>No events match the selected filters in this period.</span></div>}
        <footer className="me-plan-feed-sources">
          <strong>Event sources</strong>
          <a href={PLAN_EVENT_SOURCES.cabinet} target="_blank" rel="noreferrer">Pakistan Cabinet Division ↗</a>
          <a href={PLAN_EVENT_SOURCES.mora} target="_blank" rel="noreferrer">Ministry of Religious Affairs ↗</a>
          <a href={PLAN_EVENT_SOURCES.aladhan} target="_blank" rel="noreferrer">AlAdhan Hijri calendar ↗</a>
          <a href={PLAN_EVENT_SOURCES.nager} target="_blank" rel="noreferrer">Nager.Date holiday dataset ↗</a>
        </footer>
      </main>
    </div>}

    </section>

    <section className="me-plan-selected-day" aria-label="Selected date details">
      {renderDayPanel(true)}
    </section>

    <div className="me-plan-data-footnote">
      <span>{eventLoading ? 'Refreshing public event feeds…' : eventsSnapshot.lastSyncedAt ? 'Event data checked ' + new Date(eventsSnapshot.lastSyncedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : 'Public event feeds have not synced yet.'}</span>
      <span>Public-holiday dataset dates are not government notifications. Islamic dates remain tentative until Pakistan’s official moon-sighting announcement.</span>
    </div>

    {form && <div className="me-plan-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) setForm(null); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="me-plan-form-title" className="me-plan-editor">
        <div className="me-plan-editor-heading">
          <div><p className="me-plan-eyebrow">MAKE TIME FOR WHAT MATTERS</p><h2 id="me-plan-form-title" className="type-workspace">{form.id ? 'Edit activity' : 'New activity'}</h2></div>
          <button type="button" className="me-plan-modal-close" aria-label="Close activity editor" onClick={() => setForm(null)} disabled={busy}><MeIcon name="close" size={17} /></button>
        </div>
        <form onSubmit={save}>
          <label>Activity<input autoFocus required maxLength={160} value={form.title} onChange={(e) => change({ title: e.target.value })} placeholder="What are you planning?" /></label>
          <label>Category<input required maxLength={64} list="me-plan-categories" value={form.category} onChange={(e) => change({ category: e.target.value })} /><datalist id="me-plan-categories">{['Personal', 'Work', 'Learning', 'Health', 'Faith', 'Routine', 'Entertainment'].map((category) => <option key={category} value={category} />)}</datalist></label>
          <div className="me-plan-fields">
            <label>Date<input type="date" required value={form.date} onChange={(e) => change({ date: e.target.value })} /></label>
            <label>Start time<input type="time" required value={form.time} onChange={(e) => change({ time: e.target.value })} /></label>
            <label>Duration (minutes)<input type="number" min={1} max={1440} required value={form.duration} onChange={(e) => change({ duration: Number(e.target.value) })} /></label>
          </div>
          {!form.id && <div className="me-plan-fields">
            <label>Repeat<select value={form.repeat} onChange={(e) => change({ repeat: e.target.value as Form['repeat'] })}><option value="none">Does not repeat</option><option value="daily">Every day</option><option value="weekly">Every week</option></select></label>
            {form.repeat !== 'none' && <label>Number of occurrences<input type="number" min={1} max={52} value={form.count} onChange={(e) => change({ count: Number(e.target.value) })} /></label>}
          </div>}
          {form.id && form.seriesId && <p className="me-plan-field-hint">This edits this occurrence only. Other dates in the series stay unchanged.</p>}
          <p className="me-plan-field-hint">Ends at {(() => { try { return timeLabel(startAt(form.date, form.time) + form.duration * 60); } catch { return '—'; } })()}</p>
          {formError && <p role="alert" className="me-plan-error">{formError}</p>}
          {alternatives.length > 0 && <div className="me-plan-suggestions"><span>Available times:</span>{alternatives.map((time) => <button key={time} type="button" onClick={() => change({ time })}>{time}</button>)}</div>}
          <div className="me-plan-editor-actions"><MeButton type="button" variant="secondary" disabled={busy} onClick={() => setForm(null)}>Cancel</MeButton><MeButton type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save activity'}</MeButton></div>
        </form>
      </section>
    </div>}

    {confirmDelete && <div className="me-plan-modal-backdrop"><section className="me-plan-editor" role="alertdialog" aria-labelledby="me-plan-delete-title" aria-modal="true"><p className="me-plan-eyebrow">REMOVE COMMITMENT</p><h2 id="me-plan-delete-title" className="type-workspace">Delete {confirmDelete.title}?</h2><p className="me-plan-field-hint">Only this occurrence will be removed. Other activities remain unchanged.</p><div className="me-plan-editor-actions"><MeButton variant="secondary" onClick={() => setConfirmDelete(null)} disabled={busy}>Cancel</MeButton><MeButton onClick={() => void remove()} disabled={busy}>Delete activity</MeButton></div></section></div>}
  </div>;
}
