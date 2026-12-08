import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { useEffectiveReducedMotion } from '../../motion/MotionPrimitives';
import { ParticleBurstLayer, type ParticleBurstHandle } from '../../motion/ParticleBurstLayer';
import { ME_EASING, ME_STARTUP_TIMING } from '../../motion/tokens';

export type StartupAnimationMode = 'cinematic' | 'short' | 'disabled';

export interface LaunchSplashOverlayProps {
  mode?: StartupAnimationMode;
  theme?: 'carbon' | 'ivory';
  reducedMotion?: boolean;
  appReady?: boolean;
  onPhaseChange?: (phase: 'running' | 'exiting' | 'done') => void;
  onComplete?: () => void;
}

/**
 * ME. — Formation
 * Plays strictly once on genuine application launch without blocking initialization.
 * Sequences emergence -> curved particle formation -> Vermilion period gesture ->
 * tagline reveal -> ghost-free backdrop dissolve synchronized with TODAY. entrance.
 */
export const LaunchSplashOverlay: React.FC<LaunchSplashOverlayProps> = ({
  mode = 'cinematic',
  theme = 'carbon',
  reducedMotion = false,
  appReady = true,
  onPhaseChange,
  onComplete,
}) => {
  const isReduced = useEffectiveReducedMotion(reducedMotion);
  const initialModeRef = useRef<StartupAnimationMode>(mode);
  const initialReducedRef = useRef<boolean>(isReduced);
  const effectiveMode = initialModeRef.current;

  const [mountedAtLaunch] = useState(() => effectiveMode !== 'disabled');
  const [visible, setVisible] = useState(() => effectiveMode !== 'disabled');
  const [exiting, setExiting] = useState(false);

  const wordmarkRef = useRef<HTMLDivElement | null>(null);
  const periodRef = useRef<HTMLSpanElement | null>(null);
  const particlesRef = useRef<ParticleBurstHandle | null>(null);
  const completedRef = useRef(false);
  const exitingStartedRef = useRef(false);
  const timersRef = useRef<number[]>([]);

  const finishImmediately = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
    particlesRef.current?.clearAll();
    setVisible(false);
    onPhaseChange?.('done');
    onComplete?.();
  }, [onComplete, onPhaseChange]);

  const beginCoordinatedExit = useCallback(() => {
    if (exitingStartedRef.current || completedRef.current) return;
    exitingStartedRef.current = true;
    setExiting(true);

    if (initialReducedRef.current || effectiveMode === 'short') {
      onPhaseChange?.('exiting');
      const exitMs = initialReducedRef.current ? 200 : 210;
      timersRef.current.push(window.setTimeout(finishImmediately, exitMs));
      return;
    }

    // Phase 5A clears tagline & wordmark cleanly over #111111 (190ms);
    // Phase 5B releases TODAY. reveal just as the dark scrim dissolves smoothly
    const releaseTimer = window.setTimeout(() => {
      onPhaseChange?.('exiting');
    }, ME_STARTUP_TIMING.cinematic.backdropFadeDelayMs);

    const remainingTotal =
      ME_STARTUP_TIMING.cinematic.totalDurationMs - ME_STARTUP_TIMING.cinematic.exitStartMs;
    const doneTimer = window.setTimeout(finishImmediately, Math.max(480, remainingTotal));
    timersRef.current.push(releaseTimer, doneTimer);
  }, [effectiveMode, finishImmediately, onPhaseChange]);

  const handleSkip = useCallback(() => {
    if (!appReady || completedRef.current) return;
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
    particlesRef.current?.clearAll();
    if (!exitingStartedRef.current) {
      exitingStartedRef.current = true;
      setExiting(true);
    }
    onPhaseChange?.('exiting');
    const quickTimer = window.setTimeout(finishImmediately, 180);
    timersRef.current.push(quickTimer);
  }, [appReady, finishImmediately, onPhaseChange]);

  // Run one-time startup timeline strictly on initial genuine launch
  useEffect(() => {
    if (!mountedAtLaunch) {
      onPhaseChange?.('done');
      onComplete?.();
      return;
    }

    onPhaseChange?.('running');

    if (initialReducedRef.current) {
      const exitTimer = window.setTimeout(beginCoordinatedExit, ME_STARTUP_TIMING.reduced.exitStartMs);
      timersRef.current.push(exitTimer);
      return () => {
        for (const id of timersRef.current) window.clearTimeout(id);
        particlesRef.current?.clearAll();
      };
    }

    if (effectiveMode === 'short') {
      const exitTimer = window.setTimeout(beginCoordinatedExit, ME_STARTUP_TIMING.short.exitStartMs);
      timersRef.current.push(exitTimer);
      return () => {
        for (const id of timersRef.current) window.clearTimeout(id);
        particlesRef.current?.clearAll();
      };
    }

    // Cinematic ME. — Formation timeline (~2.6s)
    const scheduleEmission = window.requestAnimationFrame(() => {
      const wordEl = wordmarkRef.current;
      const dotEl = periodRef.current;
      if (!wordEl || !particlesRef.current) return;
      const rect = wordEl.getBoundingClientRect();
      const dotRect = dotEl?.getBoundingClientRect();
      particlesRef.current.emitFormationSequence({
        centerX: rect.left + rect.width / 2,
        centerY: rect.top + rect.height / 2,
        width: rect.width,
        height: rect.height,
        periodX: dotRect ? dotRect.left + dotRect.width / 2 : rect.right - 8,
        periodY: dotRect ? dotRect.top + dotRect.height * 0.72 : rect.bottom - 10,
      });
    });

    const periodSparkTimer = window.setTimeout(() => {
      const dotEl = periodRef.current;
      if (!dotEl || !particlesRef.current || exitingStartedRef.current) return;
      const dRect = dotEl.getBoundingClientRect();
      particlesRef.current.emitFormationPeriodAccent({
        x: dRect.left + dRect.width / 2,
        y: dRect.top + dRect.height * 0.72,
      });
    }, ME_STARTUP_TIMING.cinematic.periodAccentAtMs);

    const exitTimer = window.setTimeout(beginCoordinatedExit, ME_STARTUP_TIMING.cinematic.exitStartMs);
    timersRef.current.push(periodSparkTimer, exitTimer);

    return () => {
      window.cancelAnimationFrame(scheduleEmission);
      for (const id of timersRef.current) window.clearTimeout(id);
      timersRef.current = [];
      particlesRef.current?.clearAll();
    };
  }, []);

  // Hide only the in-app pointer during formation, and restore before the exit.
  useEffect(() => {
    if (!visible || exiting) return;
    const style=document.createElement('style');
    style.textContent='html, html * { cursor: none !important; }';
    document.head.appendChild(style);
    return () => style.remove();
  },[visible,exiting]);

  // Allow instant skip via Escape, Space, or Enter while splash is visible
  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        handleSkip();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, handleSkip]);

  if (!mountedAtLaunch || !visible) return null;

  const isCinematic = effectiveMode === 'cinematic' && !initialReducedRef.current;
  const isIvoryTheme = theme === 'ivory';

  const scrimFadeDuration = initialReducedRef.current
    ? 0.2
    : effectiveMode === 'short'
    ? 0.2
    : 0.44;
  const scrimFadeDelay = isCinematic ? ME_STARTUP_TIMING.cinematic.backdropFadeDelayMs / 1000 : 0;

  return (
    <AnimatePresence>
      {visible && (
        <m.div
          role="presentation"
          data-startup-overlay="true"
          data-startup-mode={initialReducedRef.current ? 'reduced' : effectiveMode}
          data-startup-state={exiting ? 'exiting' : 'running'}
          onClick={(e) => {
            if (e.clientY > 40) handleSkip();
          }}
          initial={{ opacity: 1 }}
          animate={{ opacity: exiting ? 0 : 1 }}
          transition={{
            duration: scrimFadeDuration,
            delay: exiting ? scrimFadeDelay : 0,
            ease: ME_EASING.formation,
          }}
          style={{
            position: 'fixed',
            inset: 0,
            // Warm charcoal intermediary softens #111111 -> #F2EFE6 into Warm Ivory without white flash
            background: exiting && isIvoryTheme ? '#2B2823' : '#111111',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 94,
            cursor: exiting ? 'default' : 'none',
            userSelect: 'none',
            transition:
              exiting && isIvoryTheme
                ? `background-color 320ms cubic-bezier(0.16, 1, 0.3, 1) ${Math.round(scrimFadeDelay * 1000)}ms`
                : undefined,
          }}
        >
          <ParticleBurstLayer
            ref={particlesRef}
            reducedMotion={initialReducedRef.current}
            enabled={isCinematic && !exiting}
            zIndex={97}
          />

          {/* Subtle restrained atmospheric focus strictly around the wordmark */}
          {!initialReducedRef.current && (
            <m.div
              aria-hidden="true"
              initial={{ opacity: 0, scale: 0.86 }}
              animate={{
                opacity: exiting ? 0 : isCinematic ? [0, 0.14, 0.08] : 0.08,
                scale: exiting ? 1.06 : 1,
              }}
              transition={{
                duration: exiting ? 0.18 : isCinematic ? 1.3 : 0.3,
                ease: ME_EASING.formation,
              }}
              style={{
                position: 'absolute',
                width: 'min(440px, 76vw)',
                height: 'min(260px, 42vh)',
                borderRadius: '9999px',
                background:
                  'radial-gradient(ellipse at center, rgba(242, 239, 230, 0.28) 0%, rgba(255, 89, 52, 0.12) 44%, transparent 72%)',
                pointerEvents: 'none',
              }}
            />
          )}

          {/* Central Formation Composition */}
          <div
            style={{
              position: 'relative',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '14px',
              padding: '0 24px',
              textAlign: 'center',
              maxWidth: '100vw',
            }}
          >
            {/* Wordmark Formation + Clean Centered Exit (zero ghosting across TODAY.) */}
            <m.div
              ref={wordmarkRef}
              animate={
                exiting
                  ? {
                      y: initialReducedRef.current ? 0 : -8,
                      scale: initialReducedRef.current ? 1 : 0.94,
                      opacity: 0,
                    }
                  : { x: 0, y: 0, scale: 1, opacity: 1 }
              }
              transition={{
                duration: exiting ? 0.18 : 0.3,
                ease: ME_EASING.exit,
              }}
              style={{
                transformOrigin: 'center center',
                willChange: 'transform, opacity',
              }}
            >
              <m.div
                initial={
                  initialReducedRef.current
                    ? { opacity: 0 }
                    : isCinematic
                    ? { opacity: 0, y: 10, scale: 0.97 }
                    : { opacity: 0, y: 6 }
                }
                animate={
                  initialReducedRef.current
                    ? { opacity: 1 }
                    : { opacity: 1, y: 0, scale: 1 }
                }
                transition={
                  initialReducedRef.current
                    ? { duration: 0.18, ease: ME_EASING.editorial }
                    : isCinematic
                    ? {
                        opacity: { delay: 0.18, duration: 0.7, ease: ME_EASING.editorial },
                        y: { delay: 0.18, duration: 0.7, ease: ME_EASING.formation },
                        scale: { delay: 0.18, duration: 0.7, ease: ME_EASING.formation },
                      }
                    : { duration: 0.22, ease: ME_EASING.editorial }
                }
                className="type-wordmark"
                style={{
                  fontSize: 'clamp(3.2rem, 6.4vw, 4.75rem)',
                  color: '#F2EFE6',
                  letterSpacing: '-0.06em',
                  lineHeight: 0.88,
                  paddingRight: '0.04em',
                }}
              >
                <span>ME</span>
                <m.span
                  ref={periodRef}
                  initial={{ color: '#F2EFE6', scale: 1 }}
                  animate={
                    isCinematic
                      ? {
                          color: ['#F2EFE6', '#FF5934', '#FF5934', '#F2EFE6'],
                          scale: [1, 1.18, 1.06, 1],
                        }
                      : { color: '#F2EFE6', scale: 1 }
                  }
                  transition={
                    isCinematic
                      ? {
                          duration: 0.48,
                          delay: ME_STARTUP_TIMING.cinematic.periodAccentAtMs / 1000,
                          times: [0, 0.24, 0.62, 1],
                          ease: ME_EASING.editorial,
                        }
                      : { duration: 0.1 }
                  }
                  style={{ display: 'inline-block', transformOrigin: 'center 78%' }}
                >
                  .
                </m.span>
              </m.div>
            </m.div>

            {/* Short Deliberate Vermilion Punctuation Accent */}
            {!initialReducedRef.current && (
              <m.div
                aria-hidden="true"
                initial={{ width: 0, opacity: 0 }}
                animate={
                  exiting
                    ? { width: 0, opacity: 0 }
                    : isCinematic
                    ? { width: [0, 26, 16], opacity: [0, 0.9, 0.65] }
                    : { width: 16, opacity: 0.6 }
                }
                transition={
                  exiting
                    ? { duration: 0.14, ease: ME_EASING.exit }
                    : isCinematic
                    ? {
                        duration: 0.48,
                        delay: 1.04,
                        times: [0, 0.45, 1],
                        ease: ME_EASING.editorial,
                      }
                    : { duration: 0.18, delay: 0.06 }
                }
                style={{
                  height: 2,
                  borderRadius: '9999px',
                  background: '#FF5934',
                }}
              />
            )}

            {/* Tagline Reveal — Clears completely before backdrop fade so zero ghosting crosses Today */}
            <div style={{ overflow: 'hidden', padding: '2px 0' }}>
              <m.div
                initial={
                  initialReducedRef.current
                    ? { opacity: 0 }
                    : { y: '115%', opacity: 0 }
                }
                animate={
                  exiting
                    ? { y: initialReducedRef.current ? 0 : '30%', opacity: 0 }
                    : initialReducedRef.current
                    ? { opacity: 0.85 }
                    : { y: '0%', opacity: 0.88 }
                }
                transition={
                  exiting
                    ? { duration: 0.15, ease: ME_EASING.exit }
                    : initialReducedRef.current
                    ? { duration: 0.16 }
                    : isCinematic
                    ? { delay: 1.12, duration: 0.42, ease: ME_EASING.editorial }
                    : { delay: 0.08, duration: 0.18, ease: ME_EASING.editorial }
                }
                style={{
                  fontFamily: 'var(--font-sans)',
                  fontSize: 'clamp(0.84rem, 1.35vw, 0.98rem)',
                  fontWeight: 500,
                  letterSpacing: '0.015em',
                  color: '#D5D1C7',
                }}
              >
                Become who you intend to be.
              </m.div>
            </div>
          </div>
        </m.div>
      )}
    </AnimatePresence>
  );
};
