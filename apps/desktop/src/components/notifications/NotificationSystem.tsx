import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { MeIcon } from '../../icons/MeIcon';
import { ME_CHOREOGRAPHY, ME_EASING, ME_TRANSITION } from '../../motion/tokens';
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
  enhancedAnimations?: boolean;
}

/**
 * Refined native-style floating status messages anchored beneath top controls
 * and clear of Inbox panel when open.
 */
export const UpperRightToastStack: React.FC<UpperRightToastStackProps> = ({
  toasts,
  onDismiss,
  reducedMotion,
  enhancedAnimations = true,
}) => {
  const latest = toasts[0];
  const announcement = latest ? `${latest.title}${latest.detail ? ` ${latest.detail}` : ''}` : '';

  return (
    <>
      {/* Single controlled polite live-region so updates announce once without repetition */}
      <div
        aria-live="polite"
        aria-atomic="true"
        style={{
          position: 'absolute',
          width: 1,
          height: 1,
          overflow: 'hidden',
          clip: 'rect(0 0 0 0)',
          whiteSpace: 'nowrap',
        }}
      >
        {announcement}
      </div>

      <div
        aria-label="Floating notifications"
        style={{
          position: 'fixed',
          top: 108,
          right: 20,
          width: 316,
          maxWidth: 'calc(100vw - 96px)',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          zIndex: 'var(--z-toast)',
          pointerEvents: 'none',
        }}
      >
        <AnimatePresence initial={false} mode="popLayout">
          {toasts.map((toast) => {
            const meta = NOTIFICATION_VARIANT_META[toast.variant];
            return (
              <m.div
                key={toast.id}
                role={toast.variant === 'error' ? 'alert' : 'status'}
                layout={!reducedMotion && enhancedAnimations}
                initial={
                  reducedMotion
                    ? { opacity: 0 }
                    : {
                        opacity: 0,
                        y: -10,
                        scale: 0.97,
                        clipPath: 'inset(0 0 100% 0 round 16px)',
                      }
                }
                animate={
                  reducedMotion
                    ? { opacity: 1 }
                    : {
                        opacity: 1,
                        y: 0,
                        scale: 1,
                        clipPath: 'inset(0 0 0% 0 round 16px)',
                      }
                }
                exit={
                  reducedMotion
                    ? { opacity: 0, transition: { duration: 0.1 } }
                    : {
                        opacity: 0,
                        y: -8,
                        x: 10,
                        scale: 0.97,
                        transition: { duration: 0.17, ease: ME_EASING.exit },
                      }
                }
                transition={
                  reducedMotion
                    ? { duration: 0.1 }
                    : { duration: 0.22, ease: ME_EASING.editorial }
                }
                style={{
                  position: 'relative',
                  pointerEvents: 'auto',
                  background: 'var(--surface-toast)',
                  color: 'var(--ink-primary)',
                  border: '1px solid var(--border-hairline)',
                  borderRadius: '16px',
                  overflow: 'hidden',
                  padding: '10px 12px 11px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <m.span
                  initial={reducedMotion || !enhancedAnimations ? { scale: 1 } : { scale: 0.72 }}
                  animate={{ scale: 1 }}
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { duration: 0.2, delay: 0.04, ease: ME_EASING.editorial }
                  }
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: '10px',
                    background: meta.badgeBg,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <MeIcon name={meta.icon} size={15} color={meta.badgeInk} />
                </m.span>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    className="type-caption"
                    style={{
                      fontWeight: 700,
                      color: 'var(--ink-primary)',
                      lineHeight: 1.2,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {toast.title}
                  </div>
                  {toast.detail && (
                    <div
                      className="type-caption"
                      style={{
                        color: 'var(--ink-secondary)',
                        fontSize: '0.76rem',
                        marginTop: 2,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {toast.detail}
                    </div>
                  )}
                </div>

                {toast.actionLabel && toast.onAction && (
                  <button
                    type="button"
                    onClick={() => {
                      toast.onAction?.();
                      onDismiss(toast.id);
                    }}
                    className="type-caption"
                    style={{
                      background: 'var(--surface-interactive)',
                      border: 'none',
                      borderRadius: '8px',
                      color: meta.badgeInk,
                      padding: '4px 8px',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    {toast.actionLabel}
                  </button>
                )}

                <button
                  type="button"
                  aria-label="Dismiss notification"
                  onClick={() => onDismiss(toast.id)}
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: '8px',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--ink-muted)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  <MeIcon name="close" size={12} label="Dismiss" />
                </button>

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
                      left: 12,
                      right: 12,
                      bottom: 0,
                      height: 2,
                      borderRadius: '9999px',
                      transformOrigin: 'left center',
                      background: meta.accent,
                      opacity: 0.85,
                    }}
                  />
                )}
              </m.div>
            );
          })}
        </AnimatePresence>
      </div>
    </>
  );
};

export interface NotificationCentrePanelProps {
  open: boolean;
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  items: MeNotificationItem[];
  onClose: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onDismissItem: (id: string) => void;
  onClearRead: () => void;
  reducedMotion?: boolean;
  enhancedAnimations?: boolean;
}

/**
 * Redesigned ME Inbox — unified rounded surface anchored directly to the Notification Bell.
 */
export const NotificationCentrePanel: React.FC<NotificationCentrePanelProps> = ({
  open,
  anchorRef,
  items,
  onClose,
  onMarkRead,
  onMarkAllRead,
  onClearRead,
  reducedMotion,
  enhancedAnimations = true,
}) => {
  const panelRef = useRef<HTMLElement | null>(null);
  const [panelPos, setPanelPos] = useState<{ top: number; left: number; width: number }>({
    top: 108,
    left: 0,
    width: 372,
  });

  const updateAnchorPosition = useCallback(() => {
    const anchor = anchorRef.current;
    const vw = window.innerWidth;
    const width = Math.min(376, Math.max(268, vw - 96));
    const margin = 12;

    if (!anchor) {
      setPanelPos({
        top: 108,
        left: Math.max(margin, vw - width - margin),
        width,
      });
      return;
    }

    const r = anchor.getBoundingClientRect();
    const top = Math.max(50, Math.round(r.bottom + 10));
    const rawLeft = r.right - width;
    const left = Math.max(margin, Math.min(vw - width - margin, Math.round(rawLeft)));

    setPanelPos({ top, left, width });
  }, [anchorRef]);

  useLayoutEffect(() => {
    if (!open) return;
    updateAnchorPosition();
  }, [open, updateAnchorPosition]);

  useEffect(() => {
    if (!open) return;
    const onResize = () => updateAnchorPosition();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        anchorRef.current?.focus();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target) || anchorRef.current?.contains(target)) {
        return;
      }
      onClose();
    };

    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open, onClose, anchorRef, updateAnchorPosition]);

  useEffect(() => {
    if (open && panelRef.current) {
      panelRef.current.focus({ preventScroll: true });
    }
  }, [open]);

  const unreadCount = items.filter((i) => !i.read).length;
  const hasReadItems = items.some((i) => i.read);

  return (
    <AnimatePresence>
      {open && (
        <m.section
          ref={panelRef}
          role="dialog"
          tabIndex={-1}
          aria-label="Inbox"
          initial={
            reducedMotion
              ? { opacity: 0 }
              : { opacity: 0, scale: 0.94, y: -8 }
          }
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={
            reducedMotion
              ? { opacity: 0, transition: { duration: 0.08 } }
              : {
                  opacity: 0,
                  scale: 0.95,
                  y: -6,
                  transition: { duration: 0.18, ease: ME_EASING.exit },
                }
          }
          transition={
            reducedMotion
              ? { duration: 0.08 }
              : { duration: 0.26, ease: ME_EASING.editorial }
          }
          style={{
            position: 'fixed',
            top: panelPos.top,
            left: panelPos.left,
            width: panelPos.width,
            maxHeight: `min(460px, calc(100vh - ${panelPos.top + 16}px))`,
            transformOrigin: 'top right',
            background: 'var(--surface-elevated)',
            border: '1px solid var(--border-hairline)',
            borderRadius: 'var(--radius-major)',
            padding: '18px 18px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
            zIndex: 85,
            outline: 'none',
          }}
        >
          {/* Header Row */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <h2
                className="type-section"
                style={{
                  margin: 0,
                  fontFamily: 'var(--font-display)',
                  fontWeight: 900,
                  fontSize: '1.18rem',
                  letterSpacing: '-0.025em',
                }}
              >
                Inbox
              </h2>
              {unreadCount > 0 && (
                <span
                  aria-label={`${unreadCount} unread`}
                  className="type-timer"
                  style={{
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: 'var(--radius-pill)',
                    background: 'var(--me-vermilion)',
                    color: '#111111',
                  }}
                >
                  {unreadCount}
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="type-caption"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--accent-complete)',
                    fontWeight: 600,
                    fontSize: '0.76rem',
                    cursor: 'pointer',
                    padding: '4px 6px',
                    borderRadius: '8px',
                  }}
                >
                  Mark all as read
                </button>
              )}

              <m.button
                type="button"
                aria-label="Close Inbox"
                whileTap={reducedMotion ? undefined : { scale: 0.92 }}
                transition={ME_TRANSITION.snap}
                onClick={(e) => {
                  onClose();
                  if (e.detail === 0) {
                    anchorRef.current?.focus();
                  }
                }}
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: '10px',
                  background: 'var(--surface-interactive)',
                  border: 'none',
                  color: 'var(--ink-secondary)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <MeIcon name="close" size={14} label="Close Inbox" />
              </m.button>
            </div>
          </div>

          {/* Unified Chronological Notification Rows */}
          <div
            style={{
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
              paddingRight: 2,
            }}
          >
            {items.length === 0 ? (
              <div
                style={{
                  padding: '28px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '8px',
                  textAlign: 'center',
                }}
              >
                <MeIcon name="notifications" size={22} color="var(--ink-muted)" />
                <span className="type-caption" style={{ color: 'var(--ink-secondary)', fontWeight: 600 }}>
                  All caught up.
                </span>
              </div>
            ) : (
              items.map((item, idx) => {
                const meta = NOTIFICATION_VARIANT_META[item.variant];
                return (
                  <m.button
                    key={item.id}
                    type="button"
                    onClick={() => onMarkRead(item.id)}
                    initial={
                      reducedMotion || !enhancedAnimations
                        ? { opacity: 1 }
                        : { opacity: 0, y: 6 }
                    }
                    animate={{ opacity: 1, y: 0 }}
                    transition={
                      reducedMotion || !enhancedAnimations
                        ? { duration: 0 }
                        : {
                            duration: 0.2,
                            delay: Math.min(idx, 6) * ME_CHOREOGRAPHY.inboxStaggerSec,
                            ease: ME_EASING.editorial,
                          }
                    }
                    style={{
                      width: '100%',
                      padding: '10px 8px',
                      borderRadius: '14px',
                      background: 'transparent',
                      border: 'none',
                      textAlign: 'left',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '12px',
                      cursor: 'pointer',
                      transition: reducedMotion ? 'none' : 'background-color 140ms ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = 'var(--surface-interactive)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'transparent';
                    }}
                  >
                    <span
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: '12px',
                        background: meta.badgeBg,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <MeIcon name={meta.icon} size={16} color={meta.badgeInk} />
                    </span>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                        }}
                      >
                        <span
                          className="type-caption"
                          style={{
                            fontWeight: item.read ? 600 : 700,
                            color: item.read ? 'var(--ink-secondary)' : 'var(--ink-primary)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {item.title}
                        </span>
                        <span
                          className="type-timer"
                          style={{
                            fontSize: '0.7rem',
                            color: 'var(--ink-muted)',
                            flexShrink: 0,
                          }}
                        >
                          {item.timestampLabel}
                        </span>
                      </div>

                      {item.detail && (
                        <div
                          className="type-caption"
                          style={{
                            color: 'var(--ink-secondary)',
                            fontSize: '0.77rem',
                            marginTop: 2,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {item.detail}
                        </div>
                      )}
                    </div>

                    <span
                      aria-hidden="true"
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: 'var(--radius-pill)',
                        background: item.read ? 'transparent' : meta.accent,
                        flexShrink: 0,
                      }}
                    />
                  </m.button>
                );
              })
            )}
          </div>

          {/* Unobtrusive Sample Feed Footer + Clear Read Action */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingTop: '10px',
              borderTop: '1px solid var(--border-hairline)',
            }}
          >
            <span className="type-caption" style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
              Sample feed
            </span>

            {hasReadItems && (
              <button
                type="button"
                onClick={onClearRead}
                className="type-caption"
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--ink-secondary)',
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  padding: '3px 6px',
                  borderRadius: '8px',
                }}
              >
                Clear read
              </button>
            )}
          </div>
        </m.section>
      )}
    </AnimatePresence>
  );
};
