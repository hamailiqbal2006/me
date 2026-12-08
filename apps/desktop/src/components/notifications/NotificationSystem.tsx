import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { MeIcon } from '../../icons/MeIcon';
import { ME_EASING, ME_TRANSITION } from '../../motion/tokens';
import {
  NOTIFICATION_VARIANT_META,
  type MeNotificationItem,
} from '../../services/mockNotificationService';
import { MeTooltip } from '../primitives/FeedbackAndOverlays';

import {
  computeSafeToastPlacement,
  type FloatingToastSpec,
  type RectBox,
  type ToastPlacement,
} from './notificationEngine';

export type { FloatingToastSpec as ActiveToast };

export type InboxFilter = 'all' | 'unread';

export interface FloatingNotificationRegionProps {
  activeNotification: FloatingToastSpec | null;
  workspaceRef?: React.RefObject<HTMLElement | null>;
  onDismiss: (id: string) => void;
  onPauseTimer?: () => void;
  onResumeTimer?: () => void;
  reducedMotion?: boolean;
  enhancedAnimations?: boolean;
}

function collectOccupiedUiRects(): RectBox[] {
  const selectors = [
    'iframe',
    'header button',
    '[role="dialog"]',
    '[role="dialog"] button',
    '[data-xp-pill="true"]',
    '[aria-label="Notifications"]',
    '[data-notif-guard="true"]',
  ];
  const out: RectBox[] = [];
  for (const sel of selectors) {
    document.querySelectorAll<HTMLElement>(sel).forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        out.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
      }
    });
  }
  return out;
}

/**
 * Adaptive non-overlapping floating status capsule hosted at App shell level.
 * Always auto-dismisses after finite timeout, pauses countdown on hover,
 * and avoids Chrome strip, Nav rail, XP pill, Inbox bell, Modals, and YouTube iframe.
 */
export const FloatingNotificationRegion: React.FC<FloatingNotificationRegionProps> = ({
  activeNotification,
  workspaceRef,
  onDismiss,
  onPauseTimer,
  onResumeTimer,
  reducedMotion,
  enhancedAnimations = true,
}) => {
  const [placement, setPlacement] = useState<ToastPlacement>(() =>
    computeSafeToastPlacement({
      viewportWidth: typeof window !== 'undefined' ? window.innerWidth : 1280,
      viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 800,
    })
  );

  const recomputeBounds = useCallback(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const wsRect = workspaceRef?.current?.getBoundingClientRect();
    const railRight = wsRect ? Math.max(68, Math.round(wsRect.left)) : vw <= 720 ? 72 : 84;
    const occupied = activeNotification ? collectOccupiedUiRects() : [];
    setPlacement(
      computeSafeToastPlacement({
        viewportWidth: vw,
        viewportHeight: vh,
        railRight,
        chromeBottom: 32,
        occupiedRects: occupied,
      })
    );
  }, [workspaceRef, activeNotification]);

  useLayoutEffect(() => {
    recomputeBounds();
  }, [recomputeBounds, activeNotification]);

  useEffect(() => {
    window.addEventListener('resize', recomputeBounds);
    return () => window.removeEventListener('resize', recomputeBounds);
  }, [recomputeBounds]);

  const announcement = activeNotification
    ? `${activeNotification.title}${activeNotification.detail ? ` ${activeNotification.detail}` : ''}`
    : '';

  return (
    <>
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
        data-floating-region={placement.anchor}
        style={{
          position: 'fixed',
          top: placement.top,
          left: placement.left,
          width: placement.width,
          display: 'flex',
          justifyContent: 'center',
          zIndex: 98,
          pointerEvents: 'none',
        }}
      >
        <AnimatePresence mode="wait" initial={false}>
          {activeNotification && (() => {
            const meta = NOTIFICATION_VARIANT_META[activeNotification.variant];
            return (
              <m.div
                key={activeNotification.id}
                role={activeNotification.variant === 'error' ? 'alert' : 'status'}
                onMouseEnter={() => onPauseTimer?.()}
                onMouseLeave={() => onResumeTimer?.()}
                initial={
                  reducedMotion
                    ? { opacity: 0 }
                    : {
                        opacity: 0,
                        y: placement.anchor.startsWith('bottom') ? 10 : -10,
                        scale: 0.96,
                      }
                }
                animate={
                  reducedMotion
                    ? { opacity: 1 }
                    : {
                        opacity: 1,
                        y: 0,
                        scale: 1,
                      }
                }
                exit={
                  reducedMotion
                    ? { opacity: 0, transition: { duration: 0.1 } }
                    : {
                        opacity: 0,
                        y: placement.anchor.startsWith('bottom') ? 8 : -8,
                        scale: 0.96,
                        transition: { duration: 0.2, ease: ME_EASING.exit },
                      }
                }
                transition={
                  reducedMotion
                    ? { duration: 0.1 }
                    : { duration: 0.28, ease: ME_EASING.editorial }
                }
                style={{
                  position: 'relative',
                  width: '100%',
                  pointerEvents: 'auto',
                  background: meta.surfaceTint,
                  color: 'var(--ink-primary)',
                  border: '1px solid var(--border-hairline)',
                  borderRadius: '18px',
                  overflow: 'hidden',
                  padding: '9px 14px 10px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                }}
              >
                <m.span
                  initial={reducedMotion || !enhancedAnimations ? { scale: 1 } : { scale: 0.76 }}
                  animate={{ scale: 1 }}
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { duration: 0.22, delay: 0.04, ease: ME_EASING.editorial }
                  }
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: '12px',
                    background: meta.badgeBg,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <MeIcon name={meta.icon} size={18} color={meta.badgeInk} />
                </m.span>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontFamily: 'var(--font-display)',
                      fontWeight: 800,
                      fontSize: '0.94rem',
                      letterSpacing: '-0.02em',
                      color: 'var(--ink-primary)',
                      lineHeight: 1.18,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {activeNotification.title}
                  </div>
                  {activeNotification.detail && (
                    <div
                      className="type-caption"
                      style={{
                        color: 'var(--ink-secondary)',
                        fontSize: '0.8rem',
                        marginTop: 2,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {activeNotification.detail}
                    </div>
                  )}
                </div>

                {activeNotification.actionLabel && activeNotification.onAction && (
                  <button
                    type="button"
                    onClick={() => {
                      activeNotification.onAction?.();
                      onDismiss(activeNotification.id);
                    }}
                    className="type-caption"
                    style={{
                      background: 'var(--surface-interactive)',
                      border: 'none',
                      borderRadius: '10px',
                      color: meta.badgeInk,
                      padding: '5px 10px',
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    {activeNotification.actionLabel}
                  </button>
                )}

                <m.button
                  type="button"
                  aria-label="Dismiss notification"
                  whileTap={reducedMotion ? undefined : { scale: 0.9 }}
                  transition={ME_TRANSITION.snap}
                  onClick={() => onDismiss(activeNotification.id)}
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: '9px',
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
                  <MeIcon name="close" size={13} label="Dismiss notification" />
                </m.button>

                <m.div
                  aria-hidden="true"
                  initial={{ scaleX: 1 }}
                  animate={{ scaleX: 0 }}
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { duration: activeNotification.autoDismissMs / 1000, ease: 'linear' }
                  }
                  style={{
                    position: 'absolute',
                    left: 16,
                    right: 16,
                    bottom: 0,
                    height: 2.5,
                    borderRadius: '9999px',
                    transformOrigin: 'left center',
                    background: meta.accent,
                    opacity: 0.9,
                  }}
                />
              </m.div>
            );
          })()}
        </AnimatePresence>
      </div>
    </>
  );
};

export interface InboxDrawerProps {
  open: boolean;
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  items: MeNotificationItem[];
  filter: InboxFilter;
  theme: 'carbon' | 'ivory';
  onChangeFilter: (next: InboxFilter) => void;
  onClose: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onDismissItem: (id: string) => void;
  onClearRead: () => void;
  reducedMotion?: boolean;
  enhancedAnimations?: boolean;
}

/**
 * Full right-side ME INBOX. drawer with typographic hierarchy, All/Unread filter pill,
 * Today./Earlier. chronological groups, theme-tuned Carbon & Warm Ivory palettes, and keyboard focus management.
 */
export const NotificationCentrePanel: React.FC<InboxDrawerProps> = ({
  open,
  anchorRef,
  items,
  filter,
  theme,
  onChangeFilter,
  onClose,
  onMarkRead,
  onMarkAllRead,
  onClearRead,
  reducedMotion,
  enhancedAnimations = true,
}) => {
  const drawerRef = useRef<HTMLElement | null>(null);
  const closeReturnKeyboardRef = useRef(false);

  const requestClose = useCallback(
    (restoreFocus: boolean) => {
      closeReturnKeyboardRef.current = restoreFocus;
      onClose();
      if (restoreFocus) {
        requestAnimationFrame(() => {
          anchorRef.current?.focus({ preventScroll: true });
        });
      }
    },
    [anchorRef, onClose]
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        requestClose(true);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, requestClose]);

  useEffect(() => {
    if (open && drawerRef.current) {
      drawerRef.current.focus({ preventScroll: true });
    }
  }, [open]);

  const unreadCount = useMemo(() => items.filter((i) => !i.read).length, [items]);
  const clearableReadCount = useMemo(
    () => items.filter((i) => i.read && !i.persistent).length,
    [items]
  );

  const filteredItems = useMemo(
    () => (filter === 'unread' ? items.filter((i) => !i.read) : items),
    [items, filter]
  );

  const todayItems = useMemo(
    () => filteredItems.filter((i) => (i.group ?? 'today') === 'today'),
    [filteredItems]
  );
  const earlierItems = useMemo(
    () => filteredItems.filter((i) => i.group === 'earlier'),
    [filteredItems]
  );

  const activePillBg = theme === 'ivory' ? 'var(--ink-primary)' : 'var(--me-vermilion)';
  const activePillInk = theme === 'ivory' ? 'var(--ink-inverse)' : '#111111';

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Restrained workspace dimmer without heavy blur */}
          <m.div
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: reducedMotion ? 0.08 : 0.2 } }}
            transition={{ duration: reducedMotion ? 0.08 : 0.24, ease: ME_EASING.editorial }}
            onClick={() => requestClose(false)}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'var(--drawer-scrim)',
              zIndex: 82,
            }}
          />

          {/* Right-side floating INBOX. Drawer */}
          <m.section
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="INBOX."
            tabIndex={-1}
            initial={
              reducedMotion
                ? { opacity: 0 }
                : { opacity: 0, x: 40 }
            }
            animate={{ opacity: 1, x: 0 }}
            exit={
              reducedMotion
                ? { opacity: 0, transition: { duration: 0.08 } }
                : {
                    opacity: 0,
                    x: 36,
                    transition: { duration: 0.21, ease: ME_EASING.exit },
                  }
            }
            transition={
              reducedMotion
                ? { duration: 0.08 }
                : { duration: 0.34, ease: ME_EASING.editorial }
            }
            style={{
              position: 'fixed',
              top: 48,
              right: 12,
              bottom: 12,
              width: 'min(404px, calc(100vw - 84px))',
              background: 'var(--surface-drawer)',
              border: '1px solid var(--border-hairline)',
              borderRadius: '22px',
              padding: '24px 22px 18px',
              display: 'flex',
              flexDirection: 'column',
              gap: '18px',
              zIndex: 86,
              outline: 'none',
            }}
          >
            {/* Typography-Led Header: INBOX. + compact unread pill + glyph actions */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', flexShrink: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', overflow: 'hidden' }}>
                  <div style={{ overflow: 'hidden' }}>
                    <m.h2
                      initial={reducedMotion || !enhancedAnimations ? { y: '0%' } : { y: '100%' }}
                      animate={{ y: '0%' }}
                      transition={
                        reducedMotion || !enhancedAnimations
                          ? { duration: 0 }
                          : { duration: 0.28, delay: 0.05, ease: ME_EASING.editorial }
                      }
                      style={{
                        margin: 0,
                        fontFamily: 'var(--font-display)',
                        fontWeight: 900,
                        fontSize: '1.9rem',
                        letterSpacing: '-0.045em',
                        lineHeight: 0.94,
                        color: 'var(--ink-primary)',
                      }}
                    >
                      INBOX.
                    </m.h2>
                  </div>
                  {unreadCount > 0 && (
                    <span
                      aria-label={`${unreadCount} unread`}
                      className="type-timer"
                      style={{
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        padding: '3px 8px',
                        borderRadius: 'var(--radius-pill)',
                        background: activePillBg,
                        color: activePillInk,
                      }}
                    >
                      {unreadCount}
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <MeTooltip text="Mark all as read" placement="bottom" reducedMotion={reducedMotion}>
                    <m.button
                      type="button"
                      aria-label="Mark all as read"
                      disabled={unreadCount === 0}
                      whileTap={reducedMotion || unreadCount === 0 ? undefined : { scale: 0.92 }}
                      transition={ME_TRANSITION.snap}
                      onClick={onMarkAllRead}
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: '11px',
                        background: 'var(--surface-interactive)',
                        border: 'none',
                        color: unreadCount > 0 ? 'var(--accent-complete)' : 'var(--ink-muted)',
                        opacity: unreadCount > 0 ? 1 : 0.48,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: unreadCount > 0 ? 'pointer' : 'default',
                      }}
                    >
                      <MeIcon name="complete" size={16} label="Mark all as read" />
                    </m.button>
                  </MeTooltip>

                  <MeTooltip text="Close (Esc)" placement="bottom" reducedMotion={reducedMotion}>
                    <m.button
                      type="button"
                      aria-label="Close Inbox"
                      whileTap={reducedMotion ? undefined : { scale: 0.92 }}
                      transition={ME_TRANSITION.snap}
                      onClick={(e) => requestClose(e.detail === 0)}
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: '11px',
                        background: 'var(--surface-interactive)',
                        border: 'none',
                        color: 'var(--ink-secondary)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                      }}
                    >
                      <MeIcon name="close" size={15} label="Close Inbox" />
                    </m.button>
                  </MeTooltip>
                </div>
              </div>

              {/* All & Unread Filter Segmented Control */}
              <m.div
                role="tablist"
                aria-label="Inbox filter"
                initial={reducedMotion || !enhancedAnimations ? { opacity: 1 } : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={
                  reducedMotion || !enhancedAnimations
                    ? { duration: 0 }
                    : { duration: 0.22, delay: 0.08, ease: ME_EASING.editorial }
                }
                style={{
                  display: 'inline-flex',
                  alignSelf: 'flex-start',
                  background: 'var(--surface-sunken)',
                  borderRadius: '13px',
                  padding: '4px',
                  gap: '4px',
                }}
              >
                {(
                  [
                    { id: 'all', label: `All · ${items.length}` },
                    { id: 'unread', label: `Unread · ${unreadCount}` },
                  ] as const
                ).map((tab) => {
                  const active = filter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => onChangeFilter(tab.id)}
                      style={{
                        position: 'relative',
                        padding: '7px 14px',
                        borderRadius: '9px',
                        border: 'none',
                        background: 'transparent',
                        color: active ? activePillInk : 'var(--ink-secondary)',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        transition: reducedMotion ? 'none' : 'color 160ms ease',
                      }}
                    >
                      {active && (
                        <m.span
                          layoutId="me-inbox-filter-pill"
                          transition={reducedMotion ? { duration: 0 } : ME_TRANSITION.snap}
                          aria-hidden="true"
                          style={{
                            position: 'absolute',
                            inset: 0,
                            borderRadius: '9px',
                            background: activePillBg,
                            zIndex: 0,
                          }}
                        />
                      )}
                      <span style={{ position: 'relative', zIndex: 1 }}>{tab.label}</span>
                    </button>
                  );
                })}
              </m.div>
            </div>

            {/* Unified Chronological Notification List */}
            <div
              style={{
                flex: 1,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '16px',
                paddingRight: 4,
              }}
            >
              {filteredItems.length === 0 ? (
                <m.div
                  initial={reducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={ME_TRANSITION.spatial}
                  style={{
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '12px',
                    padding: '32px 16px',
                    textAlign: 'center',
                  }}
                >
                  <span
                    style={{
                      width: 52,
                      height: 52,
                      borderRadius: '18px',
                      background: 'rgba(111, 157, 131, 0.18)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <MeIcon name="complete" size={24} color="var(--accent-complete)" label="All caught up." />
                  </span>
                  <div
                    style={{
                      fontFamily: 'var(--font-display)',
                      fontWeight: 800,
                      fontSize: '1.05rem',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    All caught up.
                  </div>
                </m.div>
              ) : (
                <>
                  {todayItems.length > 0 && (
                    <InboxChronologySection
                      title="Today."
                      items={todayItems}
                      startIndex={0}
                      onMarkRead={onMarkRead}
                      reducedMotion={reducedMotion}
                      enhancedAnimations={enhancedAnimations}
                    />
                  )}
                  {earlierItems.length > 0 && (
                    <InboxChronologySection
                      title="Earlier."
                      items={earlierItems}
                      startIndex={todayItems.length}
                      onMarkRead={onMarkRead}
                      reducedMotion={reducedMotion}
                      enhancedAnimations={enhancedAnimations}
                    />
                  )}
                </>
              )}
            </div>

            {/* Discreet Footer */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                paddingTop: '12px',
                borderTop: '1px solid var(--border-hairline)',
                flexShrink: 0,
              }}
            >
              <span className="type-caption" style={{ fontSize: '0.73rem', color: 'var(--ink-muted)' }}>
                Sample notifications
              </span>

              <button
                type="button"
                disabled={clearableReadCount === 0}
                onClick={onClearRead}
                className="type-caption"
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: clearableReadCount > 0 ? 'var(--ink-secondary)' : 'var(--ink-muted)',
                  opacity: clearableReadCount > 0 ? 1 : 0.45,
                  fontSize: '0.76rem',
                  fontWeight: 600,
                  cursor: clearableReadCount > 0 ? 'pointer' : 'default',
                  padding: '4px 6px',
                  borderRadius: '8px',
                }}
              >
                Clear read notifications
              </button>
            </div>
          </m.section>
        </>
      )}
    </AnimatePresence>
  );
};

const InboxChronologySection: React.FC<{
  title: string;
  items: MeNotificationItem[];
  startIndex: number;
  onMarkRead: (id: string) => void;
  reducedMotion?: boolean;
  enhancedAnimations?: boolean;
}> = ({ title, items, startIndex, onMarkRead, reducedMotion, enhancedAnimations }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
    <div
      className="type-label"
      style={{
        color: 'var(--ink-muted)',
        fontSize: '0.72rem',
        padding: '0 8px 4px',
        letterSpacing: '0.06em',
      }}
    >
      {title}
    </div>
    {items.map((item, idx) => {
      const meta = NOTIFICATION_VARIANT_META[item.variant];
      const delay = Math.min(startIndex + idx, 7) * 0.028;
      return (
        <m.button
          key={item.id}
          type="button"
          onClick={() => onMarkRead(item.id)}
          initial={
            reducedMotion || !enhancedAnimations ? { opacity: 1 } : { opacity: 0, x: 10 }
          }
          animate={{ opacity: 1, x: 0 }}
          transition={
            reducedMotion || !enhancedAnimations
              ? { duration: 0 }
              : { duration: 0.22, delay, ease: ME_EASING.editorial }
          }
          style={{
            width: '100%',
            padding: '11px 10px',
            borderRadius: '14px',
            background: 'transparent',
            border: 'none',
            textAlign: 'left',
            display: 'flex',
            alignItems: 'center',
            gap: '13px',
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
              width: 42,
              height: 42,
              borderRadius: '13px',
              background: meta.badgeBg,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <MeIcon name={meta.icon} size={19} color={meta.badgeInk} />
          </span>

          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <span
                style={{
                  fontFamily: 'var(--font-display)',
                  fontWeight: item.read ? 700 : 800,
                  fontSize: '0.92rem',
                  letterSpacing: '-0.015em',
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
                  fontSize: '0.72rem',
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
                  fontSize: '0.8rem',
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
            aria-label={item.read ? 'Read' : 'Unread'}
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
    })}
  </div>
);
