import React, { useEffect, useState } from 'react';
import { MeIcon } from '../../icons/MeIcon';
import { DialogMotionSurface } from '../../motion/MotionPrimitives';
import { MeButton, MeIconButton } from './BrandAndButtons';

export const MeTooltip: React.FC<{
  text: string;
  placement?: 'top' | 'right';
  children: React.ReactNode;
}> = ({ text, placement = 'top', children }) => {
  const [visible, setVisible] = useState(false);
  const posStyle: React.CSSProperties =
    placement === 'right'
      ? {
          left: 'calc(100% + 10px)',
          top: '50%',
          transform: 'translateY(-50%)',
        }
      : {
          bottom: 'calc(100% + 6px)',
          left: '50%',
          transform: 'translateX(-50%)',
        };
  return (
    <span
      style={{ position: 'relative', display: 'inline-flex' }}
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
      onFocus={() => setVisible(true)}
      onBlur={() => setVisible(false)}
    >
      {children}
      {visible && (
        <span
          role="tooltip"
          className="type-caption"
          style={{
            position: 'absolute',
            ...posStyle,
            whiteSpace: 'nowrap',
            padding: '5px 9px',
            background: 'var(--me-logo-bg)',
            color: 'var(--me-ivory)',
            border: '1px solid var(--border-strong)',
            zIndex: 'var(--z-popover)',
            pointerEvents: 'none',
          }}
        >
          {text}
        </span>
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
