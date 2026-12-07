import type { Transition } from 'motion/react';

/**
 * ME. Kinetic Editorial Motion Tokens
 * Fast, decisive daily ergonomics; unhurried cinematic weight reserved for rare moments.
 */
export const ME_EASING = {
  editorial: [0.22, 1, 0.36, 1] as const,
  snap: [0.2, 0, 0, 1] as const,
  exit: [0.4, 0, 1, 1] as const,
};

export const ME_DURATION = {
  instant: 0.08,
  snap: 0.16,
  spatial: 0.28,
  reveal: 0.42,
  counter: 0.55,
  ceremony: 1.4, // Reserved exclusively for rare/major milestones
};

export const ME_TRANSITION: Record<'snap' | 'spatial' | 'reveal' | 'modal', Transition> = {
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
};
