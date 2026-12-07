import React, { useEffect, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { ME_EASING } from '../../motion/tokens';

export interface LaunchSplashOverlayProps {
  reducedMotion?: boolean;
}

/**
 * Brief (~750ms) branded launch reveal on initial startup only.
 * Skips immediately when reduced motion is active; never replays on route changes.
 */
export const LaunchSplashOverlay: React.FC<LaunchSplashOverlayProps> = ({ reducedMotion }) => {
  const [visible, setVisible] = useState(() => !reducedMotion);

  useEffect(() => {
    if (reducedMotion) {
      setVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setVisible(false), 740);
    return () => window.clearTimeout(timer);
  }, []);

  if (reducedMotion) return null;

  return (
    <AnimatePresence>
      {visible && (
        <m.div
          aria-hidden="true"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.24, ease: ME_EASING.editorial }}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'var(--surface-canvas)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '10px',
            zIndex: 95,
            pointerEvents: 'none',
          }}
        >
          <div style={{ overflow: 'hidden' }}>
            <m.div
              initial={{ y: '105%', opacity: 0 }}
              animate={{ y: '0%', opacity: 1 }}
              transition={{ duration: 0.34, ease: ME_EASING.editorial }}
              className="type-wordmark"
              style={{
                fontSize: 'clamp(3rem, 6vw, 4.5rem)',
                color: 'var(--ink-primary)',
              }}
            >
              ME.
            </m.div>
          </div>
          <m.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.65 }}
            transition={{ duration: 0.28, delay: 0.14 }}
            className="type-caption"
            style={{ color: 'var(--ink-secondary)' }}
          >
            Become who you intend to be.
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
};
