import React, { useEffect, useState } from 'react';
import type { CalendarEvent, LevelState, PrayerRecord, Task } from '@me/contracts';
import { MeIcon } from '../icons/MeIcon';
import {
  AnimatedNumber,
  AnimatedProgressTrack,
  CollapsibleSurface,
  MaskedTypography,
  MeMotionProvider,
  PressableMotion,
  ProgressiveReveal,
  TaskCompletionRow,
  XpDeltaIndicator,
} from '../motion/MotionPrimitives';
import { mockTodayService } from '../services/mockTodayService';
import { CompactIconRail, type RailRouteId } from '../components/shell/CompactIconRail';
import { MeToastViewport, type ToastMessage } from '../components/primitives/FeedbackAndOverlays';

export interface TodayWorkspaceProps {
  theme: 'carbon' | 'ivory';
  onToggleTheme: () => void;
  reducedMotion: boolean;
  onToggleReducedMotion: () => void;
  onOpenDesignSystem: () => void;
}

function formatUtcClock(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
}

export const TodayWorkspace: React.FC<TodayWorkspaceProps> = ({
  theme,
  onToggleTheme,
  reducedMotion,
  onToggleReducedMotion,
  onOpenDesignSystem,
}) => {
  const [activeRoute, setActiveRoute] = useState<RailRouteId>('today');
  const [tasks, setTasks] = useState<Task[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [prayers, setPrayers] = useState<PrayerRecord[]>([]);
  const [levelState, setLevelState] = useState<LevelState>(() => mockTodayService.getLevelSnapshot());

  // XP feedback
  const [lastXpDelta, setLastXpDelta] = useState<number | null>(null);
  const [xpPulseId, setXpPulseId] = useState(0);

  // Quick Task Creation
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskMinutes, setNewTaskMinutes] = useState<15 | 25 | 45>(25);

  // Expandable Learning Session surface
  const [sessionExpanded, setSessionExpanded] = useState(false);

  // Inline Focus Timer inside Vermilion block
  const [focusSeconds, setFocusSeconds] = useState(25 * 60);
  const [focusRunning, setFocusRunning] = useState(false);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const featuredLearning = mockTodayService.getFeaturedLearningSession();

  const pushToast = (tone: ToastMessage['tone'], title: string, detail?: string) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, tone, title, detail }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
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

  const completedCount = tasks.filter((t) => t.status === 'completed').length;
  const totalCount = Math.max(1, tasks.length);
  const completionPercent = Math.round((completedCount / totalCount) * 100);

  const handleToggleTask = async (task: Task) => {
    const wasCompleted = task.status === 'completed';
    const key = `today_toggle_${task.id}_${task.version}`;
    const res = await mockTodayService.completeTask(task.id, task.estimatedMinutes, key);
    if (res.ok && res.data) {
      setTasks((prev) => prev.map((t) => (t.id === task.id ? res.data! : t)));
      if (!wasCompleted) {
        setLevelState(mockTodayService.getLevelSnapshot());
        setLastXpDelta(35);
        setXpPulseId((p) => p + 1);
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
      pushToast('action', 'Commitment Scheduled', `${res.data.title} (${newTaskMinutes}M)`);
    }
  };

  const handleSelectRail = (route: RailRouteId) => {
    setActiveRoute(route);
    if (route !== 'today') {
      pushToast('learn', `${route.toUpperCase()} Workspace`, 'Phase 01.1 locks focus on TODAY. visual direction.');
    }
  };

  const nextPrayer = prayers.find((p) => p.status === 'upcoming') ?? prayers[prayers.length - 1];
  const focusMins = String(Math.floor(focusSeconds / 60)).padStart(2, '0');
  const focusSecs = String(focusSeconds % 60).padStart(2, '0');

  return (
    <MeMotionProvider forceReducedMotion={reducedMotion}>
      <div data-theme={theme} className="me-today-shell" style={{ background: 'var(--surface-canvas)', color: 'var(--ink-primary)' }}>
        <CompactIconRail
          activeRoute={activeRoute}
          onSelectRoute={handleSelectRail}
          theme={theme}
          onToggleTheme={onToggleTheme}
          reducedMotion={reducedMotion}
          onToggleReducedMotion={onToggleReducedMotion}
          onOpenDesignSystem={onOpenDesignSystem}
        />

        <main className="me-today-canvas">
          {/* TOP EDITORIAL HEADER STRIP */}
          <header className="me-today-header">
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '18px', flexWrap: 'wrap' }}>
              <MaskedTypography
                text="TODAY."
                revealKey="today-hero"
                reduced={reducedMotion}
                as="h1"
                className="type-hero"
                style={{
                  fontSize: 'clamp(3rem, 5.2vw, 5.25rem)',
                  letterSpacing: '-0.055em',
                  lineHeight: 0.86,
                  margin: 0,
                } as React.CSSProperties}
              />
              <span
                className="type-timer"
                style={{
                  fontSize: '0.8125rem',
                  color: 'var(--ink-secondary)',
                  letterSpacing: '0.06em',
                }}
              >
                MON // 07 DEC 2026
              </span>
            </div>

            {/* Level + XP Telemetry */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
              <XpDeltaIndicator lastDelta={lastXpDelta} pulseId={xpPulseId} reduced={reducedMotion} />
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'baseline',
                  gap: '12px',
                  padding: '8px 14px',
                  background: '#111111',
                  color: '#F2EFE6',
                  border: '1px solid var(--border-strong)',
                }}
              >
                <span className="type-label" style={{ color: '#D9BD86', letterSpacing: '0.1em' }}>
                  LVL {String(levelState.currentLevel).padStart(2, '0')}
                </span>
                <span className="type-timer" style={{ fontSize: '1.35rem', color: '#F2EFE6' }}>
                  <AnimatedNumber value={levelState.totalNetXp} suffix=" XP" reduced={reducedMotion} />
                </span>
              </div>
            </div>
          </header>

          {/* HERO COLOUR-BLOCK COMPOSITION */}
          <ProgressiveReveal reduced={reducedMotion}>
            <section className="me-today-split">
              {/* DOMINANT ELECTRIC COBALT LEARNING SURFACE */}
              <div
                style={{
                  background: '#4263EB',
                  color: '#FFFFFF',
                  padding: 'clamp(22px, 2.5vw, 34px)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '20px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                  <span
                    className="type-label"
                    style={{ color: '#F2EFE6', letterSpacing: '0.12em', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                  >
                    <MeIcon name="learn" size={14} color="#FFFFFF" />
                    NEXT LEARNING SESSION · {featuredLearning.reminderLeadMinutes}M LEAD
                  </span>
                  <span
                    className="type-timer"
                    style={{
                      background: '#111111',
                      color: '#F2EFE6',
                      padding: '4px 10px',
                      fontSize: '0.75rem',
                    }}
                  >
                    {featuredLearning.segmentLabel}
                  </span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <h2
                    className="type-workspace"
                    style={{
                      margin: 0,
                      color: '#FFFFFF',
                      fontSize: 'clamp(1.75rem, 2.8vw, 2.75rem)',
                      letterSpacing: '-0.035em',
                      lineHeight: 0.98,
                      textTransform: 'uppercase',
                    }}
                  >
                    {featuredLearning.segmentTitle}
                  </h2>

                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '18px', flexWrap: 'wrap' }}>
                    <span
                      className="type-timer"
                      style={{ fontSize: 'clamp(1.5rem, 2.4vw, 2.25rem)', color: '#FFFFFF' }}
                    >
                      {featuredLearning.segmentRangeLabel}
                    </span>
                    <span className="type-label" style={{ color: '#F2EFE6' }}>
                      {featuredLearning.courseTitle}
                    </span>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <PressableMotion reduced={reducedMotion}>
                      <button
                        type="button"
                        onClick={() =>
                          pushToast(
                            'learn',
                            `Resuming @ ${featuredLearning.resumePositionLabel}`,
                            'Distraction-free YouTube IFrame workspace ready.'
                          )
                        }
                        style={{
                          background: '#111111',
                          color: '#FFFFFF',
                          border: '1px solid #111111',
                          padding: '12px 20px',
                          fontWeight: 800,
                          fontSize: '0.8125rem',
                          letterSpacing: '0.06em',
                          textTransform: 'uppercase',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '8px',
                          cursor: 'pointer',
                        }}
                      >
                        <MeIcon name="play" size={14} color="#FFFFFF" />
                        Resume {featuredLearning.resumePositionLabel}
                      </button>
                    </PressableMotion>

                    <button
                      type="button"
                      aria-expanded={sessionExpanded}
                      onClick={() => setSessionExpanded((v) => !v)}
                      style={{
                        background: 'rgba(17, 17, 17, 0.22)',
                        color: '#FFFFFF',
                        border: '1px solid rgba(255, 255, 255, 0.45)',
                        padding: '11px 16px',
                        fontWeight: 700,
                        fontSize: '0.75rem',
                        letterSpacing: '0.08em',
                        textTransform: 'uppercase',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        cursor: 'pointer',
                      }}
                    >
                      <span>{sessionExpanded ? 'Collapse Segment' : 'Inspect Segment'}</span>
                      <MeIcon name="chevronDown" size={14} color="#FFFFFF" />
                    </button>
                  </div>

                  <CollapsibleSurface expanded={sessionExpanded} reduced={reducedMotion}>
                    <div
                      style={{
                        marginTop: '4px',
                        padding: '14px 16px',
                        background: '#111111',
                        color: '#F2EFE6',
                        display: 'grid',
                        gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                        gap: '12px',
                      }}
                    >
                      <div>
                        <div className="type-label" style={{ color: '#8E8A80' }}>BOUNDARY PAUSE</div>
                        <div className="type-timer" style={{ fontSize: '1rem', marginTop: 4 }}>38:00</div>
                      </div>
                      <div>
                        <div className="type-label" style={{ color: '#8E8A80' }}>ANCHORED NOTES</div>
                        <div className="type-timer" style={{ fontSize: '1rem', marginTop: 4 }}>
                          0{featuredLearning.notesAnchoredCount} MARKS
                        </div>
                      </div>
                      <div>
                        <div className="type-label" style={{ color: '#8E8A80' }}>ASSESSMENT</div>
                        <div className="type-timer" style={{ fontSize: '1rem', marginTop: 4, color: '#D9BD86' }}>
                          0{featuredLearning.assessmentQuestionCount} QS READY
                        </div>
                      </div>
                    </div>
                  </CollapsibleSurface>
                </div>
              </div>

              {/* LARGE VERMILION DAILY COMPLETION & FOCUS SURFACE */}
              <div
                style={{
                  background: '#FF5934',
                  color: '#111111',
                  padding: 'clamp(22px, 2.5vw, 34px)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '16px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="type-label" style={{ color: '#111111', letterSpacing: '0.12em' }}>
                    DAILY COMPLETION
                  </span>
                  <span className="type-timer" style={{ fontSize: '0.9375rem', color: '#111111' }}>
                    {String(completedCount).padStart(2, '0')} / {String(totalCount).padStart(2, '0')}
                  </span>
                </div>

                <div>
                  <div
                    className="type-metric"
                    style={{
                      fontSize: 'clamp(4rem, 6.4vw, 6.25rem)',
                      letterSpacing: '-0.055em',
                      lineHeight: 0.85,
                      color: '#111111',
                    }}
                  >
                    <AnimatedNumber value={completionPercent} suffix="%" reduced={reducedMotion} />
                  </div>
                  <div style={{ marginTop: '14px' }}>
                    <AnimatedProgressTrack
                      progress={completionPercent}
                      accent="#111111"
                      trackBackground="rgba(17, 17, 17, 0.24)"
                      height={8}
                      reduced={reducedMotion}
                    />
                  </div>
                </div>

                {/* Direct Focus Session Entry */}
                <div
                  style={{
                    borderTop: '1px solid rgba(17, 17, 17, 0.25)',
                    paddingTop: '14px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div className="type-label" style={{ color: '#111111' }}>
                      {focusRunning ? 'FOCUS ARMED' : 'FOCUS SESSION'}
                    </div>
                    <div className="type-timer" style={{ fontSize: '1.65rem', color: '#111111', marginTop: 2 }}>
                      {focusMins}:{focusSecs}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <PressableMotion reduced={reducedMotion}>
                      <button
                        type="button"
                        onClick={() => setFocusRunning((r) => !r)}
                        style={{
                          background: '#111111',
                          color: '#F2EFE6',
                          border: 'none',
                          padding: '11px 16px',
                          fontWeight: 800,
                          fontSize: '0.75rem',
                          letterSpacing: '0.08em',
                          textTransform: 'uppercase',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '7px',
                          cursor: 'pointer',
                        }}
                      >
                        <MeIcon name={focusRunning ? 'pause' : 'focus'} size={14} color="#F2EFE6" />
                        {focusRunning ? 'Pause' : 'Start Focus'}
                      </button>
                    </PressableMotion>
                    {focusSeconds !== 25 * 60 && (
                      <button
                        type="button"
                        aria-label="Reset focus timer"
                        onClick={() => {
                          setFocusRunning(false);
                          setFocusSeconds(25 * 60);
                        }}
                        style={{
                          background: 'transparent',
                          color: '#111111',
                          border: '1px solid #111111',
                          padding: '10px 11px',
                          cursor: 'pointer',
                        }}
                      >
                        <MeIcon name="replay" size={14} color="#111111" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </section>
          </ProgressiveReveal>

          {/* LOWER EDITORIAL BAND: CHRONOLOGICAL TIMELINE + UPCOMING / SANCTUARY */}
          <ProgressiveReveal delay={0.08} reduced={reducedMotion}>
            <section className="me-today-split">
              {/* CHRONOLOGICAL TASK TIMELINE + QUICK ADD */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <span className="type-label" style={{ color: 'var(--ink-secondary)', letterSpacing: '0.12em' }}>
                    CHRONOLOGICAL TIMELINE
                  </span>
                  <span className="type-timer" style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
                    {String(tasks.length).padStart(2, '0')} ITEMS
                  </span>
                </div>

                {/* Quick Task Creation Bar */}
                <form
                  onSubmit={handleAddTask}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'minmax(0, 1fr) auto auto',
                    gap: '8px',
                    padding: '10px',
                    background: 'var(--surface-sunken)',
                    border: '1px solid var(--border-strong)',
                  }}
                >
                  <input
                    type="text"
                    aria-label="Quick task title"
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                    placeholder="+ Add commitment to today…"
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: 'var(--ink-primary)',
                      fontSize: '0.875rem',
                      padding: '4px 6px',
                      minWidth: 0,
                    }}
                  />
                  <div style={{ display: 'inline-flex', border: '1px solid var(--border-hairline)' }}>
                    {([15, 25, 45] as const).map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => setNewTaskMinutes(mins)}
                        className="type-timer"
                        style={{
                          padding: '6px 9px',
                          border: 'none',
                          fontSize: '0.72rem',
                          cursor: 'pointer',
                          background: newTaskMinutes === mins ? 'var(--ink-primary)' : 'transparent',
                          color: newTaskMinutes === mins ? 'var(--ink-inverse)' : 'var(--ink-secondary)',
                        }}
                      >
                        {mins}M
                      </button>
                    ))}
                  </div>
                  <button
                    type="submit"
                    style={{
                      background: 'var(--me-vermilion)',
                      color: '#111111',
                      border: 'none',
                      padding: '8px 16px',
                      fontWeight: 800,
                      fontSize: '0.75rem',
                      letterSpacing: '0.08em',
                      textTransform: 'uppercase',
                      cursor: 'pointer',
                    }}
                  >
                    Add
                  </button>
                </form>

                {/* Chronological Hairline Task List */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {tasks.map((task, idx) => {
                    const ev = events[idx];
                    const timeStamp = ev ? formatUtcClock(ev.startUtc) : 'FLEX';
                    return (
                      <div
                        key={task.id}
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '62px minmax(0, 1fr)',
                          alignItems: 'center',
                          gap: '10px',
                        }}
                      >
                        <span
                          className="type-timer"
                          style={{
                            fontSize: '0.75rem',
                            color: task.status === 'in_progress' ? 'var(--accent-learn)' : 'var(--ink-muted)',
                          }}
                        >
                          {timeStamp}
                        </span>
                        <TaskCompletionRow
                          completed={task.status === 'completed'}
                          title={task.title}
                          meta={`${task.estimatedMinutes}M`}
                          onToggle={() => void handleToggleTask(task)}
                          reduced={reducedMotion}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* RIGHT COLUMN: UPCOMING COMMITMENT + MINERAL FAITH STRIP + CHAMPAGNE RETENTION */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {/* Upcoming Commitment Monolith */}
                <div
                  style={{
                    background: '#111111',
                    color: '#F2EFE6',
                    padding: '22px 24px',
                    border: '1px solid #302F2B',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="type-label" style={{ color: '#FF5934', letterSpacing: '0.12em' }}>
                      UPCOMING COMMITMENT
                    </span>
                    <span className="type-timer" style={{ fontSize: '0.75rem', color: '#D9BD86' }}>
                      14:00 – 14:45
                    </span>
                  </div>
                  <div className="type-section" style={{ fontSize: '1.35rem', color: '#F2EFE6', letterSpacing: '-0.025em' }}>
                    CONTRACT AUDIT — DEEP FOCUS
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '6px', borderTop: '1px solid #2A2A27' }}>
                    <span className="type-timer" style={{ fontSize: '0.8125rem', color: '#BBB7AC' }}>
                      45M · P1 PRIORITY
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setFocusSeconds(45 * 60);
                        setFocusRunning(true);
                      }}
                      style={{
                        background: '#FF5934',
                        color: '#111111',
                        border: 'none',
                        padding: '7px 12px',
                        fontWeight: 800,
                        fontSize: '0.72rem',
                        letterSpacing: '0.08em',
                        textTransform: 'uppercase',
                        cursor: 'pointer',
                      }}
                    >
                      Arm 45M
                    </button>
                  </div>
                </div>

                {/* Mineral Green Sanctuary Strip (Non-Punitive Faith Window) */}
                {nextPrayer && (
                  <div
                    style={{
                      background: '#6F9D83',
                      color: '#111111',
                      padding: '18px 22px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '14px',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <span
                        className="type-label"
                        style={{ color: '#111111', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                      >
                        <MeIcon name="faith" size={14} color="#111111" />
                        FAITH WINDOW · PROTECTED
                      </span>
                      <div className="type-section" style={{ fontSize: '1.25rem', textTransform: 'uppercase' }}>
                        {nextPrayer.prayerName} · 15:42
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const updated = mockTodayService.togglePrayerStatus(nextPrayer.id);
                        setPrayers(updated);
                      }}
                      style={{
                        background: '#111111',
                        color: '#F2EFE6',
                        border: 'none',
                        padding: '8px 13px',
                        fontWeight: 700,
                        fontSize: '0.72rem',
                        letterSpacing: '0.08em',
                        textTransform: 'uppercase',
                        cursor: 'pointer',
                      }}
                    >
                      {nextPrayer.status === 'prayed_on_time' ? 'Prayed' : 'Log Prayer'}
                    </button>
                  </div>
                )}

                {/* Champagne Retention & Progression Strip */}
                <div
                  style={{
                    background: '#D9BD86',
                    color: '#111111',
                    padding: '18px 22px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                  }}
                >
                  <div>
                    <div className="type-label" style={{ color: '#111111' }}>
                      SPACED RETENTION
                    </div>
                    <div className="type-section" style={{ fontSize: '1.15rem', marginTop: 2 }}>
                      18 FSRS CARDS CLEARED
                    </div>
                  </div>
                  <div className="type-timer" style={{ fontSize: '1.25rem', color: '#111111' }}>
                    {levelState.xpIntoCurrentLevel}/{levelState.xpRequiredForNextLevel}
                  </div>
                </div>
              </div>
            </section>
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
