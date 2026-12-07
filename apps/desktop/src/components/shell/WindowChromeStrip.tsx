import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  PhysicalPosition,
  PhysicalSize,
  currentMonitor,
  getCurrentWindow,
} from '@tauri-apps/api/window';
import { AnimatePresence, m } from 'motion/react';
import { MeIcon } from '../../icons/MeIcon';
import { ME_EASING, ME_TRANSITION } from '../../motion/tokens';
import { MeTooltip } from '../primitives/FeedbackAndOverlays';

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export interface WindowChromeStripProps {
  reducedMotion?: boolean;
}

interface SavedBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Frameless native window drag surface + upper-right Minimize, Maximize/Restore & Close controls.
 * Syncs Maximize/Restore glyph with actual OS window state (including Win+Left/Right/Up/Down snaps)
 * and provides an accessible Snap Layout menu for half-screen snapping where DWM flyout is unavailable.
 */
export const WindowChromeStrip: React.FC<WindowChromeStripProps> = ({ reducedMotion }) => {
  const [hoverBtn, setHoverBtn] = useState<'min' | 'max' | 'close' | null>(null);
  const [maximized, setMaximized] = useState(false);
  const [customSnapped, setCustomSnapped] = useState<'none' | 'left' | 'right'>('none');
  const [snapMenuOpen, setSnapMenuOpen] = useState(false);

  const savedBoundsRef = useRef<SavedBounds | null>(null);
  const snapDwellTimerRef = useRef<number | null>(null);
  const snapMenuRef = useRef<HTMLDivElement | null>(null);
  const maxBtnRef = useRef<HTMLButtonElement | null>(null);

  const syncMaximizedState = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const isMax = await getCurrentWindow().isMaximized();
      setMaximized(isMax);
    } catch {
      // Ignore outside Tauri runtime
    }
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;

    void syncMaximizedState();
    void getCurrentWindow()
      .onResized(() => {
        void syncMaximizedState();
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});

    return () => {
      unlisten?.();
    };
  }, [syncMaximizedState]);

  const clearSnapDwell = useCallback(() => {
    if (snapDwellTimerRef.current !== null) {
      window.clearTimeout(snapDwellTimerRef.current);
      snapDwellTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearSnapDwell(), [clearSnapDwell]);

  // Dismiss snap menu on outside click or Escape
  useEffect(() => {
    if (!snapMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (snapMenuRef.current?.contains(target) || maxBtnRef.current?.contains(target)) {
        return;
      }
      setSnapMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSnapMenuOpen(false);
        maxBtnRef.current?.focus();
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [snapMenuOpen]);

  const handleDragMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.detail > 1) return;
    const target = e.target as HTMLElement;
    if (target.closest('button, input, a, [role="button"], [role="menu"]')) return;
    if (isTauriRuntime()) {
      setSnapMenuOpen(false);
      void getCurrentWindow().startDragging().catch(() => {});
    }
  };

  const handleDoubleClick = async (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('button, input, a, [role="button"], [role="menu"]')) return;
    if (isTauriRuntime()) {
      await getCurrentWindow().toggleMaximize().catch(() => {});
      setCustomSnapped('none');
      await syncMaximizedState();
    }
  };

  const handleMinimize = () => {
    setSnapMenuOpen(false);
    if (isTauriRuntime()) {
      void getCurrentWindow().minimize().catch(() => {});
    }
  };

  const handleToggleMaximize = async () => {
    clearSnapDwell();
    setSnapMenuOpen(false);
    if (!isTauriRuntime()) return;

    const win = getCurrentWindow();
    try {
      const isMax = await win.isMaximized();
      if (isMax) {
        await win.unmaximize();
        setMaximized(false);
        setCustomSnapped('none');
      } else if (customSnapped !== 'none' && savedBoundsRef.current) {
        const b = savedBoundsRef.current;
        await win.setSize(new PhysicalSize(b.width, b.height));
        await win.setPosition(new PhysicalPosition(b.x, b.y));
        setCustomSnapped('none');
      } else {
        await win.toggleMaximize();
        const nextMax = await win.isMaximized();
        setMaximized(nextMax);
      }
    } catch {
      // Fallback
    }
  };

  const handleSnapHalf = async (side: 'left' | 'right') => {
    setSnapMenuOpen(false);
    if (!isTauriRuntime()) return;
    const win = getCurrentWindow();
    try {
      if (await win.isMaximized()) {
        await win.unmaximize();
      }
      if (customSnapped === 'none') {
        const [pos, size] = await Promise.all([win.outerPosition(), win.innerSize()]);
        savedBoundsRef.current = { x: pos.x, y: pos.y, width: size.width, height: size.height };
      }
      const monitor = await currentMonitor();
      if (!monitor) return;
      const area = monitor.workArea;
      const halfWidth = Math.floor(area.size.width / 2);
      const targetX = side === 'left' ? area.position.x : area.position.x + halfWidth;

      await win.setSize(new PhysicalSize(halfWidth, area.size.height));
      await win.setPosition(new PhysicalPosition(targetX, area.position.y));
      setCustomSnapped(side);
      setMaximized(false);
    } catch {
      // Ignore outside Tauri runtime
    }
  };

  const handleRestorePrevious = async () => {
    setSnapMenuOpen(false);
    if (!isTauriRuntime()) return;
    const win = getCurrentWindow();
    try {
      if (await win.isMaximized()) {
        await win.unmaximize();
      }
      if (savedBoundsRef.current) {
        const b = savedBoundsRef.current;
        await win.setSize(new PhysicalSize(b.width, b.height));
        await win.setPosition(new PhysicalPosition(b.x, b.y));
      }
      setCustomSnapped('none');
      setMaximized(false);
    } catch {
      // Ignore
    }
  };

  const handleClose = () => {
    setSnapMenuOpen(false);
    if (isTauriRuntime()) {
      void getCurrentWindow().close().catch(() => {});
    }
  };

  const showRestoreGlyph = maximized || customSnapped !== 'none';

  return (
    <div
      data-tauri-drag-region
      onMouseDown={handleDragMouseDown}
      onDoubleClick={handleDoubleClick}
      style={{
        position: 'fixed',
        top: 0,
        left: 92,
        right: 0,
        height: 42,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'flex-end',
        padding: '6px 14px 0',
        zIndex: 70,
        userSelect: 'none',
      }}
    >
      <div
        role="group"
        aria-label="Window controls"
        style={{
          position: 'relative',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
        }}
      >
        <MeTooltip text="Minimize" placement="bottom" reducedMotion={reducedMotion}>
          <m.button
            type="button"
            aria-label="Minimize window"
            onClick={handleMinimize}
            onMouseEnter={() => setHoverBtn('min')}
            onMouseLeave={() => setHoverBtn((b) => (b === 'min' ? null : b))}
            whileHover={reducedMotion ? undefined : { scale: 1.04 }}
            whileTap={reducedMotion ? undefined : { scale: 0.92 }}
            transition={ME_TRANSITION.snap}
            style={{
              width: 36,
              height: 30,
              borderRadius: '10px',
              border: 'none',
              background: hoverBtn === 'min' ? 'var(--surface-interactive)' : 'transparent',
              color: hoverBtn === 'min' ? 'var(--ink-primary)' : 'var(--ink-secondary)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              transition: reducedMotion ? 'none' : 'background-color 140ms ease, color 140ms ease',
            }}
          >
            <MeIcon name="minimize" size={14} label="Minimize window" />
          </m.button>
        </MeTooltip>

        <MeTooltip
          text={snapMenuOpen ? undefined : showRestoreGlyph ? 'Restore (right-click for snap)' : 'Maximize (right-click for snap)'}
          placement="bottom"
          reducedMotion={reducedMotion}
        >
          <m.button
            ref={maxBtnRef}
            type="button"
            aria-label={showRestoreGlyph ? 'Restore window' : 'Maximize window'}
            aria-haspopup="menu"
            aria-expanded={snapMenuOpen}
            onClick={() => void handleToggleMaximize()}
            onContextMenu={(e) => {
              e.preventDefault();
              clearSnapDwell();
              setSnapMenuOpen((o) => !o);
            }}
            onKeyDown={(e) => {
              if ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu') {
                e.preventDefault();
                setSnapMenuOpen((o) => !o);
              }
            }}
            onMouseEnter={() => {
              setHoverBtn('max');
              clearSnapDwell();
              snapDwellTimerRef.current = window.setTimeout(() => {
                setSnapMenuOpen(true);
              }, 520);
            }}
            onMouseLeave={() => {
              setHoverBtn((b) => (b === 'max' ? null : b));
              clearSnapDwell();
            }}
            whileHover={reducedMotion ? undefined : { scale: 1.04 }}
            whileTap={reducedMotion ? undefined : { scale: 0.92 }}
            transition={ME_TRANSITION.snap}
            style={{
              width: 36,
              height: 30,
              borderRadius: '10px',
              border: 'none',
              background:
                hoverBtn === 'max' || snapMenuOpen ? 'var(--surface-interactive)' : 'transparent',
              color:
                hoverBtn === 'max' || snapMenuOpen ? 'var(--ink-primary)' : 'var(--ink-secondary)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              transition: reducedMotion ? 'none' : 'background-color 140ms ease, color 140ms ease',
            }}
          >
            <MeIcon
              name={showRestoreGlyph ? 'restore' : 'maximize'}
              size={14}
              label={showRestoreGlyph ? 'Restore window' : 'Maximize window'}
            />
          </m.button>
        </MeTooltip>

        <MeTooltip text="Close" placement="bottom" reducedMotion={reducedMotion}>
          <m.button
            type="button"
            aria-label="Close window"
            onClick={handleClose}
            onMouseEnter={() => setHoverBtn('close')}
            onMouseLeave={() => setHoverBtn((b) => (b === 'close' ? null : b))}
            whileHover={reducedMotion ? undefined : { scale: 1.04 }}
            whileTap={reducedMotion ? undefined : { scale: 0.92 }}
            transition={ME_TRANSITION.snap}
            style={{
              width: 36,
              height: 30,
              borderRadius: '10px',
              border: 'none',
              background: hoverBtn === 'close' ? 'var(--me-vermilion)' : 'transparent',
              color: hoverBtn === 'close' ? '#111111' : 'var(--ink-secondary)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              transition: reducedMotion ? 'none' : 'background-color 140ms ease, color 140ms ease',
            }}
          >
            <MeIcon name="close" size={14} label="Close window" />
          </m.button>
        </MeTooltip>

        {/* Accessible Custom Snap Layout Fallback Menu */}
        <AnimatePresence>
          {snapMenuOpen && (
            <m.div
              ref={snapMenuRef}
              role="menu"
              aria-label="Window snap layouts"
              initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: -4, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.96 }}
              transition={reducedMotion ? { duration: 0.08 } : { duration: 0.16, ease: ME_EASING.editorial }}
              onMouseEnter={() => clearSnapDwell()}
              onMouseLeave={() => setSnapMenuOpen(false)}
              style={{
                position: 'absolute',
                top: 'calc(100% + 6px)',
                right: 0,
                width: 196,
                background: 'var(--surface-elevated)',
                border: '1px solid var(--border-strong)',
                borderRadius: '16px',
                padding: '8px',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
                zIndex: 90,
                transformOrigin: 'top right',
              }}
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => void handleSnapHalf('left')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '8px 10px',
                  borderRadius: '10px',
                  background: customSnapped === 'left' ? 'var(--surface-interactive)' : 'transparent',
                  border: 'none',
                  color: 'var(--ink-primary)',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <MeIcon name="snapLeft" size={15} color="var(--ink-secondary)" />
                <span className="type-caption" style={{ fontWeight: 600 }}>
                  Left half
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => void handleSnapHalf('right')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '8px 10px',
                  borderRadius: '10px',
                  background: customSnapped === 'right' ? 'var(--surface-interactive)' : 'transparent',
                  border: 'none',
                  color: 'var(--ink-primary)',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <MeIcon name="snapRight" size={15} color="var(--ink-secondary)" />
                <span className="type-caption" style={{ fontWeight: 600 }}>
                  Right half
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => void handleToggleMaximize()}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '8px 10px',
                  borderRadius: '10px',
                  background: maximized ? 'var(--surface-interactive)' : 'transparent',
                  border: 'none',
                  color: 'var(--ink-primary)',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <MeIcon name={maximized ? 'restore' : 'maximize'} size={15} color="var(--ink-secondary)" />
                <span className="type-caption" style={{ fontWeight: 600 }}>
                  {maximized ? 'Restore' : 'Maximize'}
                </span>
              </button>

              {customSnapped !== 'none' && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleRestorePrevious()}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '8px 10px',
                    borderRadius: '10px',
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--ink-secondary)',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <MeIcon name="restore" size={15} color="var(--ink-muted)" />
                  <span className="type-caption" style={{ fontWeight: 600 }}>
                    Restore size
                  </span>
                </button>
              )}
            </m.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};
