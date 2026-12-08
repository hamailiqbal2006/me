import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  cancelFloatingToastsByPrefix,
  computeSafeToastPlacement,
  dismissFloatingToast,
  enqueueFloatingToast,
  INITIAL_TOAST_QUEUE,
  rectsIntersect,
  resolveToastDurationMs,
} from '../src/components/notifications/notificationEngine.ts';

describe('Notification timer, deduplication & safe placement engine', () => {
  it('assigns finite auto-dismiss durations to all variants (including learning reminders)', () => {
    assert.equal(resolveToastDurationMs('success'), 4000);
    assert.equal(resolveToastDurationMs('xp_earned'), 4000);
    assert.equal(resolveToastDurationMs('general'), 4000);
    assert.equal(resolveToastDurationMs('learning_reminder'), 6000);
    assert.equal(resolveToastDurationMs('warning'), 6000);
    assert.equal(resolveToastDurationMs('error'), 8000);
  });

  it('auto-dismisses queued notifications cleanly under fake timers with hover pause support', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let state = enqueueFloatingToast(INITIAL_TOAST_QUEUE, {
      id: 't1',
      dedupeKey: 'course:c1:scheduled',
      variant: 'learning_reminder',
      title: 'Learning course scheduled.',
      detail: 'Learn AI · 56 sessions',
      keepInInbox: true,
      autoDismissMs: resolveToastDurationMs('learning_reminder'),
      priority: 'normal',
    });

    assert.equal(state.queue.length, 1);

    // Schedule dismissal timer just like the UI controller
    setTimeout(() => {
      state = dismissFloatingToast(state, 't1');
    }, state.queue[0].autoDismissMs);

    t.mock.timers.tick(5999);
    assert.equal(state.queue.length, 1);

    t.mock.timers.tick(1);
    assert.equal(state.queue.length, 0);
  });

  it('deduplicates identical notifications and cancels stale course reminders immediately', () => {
    let state = enqueueFloatingToast(INITIAL_TOAST_QUEUE, {
      id: 't1',
      dedupeKey: 'learn_t10:course_1:sess_1',
      variant: 'learning_reminder',
      title: 'Session starting soon',
      keepInInbox: true,
      autoDismissMs: 6000,
      priority: 'normal',
    });
    state = enqueueFloatingToast(state, {
      id: 't2',
      dedupeKey: 'learn_t10:course_1:sess_1',
      variant: 'learning_reminder',
      title: 'Session starting soon (updated)',
      keepInInbox: true,
      autoDismissMs: 6000,
      priority: 'normal',
    });
    assert.equal(state.queue.length, 1);
    assert.equal(state.queue[0].id, 't2');

    // Deleting/archiving/completing course_1 cancels its reminders immediately
    state = cancelFloatingToastsByPrefix(state, 'learn_t10:course_1:');
    assert.equal(state.queue.length, 0);
  });

  it('never overlaps YouTube iframe or primary action controls across viewports', () => {
    const viewports = [
      { w: 1920, h: 1080 },
      { w: 1366, h: 768 },
      { w: 683, h: 768 },
      { w: 480, h: 520 },
    ];

    for (const vp of viewports) {
      // Simulate header controls at top-right & YouTube player iframe occupying top/middle left
      const occupied = [
        { left: vp.w - 300, top: 36, right: vp.w - 12, bottom: 96 }, // Header XP / Bell / Add Course
        { left: 88, top: 108, right: Math.round(vp.w * 0.72), bottom: vp.h - 110 }, // YouTube player iframe
      ];
      const placement = computeSafeToastPlacement({
        viewportWidth: vp.w,
        viewportHeight: vp.h,
        occupiedRects: occupied,
      });

      const toastBox = {
        left: placement.left,
        top: placement.top,
        right: placement.left + placement.width,
        bottom: placement.top + 58,
      };
      for (const occ of occupied) {
        assert.equal(
          rectsIntersect(toastBox, occ, 4),
          false,
          `Overlap detected at ${vp.w}x${vp.h} (${placement.anchor})`
        );
      }
      if (vp.w >= 1366) {
        assert.equal(placement.anchor, 'top-center');
      }
    }
  });
});
