import React, { useEffect, useState } from 'react';
import {
  AnimatePresence,
  LazyMotion,
  MotionConfig,
  domAnimation,
  m,
  useReducedMotion,
} from 'motion/react';
import { ME_DURATION, ME_EASING, ME_TRANSITION } from './tokens';

interface MotionProviderProps {
  forceReducedMotion?: boolean;
  children: React.ReactNode;
}

export const MeMotionProvider: React.FC<MotionProviderProps> = ({
  forceReducedMotion = false,
  children,
}) => {
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion={forceReducedMotion ? 'always' : 'user'}>
        {children}
      </MotionConfig>
    </LazyMotion>
  );
};

export function useEffectiveReducedMotion(forced?: boolean): boolean {
  const osReduced = useReducedMotion();
  return Boolean(forced || osReduced);
}

/** 1. Snap Transition */
export const SnapTransition: React.FC<{
  children: React.ReactNode;
  stateKey: string;
  reduced?: boolean;
}> = ({ children, stateKey, reduced }) => {
  const isReduced = useEffectiveReducedMotion(reduced);
  return (
    <AnimatePresence mode="wait" initial={false}>
      <m.div
        key={stateKey}
        initial={isReduced ? { opacity: 1 } : { opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        exit={isReduced ? { opacity: 1 } : { opacity: 0, y: -4 }}
        transition={isReduced ? { duration: 0 } : ME_TRANSITION.snap}
      >
        {children}
      </m.div>
    </AnimatePresence>
  );
};

/** 2. Smooth Spatial Movement */
export const SpatialSurface: React.FC<{
  children: React.ReactNode;
  layoutId?: string;
  style?: React.CSSProperties;
  className?: string;
}> = ({ children, layoutId, style, className }) => (
  <m.div
    layout
    layoutId={layoutId}
    transition={ME_TRANSITION.spatial}
    style={style}
    className={className}
  >
    {children}
  </m.div>
);

/** 3. Numerical Counter (tabular-nums interpolation, monotonic under rapid updates) */
export const AnimatedNumber: React.FC<{
  value: number;
  suffix?: string;
  prefix?: string;
  reduced?: boolean;
  className?: string;
}> = ({ value, suffix = '', prefix = '', reduced, className }) => {
  const isReduced = useEffectiveReducedMotion(reduced);
  const [display, setDisplay] = useState(value);
  const displayRef = React.useRef(value);
  displayRef.current = display;

  useEffect(() => {
    if (isReduced) {
      setDisplay(value);
      return;
    }
    const start = displayRef.current;
    const diff = value - start;
    if (diff === 0) return;

    const startTs = performance.now();
    const durationMs = ME_DURATION.counter * 1000;
    let rafId = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTs) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const nextVal = Math.round(start + diff * eased);
      setDisplay(nextVal);
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value, isReduced]);

  return (
    <span className={className} style={{ fontVariantNumeric: 'tabular-nums' }}>
      {prefix}
      {display.toLocaleString()}
      {suffix}
    </span>
  );
};

/** 4. Progressive Reveal */
export const ProgressiveReveal: React.FC<{
  children: React.ReactNode;
  delay?: number;
  reduced?: boolean;
}> = ({ children, delay = 0, reduced }) => {
  const isReduced = useEffectiveReducedMotion(reduced);
  return (
    <m.div
      initial={isReduced ? { opacity: 1 } : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={
        isReduced
          ? { duration: 0 }
          : { duration: ME_DURATION.reveal, delay, ease: ME_EASING.editorial }
      }
    >
      {children}
    </m.div>
  );
};

/** 5. Masked Typography Transition */
export const MaskedTypography: React.FC<{
  text: string;
  revealKey?: string | number;
  reduced?: boolean;
  className?: string;
  style?: React.CSSProperties;
  as?: 'h1' | 'h2' | 'h3' | 'div' | 'span';
}> = ({ text, revealKey, reduced, className, style, as = 'div' }) => {
  const isReduced = useEffectiveReducedMotion(reduced);
  const Tag = m[as];
  return (
    <div style={{ overflow: 'hidden', display: 'inline-block' }}>
      <Tag
        key={revealKey ?? text}
        className={className}
        style={style}
        initial={isReduced ? { y: 0, opacity: 1 } : { y: '105%', opacity: 0 }}
        animate={{ y: '0%', opacity: 1 }}
        transition={isReduced ? { duration: 0 } : ME_TRANSITION.reveal}
      >
        {text}
      </Tag>
    </div>
  );
};

/** 6. Task Completion Feedback */
export const TaskCompletionRow: React.FC<{
  completed: boolean;
  title: string;
  meta: string;
  onToggle: () => void;
  reduced?: boolean;
}> = ({ completed, title, meta, onToggle, reduced }) => {
  const isReduced = useEffectiveReducedMotion(reduced);
  return (
    <m.button
      type="button"
      onClick={onToggle}
      whileTap={isReduced ? undefined : { scale: 0.992 }}
      transition={ME_TRANSITION.snap}
      aria-pressed={completed}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '16px',
        width: '100%',
        padding: '14px 16px',
        background: completed ? 'var(--surface-sunken)' : 'var(--surface-elevated)',
        border: `1px solid ${completed ? 'var(--accent-complete)' : 'var(--border-hairline)'}`,
        textAlign: 'left',
        cursor: 'pointer',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0, flex: 1 }}>
        <span
          aria-hidden="true"
          style={{
            width: 20,
            height: 20,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            border: `2px solid ${completed ? 'var(--me-mineral)' : 'var(--border-strong)'}`,
            background: completed ? 'var(--me-mineral)' : 'transparent',
            color: 'var(--me-on-mineral)',
            flexShrink: 0,
            transition: isReduced ? 'none' : 'background-color 160ms ease, border-color 160ms ease',
          }}
        >
          {completed && (
            <m.svg
              width="12"
              height="12"
              viewBox="0 0 12 12"
              fill="none"
              initial={isReduced ? { pathLength: 1 } : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={isReduced ? { duration: 0 } : { duration: 0.22 }}
            >
              <m.path
                d="M2 6.5L4.75 9.25L10 3"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="square"
              />
            </m.svg>
          )}
        </span>
        <span
          className="type-body"
          style={{
            position: 'relative',
            color: completed ? 'var(--ink-muted)' : 'var(--ink-primary)',
            textDecoration: completed ? 'line-through' : 'none',
            fontWeight: 500,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {title}
        </span>
      </div>
      <span
        className="type-caption"
        style={{
          color: completed ? 'var(--accent-complete)' : 'var(--ink-muted)',
          fontFamily: 'var(--font-mono)',
          flexShrink: 0,
        }}
      >
        {completed ? 'DONE' : meta}
      </span>
    </m.button>
  );
};

/** 7. Button Press Feedback */
export const PressableMotion: React.FC<{
  children: React.ReactNode;
  reduced?: boolean;
  style?: React.CSSProperties;
}> = ({ children, reduced, style }) => {
  const isReduced = useEffectiveReducedMotion(reduced);
  return (
    <m.div
      whileTap={isReduced ? undefined : { scale: 0.975 }}
      transition={ME_TRANSITION.snap}
      style={{ display: 'inline-block', ...style }}
    >
      {children}
    </m.div>
  );
};

/** 8. Dialog Entry and Exit */
export const DialogMotionSurface: React.FC<{
  open: boolean;
  children: React.ReactNode;
  reduced?: boolean;
}> = ({ open, children, reduced }) => {
  const isReduced = useEffectiveReducedMotion(reduced);
  return (
    <AnimatePresence>
      {open && (
        <m.div
          initial={isReduced ? { opacity: 1 } : { opacity: 0, y: 10, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={isReduced ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.985 }}
          transition={isReduced ? { duration: 0 } : ME_TRANSITION.modal}
        >
          {children}
        </m.div>
      )}
    </AnimatePresence>
  );
};

/** 9. Progress Bar Movement (GPU scaleX) */
export const AnimatedProgressTrack: React.FC<{
  progress: number; // 0..100
  accent?: string;
  trackBackground?: string;
  height?: number;
  reduced?: boolean;
}> = ({
  progress,
  accent = 'var(--me-cobalt)',
  trackBackground = 'var(--surface-sunken)',
  height = 6,
  reduced,
}) => {
  const isReduced = useEffectiveReducedMotion(reduced);
  const clamped = Math.max(0, Math.min(100, progress)) / 100;
  return (
      <div
        style={{
          width: '100%',
          height,
          background: trackBackground,
          borderRadius: 'var(--radius-pill)',
          border: trackBackground === 'var(--surface-sunken)' ? '1px solid var(--border-hairline)' : 'none',
          overflow: 'hidden',
        }}
      >
      <m.div
        initial={false}
        animate={{ scaleX: clamped }}
        transition={isReduced ? { duration: 0 } : ME_TRANSITION.spatial}
        style={{
          width: '100%',
          height: '100%',
          transformOrigin: 'left center',
          borderRadius: 'var(--radius-pill)',
          background: accent,
        }}
      />
    </div>
  );
};

/** 10. Expanding and Collapsing Surface */
export const CollapsibleSurface: React.FC<{
  expanded: boolean;
  children: React.ReactNode;
  reduced?: boolean;
}> = ({ expanded, children, reduced }) => {
  const isReduced = useEffectiveReducedMotion(reduced);
  return (
    <AnimatePresence initial={false}>
      {expanded && (
        <m.div
          initial={isReduced ? { opacity: 1 } : { opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={isReduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
          transition={isReduced ? { duration: 0 } : ME_TRANSITION.spatial}
          style={{ overflow: 'hidden' }}
        >
          {children}
        </m.div>
      )}
    </AnimatePresence>
  );
};

/** 11. XP Gain and Deduction Pulse */
export const XpDeltaIndicator: React.FC<{
  lastDelta: number | null;
  pulseId: number;
  reduced?: boolean;
}> = ({ lastDelta, pulseId, reduced }) => {
  const isReduced = useEffectiveReducedMotion(reduced);
  return (
    <AnimatePresence mode="popLayout">
      {lastDelta !== null && (
        <m.span
          key={pulseId}
          initial={isReduced ? { opacity: 1 } : { opacity: 0, y: lastDelta >= 0 ? 8 : -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={isReduced ? { duration: 0 } : ME_TRANSITION.snap}
          className="type-timer"
          style={{
            fontSize: '0.875rem',
            padding: '4px 8px',
            background: lastDelta >= 0 ? 'var(--me-mineral)' : 'var(--me-vermilion)',
            color: '#111111',
          }}
        >
          {lastDelta >= 0 ? `+${lastDelta}` : lastDelta} XP
        </m.span>
      )}
    </AnimatePresence>
  );
};

/** 12. Navigation Indicator Movement */
export const NavActiveIndicator: React.FC<{
  layoutId?: string;
  reduced?: boolean;
}> = ({ layoutId = 'me-nav-indicator', reduced }) => {
  const isReduced = useEffectiveReducedMotion(reduced);
  return (
    <m.span
      layoutId={layoutId}
      transition={isReduced ? { duration: 0 } : ME_TRANSITION.snap}
      aria-hidden="true"
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        width: 3,
        background: 'var(--me-vermilion)',
      }}
    />
  );
};
