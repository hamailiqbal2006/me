import React from 'react';
import { m } from 'motion/react';
import { MeIcon, type MeIconName } from '../../icons/MeIcon';
import { ME_TRANSITION } from '../../motion/tokens';
import { MeTooltip } from '../primitives/FeedbackAndOverlays';

export type RailRouteId =
  | 'today'
  | 'learn'
  | 'plan'
  | 'focus'
  | 'faith'
  | 'habits'
  | 'recover'
  | 'growth'
  | 'hallOfFame';

interface RailDestination {
  id: RailRouteId;
  label: string;
  icon: MeIconName;
}

const RAIL_DESTINATIONS: RailDestination[] = [
  { id: 'today', label: 'Today', icon: 'today' },
  { id: 'learn', label: 'Learn', icon: 'learn' },
  { id: 'plan', label: 'Plan', icon: 'plan' },
  { id: 'focus', label: 'Focus', icon: 'focus' },
  { id: 'faith', label: 'Faith', icon: 'faith' },
  { id: 'habits', label: 'Habits', icon: 'habits' },
  { id: 'recover', label: 'Recover', icon: 'recover' },
  { id: 'growth', label: 'Growth', icon: 'growth' },
  { id: 'hallOfFame', label: 'Hall of Fame', icon: 'hallOfFame' },
];

export interface CompactIconRailProps {
  activeRoute: RailRouteId;
  onSelectRoute: (route: RailRouteId) => void;
  theme: 'carbon' | 'ivory';
  onToggleTheme: () => void;
  reducedMotion: boolean;
  onToggleReducedMotion: () => void;
  onOpenSettings: () => void;
}

export const CompactIconRail: React.FC<CompactIconRailProps> = ({
  activeRoute,
  onSelectRoute,
  theme,
  onToggleTheme,
  reducedMotion,
  onToggleReducedMotion,
  onOpenSettings,
}) => {
  const isIvory = theme === 'ivory';
  const inactiveInk = isIvory ? '#66625A' : '#8E8A80';

  return (
    <aside
      aria-label="Primary ME. navigation"
      style={{
        width: 72,
        margin: '14px 0 14px 16px',
        height: 'calc(100vh - 28px)',
        maxHeight: 'calc(100vh - 28px)',
        background: 'var(--surface-rail)',
        borderRadius: 'var(--radius-nav)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '12px 0',
        position: 'sticky',
        top: 14,
        flexShrink: 0,
        overflowY: 'auto',
        scrollbarWidth: 'none',
        zIndex: 30,
      }}
    >
      {/* Locked ME. Wordmark Badge */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', width: '100%' }}>
        <MeTooltip text="ME. — Become who you intend to be." placement="right">
          <div
            style={{
              width: 44,
              height: 38,
              background: '#111111',
              borderRadius: 'var(--radius-button)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              userSelect: 'none',
            }}
          >
            <span className="type-wordmark" style={{ fontSize: '1rem', color: '#F2EFE6' }}>
              ME.
            </span>
          </div>
        </MeTooltip>

        {/* Bold ME Glyphs Navigation */}
        <nav
          aria-label="Workspaces"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '3px',
            width: '100%',
          }}
        >
          {RAIL_DESTINATIONS.map((dest) => {
            const active = dest.id === activeRoute;
            return (
              <MeTooltip key={dest.id} text={dest.label} placement="right">
                <m.button
                  type="button"
                  aria-label={dest.label}
                  aria-current={active ? 'page' : undefined}
                  whileTap={reducedMotion ? undefined : { scale: 0.94 }}
                  transition={ME_TRANSITION.snap}
                  onClick={() => onSelectRoute(dest.id)}
                  style={{
                    position: 'relative',
                    width: 44,
                    height: 38,
                    borderRadius: 'var(--radius-nav-active)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: 'transparent',
                    color: active ? '#111111' : inactiveInk,
                    border: 'none',
                    cursor: 'pointer',
                    transition: reducedMotion ? 'none' : 'color 160ms ease',
                  }}
                >
                  {active && (
                    <m.span
                      layoutId="me-rail-active-pill"
                      transition={reducedMotion ? { duration: 0 } : ME_TRANSITION.snap}
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        inset: 0,
                        borderRadius: 'var(--radius-nav-active)',
                        background: 'var(--me-vermilion)',
                        zIndex: 0,
                      }}
                    />
                  )}
                  <span style={{ position: 'relative', zIndex: 1, display: 'inline-flex' }}>
                    <MeIcon name={dest.icon} size={24} label={dest.label} />
                  </span>
                </m.button>
              </MeTooltip>
            );
          })}
        </nav>
      </div>

      {/* Restrained Utility Controls (DS developer preview hidden from normal UI) */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '3px',
          width: '100%',
        }}
      >
        <MeTooltip text={isIvory ? 'Carbon appearance' : 'Warm Ivory appearance'} placement="right">
          <m.button
            type="button"
            aria-label="Toggle colour theme"
            aria-pressed={isIvory}
            whileTap={reducedMotion ? undefined : { scale: 0.92 }}
            onClick={onToggleTheme}
            style={{
              width: 38,
              height: 34,
              borderRadius: 'var(--radius-button)',
              background: 'transparent',
              border: 'none',
              color: inactiveInk,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <MeIcon name={isIvory ? 'themeDark' : 'themeLight'} size={20} label="Toggle colour theme" />
          </m.button>
        </MeTooltip>

        <MeTooltip text={reducedMotion ? 'Reduced motion on' : 'Reduced motion off'} placement="right">
          <m.button
            type="button"
            aria-label="Toggle reduced motion"
            aria-pressed={reducedMotion}
            whileTap={reducedMotion ? undefined : { scale: 0.92 }}
            onClick={onToggleReducedMotion}
            style={{
              width: 38,
              height: 34,
              borderRadius: 'var(--radius-button)',
              background: reducedMotion ? 'var(--surface-interactive)' : 'transparent',
              border: 'none',
              color: reducedMotion ? 'var(--accent-action)' : inactiveInk,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <MeIcon name="reducedMotion" size={19} label="Toggle reduced motion" />
          </m.button>
        </MeTooltip>

        <MeTooltip text="Settings" placement="right">
          <m.button
            type="button"
            aria-label="Settings"
            whileTap={reducedMotion ? undefined : { scale: 0.92 }}
            onClick={onOpenSettings}
            style={{
              width: 38,
              height: 34,
              borderRadius: 'var(--radius-button)',
              background: 'transparent',
              border: 'none',
              color: inactiveInk,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <MeIcon name="settings" size={20} label="Settings" />
          </m.button>
        </MeTooltip>
      </div>
    </aside>
  );
};
