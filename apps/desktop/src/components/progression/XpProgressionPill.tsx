import React, { useEffect, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import type { LevelState } from '@me/contracts';
import { MeIcon } from '../../icons/MeIcon';
import { AnimatedNumber } from '../../motion/MotionPrimitives';
import { ME_DURATION, ME_EASING, ME_TRANSITION } from '../../motion/tokens';
import { MeTooltip } from '../primitives/FeedbackAndOverlays';

export interface XpProgressionPillProps {
  levelState: LevelState;
  lastDelta: number | null;
  pulseId: number;
  reducedMotion?: boolean;
  pillRef?: React.Ref<HTMLDivElement>;
}

export const XpProgressionPill: React.FC<XpProgressionPillProps> = ({
  levelState,
  lastDelta,
  pulseId,
  reducedMotion,
  pillRef,
}) => {
  const [deltaVisible, setDeltaVisible] = useState(false);
  const [gainHighlight, setGainHighlight] = useState<'none' | 'gain' | 'loss'>('none');

  useEffect(() => {
    if (pulseId === 0 || lastDelta === null) return;
    setDeltaVisible(true);
    setGainHighlight(lastDelta >= 0 ? 'gain' : 'loss');

    const highlightTimer = window.setTimeout(() => setGainHighlight('none'), 650);
    const fadeTimer = window.setTimeout(() => setDeltaVisible(false), 2200);
    return () => {
      window.clearTimeout(highlightTimer);
      window.clearTimeout(fadeTimer);
    };
  }, [pulseId, lastDelta]);

  const progressRatio =
    levelState.xpRequiredForNextLevel > 0
      ? Math.max(0, Math.min(1, levelState.xpIntoCurrentLevel / levelState.xpRequiredForNextLevel))
      : 0;

  const trackColor =
    gainHighlight === 'gain'
      ? '#8BC4A3' // Restrained brighter Mineral Green highlight during active XP gain
      : gainHighlight === 'loss'
      ? 'var(--me-vermilion)'
      : 'var(--me-mineral)';

  return (
    <div ref={pillRef} style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
      {/* Temporary delta badge: appears on valid reward/loss and fades gracefully */}
      <AnimatePresence>
        {deltaVisible && lastDelta !== null && (
          <m.div
            key={pulseId}
            data-xp-delta="true"
            aria-live="polite"
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, x: 8, scale: 0.94 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, x: -6 }}
            transition={reducedMotion ? { duration: 0.1 } : ME_TRANSITION.snap}
            className="type-timer"
            style={{
              position: 'absolute',
              right: 'calc(100% + 10px)',
              top: '50%',
              marginTop: '-13px',
              padding: '4px 9px',
              borderRadius: '10px',
              background: lastDelta >= 0 ? '#8BC4A3' : 'var(--me-vermilion)',
              color: '#111111',
              fontSize: '0.75rem',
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
        text={`Mock progression · ${levelState.xpIntoCurrentLevel} / ${levelState.xpRequiredForNextLevel} XP to Level ${levelState.currentLevel + 1}`}
      >
        <div
          style={{
            minWidth: 192,
            padding: '8px 13px',
            borderRadius: 'var(--radius-secondary)',
            background: 'var(--surface-elevated)',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <MeIcon name="levels" size={14} color="var(--me-champagne)" label="Level" />
              <span className="type-caption" style={{ fontWeight: 700, color: 'var(--ink-primary)' }}>
                Level {levelState.currentLevel}
              </span>
            </span>
            <span className="type-timer" style={{ fontSize: '0.84rem', color: 'var(--accent-complete)' }}>
              <AnimatedNumber value={levelState.totalNetXp} suffix=" XP" reduced={reducedMotion} />
            </span>
          </div>

          {/* Animated Mineral Green Progression Track */}
          <div
            role="progressbar"
            aria-label="Level XP progress"
            aria-valuenow={levelState.xpIntoCurrentLevel}
            aria-valuemin={0}
            aria-valuemax={levelState.xpRequiredForNextLevel}
            style={{
              width: '100%',
              height: 5,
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
                transition: reducedMotion ? 'none' : 'background-color 280ms ease',
              }}
            />
          </div>
        </div>
      </MeTooltip>
    </div>
  );
};
