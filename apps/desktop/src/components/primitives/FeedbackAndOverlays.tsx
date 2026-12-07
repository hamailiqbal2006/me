import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, m } from 'motion/react';
import { MeIcon } from '../../icons/MeIcon';
import { DialogMotionSurface, useEffectiveReducedMotion } from '../../motion/MotionPrimitives';
import { ME_CHOREOGRAPHY, ME_EASING } from '../../motion/tokens';
import { MeButton, MeIconButton } from './BrandAndButtons';

export type MeTooltipPlacement = 'top' | 'bottom' | 'left' | 'right';

export const MeTooltip: React.FC<{
  text?: string;
  placement?: MeTooltipPlacement;
  reducedMotion?: boolean;
  children: React.ReactNode;
}> = ({ text, placement = 'top', reducedMotion, children }) => {
  const isReduced = useEffectiveReducedMotion(reducedMotion);
  const tooltipId = useId();
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const hoverTimerRef = useRef<number | null>(null);

  const [visible, setVisible] = useState(false);
  const [coords, setCoords] = useState<{
    left: number;
    top: number;
    resolvedPlacement: MeTooltipPlacement;
    arrowOffsetX: number;
    arrowOffsetY: number;
  }>({
    left: -9999,
    top: -9999,
    resolvedPlacement: placement,
    arrowOffsetX: 0,
    arrowOffsetY: 0,
  });

  const clearHoverTimer = useCallback(() => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  }, []);

  const hideNow = useCallback(() => {
    clearHoverTimer();
    setVisible(false);
  }, [clearHoverTimer]);

  const scheduleShow = useCallback(() => {
    if (!text) return;
    clearHoverTimer();
    hoverTimerRef.current = window.setTimeout(() => {
      setVisible(true);
    }, ME_CHOREOGRAPHY.tooltipHoverDelayMs);
  }, [clearHoverTimer, text]);

  const computePosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    const tipEl = tipRef.current;
    if (!triggerEl || !tipEl) return;

    const tr = triggerEl.getBoundingClientRect();
    const tipRect = tipEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gap = 10;
    const margin = 8;

    let resolved: MeTooltipPlacement = placement;
    if (placement === 'top' && tr.top - tipRect.height - gap < margin) {
      resolved = 'bottom';
    } else if (placement === 'bottom' && tr.bottom + tipRect.height + gap > vh - margin) {
      resolved = 'top';
    } else if (placement === 'right' && tr.right + tipRect.width + gap > vw - margin) {
      resolved = 'left';
    } else if (placement === 'left' && tr.left - tipRect.width - gap < margin) {
      resolved = 'right';
    }

    let left = 0;
    let top = 0;
    const cx = tr.left + tr.width / 2;
    const cy = tr.top + tr.height / 2;

    if (resolved === 'right') {
      left = tr.right + gap;
      top = cy - tipRect.height / 2;
    } else if (resolved === 'left') {
      left = tr.left - tipRect.width - gap;
      top = cy - tipRect.height / 2;
    } else if (resolved === 'bottom') {
      left = cx - tipRect.width / 2;
      top = tr.bottom + gap;
    } else {
      left = cx - tipRect.width / 2;
      top = tr.top - tipRect.height - gap;
    }

    const clampedLeft = Math.max(margin, Math.min(vw - tipRect.width - margin, left));
    const clampedTop = Math.max(margin, Math.min(vh - tipRect.height - margin, top));

    const arrowOffsetX = Math.max(10, Math.min(tipRect.width - 10, cx - clampedLeft));
    const arrowOffsetY = Math.max(10, Math.min(tipRect.height - 10, cy - clampedTop));

    setCoords({
      left: Math.round(clampedLeft),
      top: Math.round(clampedTop),
      resolvedPlacement: resolved,
      arrowOffsetX: Math.round(arrowOffsetX),
      arrowOffsetY: Math.round(arrowOffsetY),
    });
  }, [placement]);

  useLayoutEffect(() => {
    if (!visible) return;
    computePosition();
  }, [visible, text, computePosition]);

  useEffect(() => {
    if (!visible) return;
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hideNow();
    };
    window.addEventListener('resize', computePosition);
    window.addEventListener('scroll', computePosition, true);
    window.addEventListener('keydown', onEscape);
    return () => {
      window.removeEventListener('resize', computePosition);
      window.removeEventListener('scroll', computePosition, true);
      window.removeEventListener('keydown', onEscape);
    };
  }, [visible, computePosition, hideNow]);

  useEffect(() => {
    if (!text) hideNow();
  }, [text, hideNow]);

  useEffect(() => () => clearHoverTimer(), [clearHoverTimer]);

  const enterOffset =
    coords.resolvedPlacement === 'right'
      ? { x: -5, y: 0 }
      : coords.resolvedPlacement === 'left'
      ? { x: 5, y: 0 }
      : coords.resolvedPlacement === 'bottom'
      ? { x: 0, y: -5 }
      : { x: 0, y: 5 };

  const pointerStyle: React.CSSProperties =
    coords.resolvedPlacement === 'right'
      ? { left: -4, top: coords.arrowOffsetY - 4 }
      : coords.resolvedPlacement === 'left'
      ? { right: -4, top: coords.arrowOffsetY - 4 }
      : coords.resolvedPlacement === 'bottom'
      ? { top: -4, left: coords.arrowOffsetX - 4 }
      : { bottom: -4, left: coords.arrowOffsetX - 4 };

  return (
    <span
      ref={triggerRef}
      style={{ position: 'relative', display: 'inline-flex' }}
      aria-describedby={visible && text ? tooltipId : undefined}
      onMouseEnter={scheduleShow}
      onMouseLeave={hideNow}
      onFocus={(e) => {
        const target = e.target as HTMLElement | null;
        if (text && target?.matches?.(':focus-visible')) {
          clearHoverTimer();
          setVisible(true);
        }
      }}
      onBlur={hideNow}
      onPointerDownCapture={hideNow}
      onClickCapture={hideNow}
    >
      {children}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {visible && text && (
              <m.div
                ref={tipRef}
                id={tooltipId}
                role="tooltip"
                initial={
                  isReduced
                    ? { opacity: 1 }
                    : { opacity: 0, x: enterOffset.x, y: enterOffset.y, scale: 0.96 }
                }
                animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
                exit={
                  isReduced
                    ? { opacity: 0 }
                    : {
                        opacity: 0,
                        x: enterOffset.x * 0.6,
                        y: enterOffset.y * 0.6,
                        scale: 0.97,
                        transition: { duration: 0.13, ease: ME_EASING.exit },
                      }
                }
                transition={
                  isReduced
                    ? { duration: 0.08 }
                    : { duration: 0.18, ease: ME_EASING.editorial }
                }
                className="type-caption"
                style={{
                  position: 'fixed',
                  left: coords.left,
                  top: coords.top,
                  whiteSpace: 'nowrap',
                  padding: '6px 11px',
                  borderRadius: '10px',
                  background: 'var(--tooltip-bg)',
                  color: 'var(--tooltip-ink)',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  letterSpacing: '-0.005em',
                  zIndex: 96,
                  pointerEvents: 'none',
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    width: 8,
                    height: 8,
                    transform: 'rotate(45deg)',
                    borderRadius: '2px',
                    background: 'var(--tooltip-bg)',
                    ...pointerStyle,
                  }}
                />
                <span style={{ position: 'relative', zIndex: 1 }}>{text}</span>
              </m.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </span>
  );
};

export const MeDialog: React.FC<{
  open: boolean;
  title: string;
  onClose: () => void;
  reduced?: boolean;
  children: React.ReactNode;
  footer?: React.ReactNode;
}> = ({ open, title, onClose, reduced, children, footer }) => {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(17, 17, 17, 0.78)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        zIndex: 'var(--z-modal)',
      }}
      onClick={onClose}
    >
      <div onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: 520 }}>
        <DialogMotionSurface open={open} reduced={reduced}>
          <div
            style={{
              background: 'var(--surface-elevated)',
              border: '1px solid var(--border-strong)',
              borderRadius: 'var(--radius-major)',
              padding: '24px',
              display: 'flex',
              flexDirection: 'column',
              gap: '18px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 className="type-section" style={{ margin: 0 }}>
                {title}
              </h2>
              <MeIconButton icon="close" label="Close dialog" onClick={onClose} />
            </div>
            <div style={{ borderTop: '1px solid var(--border-hairline)', paddingTop: '16px' }}>
              {children}
            </div>
            {footer && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', paddingTop: '8px' }}>
                {footer}
              </div>
            )}
          </div>
        </DialogMotionSurface>
      </div>
    </div>
  );
};

export interface ToastMessage {
  id: string;
  title: string;
  tone: 'action' | 'learn' | 'complete' | 'prestige';
  detail?: string;
}

export const MeToastViewport: React.FC<{
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  const toneBar: Record<ToastMessage['tone'], string> = {
    action: 'var(--me-vermilion)',
    learn: 'var(--me-cobalt)',
    complete: 'var(--me-mineral)',
    prestige: 'var(--me-champagne)',
  };

  return (
    <div
      aria-live="polite"
      style={{
        position: 'fixed',
        right: 24,
        bottom: 24,
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        zIndex: 'var(--z-toast)',
        maxWidth: 360,
      }}
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          style={{
            display: 'flex',
            alignItems: 'stretch',
            background: 'var(--me-logo-bg)',
            color: 'var(--me-ivory)',
            border: '1px solid var(--border-strong)',
            borderRadius: 'var(--radius-secondary)',
            overflow: 'hidden',
          }}
        >
          <div style={{ width: 4, background: toneBar[toast.tone] }} />
          <div style={{ padding: '12px 14px', flex: 1 }}>
            <div className="type-caption" style={{ fontWeight: 700, color: 'var(--me-ivory)' }}>
              {toast.title}
            </div>
            {toast.detail && (
              <div className="type-caption" style={{ color: '#B7B3A8', marginTop: 2 }}>
                {toast.detail}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            aria-label="Dismiss notification"
            style={{
              background: 'transparent',
              border: 'none',
              color: '#B7B3A8',
              padding: '0 12px',
              cursor: 'pointer',
            }}
          >
            <MeIcon name="close" size={14} label="Dismiss" />
          </button>
        </div>
      ))}
    </div>
  );
};

export const MeLoadingState: React.FC<{ label?: string }> = ({ label = 'Synchronizing state' }) => (
  <div
    role="status"
    style={{
      padding: '20px',
      border: '1px solid var(--border-hairline)',
      background: 'var(--surface-sunken)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '12px',
    }}
  >
    <span className="type-label" style={{ color: 'var(--ink-secondary)' }}>
      {label}
    </span>
    <span className="type-timer" style={{ fontSize: '0.75rem', color: 'var(--accent-learn)' }}>
      LOADING…
    </span>
  </div>
);

export const MeEmptyState: React.FC<{
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ title, actionLabel, onAction }) => (
  <div
    style={{
      padding: '24px',
      border: '1px dashed var(--border-strong)',
      background: 'var(--surface-elevated)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '16px',
    }}
  >
    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
      <MeIcon name="today" size={18} color="var(--ink-muted)" />
      <span className="type-body" style={{ color: 'var(--ink-secondary)' }}>
        {title}
      </span>
    </div>
    {actionLabel && onAction && (
      <MeButton variant="secondary" size="sm" onClick={onAction}>
        {actionLabel}
      </MeButton>
    )}
  </div>
);

export const MeErrorState: React.FC<{
  title: string;
  detail: string;
  onRetry?: () => void;
}> = ({ title, detail, onRetry }) => (
  <div
    role="alert"
    style={{
      padding: '18px 20px',
      border: '1px solid var(--me-vermilion)',
      background: 'var(--surface-sunken)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '16px',
    }}
  >
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
      <MeIcon name="alert" size={18} color="var(--accent-action)" />
      <div>
        <div className="type-section" style={{ fontSize: '0.9375rem' }}>
          {title}
        </div>
        <div className="type-caption" style={{ color: 'var(--ink-secondary)', marginTop: 2 }}>
          {detail}
        </div>
      </div>
    </div>
    {onRetry && (
      <MeButton variant="primary" size="sm" onClick={onRetry}>
        Retry
      </MeButton>
    )}
  </div>
);
