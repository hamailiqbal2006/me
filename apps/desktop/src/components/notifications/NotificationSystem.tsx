import React, { useEffect } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { MeIcon } from '../../icons/MeIcon';
import { ME_EASING, ME_TRANSITION } from '../../motion/tokens';
import {
  NOTIFICATION_VARIANT_META,
  type MeNotificationItem,
  type MeNotificationVariant,
} from '../../services/mockNotificationService';

export interface ActiveToast {
  id: string;
  dedupeKey: string;
  variant: MeNotificationVariant;
  title: string;
  detail?: string;
  persistent: boolean;
  durationMs: number;
  actionLabel?: string;
  onAction?: () => void;
}

export interface UpperRightToastStackProps {
  toasts: ActiveToast[];
  onDismiss: (id: string) => void;
  reducedMotion?: boolean;
}

/**
 * Upper-right toast stack positioned beneath the custom window controls & header area,
 * keeping the learning player and primary controls unobstructed.
 */
export const UpperRightToastStack: React.FC<UpperRightToastStackProps> = ({
  toasts,
  onDismiss,
  reducedMotion,
}) => {
  return (
    <div
      aria-live="polite"
      aria-label="Notifications"
      style={{
        position: 'fixed',
        top: 116,
        right: 24,
        width: 344,
        maxWidth: 'calc(100vw - 110px)',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        zIndex: 'var(--z-toast)',
        pointerEvents: 'none',
      }}
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const meta = NOTIFICATION_VARIANT_META[toast.variant];
          return (
            <m.div
              key={toast.id}
              role={toast.variant === 'error' ? 'alert' : 'status'}
              layout={!reducedMotion}
              initial={reducedMotion ? { opacity: 1 } : { opacity: 0, x: 18, scale: 0.97 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, x: 18, scale: 0.97 }}
              transition={reducedMotion ? { duration: 0.1 } : ME_TRANSITION.spatial}
              style={{
                position: 'relative',
                pointerEvents: 'auto',
                background: 'var(--surface-elevated)',
                color: 'var(--ink-primary)',
                border: '1px solid var(--border-strong)',
                borderRadius: 'var(--radius-secondary)',
                overflow: 'hidden',
                padding: '11px 12px 13px',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px',
              }}
            >
              <span
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: '9px',
                  background: 'var(--surface-interactive)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  marginTop: 1,
                }}
              >
                <MeIcon name={meta.icon} size={15} color={meta.accent} />
              </span>

              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="type-caption" style={{ fontWeight: 700, color: 'var(--ink-primary)' }}>
                  {toast.title}
                </div>
                {toast.detail && (
                  <div className="type-caption" style={{ color: 'var(--ink-secondary)', marginTop: 2, fontSize: '0.75rem' }}>
                    {toast.detail}
                  </div>
                )}
                {toast.actionLabel && toast.onAction && (
                  <button
                    type="button"
                    onClick={() => {
                      toast.onAction?.();
                      onDismiss(toast.id);
                    }}
                    className="type-caption"
                    style={{
                      marginTop: 7,
                      padding: '4px 10px',
                      borderRadius: '8px',
                      border: 'none',
                      background: meta.accent,
                      color: toast.variant === 'learning_reminder' ? '#FFFFFF' : '#111111',
                      fontWeight: 700,
                      fontSize: '0.72rem',
                      cursor: 'pointer',
                    }}
                  >
                    {toast.actionLabel}
                  </button>
                )}
              </div>

              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => onDismiss(toast.id)}
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: '8px',
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--ink-muted)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <MeIcon name="close" size={13} label="Dismiss notification" />
              </button>

              {/* Animated expiration bar for temporary informational toasts */}
              {!toast.persistent && (
                <m.div
                  aria-hidden="true"
                  initial={{ scaleX: 1 }}
                  animate={{ scaleX: 0 }}
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { duration: toast.durationMs / 1000, ease: 'linear' }
                  }
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    bottom: 0,
                    height: 3,
                    transformOrigin: 'left center',
                    background: meta.accent,
                  }}
                />
              )}
            </m.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};

export interface NotificationCentrePanelProps {
  open: boolean;
  items: MeNotificationItem[];
  onClose: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onDismissItem: (id: string) => void;
  onClearAll: () => void;
  onTriggerDemoError?: () => void;
  reducedMotion?: boolean;
}

export const NotificationCentrePanel: React.FC<NotificationCentrePanelProps> = ({
  open,
  items,
  onClose,
  onMarkRead,
  onMarkAllRead,
  onDismissItem,
  onClearAll,
  reducedMotion,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const unreadCount = items.filter((i) => !i.read).length;

  return (
    <AnimatePresence>
      {open && (
        <m.section
          role="dialog"
          aria-label="Notification centre"
          initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: -8, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
          transition={
            reducedMotion
              ? { duration: 0.08 }
              : { duration: 0.2, ease: ME_EASING.editorial }
          }
          style={{
            position: 'fixed',
            top: 116,
            right: 24,
            width: 368,
            maxWidth: 'calc(100vw - 110px)',
            maxHeight: 'min(480px, calc(100vh - 130px))',
            background: 'var(--surface-elevated)',
            border: '1px solid var(--border-strong)',
            borderRadius: 'var(--radius-major)',
            padding: '18px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            zIndex: 65,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <h2 className="type-section" style={{ margin: 0, fontSize: '1rem' }}>
                Notifications
              </h2>
              {unreadCount > 0 && (
                <span
                  className="type-timer"
                  style={{
                    fontSize: '0.7rem',
                    padding: '2px 7px',
                    borderRadius: 'var(--radius-pill)',
                    background: 'var(--me-vermilion)',
                    color: '#111111',
                  }}
                >
                  {unreadCount}
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="type-caption"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--accent-learn)',
                    fontWeight: 600,
                    fontSize: '0.75rem',
                    cursor: 'pointer',
                    padding: '4px 6px',
                  }}
                >
                  Mark all read
                </button>
              )}
              {items.length > 0 && (
                <button
                  type="button"
                  onClick={onClearAll}
                  className="type-caption"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--ink-muted)',
                    fontSize: '0.75rem',
                    cursor: 'pointer',
                    padding: '4px 6px',
                  }}
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                aria-label="Close notifications"
                onClick={onClose}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: '9px',
                  background: 'var(--surface-interactive)',
                  border: 'none',
                  color: 'var(--ink-secondary)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <MeIcon name="close" size={14} label="Close notifications" />
              </button>
            </div>
          </div>

          <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {items.length === 0 ? (
              <div
                style={{
                  padding: '28px 16px',
                  borderRadius: 'var(--radius-secondary)',
                  background: 'var(--surface-canvas)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '8px',
                  textAlign: 'center',
                }}
              >
                <MeIcon name="notifications" size={22} color="var(--ink-muted)" />
                <span className="type-caption" style={{ color: 'var(--ink-secondary)', fontWeight: 600 }}>
                  All caught up
                </span>
              </div>
            ) : (
              items.map((item) => {
                const meta = NOTIFICATION_VARIANT_META[item.variant];
                return (
                  <div
                    key={item.id}
                    style={{
                      padding: '11px 12px',
                      borderRadius: 'var(--radius-secondary)',
                      background: item.read ? 'var(--surface-canvas)' : 'var(--surface-interactive)',
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '10px',
                    }}
                  >
                    <span
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: '9px',
                        background: 'var(--surface-elevated)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <MeIcon name={meta.icon} size={15} color={meta.accent} />
                    </span>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                        <span className="type-caption" style={{ fontWeight: item.read ? 500 : 700, color: 'var(--ink-primary)' }}>
                          {item.title}
                        </span>
                        <span className="type-timer" style={{ fontSize: '0.6875rem', color: 'var(--ink-muted)', flexShrink: 0 }}>
                          {item.timestampLabel}
                        </span>
                      </div>
                      {item.detail && (
                        <div className="type-caption" style={{ color: 'var(--ink-secondary)', fontSize: '0.75rem', marginTop: 2 }}>
                          {item.detail}
                        </div>
                      )}
                      {!item.read && (
                        <button
                          type="button"
                          onClick={() => onMarkRead(item.id)}
                          className="type-caption"
                          style={{
                            marginTop: 6,
                            padding: 0,
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--accent-complete)',
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          Mark read
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      aria-label="Dismiss notification item"
                      onClick={() => onDismissItem(item.id)}
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: '7px',
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--ink-muted)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                      }}
                    >
                      <MeIcon name="close" size={12} label="Dismiss" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </m.section>
      )}
    </AnimatePresence>
  );
};
