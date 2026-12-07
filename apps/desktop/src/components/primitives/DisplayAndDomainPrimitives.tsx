import React, { useEffect, useState } from 'react';
import { MeIcon, type MeIconName } from '../../icons/MeIcon';
import {
  AnimatedNumber,
  AnimatedProgressTrack,
  NavActiveIndicator,
  XpDeltaIndicator,
} from '../../motion/MotionPrimitives';
import { MeButton, MeIconButton } from './BrandAndButtons';

export interface NavItem {
  id: string;
  label: string;
  icon: MeIconName;
  badge?: string;
}

export const MeNavRail: React.FC<{
  items: NavItem[];
  activeId: string;
  onSelect: (id: string) => void;
  reduced?: boolean;
}> = ({ items, activeId, onSelect, reduced }) => (
  <nav aria-label="Preview sections" style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
    {items.map((item) => {
      const active = item.id === activeId;
      return (
        <button
          key={item.id}
          type="button"
          onClick={() => onSelect(item.id)}
          aria-current={active ? 'page' : undefined}
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            padding: '10px 14px',
            background: active ? 'var(--surface-interactive)' : 'transparent',
            border: 'none',
            borderBottom: '1px solid var(--border-hairline)',
            color: active ? 'var(--ink-primary)' : 'var(--ink-secondary)',
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          {active && <NavActiveIndicator reduced={reduced} />}
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px' }}>
            <MeIcon name={item.icon} size={16} />
            <span className="type-caption" style={{ fontWeight: active ? 700 : 500 }}>
              {item.label}
            </span>
          </span>
          {item.badge && (
            <span
              className="type-timer"
              style={{ fontSize: '0.6875rem', color: 'var(--ink-muted)' }}
            >
              {item.badge}
            </span>
          )}
        </button>
      );
    })}
  </nav>
);

export const MeProgressBar: React.FC<{
  label: string;
  value: number;
  accent?: string;
  reduced?: boolean;
}> = ({ label, value, accent, reduced }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
      <span className="type-label" style={{ color: 'var(--ink-secondary)' }}>
        {label}
      </span>
      <span className="type-timer" style={{ fontSize: '0.8125rem' }}>
        {Math.round(value)}%
      </span>
    </div>
    <AnimatedProgressTrack progress={value} accent={accent} reduced={reduced} />
  </div>
);

export const MeCircularProgress: React.FC<{
  value: number;
  size?: number;
  label: string;
  accent?: string;
  reduced?: boolean;
}> = ({ value, size = 104, label, accent = 'var(--me-cobalt)', reduced }) => {
  const stroke = 6;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, value));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
      style={{ position: 'relative', width: size, height: size, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
    >
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--border-hairline)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={accent}
          strokeWidth={stroke}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{
            transition: reduced ? 'none' : 'stroke-dashoffset 280ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        />
      </svg>
      <div style={{ position: 'absolute', textAlign: 'center' }}>
        <div className="type-timer" style={{ fontSize: '1.25rem' }}>
          {Math.round(clamped)}%
        </div>
        <div className="type-label" style={{ fontSize: '0.5625rem', color: 'var(--ink-muted)', marginTop: 2 }}>
          {label}
        </div>
      </div>
    </div>
  );
};

export const MeCountdownTimer: React.FC<{
  initialSeconds?: number;
  label?: string;
}> = ({ initialSeconds = 1500, label = 'Focus Block' }) => {
  const [secondsLeft, setSecondsLeft] = useState(initialSeconds);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running || secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, secondsLeft]);

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div
      style={{
        padding: '18px',
        background: 'var(--surface-sunken)',
        border: '1px solid var(--border-strong)',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span className="type-label" style={{ color: 'var(--accent-action)' }}>
          {label}
        </span>
        <span className="type-caption" style={{ color: 'var(--ink-muted)' }}>
          {running ? 'ACTIVE' : 'STANDBY'}
        </span>
      </div>
      <div className="type-timer" style={{ fontSize: '2.75rem' }}>
        {mins}:{secs}
      </div>
      <div style={{ display: 'flex', gap: '8px' }}>
        <MeButton
          variant={running ? 'secondary' : 'primary'}
          size="sm"
          icon={running ? 'pause' : 'play'}
          onClick={() => setRunning((r) => !r)}
        >
          {running ? 'Pause' : 'Start'}
        </MeButton>
        <MeButton
          variant="ghost"
          size="sm"
          icon="replay"
          onClick={() => {
            setRunning(false);
            setSecondsLeft(initialSeconds);
          }}
        >
          Reset
        </MeButton>
      </div>
    </div>
  );
};

export type TaskBadgeStatus = 'scheduled' | 'in_progress' | 'completed' | 'rescheduled' | 'abandoned';

export const MeTaskStatusBadge: React.FC<{ status: TaskBadgeStatus }> = ({ status }) => {
  const map: Record<TaskBadgeStatus, { text: string; bg: string; fg: string }> = {
    scheduled: { text: 'SCHEDULED', bg: 'var(--surface-interactive)', fg: 'var(--ink-secondary)' },
    in_progress: { text: 'IN PROGRESS', bg: 'var(--me-cobalt)', fg: 'var(--me-on-cobalt)' },
    completed: { text: 'COMPLETED', bg: 'var(--me-mineral)', fg: 'var(--me-on-mineral)' },
    rescheduled: { text: 'PROTECTED', bg: 'var(--me-champagne)', fg: 'var(--me-on-champagne)' },
    abandoned: { text: 'MISSED', bg: 'var(--me-vermilion)', fg: 'var(--me-on-vermilion)' },
  };
  const cfg = map[status];
  return (
    <span
      className="type-label"
      style={{
        padding: '4px 8px',
        background: cfg.bg,
        color: cfg.fg,
        display: 'inline-block',
      }}
    >
      {cfg.text}
    </span>
  );
};

export const MeCalendarBlock: React.FC<{
  timeRange: string;
  title: string;
  category: 'action' | 'learn' | 'complete' | 'prestige';
  durationLabel: string;
}> = ({ timeRange, title, category, durationLabel }) => {
  const barColor: Record<typeof category, string> = {
    action: 'var(--me-vermilion)',
    learn: 'var(--me-cobalt)',
    complete: 'var(--me-mineral)',
    prestige: 'var(--me-champagne)',
  };

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '4px 104px 1fr auto',
        alignItems: 'center',
        gap: '14px',
        padding: '12px 14px',
        background: 'var(--surface-elevated)',
        border: '1px solid var(--border-hairline)',
      }}
    >
      <div style={{ alignSelf: 'stretch', background: barColor[category] }} />
      <span className="type-timer" style={{ fontSize: '0.75rem', color: 'var(--ink-secondary)' }}>
        {timeRange}
      </span>
      <span className="type-body" style={{ fontWeight: 600, fontSize: '0.875rem' }}>
        {title}
      </span>
      <span className="type-caption" style={{ fontFamily: 'var(--font-mono)', color: 'var(--ink-muted)' }}>
        {durationLabel}
      </span>
    </div>
  );
};

export const MeVideoControlBar: React.FC<{
  playing: boolean;
  currentSec: number;
  segmentEndSec: number;
  onTogglePlay: () => void;
  onSeekRelative: (delta: number) => void;
  onBookmark: () => void;
}> = ({ playing, currentSec, segmentEndSec, onTogglePlay, onSeekRelative, onBookmark }) => {
  const fmt = (s: number) => {
    const m = String(Math.floor(s / 60)).padStart(2, '0');
    const sec = String(Math.floor(s % 60)).padStart(2, '0');
    return `${m}:${sec}`;
  };
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px',
        padding: '10px 14px',
        background: 'var(--me-logo-bg)',
        color: 'var(--me-ivory)',
        border: '1px solid var(--border-strong)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <MeIconButton
          icon={playing ? 'pause' : 'play'}
          label={playing ? 'Pause segment' : 'Play segment'}
          active={playing}
          onClick={onTogglePlay}
        />
        <MeIconButton icon="skipBack" label="Rewind 15s" onClick={() => onSeekRelative(-15)} />
        <MeIconButton icon="skipForward" label="Forward 15s" onClick={() => onSeekRelative(15)} />
        <MeIconButton icon="bookmark" label="Bookmark timestamp" onClick={onBookmark} />
      </div>
      <div className="type-timer" style={{ fontSize: '0.875rem', color: 'var(--me-ivory)' }}>
        {fmt(currentSec)} <span style={{ color: '#8E8A80' }}>/ {fmt(segmentEndSec)} SEG</span>
      </div>
    </div>
  );
};

export const MeXpCounter: React.FC<{
  xp: number;
  lastDelta: number | null;
  pulseId: number;
  onAdjust: (delta: number) => void;
  reduced?: boolean;
}> = ({ xp, lastDelta, pulseId, onAdjust, reduced }) => (
  <div
    style={{
      padding: '20px',
      background: 'var(--me-logo-bg)',
      color: 'var(--me-ivory)',
      border: '1px solid var(--border-strong)',
      display: 'flex',
      flexDirection: 'column',
      gap: '14px',
    }}
  >
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
      <span className="type-label" style={{ color: 'var(--me-champagne)' }}>
        ACTIVE XP LEDGER (PLACEHOLDER)
      </span>
      <XpDeltaIndicator lastDelta={lastDelta} pulseId={pulseId} reduced={reduced} />
    </div>
    <div className="type-metric" style={{ color: 'var(--me-ivory)' }}>
      <AnimatedNumber value={xp} suffix=" XP" reduced={reduced} />
    </div>
    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
      <MeButton variant="complete" size="sm" icon="xp" onClick={() => onAdjust(40)}>
        +40 Verified Effort
      </MeButton>
      <MeButton variant="primary" size="sm" onClick={() => onAdjust(-15)}>
        -15 Capped Penalty
      </MeButton>
    </div>
  </div>
);
