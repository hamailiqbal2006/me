import type { Transition } from 'motion/react';

/**
 * ME. Kinetic Editorial Motion Tokens
 * Fast, decisive daily ergonomics; unhurried cinematic weight reserved for rare moments.
 */
export const ME_EASING = {
  editorial: [0.22, 1, 0.36, 1] as const,
  snap: [0.2, 0, 0, 1] as const,
  exit: [0.4, 0, 1, 1] as const,
  formation: [0.16, 1, 0.3, 1] as const,
  settle: [0.33, 1, 0.68, 1] as const,
};

export const ME_STARTUP_TIMING = {
  cinematic: {
    emergenceEndMs: 450,
    formationStartMs: 340,
    formationEndMs: 1060,
    completionStartMs: 900,
    periodAccentAtMs: 920,
    completionEndMs: 1380,
    taglineStartMs: 1120,
    taglineEndMs: 1920,
    exitStartMs: 1920,
    backdropFadeDelayMs: 190, // Clear tagline & center mark cleanly before backdrop dissolves
    workspaceRevealMs: 2130,
    totalDurationMs: 2600,
  },
  short: {
    totalDurationMs: 520,
    exitStartMs: 320,
  },
  reduced: {
    totalDurationMs: 420,
    exitStartMs: 220,
  },
} as const;

export const ME_DURATION = {
  instant: 0.1,
  snap: 0.15,     // Button & icon micro-transitions (100–160ms)
  icon: 0.18,     // Icon transitions (150–220ms)
  spatial: 0.26,  // Surface & expansion transitions (200–320ms)
  reveal: 0.38,   // Workspace reveal (300–450ms)
  counter: 0.48,  // Numerical progress transitions (350–550ms)
  ceremony: 1.4,  // Reserved for rare accomplishments in later phases
};

export const ME_TRANSITION: Record<'snap' | 'spatial' | 'reveal' | 'modal' | 'tooltip' | 'inbox', Transition> = {
  snap: {
    duration: ME_DURATION.snap,
    ease: ME_EASING.snap,
  },
  spatial: {
    duration: ME_DURATION.spatial,
    ease: ME_EASING.editorial,
  },
  reveal: {
    duration: ME_DURATION.reveal,
    ease: ME_EASING.editorial,
  },
  modal: {
    duration: 0.22,
    ease: ME_EASING.editorial,
  },
  tooltip: {
    duration: 0.17,
    ease: ME_EASING.editorial,
  },
  inbox: {
    duration: 0.26,
    ease: ME_EASING.editorial,
  },
};

export const ME_CHOREOGRAPHY = {
  tooltipHoverDelayMs: 150,
  completionResponseMs: 90,
  completionCheckDrawSec: 0.24,
  particleTransferMs: 620,
  xpArrivalDelayMs: 420,
  xpDeltaLingerMs: 2100,
  inboxStaggerSec: 0.032,
};
