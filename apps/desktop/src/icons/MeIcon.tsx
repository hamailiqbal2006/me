import React from 'react';

export type MeIconName =
  // Required Workspace Glyphs
  | 'today'
  | 'learn'
  | 'links'
  | 'plan'
  | 'focus'
  | 'faith'
  | 'habits'
  | 'recover'
  | 'growth'
  | 'hallOfFame'
  | 'settings'
  | 'notifications'
  // Required Action & Supporting Glyphs
  | 'play'
  | 'pause'
  | 'resume'
  | 'stop'
  | 'add'
  | 'close'
  | 'search'
  | 'complete'
  | 'bookmark'
  | 'volume'
  | 'previous'
  | 'next'
  | 'expand'
  | 'collapse'
  | 'themeLight'
  | 'themeDark'
  | 'xp'
  | 'levels'
  | 'calendar'
  | 'time'
  | 'privacy'
  | 'minimize'
  | 'maximize'
  | 'restore'
  | 'snapLeft'
  | 'snapRight'
  // Compatibility aliases & technical spike glyphs
  | 'check'
  | 'skipBack'
  | 'skipForward'
  | 'replay'
  | 'chevronDown'
  | 'sun'
  | 'moon'
  | 'shield'
  | 'alert'
  | 'reducedMotion'
  | 'youtube'
  | 'database'
  | 'external'
  | 'edit'
  | 'trash';

export interface MeIconProps {
  name: MeIconName;
  size?: number;
  label?: string;
  title?: string;
  color?: string;
  className?: string;
  /** Optional subtle active/pressed state animation hint */
  filled?: boolean;
}

const DEFAULT_LABELS: Record<MeIconName, string> = {
  today: 'Today',
  learn: 'Learn',
  links: 'Links',
  plan: 'Plan',
  focus: 'Focus',
  faith: 'Faith',
  habits: 'Habits',
  recover: 'Recover',
  growth: 'Growth',
  hallOfFame: 'Hall of Fame',
  settings: 'Settings',
  notifications: 'Notifications',
  play: 'Play',
  pause: 'Pause',
  resume: 'Resume',
  stop: 'Stop',
  add: 'Add',
  close: 'Close',
  search: 'Search',
  complete: 'Complete',
  bookmark: 'Bookmark',
  volume: 'Volume',
  previous: 'Previous',
  next: 'Next',
  expand: 'Expand',
  collapse: 'Collapse',
  themeLight: 'Warm Ivory theme',
  themeDark: 'Carbon theme',
  xp: 'XP',
  levels: 'Level',
  calendar: 'Calendar',
  time: 'Time',
  privacy: 'Privacy',
  minimize: 'Minimize',
  maximize: 'Maximize',
  restore: 'Restore window',
  snapLeft: 'Snap left half',
  snapRight: 'Snap right half',
  check: 'Complete',
  skipBack: 'Rewind',
  skipForward: 'Forward',
  replay: 'Reset',
  chevronDown: 'Expand',
  sun: 'Warm Ivory theme',
  moon: 'Carbon theme',
  shield: 'Privacy',
  alert: 'Alert',
  reducedMotion: 'Reduced motion',
  youtube: 'YouTube',
  database: 'Encrypted database',
  external: 'Open external link',
  edit: 'Edit',
  trash: 'Delete',
};

/**
 * ME Glyphs — Custom geometric icon language.
 * Bold solid & selectively filled silhouettes on an integer 24x24 grid
 * with slightly rounded corners and crisp negative-space cutouts.
 */
function renderGlyph(name: MeIconName): React.ReactNode {
  switch (name) {
    /* 1. Today — bold geometric home silhouette with architectural doorway cutout */
    case 'today':
      return (
        <path
          fill="currentColor"
          fillRule="evenodd"
          clipRule="evenodd"
          d="M11.15 2.85a1.25 1.25 0 0 1 1.7 0l8 7.45c.42.39.65.94.65 1.52V19.5A2.5 2.5 0 0 1 19 22H5a2.5 2.5 0 0 1-2.5-2.5v-7.68c0-.58.23-1.13.65-1.52l8-7.45ZM9.75 14a1 1 0 0 0-1 1v5h6.5v-5a1 1 0 0 0-1-1h-4.5Z"
        />
      );

    /* 2. Learn — expressive bold open-book silhouette */
    case 'learn':
      return (
        <g fill="currentColor">
          <path d="M2.5 5.75A2.25 2.25 0 0 1 4.75 3.5h4.5A3.25 3.25 0 0 1 12 5.15V19.8a.7.7 0 0 1-1.08.58A4.2 4.2 0 0 0 8.5 19.5H4.75A2.25 2.25 0 0 1 2.5 17.25V5.75Z" />
          <path d="M21.5 5.75A2.25 2.25 0 0 0 19.25 3.5h-4.5A3.25 3.25 0 0 0 12 5.15V19.8a.7.7 0 0 0 1.08.58 4.2 4.2 0 0 1 2.42-.88h3.75a2.25 2.25 0 0 0 2.25-2.25V5.75Z" />
        </g>
      );

    /* 3. Plan & Calendar — compact solid calendar silhouette with crisp block cutout */
    case 'plan':
    case 'calendar':
      return (
        <g fill="currentColor">
          <rect x="6.5" y="2.25" width="2.5" height="3.25" rx="1.1" />
          <rect x="15" y="2.25" width="2.5" height="3.25" rx="1.1" />
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M3 7.25A2.75 2.75 0 0 1 5.75 4.5h12.5A2.75 2.75 0 0 1 21 7.25v11.5A2.75 2.75 0 0 1 18.25 21.5H5.75A2.75 2.75 0 0 1 3 18.75V7.25Zm3 3.25a1 1 0 0 0-1 1v5.75a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V11.5a1 1 0 0 0-1-1H6Z"
          />
          <rect x="7" y="12.25" width="4.5" height="4" rx="0.8" />
        </g>
      );

    /* 4. Focus — bold framed focus target with solid core */
    case 'focus':
      return (
        <g fill="currentColor">
          <path d="M3 7.5V5.25A2.25 2.25 0 0 1 5.25 3H7.5v2.5H5.5v2H3Zm13.5-4.5h2.25A2.25 2.25 0 0 1 21 5.25V7.5h-2.5v-2h-2V3ZM3 16.5h2.5v2h2V21H5.25A2.25 2.25 0 0 1 3 18.75V16.5Zm15.5 2v-2H21v2.25A2.25 2.25 0 0 1 18.75 21H16.5v-2.5h2Z" />
          <circle cx="12" cy="12" r="4.25" />
        </g>
      );

    /* 5. Faith — refined solid geometric crescent */
    case 'faith':
      return (
        <path
          fill="currentColor"
          d="M15.65 3.15a.85.85 0 0 1 .48 1.54A6.9 6.9 0 0 0 13.5 10.2c0 3.92 3.18 7.1 7.1 7.1.33 0 .66-.02.98-.07a.85.85 0 0 1 .76 1.38A9.35 9.35 0 0 1 14.5 22C9.25 22 5 17.75 5 12.5c0-4.78 3.54-8.73 8.15-9.4.85-.12 1.68-.09 2.5.05Z"
        />
      );

    /* 6. Habits — distinctive bold concentric identity arcs */
    case 'habits':
      return (
        <g fill="none" stroke="currentColor" strokeWidth="2.35" strokeLinecap="round">
          <path d="M6.2 18.2A7.5 7.5 0 0 1 4.5 13c0-4.14 3.36-7.5 7.5-7.5s7.5 3.36 7.5 7.5c0 1.6-.32 3.12-.9 4.5" />
          <path d="M8.75 19.75c-.55-1.5-.75-3.1-.75-6.75a4 4 0 0 1 8 0c0 2.75-.35 4.75-1.1 6.5" />
          <path d="M12 12.25v7.25" />
        </g>
      );

    /* 7. Recover — strong circular recovery sweep with bold head */
    case 'recover':
    case 'replay':
      return (
        <path
          fill="currentColor"
          d="M12.5 3.25a8.75 8.75 0 1 1-7.85 12.6 1.35 1.35 0 1 1 2.42-1.2A6.05 6.05 0 1 0 12.5 5.95c-1.85 0-3.5.83-4.61 2.13l1.76 1.77a.65.65 0 0 1-.46 1.1H4.1a.85.85 0 0 1-.85-.85V5.02a.65.65 0 0 1 1.11-.46l1.62 1.62A8.72 8.72 0 0 1 12.5 3.25Z"
        />
      );

    /* 8. Growth — bold ascending solid architectural bars */
    case 'growth':
      return (
        <g fill="currentColor">
          <rect x="3" y="13" width="4.5" height="8" rx="1.25" />
          <rect x="9.75" y="8.5" width="4.5" height="12.5" rx="1.25" />
          <rect x="16.5" y="3.5" width="4.5" height="17.5" rx="1.25" />
        </g>
      );

    /* 9. Hall of Fame — sculptural architectural trophy silhouette */
    case 'hallOfFame':
      return (
        <g fill="currentColor">
          <path d="M6.25 3.5h11.5c.69 0 1.25.56 1.25 1.25V7.5a7 7 0 0 1-14 0V4.75c0-.69.56-1.25 1.25-1.25Z" />
          <path d="M3 5.25h2.25v3.5A2.75 2.75 0 0 1 3 6.05V5.25Zm15.75 0H21v.8a2.75 2.75 0 0 1-2.25 2.7V5.25Z" />
          <rect x="10.25" y="13.5" width="3.5" height="4" rx="0.6" />
          <rect x="7" y="18" width="10" height="3" rx="1.2" />
        </g>
      );

    /* 10. Settings — refined bold geometric control disc */
    case 'settings':
      return (
        <path
          fill="currentColor"
          fillRule="evenodd"
          clipRule="evenodd"
          d="M10.1 2.75a1.5 1.5 0 0 1 1.4-1h1a1.5 1.5 0 0 1 1.4 1l.42 1.17c.54.17 1.05.4 1.53.68l1.14-.52a1.5 1.5 0 0 1 1.72.34l.7.7a1.5 1.5 0 0 1 .34 1.72l-.52 1.14c.28.48.51.99.68 1.53l1.17.42a1.5 1.5 0 0 1 1 1.4v1a1.5 1.5 0 0 1-1 1.4l-1.17.42a6.9 6.9 0 0 1-.68 1.53l.52 1.14a1.5 1.5 0 0 1-.34 1.72l-.7.7a1.5 1.5 0 0 1-1.72.34l-1.14-.52c-.48.28-.99.51-1.53.68l-.42 1.17a1.5 1.5 0 0 1-1.4 1h-1a1.5 1.5 0 0 1-1.4-1l-.42-1.17a6.9 6.9 0 0 1-1.53-.68l-1.14.52a1.5 1.5 0 0 1-1.72-.34l-.7-.7a1.5 1.5 0 0 1-.34-1.72l.52-1.14a6.9 6.9 0 0 1-.68-1.53L2.75 13.9a1.5 1.5 0 0 1-1-1.4v-1a1.5 1.5 0 0 1 1-1.4l1.17-.42c.17-.54.4-1.05.68-1.53l-.52-1.14a1.5 1.5 0 0 1 .34-1.72l.7-.7a1.5 1.5 0 0 1 1.72-.34l1.14.52c.48-.28.99-.51 1.53-.68l.42-1.17ZM12 8.75a3.25 3.25 0 1 0 0 6.5 3.25 3.25 0 0 0 0-6.5Z"
        />
      );

    /* 11. Notifications — bold solid bell silhouette */
    case 'notifications':
      return (
        <g fill="currentColor">
          <path d="M12 2.5a1.5 1.5 0 0 1 1.5 1.5v.38a6.25 6.25 0 0 1 4.75 6.07v4.3l1.38 1.65a.9.9 0 0 1-.69 1.48H5.06a.9.9 0 0 1-.69-1.48l1.38-1.65v-4.3a6.25 6.25 0 0 1 4.75-6.07V4A1.5 1.5 0 0 1 12 2.5Z" />
          <path d="M9.6 19.25h4.8a2.4 2.4 0 0 1-4.8 0Z" />
        </g>
      );

    /* Playback & Action Glyphs */
    case 'play':
    case 'resume':
      return (
        <path
          fill="currentColor"
          d="M7.5 4.85a1.25 1.25 0 0 1 1.9-.1l10.1 6.15a1.25 1.25 0 0 1 0 2.2L9.4 19.25a1.25 1.25 0 0 1-1.9-1.1V4.85Z"
        />
      );

    case 'pause':
      return (
        <g fill="currentColor">
          <rect x="6" y="4.25" width="4.5" height="15.5" rx="1.4" />
          <rect x="13.5" y="4.25" width="4.5" height="15.5" rx="1.4" />
        </g>
      );

    case 'stop':
      return <rect x="5.5" y="5.5" width="13" height="13" rx="2.5" fill="currentColor" />;

    case 'add':
      return (
        <path
          fill="currentColor"
          d="M10.75 4.5a1.25 1.25 0 1 1 2.5 0v6.25h6.25a1.25 1.25 0 1 1 0 2.5h-6.25v6.25a1.25 1.25 0 1 1-2.5 0v-6.25H4.5a1.25 1.25 0 1 1 0-2.5h6.25V4.5Z"
        />
      );

    case 'close':
      return (
        <path
          fill="currentColor"
          d="M5.47 5.47a1.2 1.2 0 0 1 1.7 0L12 10.3l4.83-4.83a1.2 1.2 0 1 1 1.7 1.7L13.7 12l4.83 4.83a1.2 1.2 0 1 1-1.7 1.7L12 13.7l-4.83 4.83a1.2 1.2 0 0 1-1.7-1.7L10.3 12 5.47 7.17a1.2 1.2 0 0 1 0-1.7Z"
        />
      );

    case 'minimize':
      return <rect x="5" y="11" width="14" height="2.4" rx="1.2" fill="currentColor" />;

    case 'maximize':
      return (
        <path
          fill="currentColor"
          fillRule="evenodd"
          clipRule="evenodd"
          d="M6.75 4.5A2.25 2.25 0 0 0 4.5 6.75v10.5a2.25 2.25 0 0 0 2.25 2.25h10.5a2.25 2.25 0 0 0 2.25-2.25V6.75a2.25 2.25 0 0 0-2.25-2.25H6.75ZM6.9 6.9h10.2v10.2H6.9V6.9Z"
        />
      );

    case 'restore':
      return (
        <g fill="currentColor">
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M5.75 8A2.25 2.25 0 0 0 3.5 10.25v8A2.25 2.25 0 0 0 5.75 20.5h8A2.25 2.25 0 0 0 16 18.25v-8A2.25 2.25 0 0 0 13.75 8h-8Zm.15 2.35h7.7v7.7H5.9v-7.7Z"
          />
          <path d="M9.2 4.5A1.2 1.2 0 0 0 8 5.7v1.1h2.3V6.8h6.9v6.9h-.1V16h1.2A2.2 2.2 0 0 0 20.5 13.8V6.7A2.2 2.2 0 0 0 18.3 4.5H9.2Z" />
        </g>
      );

    case 'snapLeft':
      return (
        <g fill="currentColor">
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M5.5 4.5A2.5 2.5 0 0 0 3 7v10a2.5 2.5 0 0 0 2.5 2.5h13A2.5 2.5 0 0 0 21 17V7a2.5 2.5 0 0 0-2.5-2.5h-13Zm6.5 2.4h6.6v10.2H12V6.9Z"
          />
        </g>
      );

    case 'snapRight':
      return (
        <g fill="currentColor">
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M5.5 4.5A2.5 2.5 0 0 0 3 7v10a2.5 2.5 0 0 0 2.5 2.5h13A2.5 2.5 0 0 0 21 17V7a2.5 2.5 0 0 0-2.5-2.5h-13Zm0 2.4H12v10.2H5.4V6.9Z"
          />
        </g>
      );

    case 'search':
      return (
        <path
          fill="currentColor"
          fillRule="evenodd"
          clipRule="evenodd"
          d="M10.5 3.5a7 7 0 1 0 4.04 12.71l4.18 4.18a1.25 1.25 0 0 0 1.77-1.77l-4.18-4.18A7 7 0 0 0 10.5 3.5ZM6 10.5a4.5 4.5 0 1 1 9 0 4.5 4.5 0 0 1-9 0Z"
        />
      );

    case 'complete':
    case 'check':
      return (
        <path
          fill="currentColor"
          d="M19.8 6.45a1.35 1.35 0 0 1 .05 1.9l-8.95 9.45a1.35 1.35 0 0 1-1.93.03L4.2 13.1a1.35 1.35 0 1 1 1.9-1.92l3.8 3.76 8-8.44a1.35 1.35 0 0 1 1.9-.05Z"
        />
      );

    case 'bookmark':
      return (
        <path
          fill="currentColor"
          d="M6.25 3.5h11.5A1.75 1.75 0 0 1 19.5 5.25v15.1a.85.85 0 0 1-1.38.67L12 16.1l-6.12 4.92a.85.85 0 0 1-1.38-.67V5.25A1.75 1.75 0 0 1 6.25 3.5Z"
        />
      );

    case 'volume':
      return (
        <g fill="currentColor">
          <path d="M3.5 9.25A1.25 1.25 0 0 1 4.75 8h3.4l4.55-3.65a1 1 0 0 1 1.62.78v13.74a1 1 0 0 1-1.62.78L8.15 16H4.75a1.25 1.25 0 0 1-1.25-1.25v-5.5Z" />
          <path d="M17.3 7.7a1.15 1.15 0 0 1 1.62 0 6.1 6.1 0 0 1 0 8.6 1.15 1.15 0 0 1-1.62-1.62 3.8 3.8 0 0 0 0-5.36 1.15 1.15 0 0 1 0-1.62Z" />
        </g>
      );

    case 'previous':
    case 'skipBack':
      return (
        <g fill="currentColor">
          <path d="M11.6 5.2a1 1 0 0 1 1.55.83v11.94a1 1 0 0 1-1.55.83l-7.9-5.97a1 1 0 0 1 0-1.66l7.9-5.97Z" />
          <path d="M19.8 5.2a1 1 0 0 1 1.55.83v11.94a1 1 0 0 1-1.55.83l-6.65-5.02v-3.56l6.65-5.02Z" />
        </g>
      );

    case 'next':
    case 'skipForward':
      return (
        <g fill="currentColor">
          <path d="M12.4 5.2a1 1 0 0 0-1.55.83v11.94a1 1 0 0 0 1.55.83l7.9-5.97a1 1 0 0 0 0-1.66L12.4 5.2Z" />
          <path d="M4.2 5.2a1 1 0 0 0-1.55.83v11.94a1 1 0 0 0 1.55.83l6.65-5.02v-3.56L4.2 5.2Z" />
        </g>
      );

    case 'expand':
    case 'chevronDown':
      return (
        <path
          fill="currentColor"
          d="M5.47 8.47a1.25 1.25 0 0 1 1.76 0L12 13.24l4.77-4.77a1.25 1.25 0 1 1 1.76 1.76l-5.65 5.65a1.25 1.25 0 0 1-1.76 0L5.47 10.23a1.25 1.25 0 0 1 0-1.76Z"
        />
      );

    case 'collapse':
      return (
        <path
          fill="currentColor"
          d="M11.12 8.12a1.25 1.25 0 0 1 1.76 0l5.65 5.65a1.25 1.25 0 0 1-1.76 1.76L12 10.76l-4.77 4.77a1.25 1.25 0 0 1-1.76-1.76l5.65-5.65Z"
        />
      );

    case 'themeLight':
    case 'sun':
      return (
        <g fill="currentColor">
          <circle cx="12" cy="12" r="4.5" />
          <rect x="11" y="2.25" width="2" height="3" rx="1" />
          <rect x="11" y="18.75" width="2" height="3" rx="1" />
          <rect x="2.25" y="11" width="3" height="2" rx="1" />
          <rect x="18.75" y="11" width="3" height="2" rx="1" />
          <rect x="4.8" y="4.8" width="2.4" height="2.4" rx="1" />
          <rect x="16.8" y="16.8" width="2.4" height="2.4" rx="1" />
          <rect x="16.8" y="4.8" width="2.4" height="2.4" rx="1" />
          <rect x="4.8" y="16.8" width="2.4" height="2.4" rx="1" />
        </g>
      );

    case 'themeDark':
    case 'moon':
      return (
        <path
          fill="currentColor"
          d="M13.2 3.2a.85.85 0 0 1 .48 1.54 6.6 6.6 0 0 0 5.58 11.86.85.85 0 0 1 1.07 1.15A9 9 0 1 1 12.1 3.1c.37-.02.74.02 1.1.1Z"
        />
      );

    case 'xp':
      return (
        <path
          fill="currentColor"
          d="M13.65 2.4a.85.85 0 0 1 1.54.58L14.1 9.5h4.65a.95.95 0 0 1 .76 1.52l-8.1 10.6a.85.85 0 0 1-1.52-.62l1.05-6.5H6.25a.95.95 0 0 1-.76-1.52l8.16-10.58Z"
        />
      );

    case 'levels':
      return (
        <path
          fill="currentColor"
          d="M17.5 4h3a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-17a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1h3.75v-3.5a1 1 0 0 1 1-1h3.75V8a1 1 0 0 1 1-1H16.5V5a1 1 0 0 1 1-1Z"
        />
      );

    case 'time':
      return (
        <path
          fill="currentColor"
          fillRule="evenodd"
          clipRule="evenodd"
          d="M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19Zm1.1 5a1.1 1.1 0 1 0-2.2 0v4.8c0 .34.16.66.43.87l3.2 2.4a1.1 1.1 0 1 0 1.32-1.76l-2.75-2.06V7.5Z"
        />
      );

    case 'privacy':
    case 'shield':
      return (
        <path
          fill="currentColor"
          fillRule="evenodd"
          clipRule="evenodd"
          d="M11.4 2.65a1.5 1.5 0 0 1 1.2 0l7 3.05A1.5 1.5 0 0 1 20.5 7.08v4.67c0 5.05-3.42 8.78-8.04 10.14a1.5 1.5 0 0 1-.92 0C6.92 20.53 3.5 16.8 3.5 11.75V7.08a1.5 1.5 0 0 1 .9-1.38l7-3.05Zm4.66 6.9a1.2 1.2 0 0 0-1.72-1.67l-3.4 3.5-1.35-1.35a1.2 1.2 0 1 0-1.7 1.7l2.21 2.21a1.2 1.2 0 0 0 1.71-.01l4.25-4.38Z"
        />
      );

    case 'alert':
      return (
        <path
          fill="currentColor"
          fillRule="evenodd"
          clipRule="evenodd"
          d="M10.7 3.7a1.5 1.5 0 0 1 2.6 0l8.2 14.3A1.5 1.5 0 0 1 20.2 20.25H3.8A1.5 1.5 0 0 1 2.5 18l8.2-14.3Zm1.3 5a1.1 1.1 0 0 0-1.1 1.1v3.8a1.1 1.1 0 1 0 2.2 0V9.8A1.1 1.1 0 0 0 12 8.7Zm0 7.1a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Z"
        />
      );

    case 'reducedMotion':
      return (
        <path
          fill="currentColor"
          fillRule="evenodd"
          clipRule="evenodd"
          d="M4.5 5A2.5 2.5 0 0 0 2 7.5v9A2.5 2.5 0 0 0 4.5 19h15a2.5 2.5 0 0 0 2.5-2.5v-9A2.5 2.5 0 0 0 19.5 5h-15Zm3 5.75a1.25 1.25 0 1 0 0 2.5h9a1.25 1.25 0 1 0 0-2.5h-9Z"
        />
      );

    case 'youtube':
      return (
        <path
          fill="currentColor"
          fillRule="evenodd"
          clipRule="evenodd"
          d="M4.75 5A2.75 2.75 0 0 0 2 7.75v8.5A2.75 2.75 0 0 0 4.75 19h14.5A2.75 2.75 0 0 0 22 16.25v-8.5A2.75 2.75 0 0 0 19.25 5H4.75ZM10 8.8a.75.75 0 0 1 1.14-.64l5.2 3.2a.75.75 0 0 1 0 1.28l-5.2 3.2A.75.75 0 0 1 10 15.2V8.8Z"
        />
      );

    case 'database':
      return (
        <g fill="currentColor">
          <ellipse cx="12" cy="6" rx="7.5" ry="2.75" />
          <path d="M4.5 8.5v3.25c0 1.52 3.36 2.75 7.5 2.75s7.5-1.23 7.5-2.75V8.5c-1.7 1.18-4.55 1.75-7.5 1.75s-5.8-.57-7.5-1.75Z" />
          <path d="M4.5 14.25v3.5c0 1.52 3.36 2.75 7.5 2.75s7.5-1.23 7.5-2.75v-3.5c-1.7 1.18-4.55 1.75-7.5 1.75s-5.8-.57-7.5-1.75Z" />
        </g>
      );

    /* Links — interlocking bold geometric chain silhouette */
    case 'links':
      return (
        <g fill="currentColor">
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M10.4 13.6a3.5 3.5 0 0 1 0-4.95l2.8-2.8a3.5 3.5 0 0 1 4.95 4.95l-1.45 1.45a1.25 1.25 0 1 1-1.77-1.77l1.45-1.45a1 1 0 1 0-1.41-1.41l-2.8 2.8a1 1 0 0 0 0 1.41 1.25 1.25 0 1 1-1.77 1.77Z"
          />
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M13.6 10.4a3.5 3.5 0 0 1 0 4.95l-2.8 2.8a3.5 3.5 0 0 1-4.95-4.95l1.45-1.45a1.25 1.25 0 0 1 1.77 1.77L7.62 15a1 1 0 1 0 1.41 1.41l2.8-2.8a1 1 0 0 0 0-1.41 1.25 1.25 0 0 1 1.77-1.77Z"
          />
        </g>
      );

    case 'external':
      return (
        <path
          fill="currentColor"
          d="M14 4.25a1.25 1.25 0 0 1 1.25-1.25h4.5A1.25 1.25 0 0 1 21 4.25v4.5a1.25 1.25 0 1 1-2.5 0V7.27l-5.87 5.86a1.25 1.25 0 0 1-1.76-1.76l5.86-5.87h-1.48A1.25 1.25 0 0 1 14 4.25ZM5.5 6.5A2.5 2.5 0 0 0 3 9v9.5A2.5 2.5 0 0 0 5.5 21H15a2.5 2.5 0 0 0 2.5-2.5V14a1.25 1.25 0 1 0-2.5 0v4.5H5.5V9H10a1.25 1.25 0 1 0 0-2.5H5.5Z"
        />
      );

    case 'edit':
      return (
        <path
          fill="currentColor"
          d="M15.85 3.9a1.85 1.85 0 0 1 2.62 0l1.63 1.63a1.85 1.85 0 0 1 0 2.62l-9.9 9.9a1.5 1.5 0 0 1-.73.4l-4.25.95a.85.85 0 0 1-1.02-1.02l.95-4.25a1.5 1.5 0 0 1 .4-.73l10.3-9.5Z"
        />
      );

    case 'trash':
      return (
        <path
          fill="currentColor"
          fillRule="evenodd"
          clipRule="evenodd"
          d="M9.25 3.25A1.25 1.25 0 0 1 10.5 2h3a1.25 1.25 0 0 1 1.25 1.25V4.5H19a1.25 1.25 0 1 1 0 2.5h-.6l-.8 12.1A2.5 2.5 0 0 1 15.1 21.5H8.9a2.5 2.5 0 0 1-2.5-2.4L5.6 7H5a1.25 1.25 0 1 1 0-2.5h4.25V3.25ZM8.1 7l.75 11.9a.15.15 0 0 0 .05.1h6.2a.15.15 0 0 0 .05-.1L15.9 7H8.1Z"
        />
      );
  }
}

export const MeIcon: React.FC<MeIconProps> = ({
  name,
  size = 20,
  label,
  title,
  color = 'currentColor',
  className,
}) => {
  const accessibleLabel = label ?? DEFAULT_LABELS[name];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      color={color}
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
