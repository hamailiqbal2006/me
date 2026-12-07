import React from 'react';
import { MeIcon, type MeIconName } from '../../icons/MeIcon';
import { NavActiveIndicator } from '../../motion/MotionPrimitives';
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
  onOpenDesignSystem: () => void;
}

export const CompactIconRail: React.FC<CompactIconRailProps> = ({
  activeRoute,
  onSelectRoute,
  theme,
  onToggleTheme,
  reducedMotion,
  onToggleReducedMotion,
  onOpenDesignSystem,
}) => {
  return (
    <aside
      aria-label="Primary ME. navigation"
      style={{
        width: 72,
        background: '#111111',
        color: '#F2EFE6',
        borderRight: '1px solid #2A2A28',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '16px 0',
        position: 'sticky',
        top: 0,
        height: '100vh',
        flexShrink: 0,
        zIndex: 30,
      }}
    >
      {/* Locked ME. Wordmark Badge */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px', width: '100%' }}>
        <MeTooltip text="ME. — Become who you intend to be." placement="right">
          <div
            style={{
              width: 48,
              height: 44,
              background: '#111111',
              border: '1px solid #3C3B37',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              userSelect: 'none',
            }}
          >
            <span className="type-wordmark" style={{ fontSize: '1.125rem', color: '#F2EFE6' }}>
              ME.
            </span>
          </div>
        </MeTooltip>

        <div style={{ width: '100%', height: 1, background: '#242422' }} />

        {/* Icon-Led Vertical Navigation */}
        <nav
          aria-label="Workspaces"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '4px',
            width: '100%',
          }}
        >
          {RAIL_DESTINATIONS.map((dest) => {
            const active = dest.id === activeRoute;
            return (
              <MeTooltip key={dest.id} text={dest.label} placement="right">
                <button
                  type="button"
                  aria-label={dest.label}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onSelectRoute(dest.id)}
                  style={{
                    position: 'relative',
                    width: 48,
                    height: 42,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: active ? '#222220' : 'transparent',
                    color: active ? '#F2EFE6' : '#8E8A80',
                    border: 'none',
                    cursor: 'pointer',
                    transition: reducedMotion ? 'none' : 'color 120ms ease, background-color 120ms ease',
                  }}
                >
                  {active && <NavActiveIndicator layoutId="me-rail-active" reduced={reducedMotion} />}
                  <MeIcon name={dest.icon} size={19} label={dest.label} />
                </button>
              </MeTooltip>
            );
          })}
        </nav>
      </div>

      {/* Utility & Developer-Only Design System Switch */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '6px',
          width: '100%',
          borderTop: '1px solid #242422',
          paddingTop: '12px',
        }}
      >
        <MeTooltip text={theme === 'ivory' ? 'Switch to Carbon' : 'Switch to Warm Ivory'} placement="right">
          <button
            type="button"
            aria-label="Toggle colour theme"
            aria-pressed={theme === 'ivory'}
            onClick={onToggleTheme}
            style={{
              width: 44,
              height: 36,
              background: 'transparent',
              border: '1px solid #2D2D2A',
              color: '#BBB7AC',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <MeIcon name={theme === 'ivory' ? 'moon' : 'sun'} size={16} label="Toggle colour theme" />
          </button>
        </MeTooltip>

        <MeTooltip text={reducedMotion ? 'Reduced Motion: ON' : 'Reduced Motion: OFF'} placement="right">
          <button
            type="button"
            aria-label="Toggle reduced motion"
            aria-pressed={reducedMotion}
            onClick={onToggleReducedMotion}
            style={{
              width: 44,
              height: 36,
              background: reducedMotion ? '#FF5934' : 'transparent',
              border: `1px solid ${reducedMotion ? '#FF5934' : '#2D2D2A'}`,
              color: reducedMotion ? '#111111' : '#BBB7AC',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <MeIcon name="reducedMotion" size={16} label="Toggle reduced motion" />
          </button>
        </MeTooltip>

        <MeTooltip text="Developer Preview: Design System & Spikes" placement="right">
          <button
            type="button"
            aria-label="Open developer design system preview"
            onClick={onOpenDesignSystem}
            className="type-timer"
            style={{
              width: 44,
              height: 34,
              background: '#1C1C1B',
              border: '1px solid #3C3B37',
              color: '#D9BD86',
              fontSize: '0.6875rem',
              letterSpacing: '0.06em',
              cursor: 'pointer',
            }}
          >
            DS
          </button>
        </MeTooltip>
      </div>
    </aside>
  );
};
