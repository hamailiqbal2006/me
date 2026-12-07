import React, { useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { m } from 'motion/react';
import { MeIcon } from '../../icons/MeIcon';
import { ME_TRANSITION } from '../../motion/tokens';
import { MeTooltip } from '../primitives/FeedbackAndOverlays';

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export interface WindowChromeStripProps {
  reducedMotion?: boolean;
}

/**
 * Frameless native window drag surface + minimal upper-right Minimize & Close controls.
 * Avoids bulky title bars while preserving window dragging, double-click maximize/restore,
 * keyboard accessibility, and Windows taskbar behavior.
 */
export const WindowChromeStrip: React.FC<WindowChromeStripProps> = ({ reducedMotion }) => {
  const [hoverMin, setHoverMin] = useState(false);
  const [hoverClose, setHoverClose] = useState(false);

  const handleDragMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.detail > 1) return;
    const target = e.target as HTMLElement;
    if (target.closest('button, input, a, [role="button"]')) return;
    if (isTauriRuntime()) {
      void getCurrentWindow().startDragging().catch(() => {});
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('button, input, a, [role="button"]')) return;
    if (isTauriRuntime()) {
      void getCurrentWindow().toggleMaximize().catch(() => {});
    }
  };

  const handleMinimize = () => {
    if (isTauriRuntime()) {
      void getCurrentWindow().minimize().catch(() => {});
    }
  };

  const handleClose = () => {
    if (isTauriRuntime()) {
      void getCurrentWindow().close().catch(() => {});
    }
  };

  return (
    <div
      data-tauri-drag-region
      onMouseDown={handleDragMouseDown}
      onDoubleClick={handleDoubleClick}
      style={{
        position: 'fixed',
        top: 0,
        left: 92, // Clear of floating icon rail
        right: 0,
        height: 40,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'flex-end',
        padding: '8px 16px 0',
        zIndex: 55,
        userSelect: 'none',
      }}
    >
      <div
        role="group"
        aria-label="Window controls"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
        }}
      >
        <MeTooltip text="Minimize">
          <m.button
            type="button"
            aria-label="Minimize window"
            onClick={handleMinimize}
            onMouseEnter={() => setHoverMin(true)}
            onMouseLeave={() => setHoverMin(false)}
            whileTap={reducedMotion ? undefined : { scale: 0.92 }}
            transition={ME_TRANSITION.snap}
            style={{
              width: 32,
              height: 28,
              borderRadius: '10px',
              border: 'none',
              background: hoverMin ? 'var(--surface-interactive)' : 'transparent',
              color: hoverMin ? 'var(--ink-primary)' : 'var(--ink-secondary)',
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

        <MeTooltip text="Close">
          <m.button
            type="button"
            aria-label="Close window"
            onClick={handleClose}
            onMouseEnter={() => setHoverClose(true)}
            onMouseLeave={() => setHoverClose(false)}
            whileTap={reducedMotion ? undefined : { scale: 0.92 }}
            transition={ME_TRANSITION.snap}
            style={{
              width: 32,
              height: 28,
              borderRadius: '10px',
              border: 'none',
              background: hoverClose ? 'var(--me-vermilion)' : 'transparent',
              color: hoverClose ? '#111111' : 'var(--ink-secondary)',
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
      </div>
    </div>
  );
};
