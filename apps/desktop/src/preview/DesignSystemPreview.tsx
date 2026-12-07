import React, { Suspense, useState } from 'react';
import { RANK_PRESENTATION_ORDER } from '../tokens/rankIdentity';

const LazyCharacterLabPanel = React.lazy(() =>
  import('../characters/CharacterLabPanel').then((m) => ({ default: m.CharacterLabPanel }))
);
import {
  MeButton,
  MeIconButton,
  MeWordmark,
} from '../components/primitives/BrandAndButtons';
import {
  MeCalendarBlock,
  MeCircularProgress,
  MeCountdownTimer,
  MeNavRail,
  MeProgressBar,
  MeTaskStatusBadge,
  MeXpCounter,
  type NavItem,
} from '../components/primitives/DisplayAndDomainPrimitives';
import {
  MeDialog,
  MeEmptyState,
  MeErrorState,
  MeLoadingState,
  MeToastViewport,
  MeTooltip,
  type ToastMessage,
} from '../components/primitives/FeedbackAndOverlays';
import {
  MeCheckbox,
  MeRadioGroup,
  MeSearchInput,
  MeSegmentedControl,
  MeSelect,
  MeSlider,
  MeTextInput,
  MeToggle,
} from '../components/primitives/FormControls';
import { MeIcon, type MeIconName } from '../icons/MeIcon';
import {
  AnimatedNumber,
  CollapsibleSurface,
  MaskedTypography,
  MeMotionProvider,
  PressableMotion,
  ProgressiveReveal,
  SnapTransition,
  TaskCompletionRow,
} from '../motion/MotionPrimitives';
import { YouTubeSpikeLab } from '../spikes/YouTubeSpikeLab';

const PALETTE_SWATCHES = [
  { name: 'Logo Background', hex: '#111111', role: 'Wordmark container, focus stage, exhibition backdrop', ink: '#F2EFE6', ratio: '18.0:1' },
  { name: 'Carbon', hex: '#151515', role: 'Primary dark foundation, editorial ink on Ivory', ink: '#F2EFE6', ratio: '17.3:1' },
  { name: 'Warm Ivory', hex: '#F2EFE6', role: 'Primary typography & editorial light canvas', ink: '#151515', ratio: '17.3:1' },
  { name: 'Vermilion', hex: '#FF5934', role: 'Primary actions, urgency, attention, focus timer', ink: '#111111', ratio: '5.6:1' },
  { name: 'Electric Cobalt', hex: '#4263EB', role: 'Learning sessions, assessments, intelligence', ink: '#FFFFFF', ratio: '5.1:1' },
  { name: 'Mineral Green', hex: '#6F9D83', role: 'Verified completion, prayer serenity, recovery', ink: '#111111', ratio: '6.1:1' },
  { name: 'Champagne', hex: '#D9BD86', role: 'Prestige, active tier highlights, awards', ink: '#111111', ratio: '10.3:1' },
];

const ICON_CATALOG: Array<{ name: MeIconName; group: string }> = [
  { name: 'today', group: 'Workspace' },
  { name: 'learn', group: 'Workspace' },
  { name: 'plan', group: 'Workspace' },
  { name: 'focus', group: 'Workspace' },
  { name: 'faith', group: 'Workspace' },
  { name: 'habits', group: 'Workspace' },
  { name: 'recover', group: 'Workspace' },
  { name: 'growth', group: 'Workspace' },
  { name: 'hallOfFame', group: 'Progression' },
  { name: 'xp', group: 'Progression' },
  { name: 'levels', group: 'Progression' },
  { name: 'notifications', group: 'System' },
  { name: 'settings', group: 'System' },
  { name: 'privacy', group: 'System' },
  { name: 'calendar', group: 'Time' },
  { name: 'time', group: 'Time' },
  { name: 'add', group: 'Actions' },
  { name: 'close', group: 'Actions' },
  { name: 'search', group: 'Actions' },
  { name: 'complete', group: 'Actions' },
  { name: 'expand', group: 'Actions' },
  { name: 'collapse', group: 'Actions' },
  { name: 'themeLight', group: 'Theme' },
  { name: 'themeDark', group: 'Theme' },
  { name: 'play', group: 'Playback' },
  { name: 'pause', group: 'Playback' },
  { name: 'resume', group: 'Playback' },
  { name: 'stop', group: 'Playback' },
  { name: 'previous', group: 'Playback' },
  { name: 'next', group: 'Playback' },
  { name: 'bookmark', group: 'Playback' },
  { name: 'volume', group: 'Playback' },
];

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Identity & Colour', icon: 'today', badge: '01' },
  { id: 'typography', label: 'Typography & Scale', icon: 'plan', badge: '02' },
  { id: 'icons', label: 'Iconography', icon: 'hallOfFame', badge: '32' },
  { id: 'controls', label: 'Primitives & States', icon: 'settings', badge: '24' },
  { id: 'motion', label: 'Motion & Telemetry', icon: 'xp', badge: '12' },
  { id: 'spikes', label: 'S01 / S02 Spikes', icon: 'youtube', badge: 'LAB' },
  { id: 'ranks', label: 'Rank Identity', icon: 'hallOfFame', badge: '06' },
  { id: 'characters', label: 'Character Lab', icon: 'hallOfFame', badge: '100' },
];

export interface DesignSystemPreviewProps {
  readonly initialSectionOverride?: string;
}

export const DesignSystemPreview: React.FC<DesignSystemPreviewProps> = ({
  initialSectionOverride,
}) => {
  const params = new URLSearchParams(window.location.search);
  const initialTheme = params.get('theme') === 'ivory' ? 'ivory' : 'carbon';
  const initialSection = initialSectionOverride || params.get('section') || 'overview';
  const initialReduced = params.get('reduced') === '1';

  const [theme, setTheme] = useState<'carbon' | 'ivory'>(initialTheme);
  const [reducedMotion, setReducedMotion] = useState(initialReduced);
  const [activeSection, setActiveSection] = useState(initialSection);

  React.useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  React.useEffect(() => {
    const onShortcut = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        setActiveSection('characters');
      } else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setTheme((prev) => {
          const next = prev === 'carbon' ? 'ivory' : 'carbon';
          document.documentElement.setAttribute('data-theme', next);
          return next;
        });
      } else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setReducedMotion((r) => !r);
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, []);

  // Interactive control states
  const [searchQuery, setSearchQuery] = useState('');
  const [noteInput, setNoteInput] = useState('Segment 03: Attention Is All You Need');
  const [selectProfile, setSelectProfile] = useState('deep_study');
  const [checkboxStrict, setCheckboxStrict] = useState(true);
  const [radioMode, setRadioMode] = useState('non_admin');
  const [toggleNotify, setToggleNotify] = useState(true);
  const [reminderLead, setReminderLead] = useState(10);
  const [segmentTab, setSegmentTab] = useState('daily');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Motion & task demonstration states
  const [tasks, setTasks] = useState([
    { id: 't1', title: 'Complete Segment 02 — Linear Algebra Lecture', meta: '25M', completed: false },
    { id: 't2', title: 'Review 18 Due FSRS Flashcards', meta: '08M', completed: true },
    { id: 't3', title: 'Draft Weekly Recovery Redistribution', meta: '15M', completed: false },
  ]);
  const [xp, setXp] = useState(1420);
  const [lastDelta, setLastDelta] = useState<number | null>(null);
  const [pulseId, setPulseId] = useState(0);
  const [headlineVersion, setHeadlineVersion] = useState(0);
  const [snapView, setSnapView] = useState<'focus' | 'learn'>('focus');

  const handleThemeToggle = (nextIsIvory: boolean) => {
    const nextTheme = nextIsIvory ? 'ivory' : 'carbon';
    setTheme(nextTheme);
    document.documentElement.setAttribute('data-theme', nextTheme);
  };

  const pushToast = (tone: ToastMessage['tone'], title: string, detail: string) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, tone, title, detail }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  };

  const toggleTask = (id: string) => {
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        const nextCompleted = !t.completed;
        if (nextCompleted) {
          setXp((v) => v + 25);
          setLastDelta(25);
          setPulseId((p) => p + 1);
        }
        return { ...t, completed: nextCompleted };
      })
    );
  };

  const filteredIcons = ICON_CATALOG.filter(
    (item) =>
      item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.group.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <MeMotionProvider forceReducedMotion={reducedMotion}>
      <div
        data-theme={theme}
        className="me-shell-grid"
        style={{
          minHeight: '100vh',
          background: 'var(--surface-canvas)',
          color: 'var(--ink-primary)',
        }}
      >
        {/* Asymmetric Left Editorial Index Rail */}
        <aside
          style={{
            borderRight: '1px solid var(--border-hairline)',
            background: 'var(--surface-sunken)',
            padding: '24px 18px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: '24px',
            position: 'sticky',
            top: 0,
            height: '100vh',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <MeWordmark size="md" />
              <div className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                Become who you intend to be.
              </div>
              <div
                className="type-label"
                style={{
                  color: 'var(--accent-prestige)',
                  borderTop: '1px solid var(--border-hairline)',
                  paddingTop: '10px',
                }}
              >
                PHASE 01 — DESIGN SYSTEM PREVIEW
              </div>
            </div>

            <MeNavRail
              items={NAV_ITEMS}
              activeId={activeSection}
              onSelect={setActiveSection}
              reduced={reducedMotion}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <MeToggle
              label={theme === 'ivory' ? 'Warm Ivory (Light)' : 'Carbon (Dark)'}
              checked={theme === 'ivory'}
              onChange={handleThemeToggle}
              icon={theme === 'ivory' ? 'sun' : 'moon'}
            />
            <MeToggle
              label="Reduced Motion"
              checked={reducedMotion}
              onChange={setReducedMotion}
              icon="reducedMotion"
            />
          </div>
        </aside>

        {/* Primary Asymmetric Editorial Canvas */}
        <main style={{ padding: '32px 36px 64px', maxWidth: 1180, minWidth: 0 }}>
          {/* Editorial Masthead */}
          <header
            className="me-masthead-grid"
            style={{
              borderBottom: '1px solid var(--border-strong)',
              paddingBottom: '24px',
              marginBottom: '32px',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <span className="type-label" style={{ color: 'var(--accent-action)' }}>
                KINETIC EDITORIAL SYSTEM // INTERNAL VALIDATION SHELL
              </span>
              <MaskedTypography
                text={NAV_ITEMS.find((n) => n.id === activeSection)?.label.toUpperCase() ?? 'ME.'}
                revealKey={`${activeSection}-${headlineVersion}`}
                reduced={reducedMotion}
                as="h1"
                className="type-hero"
              />
            </div>

            <div style={{ display: 'flex', gap: '18px', alignItems: 'baseline' }}>
              <div style={{ textAlign: 'right' }}>
                <div className="type-label" style={{ color: 'var(--ink-muted)' }}>SYSTEM TIME</div>
                <div className="type-timer" style={{ fontSize: '1.5rem' }}>
                  10M LEAD
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div className="type-label" style={{ color: 'var(--ink-muted)' }}>ACTIVE XP</div>
                <div className="type-metric" style={{ fontSize: '2.25rem', color: 'var(--accent-prestige)' }}>
                  <AnimatedNumber value={xp} reduced={reducedMotion} />
                </div>
              </div>
            </div>
          </header>

          {/* SECTION 01: IDENTITY & COLOUR */}
          {activeSection === 'overview' && (
            <ProgressiveReveal reduced={reducedMotion}>
              <section style={{ display: 'flex', flexDirection: 'column', gap: '32px' }}>
                <div className="me-asymmetric-2col">
                  <div
                    style={{
                      background: 'var(--me-logo-bg)',
                      color: 'var(--me-ivory)',
                      padding: '36px',
                      border: '1px solid var(--border-strong)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      minHeight: 220,
                    }}
                  >
                    <MeWordmark size="lg" showTagline taglineColor="#D4CFC2" />
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end', borderTop: '1px solid #2D2D2A', paddingTop: '18px' }}>
                      <span className="type-caption" style={{ color: '#B7B3A8' }}>
                        Locked wordmark on #111111 surface. Tight negative tracking, Archivo 900 Black.
                      </span>
                      <span className="type-timer" style={{ color: 'var(--me-champagne)', fontSize: '0.75rem' }}>
                        CANONICAL
                      </span>
                    </div>
                  </div>

                  <div
                    style={{
                      background: 'var(--surface-elevated)',
                      border: '1px solid var(--border-hairline)',
                      padding: '28px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                    }}
                  >
                    <div>
                      <span className="type-label" style={{ color: 'var(--accent-complete)' }}>
                        PROGRESSION GUARDRAIL
                      </span>
                      <h2 className="type-section" style={{ margin: '10px 0 8px' }}>
                        Phase 01 Visual Scope
                      </h2>
                      <p className="type-body" style={{ color: 'var(--ink-secondary)', margin: 0 }}>
                        Sculptural rank objects, XP thresholds, and final achievement artwork remain
                        locked behind the separate Phase 02 approval gate.
                      </p>
                    </div>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', paddingTop: '16px' }}>
                      <MeTaskStatusBadge status="completed" />
                      <MeTaskStatusBadge status="in_progress" />
                      <MeTaskStatusBadge status="rescheduled" />
                    </div>
                  </div>
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '14px' }}>
                    <h2 className="type-section" style={{ margin: 0 }}>
                      Approved Colour System & WCAG Contrast Verification
                    </h2>
                    <span className="type-caption" style={{ color: 'var(--ink-muted)' }}>
                      Zero gradients • Zero glassmorphism • Purposeful state semantics
                    </span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                        gap: '1px',
                        background: 'var(--border-hairline)',
                        border: '1px solid var(--border-hairline)',
                      }}
                    >
                      {PALETTE_SWATCHES.slice(0, 3).map((swatch) => (
                        <div key={swatch.hex} style={{ background: 'var(--surface-elevated)', display: 'flex', flexDirection: 'column' }}>
                          <div
                            style={{
                              height: 78,
                              background: swatch.hex,
                              color: swatch.ink,
                              padding: '12px 14px',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'flex-end',
                            }}
                          >
                            <span className="type-timer" style={{ fontSize: '0.875rem' }}>
                              {swatch.hex}
                            </span>
                            <span className="type-label" style={{ fontSize: '0.625rem' }}>
                              {swatch.ratio}
                            </span>
                          </div>
                          <div style={{ padding: '14px' }}>
                            <div className="type-section" style={{ fontSize: '0.9375rem' }}>
                              {swatch.name}
                            </div>
                            <div className="type-caption" style={{ color: 'var(--ink-secondary)', marginTop: 4 }}>
                              {swatch.role}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                        gap: '1px',
                        background: 'var(--border-hairline)',
                        border: '1px solid var(--border-hairline)',
                      }}
                    >
                      {PALETTE_SWATCHES.slice(3).map((swatch) => (
                        <div key={swatch.hex} style={{ background: 'var(--surface-elevated)', display: 'flex', flexDirection: 'column' }}>
                          <div
                            style={{
                              height: 78,
                              background: swatch.hex,
                              color: swatch.ink,
                              padding: '12px 14px',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'flex-end',
                            }}
                          >
                            <span className="type-timer" style={{ fontSize: '0.875rem' }}>
                              {swatch.hex}
                            </span>
                            <span className="type-label" style={{ fontSize: '0.625rem' }}>
                              {swatch.ratio}
                            </span>
                          </div>
                          <div style={{ padding: '14px' }}>
                            <div className="type-section" style={{ fontSize: '0.9375rem' }}>
                              {swatch.name}
                            </div>
                            <div className="type-caption" style={{ color: 'var(--ink-secondary)', marginTop: 4 }}>
                              {swatch.role}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </section>
            </ProgressiveReveal>
          )}

          {/* SECTION 02: TYPOGRAPHY & SCALE */}
          {activeSection === 'typography' && (
            <ProgressiveReveal reduced={reducedMotion}>
              <section style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <p className="type-caption" style={{ color: 'var(--ink-secondary)', margin: 0 }}>
                    Local SIL OFL stack: <strong>Archivo</strong> (800/900 display & numerals),{' '}
                    <strong>Inter</strong> (UI/body readability), <strong>JetBrains Mono</strong> (tabular telemetry).
                  </p>
                  <MeButton variant="secondary" size="sm" onClick={() => setHeadlineVersion((v) => v + 1)}>
                    Replay Masked Entrance
                  </MeButton>
                </div>

                {[
                  { token: 'type-wordmark', cls: 'type-wordmark', sample: 'ME.', spec: 'Archivo 900 • -0.06em • Uppercase' },
                  { token: 'type-hero', cls: 'type-hero', sample: 'DISCIPLINE COMPOUNDS.', spec: 'Archivo 900 • clamp(2.5–4.25rem) • -0.04em' },
                  { token: 'type-workspace', cls: 'type-workspace', sample: 'Segment 04 — Neural Scaling', spec: 'Archivo 800 • clamp(1.625–2.25rem) • -0.03em' },
                  { token: 'type-metric', cls: 'type-metric', sample: '03 / 12  •  94.8%', spec: 'Archivo 900 • Tabular Numerals' },
                  { token: 'type-section', cls: 'type-section', sample: 'Adaptive Recovery Window', spec: 'Archivo 800 • 1.0625rem • -0.02em' },
                  { token: 'type-body', cls: 'type-body', sample: 'Complete scheduled commitments and retain knowledge without surrounding feed noise.', spec: 'Inter 400 • 0.9375rem • 1.5 line-height' },
                  { token: 'type-label', cls: 'type-label', sample: 'PROTECTED PRAYER WINDOW • NO XP PENALTY', spec: 'Inter 600 • 0.6875rem • +0.10em' },
                  { token: 'type-caption', cls: 'type-caption', sample: 'Reminder fires 10 minutes before scheduled YouTube learning block.', spec: 'Inter 500 • 0.75rem • 1.35 line-height' },
                  { token: 'type-timer', cls: 'type-timer', sample: '00:24:59  //  +40 XP', spec: 'JetBrains Mono 700 • Tabular Numerals' },
                ].map((row) => (
                  <div
                    key={row.token}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '210px 1fr',
                      gap: '20px',
                      alignItems: 'baseline',
                      padding: '18px 0',
                      borderBottom: '1px solid var(--border-hairline)',
                    }}
                  >
                    <div>
                      <div className="type-timer" style={{ fontSize: '0.75rem', color: 'var(--accent-learn)' }}>
                        .{row.token}
                      </div>
                      <div className="type-caption" style={{ color: 'var(--ink-muted)', marginTop: 4 }}>
                        {row.spec}
                      </div>
                    </div>
                    <div className={row.cls}>{row.sample}</div>
                  </div>
                ))}
              </section>
            </ProgressiveReveal>
          )}

          {/* SECTION 03: ICONOGRAPHY */}
          {activeSection === 'icons' && (
            <ProgressiveReveal reduced={reducedMotion}>
              <section style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                <div style={{ maxWidth: 380 }}>
                  <MeSearchInput
                    label="Filter Geometric Icons"
                    value={searchQuery}
                    onChange={setSearchQuery}
                    placeholder="Filter by module (faith, learn, play…)"
                  />
                </div>

                {filteredIcons.length === 0 ? (
                  <MeEmptyState
                    title={`No icons matched "${searchQuery}"`}
                    actionLabel="Reset Filter"
                    onAction={() => setSearchQuery('')}
                  />
                ) : (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(158px, 1fr))',
                      gap: '1px',
                      background: 'var(--border-hairline)',
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    {filteredIcons.map((item) => (
                      <MeTooltip key={item.name} text={`${item.name} (${item.group})`}>
                        <div
                          style={{
                            width: '100%',
                            padding: '18px 14px',
                            background: 'var(--surface-elevated)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '12px',
                          }}
                        >
                          <MeIcon name={item.name} size={22} />
                          <div>
                            <div className="type-caption" style={{ fontWeight: 700 }}>
                              {item.name}
                            </div>
                            <div className="type-label" style={{ color: 'var(--ink-muted)', fontSize: '0.5625rem', marginTop: 2 }}>
                              {item.group}
                            </div>
                          </div>
                        </div>
                      </MeTooltip>
                    ))}
                  </div>
                )}
              </section>
            </ProgressiveReveal>
          )}

          {/* SECTION 04: PRIMITIVES & STATES */}
          {activeSection === 'controls' && (
            <ProgressiveReveal reduced={reducedMotion}>
              <section className="me-equal-2col">
                <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
                  <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                    <PressableMotion reduced={reducedMotion}>
                      <MeButton
                        variant="primary"
                        icon="focus"
                        onClick={() => pushToast('action', 'Focus Block Armed', 'Non-admin window guard active.')}
                      >
                        Start Focus
                      </MeButton>
                    </PressableMotion>
                    <MeButton
                      variant="learn"
                      icon="learn"
                      onClick={() => pushToast('learn', 'Segment Loaded', 'Resuming at 05:12 content position.')}
                    >
                      Open Segment
                    </MeButton>
                    <MeButton
                      variant="complete"
                      icon="check"
                      onClick={() => pushToast('complete', 'Commitment Verified', '+25 XP appended to ledger.')}
                    >
                      Verify Done
                    </MeButton>
                    <MeButton variant="secondary" onClick={() => setDialogOpen(true)}>
                      Open Dialog
                    </MeButton>
                    <MeButton variant="ghost" disabled>
                      Disabled
                    </MeButton>
                    <MeIconButton icon="notifications" label="Trigger reminder toast" onClick={() => pushToast('prestige', 'T-10m Reminder', 'Systems Engineering Segment 04 starts soon.')} />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                    <MeTextInput
                      label="Commitment Label"
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                      hint="Stored locally in encrypted SQLite."
                    />
                    <MeSelect
                      label="Focus Restriction Profile"
                      value={selectProfile}
                      onChange={setSelectProfile}
                      options={[
                        { value: 'deep_study', label: 'Deep Study (Standard Overlay)' },
                        { value: 'strict_exam', label: 'Strict Exam (App Guard)' },
                        { value: 'light_read', label: 'Reading Mode (Reminders Only)' },
                      ]}
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '18px', padding: '18px', background: 'var(--surface-elevated)', border: '1px solid var(--border-hairline)' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      <MeCheckbox
                        label="Pause at segment boundary"
                        checked={checkboxStrict}
                        onChange={setCheckboxStrict}
                      />
                      <MeToggle
                        label="10-min pre-study alert"
                        checked={toggleNotify}
                        onChange={setToggleNotify}
                        icon="notifications"
                      />
                    </div>
                    <MeRadioGroup
                      label="Windows Blocker Mode"
                      value={radioMode}
                      onChange={setRadioMode}
                      options={[
                        { value: 'non_admin', label: 'Non-admin Foreground Guard' },
                        { value: 'elevated', label: 'Optional Elevated Hosts Block' },
                      ]}
                    />
                  </div>

                  <MeSlider
                    label="Study Reminder Lead Time"
                    value={reminderLead}
                    min={5}
                    max={30}
                    step={5}
                    unit=" min"
                    onChange={setReminderLead}
                  />

                  <div style={{ alignSelf: 'flex-start' }}>
                    <MeSegmentedControl
                      label="Timeline granularity"
                      value={segmentTab}
                      onChange={setSegmentTab}
                      options={[
                        { value: 'daily', label: 'Daily' },
                        { value: 'weekly', label: 'Weekly' },
                        { value: 'recovery', label: 'Recovery' },
                      ]}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <MeCountdownTimer initialSeconds={1500} label="Focus Timer Primitive" />
                  <MeCalendarBlock
                    timeRange="09:00 – 09:45"
                    title="Distributed Systems — Lecture 04"
                    category="learn"
                    durationLabel="45M"
                  />
                  <MeCalendarBlock
                    timeRange="13:15 – 13:35"
                    title="Dhuhr Protected Window"
                    category="complete"
                    durationLabel="20M"
                  />
                  <MeLoadingState label="Syncing local vault index" />
                  <MeEmptyState title="No overdue recovery items." actionLabel="Inspect Log" onAction={() => setDetailsExpanded((e) => !e)} />
                  <MeErrorState
                    title="Embed Restricted by Creator (150)"
                    detail="Compliant fallback available: external browser study timer."
                    onRetry={() => setActiveSection('spikes')}
                  />
                </div>
              </section>
            </ProgressiveReveal>
          )}

          {/* SECTION 05: MOTION & TELEMETRY */}
          {activeSection === 'motion' && (
            <ProgressiveReveal reduced={reducedMotion}>
              <section className="me-asymmetric-2col">
                <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                  <MeXpCounter
                    xp={xp}
                    lastDelta={lastDelta}
                    pulseId={pulseId}
                    reduced={reducedMotion}
                    onAdjust={(d) => {
                      setXp((v) => Math.max(0, v + d));
                      setLastDelta(d);
                      setPulseId((p) => p + 1);
                    }}
                  />

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <span className="type-label" style={{ color: 'var(--ink-secondary)' }}>
                      TASK COMPLETION FEEDBACK (CLICK TO TOGGLE)
                    </span>
                    {tasks.map((t) => (
                      <TaskCompletionRow
                        key={t.id}
                        title={t.title}
                        meta={t.meta}
                        completed={t.completed}
                        reduced={reducedMotion}
                        onToggle={() => toggleTask(t.id)}
                      />
                    ))}
                  </div>

                  <div style={{ border: '1px solid var(--border-hairline)', padding: '16px', background: 'var(--surface-elevated)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="type-section" style={{ fontSize: '0.9375rem' }}>
                        Expanding / Collapsing Surface
                      </span>
                      <MeButton variant="ghost" size="sm" onClick={() => setDetailsExpanded((v) => !v)}>
                        {detailsExpanded ? 'Collapse' : 'Expand'}
                      </MeButton>
                    </div>
                    <CollapsibleSurface expanded={detailsExpanded} reduced={reducedMotion}>
                      <p className="type-caption" style={{ color: 'var(--ink-secondary)', margin: '12px 0 0' }}>
                        Calibrated spatial transition using height & opacity interpolation; instant
                        disclosure when Reduced Motion is active.
                      </p>
                    </CollapsibleSurface>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  <div style={{ display: 'flex', gap: '20px', alignItems: 'center', padding: '20px', background: 'var(--surface-elevated)', border: '1px solid var(--border-hairline)' }}>
                    <MeCircularProgress value={72} label="COURSE" accent="var(--me-cobalt)" reduced={reducedMotion} />
                    <MeCircularProgress value={91} label="RECOVERY" accent="var(--me-mineral)" reduced={reducedMotion} />
                  </div>

                  <MeProgressBar label="Segment Retention Target" value={72} accent="var(--me-cobalt)" reduced={reducedMotion} />
                  <MeProgressBar label="Daily Discipline Execution" value={84} accent="var(--me-mineral)" reduced={reducedMotion} />

                  <div style={{ padding: '18px', background: 'var(--surface-elevated)', border: '1px solid var(--border-hairline)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="type-label" style={{ color: 'var(--ink-secondary)' }}>
                        SNAP VIEWPORT TRANSITION
                      </span>
                      <MeSegmentedControl
                        label="Snap mode"
                        value={snapView}
                        onChange={(v) => setSnapView(v as 'focus' | 'learn')}
                        options={[
                          { value: 'focus', label: 'Focus' },
                          { value: 'learn', label: 'Learn' },
                        ]}
                      />
                    </div>
                    <SnapTransition stateKey={snapView} reduced={reducedMotion}>
                      <div style={{ padding: '14px', background: 'var(--surface-sunken)', border: '1px solid var(--border-hairline)' }}>
                        <div className="type-section" style={{ color: snapView === 'focus' ? 'var(--accent-action)' : 'var(--accent-learn)' }}>
                          {snapView === 'focus' ? 'FOCUS ENGINE ARMED' : 'LEARN WORKSPACE ISOLATED'}
                        </div>
                        <div className="type-caption" style={{ color: 'var(--ink-secondary)', marginTop: 4 }}>
                          {snapView === 'focus'
                            ? 'Distraction guard active with fail-safe emergency override.'
                            : 'Zero recommendation feeds, zero comments, segment boundary armed.'}
                        </div>
                      </div>
                    </SnapTransition>
                  </div>
                </div>
              </section>
            </ProgressiveReveal>
          )}

          {/* SECTION 06: TECHNICAL VALIDATION SPIKES (S01 & S02) */}
          {activeSection === 'spikes' && (
            <ProgressiveReveal reduced={reducedMotion}>
              <section style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>
                <div
                  style={{
                    padding: '20px',
                    background: 'var(--surface-elevated)',
                    border: '1px solid var(--me-mineral)',
                    display: 'grid',
                    gridTemplateColumns: 'auto 1fr auto',
                    gap: '16px',
                    alignItems: 'center',
                  }}
                >
                  <MeIcon name="database" size={24} color="var(--accent-complete)" />
                  <div>
                    <div className="type-section">
                      S01 — SQLite Encryption Validation (Windows MSVC Toolchain)
                    </div>
                    <div className="type-caption" style={{ color: 'var(--ink-secondary)', marginTop: 4 }}>
                      `bundled-sqlcipher` failed without `OPENSSL_DIR`. Resolved via `sqlcipher-src`
                      4.20.0 + LibTomCrypt 1.18.2 (`cc` MSVC build): verified non-SQLite header,
                      HMAC rejection on missing/wrong keys, and valid key decryption.
                    </div>
                  </div>
                  <MeTaskStatusBadge status="completed" />
                </div>

                <div>
                  <h2 className="type-section" style={{ margin: '0 0 14px' }}>
                    S02 — Live Official YouTube IFrame Player Lab (WebView2)
                  </h2>
                  <YouTubeSpikeLab reduced={reducedMotion} />
                </div>
              </section>
            </ProgressiveReveal>
          )}

          {/* SECTION 07: VIBRANT RANK IDENTITY PALETTE (PHASE 02.1.1) */}
          {activeSection === 'ranks' && (
            <ProgressiveReveal reduced={reducedMotion}>
              <section style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                <div
                  style={{
                    padding: '18px 22px',
                    background: 'var(--surface-elevated)',
                    border: '1px solid var(--border-hairline)',
                    borderRadius: 'var(--radius-major)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '16px',
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div className="type-caption" style={{ color: 'var(--ink-secondary)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                      Phase 02.1.1 — Dev Rank Tokens ({theme === 'ivory' ? 'Warm Ivory' : 'Carbon'})
                    </div>
                    <h2
                      style={{
                        margin: '2px 0 0',
                        fontFamily: 'var(--font-display)',
                        fontWeight: 900,
                        fontSize: '1.4rem',
                        letterSpacing: '-0.03em',
                        color: 'var(--ink-primary)',
                      }}
                    >
                      Canonical Six-Tier Rank Identity.
                    </h2>
                  </div>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '8px 14px',
                      borderRadius: 'var(--radius-pill)',
                      background: 'var(--surface-wash-complete)',
                      border: '1px solid var(--accent-complete)',
                    }}
                  >
                    <span
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: '9999px',
                        background: 'var(--accent-complete)',
                      }}
                    />
                    <span className="type-caption" style={{ color: 'var(--ink-primary)', fontWeight: 600 }}>
                      Workspace XP Track: Mineral Green
                    </span>
                  </div>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(305px, 1fr))',
                    gap: '16px',
                  }}
                >
                  {RANK_PRESENTATION_ORDER.map((tier) => {
                    const appearance = theme === 'ivory' ? tier.ivory : tier.carbon;
                    const c = tier.canonical;
                    const swatches = [
                      { label: 'Accent', color: c.primaryAccent },
                      { label: 'Surface', color: c.darkSupportingSurface },
                      { label: 'Highlight', color: c.highlight },
                      ...(c.secondaryCeremonialAccent
                        ? [{ label: 'Gold', color: c.secondaryCeremonialAccent }]
                        : []),
                      ...(c.additionalCeremonialAccent
                        ? [{ label: 'Cyan', color: c.additionalCeremonialAccent }]
                        : []),
                    ];

                    return (
                      <article
                        key={tier.id}
                        style={{
                          background: appearance.cardBackground,
                          border: `1px solid ${appearance.borderAccent}`,
                          borderRadius: 'var(--radius-major)',
                          padding: '20px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '16px',
                          boxShadow: `0 14px 30px -20px ${appearance.glow}`,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                            <div
                              aria-hidden="true"
                              style={{
                                width: 44,
                                height: 44,
                                borderRadius: '13px',
                                background: appearance.emblemWellBackground,
                                border: `2px solid ${appearance.emblemRim}`,
                                boxShadow: `inset 0 1px 0 ${appearance.emblemHighlight}, 0 6px 16px -4px ${appearance.glow}`,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}
                            >
                              <span
                                style={{
                                  width: 14,
                                  height: 14,
                                  borderRadius: '4px',
                                  transform: 'rotate(45deg)',
                                  background: `linear-gradient(135deg, ${appearance.emblemHighlight} 0%, ${appearance.emblemRim} 100%)`,
                                }}
                              />
                            </div>
                            <div>
                              <div
                                style={{
                                  fontFamily: 'var(--font-display)',
                                  fontWeight: 900,
                                  fontSize: '1.10rem',
                                  letterSpacing: '-0.03em',
                                  color: appearance.titleInk,
                                  lineHeight: 1.1,
                                }}
                              >
                                {tier.tierIndex}. {tier.name}
                              </div>
                              <div
                                style={{
                                  marginTop: 2,
                                  fontFamily: 'var(--font-sans)',
                                  fontSize: '0.78rem',
                                  fontWeight: 600,
                                  color: appearance.mutedInk,
                                }}
                              >
                                {c.identityName}
                              </div>
                            </div>
                          </div>

                          <span
                            style={{
                              padding: '5px 10px',
                              borderRadius: 'var(--radius-pill)',
                              background: appearance.badgeBg,
                              color: appearance.badgeInk,
                              fontFamily: 'var(--font-mono)',
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {tier.levelRangeLabel}
                          </span>
                        </div>

                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: `repeat(${swatches.length}, minmax(0, 1fr))`,
                            gap: '8px',
                          }}
                        >
                          {swatches.map((chip) => (
                            <div
                              key={chip.label}
                              style={{
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '4px',
                              }}
                            >
                              <div
                                style={{
                                  height: 22,
                                  borderRadius: '7px',
                                  background: chip.color,
                                  border: '1px solid var(--border-strong)',
                                }}
                              />
                              <span
                                style={{
                                  fontFamily: 'var(--font-sans)',
                                  fontSize: '0.66rem',
                                  fontWeight: 600,
                                  color: appearance.titleInk,
                                  lineHeight: 1.15,
                                }}
                              >
                                {chip.label}
                              </span>
                              <span
                                style={{
                                  fontFamily: 'var(--font-mono)',
                                  fontSize: '0.62rem',
                                  fontWeight: 600,
                                  color: appearance.mutedInk,
                                  lineHeight: 1.15,
                                }}
                              >
                                {chip.color}
                              </span>
                            </div>
                          ))}
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            paddingTop: '8px',
                            borderTop: '1px solid var(--border-hairline)',
                          }}
                        >
                          <span
                            style={{
                              fontFamily: 'var(--font-sans)',
                              fontSize: '0.74rem',
                              fontWeight: 500,
                              color: appearance.mutedInk,
                            }}
                          >
                            {tier.materialFinish}
                          </span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                            {tier.particlePalette.map((hex, idx) => (
                              <span
                                key={`${tier.id}-p-${idx}`}
                                title={hex}
                                style={{
                                  width: 12,
                                  height: 12,
                                  borderRadius: '9999px',
                                  background: hex,
                                  border: '1px solid var(--border-strong)',
                                }}
                              />
                            ))}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            </ProgressiveReveal>
          )}

          {activeSection === 'characters' && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <Suspense fallback={<MeLoadingState label="Initializing 3D Character Lab chunk..." />}>
                <LazyCharacterLabPanel
                  theme={theme}
                  reducedMotion={reducedMotion}
                  onToggleReducedMotion={setReducedMotion}
                />
              </Suspense>
            </section>
          )}
        </main>

        <MeDialog
          open={dialogOpen}
          title="Confirm Protected Reschedule"
          onClose={() => setDialogOpen(false)}
          reduced={reducedMotion}
          footer={
            <>
              <MeButton variant="ghost" onClick={() => setDialogOpen(false)}>
                Cancel
              </MeButton>
              <MeButton
                variant="complete"
                onClick={() => {
                  setDialogOpen(false);
                  pushToast('complete', 'Protected Window Applied', 'Zero XP penalty applied.');
                }}
              >
                Confirm
              </MeButton>
            </>
          }
        >
          <p className="type-body" style={{ margin: 0, color: 'var(--ink-secondary)' }}>
            Moving this study segment under a planned rest or illness window protects your active
            tier and prevents unfair XP deduction.
          </p>
        </MeDialog>

        <MeToastViewport
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
      </div>
    </MeMotionProvider>
  );
};
