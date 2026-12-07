import React from 'react';

export type MeIconName =
  | 'today'
  | 'learn'
  | 'plan'
  | 'focus'
  | 'faith'
  | 'habits'
  | 'recover'
  | 'growth'
  | 'hallOfFame'
  | 'settings'
  | 'notifications'
  | 'xp'
  | 'levels'
  | 'play'
  | 'pause'
  | 'skipBack'
  | 'skipForward'
  | 'replay'
  | 'bookmark'
  | 'volume'
  | 'check'
  | 'search'
  | 'chevronDown'
  | 'close'
  | 'alert'
  | 'shield'
  | 'sun'
  | 'moon'
  | 'reducedMotion'
  | 'youtube'
  | 'database';

export interface MeIconProps {
  name: MeIconName;
  size?: number;
  label?: string;
  title?: string;
  color?: string;
  strokeWidth?: number;
  className?: string;
}

const DEFAULT_LABELS: Record<MeIconName, string> = {
  today: 'Today',
  learn: 'Learn',
  plan: 'Plan',
  focus: 'Focus',
  faith: 'Faith',
  habits: 'Habits',
  recover: 'Recover',
  growth: 'Growth',
  hallOfFame: 'Hall of Fame',
  settings: 'Settings',
  notifications: 'Notifications',
  xp: 'XP',
  levels: 'Levels',
  play: 'Play',
  pause: 'Pause',
  skipBack: 'Rewind 15 seconds',
  skipForward: 'Forward 15 seconds',
  replay: 'Restart segment',
  bookmark: 'Timestamp bookmark',
  volume: 'Audio',
  check: 'Complete',
  search: 'Search',
  chevronDown: 'Expand',
  close: 'Close',
  alert: 'Alert',
  shield: 'Security',
  sun: 'Warm Ivory theme',
  moon: 'Carbon theme',
  reducedMotion: 'Reduced motion',
  youtube: 'YouTube learning',
  database: 'Encrypted storage',
};

function renderGlyph(name: MeIconName): React.ReactNode {
  switch (name) {
    case 'today':
      // Architectural crosshair sun-dial / daily meridian
      return (
        <>
          <rect x="3" y="4" width="18" height="17" />
          <line x1="3" y1="9" x2="21" y2="9" />
          <rect x="7" y="13" width="4" height="4" fill="currentColor" stroke="none" />
          <line x1="14" y1="15" x2="18" y2="15" />
        </>
      );
    case 'learn':
      // Segmented media chapter stack
      return (
        <>
          <rect x="3" y="4" width="18" height="12" />
          <polygon points="10,7.5 15,10 10,12.5" fill="currentColor" stroke="none" />
          <line x1="3" y1="20" x2="9" y2="20" />
          <line x1="11.5" y1="20" x2="21" y2="20" />
        </>
      );
    case 'plan':
      // Asymmetric time-block grid
      return (
        <>
          <line x1="4" y1="5" x2="4" y2="19" />
          <rect x="8" y="5" width="13" height="4" />
          <rect x="8" y="11" width="9" height="4" />
          <rect x="8" y="17" width="13" height="2" fill="currentColor" stroke="none" />
        </>
      );
    case 'focus':
      // Aperture target lock
      return (
        <>
          <rect x="4" y="4" width="16" height="16" />
          <circle cx="12" cy="12" r="3.5" />
          <line x1="12" y1="2" x2="12" y2="6" />
          <line x1="12" y1="18" x2="12" y2="22" />
        </>
      );
    case 'faith':
      // Geometric crescent & vertical sanctuary line
      return (
        <>
          <path d="M16.5 16.5A6.5 6.5 0 0 1 9.5 6a6.5 6.5 0 1 0 9.5 8.5 5 5 0 0 1-2.5 2Z" />
          <line x1="16" y1="4.5" x2="16" y2="7.5" />
          <line x1="14.5" y1="6" x2="17.5" y2="6" />
        </>
      );
    case 'habits':
      // Vaulted keyway (private routine)
      return (
        <>
          <rect x="5" y="10" width="14" height="11" />
          <path d="M8.5 10V7a3.5 3.5 0 0 1 7 0v3" />
          <circle cx="12" cy="15" r="1.25" fill="currentColor" stroke="none" />
          <line x1="12" y1="16" x2="12" y2="18.5" />
        </>
      );
    case 'recover':
      // Counter-clockwise calibrated reset arc
      return (
        <>
          <path d="M4.5 11.5A7.5 7.5 0 1 1 7 17.5" />
          <polyline points="4 6.5 4 11.5 9 11.5" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="13" x2="15" y2="13" />
        </>
      );
    case 'growth':
      // Stepped architectural bar progression
      return (
        <>
          <line x1="3" y1="20" x2="21" y2="20" />
          <rect x="4.5" y="13" width="3.5" height="7" />
          <rect x="10.25" y="9" width="3.5" height="11" />
          <rect x="16" y="4" width="3.5" height="16" />
        </>
      );
    case 'hallOfFame':
      // Architectural plinth & monolith frame (abstract, not final tier art)
      return (
        <>
          <polygon points="12,3 17,8 12,15 7,8" />
          <line x1="6" y1="18" x2="18" y2="18" />
          <rect x="4" y="20" width="16" height="2" fill="currentColor" stroke="none" />
        </>
      );
    case 'settings':
      // Precision calibration sliders
      return (
        <>
          <line x1="4" y1="7" x2="20" y2="7" />
          <rect x="8" y="4.5" width="3.5" height="5" fill="currentColor" stroke="none" />
          <line x1="4" y1="17" x2="20" y2="17" />
          <rect x="13.5" y="14.5" width="3.5" height="5" fill="currentColor" stroke="none" />
        </>
      );
    case 'notifications':
      // Crisp chime monolith
      return (
        <>
          <path d="M6 16V10a6 6 0 0 1 12 0v6l2 2H4l2-2Z" />
          <line x1="10" y1="21" x2="14" y2="21" />
        </>
      );
    case 'xp':
      // Kinetic chevron pulse
      return (
        <>
          <polygon points="13,2 5,13 11,13 10,22 19,10.5 13,10.5" />
        </>
      );
    case 'levels':
      // Ascent staircase
      return (
        <>
          <polyline points="3,19 8,19 8,14 13,14 13,9 18,9 18,4 21,4" />
        </>
      );
    case 'play':
      return <polygon points="6,4 20,12 6,20" fill="currentColor" stroke="none" />;
    case 'pause':
      return (
        <>
          <rect x="6" y="4" width="4" height="16" fill="currentColor" stroke="none" />
          <rect x="14" y="4" width="4" height="16" fill="currentColor" stroke="none" />
        </>
      );
    case 'skipBack':
      return (
        <>
          <polyline points="11,6 5,12 11,18" />
          <polyline points="18,6 12,12 18,18" />
        </>
      );
    case 'skipForward':
      return (
        <>
          <polyline points="6,6 12,12 6,18" />
          <polyline points="13,6 19,12 13,18" />
        </>
      );
    case 'replay':
      return (
        <>
          <path d="M4 12a8 8 0 1 0 2.5-5.8L4 8.5" />
          <polyline points="4 4 4 8.5 8.5 8.5" />
        </>
      );
    case 'bookmark':
      return <polygon points="6,3 18,3 18,21 12,16.5 6,21" />;
    case 'volume':
      return (
        <>
          <polygon points="4,9 9,9 14,5 14,19 9,15 4,15" />
          <path d="M17.5 8.5a5 5 0 0 1 0 7" />
        </>
      );
    case 'check':
      return <polyline points="4,12.5 9.5,18 20,6.5" />;
    case 'search':
      return (
        <>
          <circle cx="10.5" cy="10.5" r="6.5" />
          <line x1="15.5" y1="15.5" x2="21" y2="21" />
        </>
      );
    case 'chevronDown':
      return <polyline points="6,9 12,15 18,9" />;
    case 'close':
      return (
        <>
          <line x1="5" y1="5" x2="19" y2="19" />
          <line x1="19" y1="5" x2="5" y2="19" />
        </>
      );
    case 'alert':
      return (
        <>
          <polygon points="12,3 22,20 2,20" />
          <line x1="12" y1="9.5" x2="12" y2="14" />
          <rect x="11" y="16.5" width="2" height="2" fill="currentColor" stroke="none" />
        </>
      );
    case 'shield':
      return (
        <>
          <path d="M12 3L4 6.5V12c0 5 3.5 8.5 8 10 4.5-1.5 8-5 8-10V6.5L12 3Z" />
          <polyline points="9,12 11,14 15.5,9.5" />
        </>
      );
    case 'sun':
      return (
        <>
          <circle cx="12" cy="12" r="4" />
          <line x1="12" y1="2" x2="12" y2="5" />
          <line x1="12" y1="19" x2="12" y2="22" />
          <line x1="2" y1="12" x2="5" y2="12" />
          <line x1="19" y1="12" x2="22" y2="12" />
        </>
      );
    case 'moon':
      return <path d="M19 14.5A7 7 0 0 1 9.5 5a7 7 0 1 0 9.5 9.5Z" />;
    case 'reducedMotion':
      return (
        <>
          <rect x="3" y="5" width="18" height="14" />
          <line x1="8" y1="12" x2="16" y2="12" />
        </>
      );
    case 'youtube':
      return (
        <>
          <rect x="2.5" y="5" width="19" height="14" />
          <polygon points="10,8.5 16,12 10,15.5" fill="currentColor" stroke="none" />
        </>
      );
    case 'database':
      return (
        <>
          <ellipse cx="12" cy="6" rx="7.5" ry="2.5" />
          <path d="M4.5 6v6c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5V6" />
          <path d="M4.5 12v6c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5v-6" />
        </>
      );
  }
}

export const MeIcon: React.FC<MeIconProps> = ({
  name,
  size = 18,
  label,
  title,
  color = 'currentColor',
  strokeWidth = 1.75,
  className,
}) => {
  const accessibleLabel = label ?? DEFAULT_LABELS[name];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="square"
      strokeLinejoin="miter"
      role="img"
      aria-label={accessibleLabel}
      className={className}
      style={{ display: 'inline-block', flexShrink: 0 }}
    >
      <title>{title ?? accessibleLabel}</title>
      {renderGlyph(name)}
    </svg>
  );
};
