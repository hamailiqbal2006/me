import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeRoutine, planItemStatus } from '../src/plan/planIntelligence.ts';
import type { PlanItem } from '../src/plan/planApi.ts';

function makeItem(id: string, date: Date, hour: number, completed: boolean): PlanItem {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, 0, 0);
  const startSec = Math.floor(start.getTime() / 1000);
  return {
    id,
    title: id,
    category: 'Personal',
    startSec,
    endSec: startSec + 30 * 60,
    seriesId: null,
    completed,
    courseId: null,
    sessionId: null,
    state: null,
    lectureEndSec: null,
  };
}

test('routine intelligence waits for evidence before claiming a pattern', () => {
  const now = new Date(2026, 11, 14, 23, 0, 0).getTime();
  const result = analyzeRoutine([], now);
  assert.equal(result.confidence, 'learning');
  assert.equal(result.observations, 0);
  assert.equal(result.completionRate, null);
  assert.equal(result.bestWindow, null);
  assert.equal(result.recommendation, null);
  assert.match(result.message, /No routine setup is required/);
});

test('routine intelligence identifies reliable and weak local-time windows', () => {
  const nowDate = new Date(2026, 11, 14, 23, 0, 0);
  const dates = [8, 9, 10, 11, 12, 13, 14].map((day) => new Date(2026, 11, day));
  const items = [
    ...dates.slice(0, 4).map((day, index) => makeItem('evening-' + index, day, 19, true)),
    ...dates.slice(0, 4).map((day, index) => makeItem('late-' + index, day, 22, false)),
  ];
  const result = analyzeRoutine(items, nowDate.getTime());
  assert.equal(result.observations, 8);
  assert.equal(result.completed, 4);
  assert.equal(result.missed, 4);
  assert.equal(result.bestWindow?.label, '6–9 PM');
  assert.equal(result.bestWindow?.completionRate, 100);
  assert.equal(result.weakestWindow?.label, '9 PM–12 AM');
  assert.match(result.recommendation ?? '', /flexible activities/);
});

test('future, active and older-than-window activities do not become learning outcomes', () => {
  const now = new Date(2026, 11, 14, 12, 0, 0).getTime();
  const future = makeItem('future', new Date(2026, 11, 15), 19, false);
  const active = makeItem('active', new Date(2026, 11, 14), 11, false);
  active.endSec = Math.floor(now / 1000) + 3600;
  const old = makeItem('old', new Date(2026, 9, 1), 19, true);
  const result = analyzeRoutine([future, active, old], now);
  assert.equal(result.observations, 0);
});

test('status classification distinguishes completed, missed and currently running activities', () => {
  const now = new Date(2026, 11, 14, 12, 0, 0).getTime();
  const completed = makeItem('completed', new Date(2026, 11, 14), 9, true);
  const missed = makeItem('missed', new Date(2026, 11, 13), 9, false);
  const active = makeItem('active', new Date(2026, 11, 14), 11, false);
  active.endSec = Math.floor(now / 1000) + 3600;
  assert.equal(planItemStatus(completed, now), 'completed');
  assert.equal(planItemStatus(missed, now), 'missed');
  assert.equal(planItemStatus(active, now), 'in-progress');
});
