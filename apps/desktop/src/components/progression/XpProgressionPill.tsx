import React, { useEffect, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import type { LevelState } from '@me/contracts';
import { MeIcon } from '../../icons/MeIcon';
import { AnimatedNumber } from '../../motion/MotionPrimitives';
import { ME_CHOREOGRAPHY, ME_DURATION, ME_EASING, ME_TRANSITION } from '../../motion/tokens';
import { MeTooltip } from '../primitives/FeedbackAndOverlays';

export interface XpProgressionPillProps {
  levelState: LevelState;
  lastDelta: number | null;
  pulseId: number;
  arrivalPulseId: number;
  reducedMotion?: boolean;
  pillRef?: React.Ref<HTMLDivElement>;
}

export const XpProgressionPill: React.FC<XpProgressionPillProps> = ({
  levelState,
  lastDelta,
  pulseId,
  arrivalPulseId,
  reducedMotion,
  pillRef,
}) => {
  const [deltaVisible, setDeltaVisible] = useState(false);
  const [gainHighlight, setGainHighlight] = useState<'none' | 'gain' | 'loss'>('none');
  const [absorpKick, setAbsorpKick] = useState(false);

  // Stage A/D: show temporary left-anchored +XP delta & schedule clean fade
  useEffect(() => {
    if (pulseId === 0 || lastDelta === null) return;
    setDeltaVisible(true);
    setGainHighlight(lastDelta >= 0 ? 'gain' : 'loss');

    const fadeTimer = window.setTimeout(() => setDeltaVisible(false), ME_CHOREOGRAPHY.xpDeltaLingerMs);
    const settleTimer = window.setTimeout(() => setGainHighlight('none'), 1100);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(settleTimer);
    };
  }, [pulseId, lastDelta]);

  // Stage D/E: localized particle absorption kick + green flash when stream merges
  useEffect(() => {
    if (arrivalPulseId === 0) return;
    if (!reducedMotion) {
      setAbsorpKick(true);
    }
    const timer = window.setTimeout(() => setAbsorpKick(false), 320);
    return () => window.clearTimeout(timer);
  }, [arrivalPulseId, reducedMotion]);

  const progressRatio =
    levelState.xpRequiredForNextLevel > 0
      ? Math.max(0, Math.min(1, levelState.xpIntoCurrentLevel / levelState.xpRequiredForNextLevel))
      : 0;

  const isLoss = gainHighlight === 'loss';
  const trackColor =
    gainHighlight === 'gain'
      ? '#8BC4A3'
      : isLoss
      ? 'var(--me-vermilion)'
      : 'var(--me-mineral)';

  const ringBorder =
    gainHighlight === 'gain'
      ? 'rgba(139, 196, 163, 0.55)'
      : isLoss
      ? 'rgba(255, 89, 52, 0.55)'
      : 'var(--border-hairline)';

  return (
    <div ref={pillRef} data-xp-pill="true" style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
      {/* Temporary delta indicator: floats cleanly to the left without shifting layout */}
      <AnimatePresence>
        {deltaVisible && lastDelta !== null && (
          <m.div
            key={pulseId}
            data-xp-delta="true"
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, x: 8, scale: 0.94 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={
              reducedMotion
                ? { opacity: 0 }
                : { opacity: 0, x: -6, transition: { duration: 0.18, ease: ME_EASING.exit } }
            }
            transition={reducedMotion ? { duration: 0.1 } : ME_TRANSITION.snap}
            className="type-timer"
            style={{
              position: 'absolute',
              right: 'calc(100% + 10px)',
              top: '50%',
              marginTop: '-13px',
              padding: '4px 10px',
              borderRadius: '10px',
              background: lastDelta >= 0 ? '#8BC4A3' : 'var(--me-vermilion)',
              color: '#111111',
              fontSize: '0.76rem',
              fontWeight: 700,
              whiteSpace: 'nowrap',
              pointerEvents: 'none',
              zIndex: 45,
            }}
          >
            {lastDelta >= 0 ? `+${lastDelta}` : lastDelta} XP
          </m.div>
        )}
      </AnimatePresence>

      <MeTooltip
        text={`Sample progression · ${levelState.xpIntoCurrentLevel} / ${levelState.xpRequiredForNextLevel} XP to Level ${levelState.currentLevel + 1}`}
        reducedMotion={reducedMotion}
      >
        <m.div
          animate={
            absorpKick && !reducedMotion
              ? { scale: [1, 1.03, 1] }
              : { scale: 1 }
          }
          transition={{ duration: 0.28, ease: ME_EASING.editorial }}
          style={{
            minWidth: 214,
            padding: '10px 15px',
            borderRadius: 'var(--radius-secondary)',
            background: 'var(--surface-elevated)',
            border: `1px solid ${ringBorder}`,
            display: 'flex',
            flexDirection: 'column',
            gap: '7px',
            transition: reducedMotion ? 'none' : 'border-color 240ms ease',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
              <MeIcon name="levels" size={15} color="var(--me-champagne)" label="Level" />
              <span
                className="type-caption"
                style={{
                  fontWeight: 800,
                  fontSize: '0.84rem',
                  letterSpacing: '-0.01em',
                  color: 'var(--ink-primary)',
                }}
              >
                Level {levelState.currentLevel}
              </span>
            </span>

            <span
              className="type-timer"
              style={{
                fontSize: '0.92rem',
                fontWeight: 700,
                color: isLoss ? 'var(--accent-action)' : 'var(--accent-complete)',
                transition: reducedMotion ? 'none' : 'color 220ms ease',
              }}
            >
              <AnimatedNumber value={levelState.totalNetXp} suffix=" XP" reduced={reducedMotion} />
            </span>
          </div>

          {/* Rounded Mineral Green Progression Track */}
          <div
            role="progressbar"
            aria-label="Level XP progress"
            aria-valuenow={levelState.xpIntoCurrentLevel}
            aria-valuemin={0}
            aria-valuemax={levelState.xpRequiredForNextLevel}
            style={{
              width: '100%',
              height: 6,
              borderRadius: 'var(--radius-pill)',
              background: 'var(--surface-interactive)',
              overflow: 'hidden',
            }}
          >
            <m.div
              initial={false}
              animate={{ scaleX: progressRatio }}
              transition={
                reducedMotion
                  ? { duration: 0 }
                  : { duration: ME_DURATION.counter, ease: ME_EASING.editorial }
              }
              style={{
                width: '100%',
                height: '100%',
                borderRadius: 'var(--radius-pill)',
                transformOrigin: 'left center',
                background: trackColor,
                transition: reducedMotion ? 'none' : 'background-color 260ms ease',
              }}
            />
          </div>
        </m.div>
      </MeTooltip>
    </div>
  );
};
