import type { MeNotificationVariant } from '../../services/mockNotificationService.ts';

export interface FloatingToastSpec {
  readonly id: string;
  readonly dedupeKey: string;
  readonly variant: MeNotificationVariant;
  readonly title: string;
  readonly detail?: string;
  readonly keepInInbox: boolean;
  readonly autoDismissMs: number;
  readonly priority: 'urgent' | 'normal';
  readonly actionLabel?: string;
  readonly onAction?: () => void;
}

export interface RectBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface ToastPlacement {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly anchor: 'top-center' | 'bottom-center' | 'bottom-right' | 'bottom-left' | 'top-right';
}

export function resolveToastDurationMs(variant: MeNotificationVariant, overrideMs?: number): number {
  if (typeof overrideMs === 'number' && Number.isFinite(overrideMs) && overrideMs > 0) {
    return Math.min(12000, Math.max(1500, Math.round(overrideMs)));
  }
  switch (variant) {
    case 'error':
      return 8000;
    case 'warning':
    case 'learning_reminder':
      return 6000;
    default:
      return 4000;
  }
}

export interface ToastQueueState {
  readonly queue: readonly FloatingToastSpec[];
}

export const INITIAL_TOAST_QUEUE: ToastQueueState = { queue: [] };

export function enqueueFloatingToast(
  state: ToastQueueState,
  item: FloatingToastSpec,
  maxQueueSize = 3
): ToastQueueState {
  const existingIdx = state.queue.findIndex((t) => t.dedupeKey === item.dedupeKey);
  if (existingIdx >= 0) {
    const next = [...state.queue];
    next[existingIdx] = item;
    return { queue: next };
  }

  let next = [...state.queue];
  if (item.priority === 'urgent') {
    const firstNonUrgent = next.findIndex((t) => t.priority !== 'urgent');
    if (firstNonUrgent === -1) {
      next.push(item);
    } else {
      next.splice(firstNonUrgent, 0, item);
    }
  } else {
    next.push(item);
  }

  while (next.length > maxQueueSize) {
    // Drop lowest priority queued entry after index 0 if possible
    const dropIdx = next.findIndex((t, idx) => idx > 0 && t.priority !== 'urgent');
    if (dropIdx >= 0) {
      next.splice(dropIdx, 1);
    } else {
      next = next.slice(next.length - maxQueueSize);
    }
  }

  return { queue: next };
}

export function dismissFloatingToast(state: ToastQueueState, id: string): ToastQueueState {
  return { queue: state.queue.filter((t) => t.id !== id) };
}

export function cancelFloatingToastsByPrefix(
  state: ToastQueueState,
  dedupePrefix: string
): ToastQueueState {
  if (!dedupePrefix) return state;
  return {
    queue: state.queue.filter((t) => !t.dedupeKey.startsWith(dedupePrefix)),
  };
}

export function rectsIntersect(a: RectBox, b: RectBox, padding = 8): boolean {
  return !(
    a.right + padding <= b.left ||
    a.left - padding >= b.right ||
    a.bottom + padding <= b.top ||
    a.top - padding >= b.bottom
  );
}

/**
 * Selects a non-overlapping placement inside the workspace outside top window chrome,
 * navigation rail, XP/Inbox header triggers, primary action controls, modals, and iframes.
 */
export function computeSafeToastPlacement(params: {
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly railRight?: number;
  readonly chromeBottom?: number;
  readonly occupiedRects?: readonly RectBox[];
}): ToastPlacement {
  const vw = Math.max(360, params.viewportWidth);
  const vh = Math.max(360, params.viewportHeight);
  const railRight = params.railRight ?? (vw <= 720 ? 72 : 84);
  const chromeBottom = params.chromeBottom ?? 32;
  const usableWidth = Math.max(220, vw - railRight - 24);
  const width = Math.min(348, usableWidth);
  const approxHeight = 60;
  const occupied = params.occupiedRects ?? [];

  const centeredLeft = Math.max(
    railRight + 8,
    Math.round(railRight + (vw - railRight - width) / 2)
  );
  const candidates: Array<{
    anchor: ToastPlacement['anchor'];
    left: number;
    top: number;
  }> = [
    {
      anchor: 'top-center',
      left: centeredLeft,
      top: chromeBottom + 4,
    },
    {
      anchor: 'bottom-center',
      left: centeredLeft,
      top: Math.max(chromeBottom + 8, vh - approxHeight - 14),
    },
    {
      anchor: 'bottom-right',
      left: Math.max(railRight + 8, vw - width - 18),
      top: Math.max(chromeBottom + 8, vh - approxHeight - 16),
    },
    {
      anchor: 'bottom-left',
      left: railRight + 10,
      top: Math.max(chromeBottom + 8, vh - approxHeight - 16),
    },
    {
      anchor: 'top-right',
      left: Math.max(railRight + 8, vw - width - 18),
      top: chromeBottom + 8,
    },
  ];

  for (const cand of candidates) {
    const candBox: RectBox = {
      left: cand.left,
      top: cand.top,
      right: cand.left + width,
      bottom: cand.top + approxHeight,
    };
    const collides = occupied.some((occ) => rectsIntersect(candBox, occ, 6));
    if (!collides) {
      return { ...cand, width };
    }
  }

  return {
    ...candidates[0],
    width,
  };
}
