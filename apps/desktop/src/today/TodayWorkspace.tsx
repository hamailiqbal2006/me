import React, { useEffect, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import type { CalendarEvent, LevelState, PrayerRecord, Task } from '@me/contracts';
import { MeIcon } from '../icons/MeIcon';
import {
  AnimatedNumber,
  AnimatedProgressTrack,
  CollapsibleSurface,
  MaskedTypography,
  MeMotionProvider,
  ProgressiveReveal,
  XpDeltaIndicator,
} from '../motion/MotionPrimitives';
import { ME_DURATION, ME_EASING, ME_TRANSITION } from '../motion/tokens';
import { mockTodayService } from '../services/mockTodayService';
import { CompactIconRail, type RailRouteId } from '../components/shell/CompactIconRail';
import { MeToastViewport, MeTooltip, type ToastMessage } from '../components/primitives/FeedbackAndOverlays';

export interface TodayWorkspaceProps {
  theme: 'carbon' | 'ivory';
  onToggleTheme: () => void;
  reducedMotion: boolean;
  onToggleReducedMotion: () => void;
}

function formatClock(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
}

export const TodayWorkspace: React.FC<TodayWorkspaceProps> = ({
  theme,
  onToggleTheme,
  reducedMotion,
  onToggleReducedMotion,
}) => {
  const [activeRoute, setActiveRoute] = useState<RailRouteId>('today');
  const [tasks, setTasks] = useState<Task[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [prayers, setPrayers] = useState<PrayerRecord[]>([]);
  const [levelState, setLevelState] = useState<LevelState>(() => mockTodayService.getLevelSnapshot());

  // Subtle XP feedback
  const [lastXpDelta, setLastXpDelta] = useState<number | null>(null);
  const [xpPulseId, setXpPulseId] = useState(0);

  // Learning surface interactive play/pause + clean secondary expansion
  const [learningPlaying, setLearningPlaying] = useState(false);
  const [sessionExpanded, setSessionExpanded] = useState(false);

  // Quick Task Creation disclosure
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskMinutes, setNewTaskMinutes] = useState<15 | 25 | 45>(25);

  // Compact Focus Timer
  const [focusSeconds, setFocusSeconds] = useState(25 * 60);
  const [focusRunning, setFocusRunning] = useState(false);

  // Notification indicator
  const [hasUnreadNotif, setHasUnreadNotif] = useState(true);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const featured = mockTodayService.getFeaturedLearningSession();

  const pushToast = (tone: ToastMessage['tone'], title: string, detail?: string) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, tone, title, detail }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  };

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    void (async () => {
      const res = await mockTodayService.getTodayTimeline('2026-12-07');
      if (res.ok && res.data) {
        setTasks(res.data.tasks);
        setEvents(res.data.events);
        setPrayers(res.data.prayers);
      }
    })();
  }, []);

  useEffect(() => {
    if (!focusRunning || focusSeconds <= 0) return;
    const id = window.setInterval(() => {
      setFocusSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [focusRunning, focusSeconds]);

  const totalCount = tasks.length;
  const completedCount = tasks.filter((t) => t.status === 'completed').length;
  const completionRatio = totalCount > 0 ? completedCount / totalCount : 0;

  // Circular ring metrics (100px diameter, rounded stroke caps)
  const ringSize = 96;
  const ringStroke = 9;
  const ringRadius = (ringSize - ringStroke) / 2;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - completionRatio);

  const handleToggleTask = async (task: Task) => {
    const wasCompleted = task.status === 'completed';
    const key = `today_complete_${task.id}`;
    const res = await mockTodayService.completeTask(task.id, task.estimatedMinutes, key);
    if (res.ok && res.data) {
      setTasks((prev) => prev.map((t) => (t.id === task.id ? res.data! : t)));
      if (!wasCompleted) {
        const nextLevel = mockTodayService.getLevelSnapshot();
        if (nextLevel.totalNetXp > levelState.totalNetXp) {
          setLevelState(nextLevel);
          setLastXpDelta(35);
          setXpPulseId((p) => p + 1);
        }
      }
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    const res = await mockTodayService.createTask(
      {
        title: newTaskTitle,
        priority: 'p2',
        estimatedMinutes: newTaskMinutes,
      },
      `quick_${Date.now()}`
    );
    if (res.ok && res.data) {
      const timeline = await mockTodayService.getTodayTimeline('2026-12-07');
      if (timeline.ok && timeline.data) {
        setTasks(timeline.data.tasks);
        setEvents(timeline.data.events);
      }
      setNewTaskTitle('');
      setQuickAddOpen(false);
    }
  };

  const handleSelectRail = (route: RailRouteId) => {
    setActiveRoute(route);
    if (route !== 'today') {
      pushToast('learn', `${route.charAt(0).toUpperCase() + route.slice(1)}`, 'Scheduled for Phase 03.');
    }
  };

  const nextPrayer = prayers.find((p) => p.status === 'upcoming') ?? prayers[prayers.length - 1];
  const focusMins = String(Math.floor(focusSeconds / 60)).padStart(2, '0');
  const focusSecs = String(focusSeconds % 60).padStart(2, '0');
  const focusModified = focusRunning || focusSeconds !== 25 * 60;

  return (
    <MeMotionProvider forceReducedMotion={reducedMotion}>
      <div
        data-theme={theme}
        className="me-today-shell"
        style={{ background: 'var(--surface-canvas)', color: 'var(--ink-primary)' }}
      >
        <CompactIconRail
          activeRoute={activeRoute}
          onSelectRoute={handleSelectRail}
          theme={theme}
          onToggleTheme={onToggleTheme}
          reducedMotion={reducedMotion}
          onToggleReducedMotion={onToggleReducedMotion}
          onOpenSettings={() => pushToast('complete', 'Preferences', 'Settings workspace arrives in Phase 03.')}
        />

        <main className="me-today-canvas">
          {/* REFINED HEADER: Date + TODAY. + Champagne Prestige Pill + Notifications */}
          <header className="me-today-header">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span className="type-caption" style={{ color: 'var(--ink-muted)' }}>
                Monday, 7 Dec
              </span>
              <MaskedTypography
                text="TODAY."
                revealKey="today-refined"
                reduced={reducedMotion}
                as="h1"
                className="type-hero"
                style={{ margin: 0 }}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <XpDeltaIndicator lastDelta={lastXpDelta} pulseId={xpPulseId} reduced={reducedMotion} />

              {/* Restrained Champagne Prestige Pill */}
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '8px 14px',
                  borderRadius: 'var(--radius-button)',
                  background: 'var(--surface-champagne-soft)',
                  color: 'var(--ink-primary)',
                }}
              >
                <MeIcon name="xp" size={16} color="var(--accent-prestige)" label="XP" />
                <span className="type-caption" style={{ fontWeight: 700, color: 'var(--accent-prestige)' }}>
                  Level {levelState.currentLevel}
                </span>
                <span className="type-timer" style={{ fontSize: '0.875rem', color: 'var(--ink-primary)' }}>
                  <AnimatedNumber value={levelState.totalNetXp} suffix=" XP" reduced={reducedMotion} />
                </span>
              </div>

              {/* Essential Notification Control */}
              <MeTooltip text="Reminders">
                <m.button
                  type="button"
                  aria-label="Notifications"
                  whileTap={reducedMotion ? undefined : { scale: 0.93 }}
                  transition={ME_TRANSITION.snap}
                  onClick={() => {
                    setHasUnreadNotif(false);
                    pushToast('learn', 'Session reminder', 'LLM Fundamentals starts at 17:00.');
                  }}
                  style={{
                    position: 'relative',
                    width: 40,
                    height: 40,
                    borderRadius: 'var(--radius-pill)',
                    background: 'var(--surface-elevated)',
                    border: 'none',
                    color: 'var(--ink-primary)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <MeIcon name="notifications" size={18} label="Notifications" />
                  {hasUnreadNotif && (
                    <span
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        top: 8,
                        right: 9,
                        width: 7,
                        height: 7,
                        borderRadius: 'var(--radius-pill)',
                        background: 'var(--me-vermilion)',
                      }}
                    />
                  )}
                </m.button>
              </MeTooltip>
            </div>
          </header>

          {/* BALANCED ASYMMETRIC TWO-COLUMN COMPOSITION */}
          <ProgressiveReveal reduced={reducedMotion}>
            <div className="me-today-columns">
              {/* PRIMARY COLUMN: Learning Surface + Today's Schedule */}
              <div className="me-today-primary-col">
                {/* DOMINANT ELECTRIC COBALT LEARNING SURFACE */}
                <section
                  aria-label="Next learning session"
                  style={{
                    background: 'var(--me-cobalt)',
                    color: '#FFFFFF',
                    borderRadius: 'var(--radius-major)',
                    padding: 'clamp(22px, 2.4vw, 30px)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '20px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                    <span
                      className="type-caption"
                      style={{
                        color: 'rgba(255, 255, 255, 0.88)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '8px',
                      }}
                    >
                      <MeIcon name="learn" size={18} color="#FFFFFF" />
                      {featured.upNextTimeLabel}
                    </span>

                    <MeTooltip text={sessionExpanded ? 'Hide session details' : 'Session details'}>
                      <m.button
                        type="button"
                        aria-label={sessionExpanded ? 'Collapse session details' : 'Expand session details'}
                        aria-expanded={sessionExpanded}
                        whileTap={reducedMotion ? undefined : { scale: 0.92 }}
                        onClick={() => setSessionExpanded((v) => !v)}
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 'var(--radius-pill)',
                          background: 'rgba(17, 17, 17, 0.2)',
                          color: '#FFFFFF',
                          border: 'none',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <MeIcon name={sessionExpanded ? 'collapse' : 'expand'} size={17} color="#FFFFFF" />
                      </m.button>
                    </MeTooltip>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '20px' }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <h2
                        className="type-workspace"
                        style={{
                          margin: 0,
                          color: '#FFFFFF',
                          fontSize: 'clamp(1.75rem, 2.7vw, 2.35rem)',
                        }}
                      >
                        {featured.courseTitle}
                      </h2>
                      <div
                        className="type-body"
                        style={{ color: 'rgba(255, 255, 255, 0.86)', marginTop: '6px', fontSize: '0.9375rem' }}
                      >
                        {featured.sessionProgressLabel} · {featured.remainingLabel}
                      </div>
                    </div>

                    {/* Prominent Circular Play/Resume Button */}
                    <MeTooltip text={learningPlaying ? 'Pause session' : 'Resume session'}>
                      <m.button
                        type="button"
                        aria-label={learningPlaying ? 'Pause learning session' : 'Play learning session'}
                        whileHover={reducedMotion ? undefined : { scale: 1.04 }}
                        whileTap={reducedMotion ? undefined : { scale: 0.94 }}
                        transition={ME_TRANSITION.snap}
                        onClick={() => {
                          const next = !learningPlaying;
                          setLearningPlaying(next);
                          if (next) {
                            pushToast('learn', 'Session active', `Resumed ${featured.courseTitle}`);
                          }
                        }}
                        style={{
                          width: 54,
                          height: 54,
                          borderRadius: 'var(--radius-pill)',
                          background: '#111111',
                          color: '#FFFFFF',
                          border: 'none',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          flexShrink: 0,
                        }}
                      >
                        <AnimatePresence mode="wait" initial={false}>
                          <m.span
                            key={learningPlaying ? 'pause' : 'play'}
                            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.78 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.78 }}
                            transition={{ duration: reducedMotion ? 0 : ME_DURATION.icon }}
                            style={{ display: 'inline-flex' }}
                          >
                            <MeIcon
                              name={learningPlaying ? 'pause' : 'play'}
                              size={22}
                              color="#FFFFFF"
                              label={learningPlaying ? 'Pause' : 'Play'}
                            />
                          </m.span>
                        </AnimatePresence>
                      </m.button>
                    </MeTooltip>
                  </div>

                  {/* Minimal Rounded Progress Indicator */}
                  <AnimatedProgressTrack
                    progress={featured.progressPercent}
                    accent="#FFFFFF"
                    trackBackground="rgba(17, 17, 17, 0.24)"
                    height={6}
                    reduced={reducedMotion}
                  />

                  {/* Clean Secondary Expansion */}
                  <CollapsibleSurface expanded={sessionExpanded} reduced={reducedMotion}>
                    <div
                      style={{
                        borderRadius: 'var(--radius-secondary)',
                        background: 'rgba(17, 17, 17, 0.22)',
                        padding: '14px 16px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
                        <span className="type-caption" style={{ color: '#FFFFFF', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <MeIcon name="time" size={15} color="#FFFFFF" />
                          Resume from {featured.resumePositionLabel}
                        </span>
                        <span className="type-caption" style={{ color: 'rgba(255,255,255,0.85)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <MeIcon name="bookmark" size={15} color="#FFFFFF" />
                          {featured.notesAnchoredCount} saved notes
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => pushToast('learn', 'Session workspace', 'Full YouTube player opens in Phase 03.')}
                        style={{
                          background: '#FFFFFF',
                          color: '#111111',
                          border: 'none',
                          borderRadius: 'var(--radius-button)',
                          padding: '7px 14px',
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Open session
                      </button>
                    </div>
                  </CollapsibleSurface>
                </section>

                {/* TODAY'S SCHEDULE — Clean Chronological List + Compact Quick Add */}
                <section
                  aria-label="Today's schedule"
                  style={{
                    background: 'var(--surface-elevated)',
                    borderRadius: 'var(--radius-major)',
                    padding: 'clamp(20px, 2.2vw, 26px)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '14px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h2 className="type-section" style={{ margin: 0 }}>
                      Today's schedule
                    </h2>

                    <MeTooltip text={quickAddOpen ? 'Close quick add' : 'Add task'}>
                      <m.button
                        type="button"
                        aria-label={quickAddOpen ? 'Cancel adding task' : 'Add task'}
                        aria-expanded={quickAddOpen}
                        whileHover={reducedMotion ? undefined : { scale: 1.05 }}
                        whileTap={reducedMotion ? undefined : { scale: 0.93 }}
                        transition={ME_TRANSITION.snap}
                        onClick={() => setQuickAddOpen((v) => !v)}
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 'var(--radius-pill)',
                          background: quickAddOpen ? 'var(--surface-interactive)' : 'var(--me-vermilion)',
                          color: quickAddOpen ? 'var(--ink-primary)' : '#111111',
                          border: 'none',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <MeIcon name={quickAddOpen ? 'close' : 'add'} size={17} />
                      </m.button>
                    </MeTooltip>
                  </div>

                  {/* Smoothly Revealed Inline Task Creation Form */}
                  <CollapsibleSurface expanded={quickAddOpen} reduced={reducedMotion}>
                    <form
                      onSubmit={handleAddTask}
                      style={{
                        background: 'var(--surface-interactive)',
                        borderRadius: 'var(--radius-secondary)',
                        padding: '12px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        flexWrap: 'wrap',
                        marginBottom: '4px',
                      }}
                    >
                      <input
                        type="text"
                        aria-label="New task title"
                        value={newTaskTitle}
                        onChange={(e) => setNewTaskTitle(e.target.value)}
                        placeholder="What needs to be completed?"
                        autoFocus
                        style={{
                          flex: '1 1 200px',
                          background: 'var(--surface-canvas)',
                          border: '1px solid var(--border-hairline)',
                          borderRadius: 'var(--radius-button)',
                          padding: '9px 12px',
                          fontSize: '0.875rem',
                          color: 'var(--ink-primary)',
                        }}
                      />
                      <div
                        style={{
                          display: 'inline-flex',
                          background: 'var(--surface-canvas)',
                          borderRadius: 'var(--radius-button)',
                          padding: '2px',
                        }}
                      >
                        {([15, 25, 45] as const).map((mVal) => (
                          <button
                            key={mVal}
                            type="button"
                            onClick={() => setNewTaskMinutes(mVal)}
                            className="type-caption"
                            style={{
                              padding: '6px 10px',
                              borderRadius: '10px',
                              border: 'none',
                              cursor: 'pointer',
                              background: newTaskMinutes === mVal ? 'var(--ink-primary)' : 'transparent',
                              color: newTaskMinutes === mVal ? 'var(--ink-inverse)' : 'var(--ink-secondary)',
                            }}
                          >
                            {mVal}m
                          </button>
                        ))}
                      </div>
                      <button
                        type="submit"
                        style={{
                          background: 'var(--me-vermilion)',
                          color: '#111111',
                          border: 'none',
                          borderRadius: 'var(--radius-button)',
                          padding: '9px 14px',
                          fontSize: '0.8125rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setQuickAddOpen(false);
                          setNewTaskTitle('');
                        }}
                        style={{
                          background: 'transparent',
                          color: 'var(--ink-muted)',
                          border: 'none',
                          padding: '8px 10px',
                          fontSize: '0.8125rem',
                          cursor: 'pointer',
                        }}
                      >
                        Cancel
                      </button>
                    </form>
                  </CollapsibleSurface>

                  {/* Unboxed Chronological Schedule List */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {tasks.map((task, idx) => {
                      const done = task.status === 'completed';
                      const ev = events[idx];
                      const timeLabel = ev ? formatClock(ev.startUtc) : 'Today';
                      return (
                        <m.button
                          key={task.id}
                          type="button"
                          onClick={() => void handleToggleTask(task)}
                          whileTap={reducedMotion ? undefined : { scale: 0.992 }}
                          transition={ME_TRANSITION.snap}
                          aria-pressed={done}
                          style={{
                            display: 'grid',
                            gridTemplateColumns: '52px 26px minmax(0, 1fr) auto',
                            alignItems: 'center',
                            gap: '12px',
                            padding: '11px 10px',
                            borderRadius: 'var(--radius-secondary)',
                            background: 'transparent',
                            border: 'none',
                            textAlign: 'left',
                            cursor: 'pointer',
                            transition: reducedMotion ? 'none' : 'background-color 140ms ease',
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.background = 'var(--surface-interactive)';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.background = 'transparent';
                          }}
                        >
                          <span
                            className="type-timer"
                            style={{
                              fontSize: '0.78rem',
                              color: done ? 'var(--ink-muted)' : 'var(--ink-secondary)',
                            }}
                          >
                            {timeLabel}
                          </span>

                          {/* Mineral Green Completion Glyph */}
                          <span
                            aria-hidden="true"
                            style={{
                              width: 22,
                              height: 22,
                              borderRadius: '8px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              background: done ? 'var(--me-mineral)' : 'transparent',
                              border: `2px solid ${done ? 'var(--me-mineral)' : 'var(--border-strong)'}`,
                              color: '#111111',
                              transition: reducedMotion ? 'none' : 'all 180ms ease',
                            }}
                          >
                            {done && (
                              <m.span
                                initial={reducedMotion ? { scale: 1 } : { scale: 0.5, opacity: 0 }}
                                animate={{ scale: 1, opacity: 1 }}
                                transition={reducedMotion ? { duration: 0 } : ME_TRANSITION.snap}
                                style={{ display: 'inline-flex' }}
                              >
                                <MeIcon name="complete" size={13} color="#111111" />
                              </m.span>
                            )}
                          </span>

                          <span
                            className="type-body"
                            style={{
                              color: done ? 'var(--ink-muted)' : 'var(--ink-primary)',
                              textDecoration: done ? 'line-through' : 'none',
                              fontWeight: done ? 400 : 500,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {task.title}
                          </span>

                          <span className="type-caption" style={{ color: 'var(--ink-muted)' }}>
                            {task.estimatedMinutes}m
                          </span>
                        </m.button>
                      );
                    })}
                  </div>
                </section>
              </div>

              {/* SECONDARY COLUMN: Daily Progress + Focus + Next Prayer */}
              <div className="me-today-secondary-col">
                {/* DAILY PROGRESS — Neutral Rounded Surface + Restrained Vermilion Ring */}
                <section
                  aria-label="Daily progress"
                  style={{
                    background: 'var(--surface-elevated)',
                    borderRadius: 'var(--radius-major)',
                    padding: '22px 24px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '18px',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <span className="type-label" style={{ color: 'var(--ink-secondary)' }}>
                      Daily progress
                    </span>
                    <div className="type-metric" style={{ fontSize: '2.35rem', color: 'var(--ink-primary)' }}>
                      <AnimatedNumber value={completedCount} reduced={reducedMotion} />
                      <span style={{ color: 'var(--ink-muted)', fontWeight: 700 }}>/{totalCount}</span>
                    </div>
                    <span className="type-caption" style={{ color: 'var(--ink-muted)' }}>
                      {totalCount === 0 ? 'No tasks yet' : 'Completed'}
                    </span>
                  </div>

                  {/* Animated Circular Progress Ring (Rounded Stroke Caps) */}
                  <div
                    role="progressbar"
                    aria-label="Daily task completion"
                    aria-valuenow={Math.round(completionRatio * 100)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    style={{ position: 'relative', width: ringSize, height: ringSize, flexShrink: 0 }}
                  >
                    <svg width={ringSize} height={ringSize} style={{ transform: 'rotate(-90deg)' }}>
                      <circle
                        cx={ringSize / 2}
                        cy={ringSize / 2}
                        r={ringRadius}
                        fill="none"
                        stroke="var(--surface-interactive)"
                        strokeWidth={ringStroke}
                      />
                      <m.circle
                        cx={ringSize / 2}
                        cy={ringSize / 2}
                        r={ringRadius}
                        fill="none"
                        stroke="var(--me-vermilion)"
                        strokeWidth={ringStroke}
                        strokeLinecap="round"
                        strokeDasharray={ringCircumference}
                        initial={false}
                        animate={{ strokeDashoffset: ringOffset }}
                        transition={
                          reducedMotion
                            ? { duration: 0 }
                            : { duration: ME_DURATION.counter, ease: ME_EASING.editorial }
                        }
                      />
                    </svg>
                    <div
                      className="type-timer"
                      style={{
                        position: 'absolute',
                        inset: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '0.95rem',
                        color: 'var(--ink-primary)',
                      }}
                    >
                      {totalCount === 0 ? '—' : `${Math.round(completionRatio * 100)}%`}
                    </div>
                  </div>
                </section>

                {/* FOCUS — Compact Independent Neutral Surface + Restrained Vermilion Action */}
                <section
                  aria-label="Focus timer"
                  style={{
                    background: 'var(--surface-elevated)',
                    borderRadius: 'var(--radius-major)',
                    padding: '22px 24px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '14px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span
                      className="type-label"
                      style={{ color: 'var(--ink-secondary)', display: 'inline-flex', alignItems: 'center', gap: '7px' }}
                    >
                      <MeIcon name="focus" size={16} color="var(--accent-action)" />
                      Focus
                    </span>
                    {focusRunning && (
                      <span className="type-caption" style={{ color: 'var(--accent-action)', fontWeight: 600 }}>
                        Active
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px' }}>
                    <div className="type-timer" style={{ fontSize: '2.5rem', color: 'var(--ink-primary)' }}>
                      {focusMins}:{focusSecs}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      {focusModified && (
                        <MeTooltip text="Reset timer">
                          <m.button
                            type="button"
                            aria-label="Reset focus timer"
                            whileTap={reducedMotion ? undefined : { scale: 0.92 }}
                            onClick={() => {
                              setFocusRunning(false);
                              setFocusSeconds(25 * 60);
                            }}
                            style={{
                              width: 38,
                              height: 38,
                              borderRadius: 'var(--radius-pill)',
                              background: 'var(--surface-interactive)',
                              color: 'var(--ink-primary)',
                              border: 'none',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                            }}
                          >
                            <MeIcon name="recover" size={17} label="Reset timer" />
                          </m.button>
                        </MeTooltip>
                      )}

                      <MeTooltip text={focusRunning ? 'Pause focus' : 'Start focus'}>
                        <m.button
                          type="button"
                          aria-label={focusRunning ? 'Pause focus timer' : 'Start focus timer'}
                          whileHover={reducedMotion ? undefined : { scale: 1.04 }}
                          whileTap={reducedMotion ? undefined : { scale: 0.94 }}
                          transition={ME_TRANSITION.snap}
                          onClick={() => setFocusRunning((r) => !r)}
                          style={{
                            width: 46,
                            height: 46,
                            borderRadius: 'var(--radius-pill)',
                            background: 'var(--me-vermilion)',
                            color: '#111111',
                            border: 'none',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                          }}
                        >
                          <MeIcon
                            name={focusRunning ? 'pause' : 'play'}
                            size={19}
                            color="#111111"
                            label={focusRunning ? 'Pause' : 'Start'}
                          />
                        </m.button>
                      </MeTooltip>
                    </div>
                  </div>
                </section>

                {/* NEXT PRAYER — Compact Mineral-Tinted Surface (Non-Punitive) */}
                {nextPrayer && (
                  <section
                    aria-label="Next prayer"
                    style={{
                      background: 'var(--surface-faith)',
                      borderRadius: 'var(--radius-major)',
                      padding: '20px 24px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '14px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                      <div
                        style={{
                          width: 42,
                          height: 42,
                          borderRadius: 'var(--radius-secondary)',
                          background: 'var(--surface-elevated)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <MeIcon name="faith" size={20} color="var(--accent-complete)" label="Next prayer" />
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        <span className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                          Next prayer · Demo
                        </span>
                        <div className="type-section" style={{ textTransform: 'capitalize', fontSize: '1.15rem' }}>
                          {nextPrayer.prayerName}{' '}
                          <span className="type-timer" style={{ fontSize: '0.95rem', color: 'var(--accent-complete)', marginLeft: 4 }}>
                            15:42
                          </span>
                        </div>
                      </div>
                    </div>

                    <MeTooltip
                      text={
                        nextPrayer.status === 'prayed_on_time'
                          ? 'Logged (no XP impact)'
                          : 'Mark prayed (no XP impact)'
                      }
                    >
                      <m.button
                        type="button"
                        aria-label={nextPrayer.status === 'prayed_on_time' ? 'Prayer logged' : 'Mark prayer completed'}
                        aria-pressed={nextPrayer.status === 'prayed_on_time'}
                        whileTap={reducedMotion ? undefined : { scale: 0.92 }}
                        onClick={() => {
                          const updated = mockTodayService.togglePrayerStatus(nextPrayer.id);
                          setPrayers(updated);
                        }}
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 'var(--radius-pill)',
                          background:
                            nextPrayer.status === 'prayed_on_time'
                              ? 'var(--me-mineral)'
                              : 'var(--surface-elevated)',
                          color: nextPrayer.status === 'prayed_on_time' ? '#111111' : 'var(--ink-secondary)',
                          border: 'none',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <MeIcon name="complete" size={16} />
                      </m.button>
                    </MeTooltip>
                  </section>
                )}
              </div>
            </div>
          </ProgressiveReveal>
        </main>

        <MeToastViewport
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
      </div>
    </MeMotionProvider>
  );
};
