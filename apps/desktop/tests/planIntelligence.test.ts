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
    actualElapsedSec: 0,
    verifiedCoverageSec: 0,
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
  assert.equal(result.trend.direction, 'insufficient');
  assert.equal(result.duration.trackedActivities, 0);
  assert.equal(result.workload.activeDays, 0);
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

test('recent habit trend compares two periods only when both have enough outcomes', () => {
  const now = new Date(2026, 11, 14, 23, 0, 0);
  const previousDays = [18, 19, 20, 21].map((day) => new Date(2026, 10, day));
  const recentDays = [10, 11, 12, 13].map((day) => new Date(2026, 11, day));
  const items = [
    ...previousDays.map((day, index) => makeItem('previous-' + index, day, 19, index === 0)),
    ...recentDays.map((day, index) => makeItem('recent-' + index, day, 19, index !== 0)),
  ];
  const result = analyzeRoutine(items, now.getTime());
  assert.equal(result.trend.direction, 'improving');
  assert.equal(result.trend.previousRate, 25);
  assert.equal(result.trend.recentRate, 75);
  assert.equal(result.trend.deltaPoints, 50);
});

test('duration intelligence compares tracked time with planned time using medians', () => {
  const now = new Date(2026, 11, 14, 23, 0, 0);
  const days = [10, 11, 12].map((day) => new Date(2026, 11, day));
  const items = days.map((day, index) => {
    const item = makeItem('tracked-' + index, day, 19, true);
    item.actualElapsedSec = 60 * 60;
    return item;
  });
  const result = analyzeRoutine(items, now.getTime());
  assert.equal(result.duration.trackedActivities, 3);
  assert.equal(result.duration.medianPlannedMinutes, 30);
  assert.equal(result.duration.medianActualMinutes, 60);
  assert.equal(result.duration.medianRatio, 2);
  assert.match(result.duration.recommendation ?? '', /time buffer/);
});

test('learning duration comparison excludes the reserved exam block', () => {
  const now = new Date(2026, 11, 14, 23, 0, 0);
  const days = [10, 11, 12].map((day) => new Date(2026, 11, day));
  const items = days.map((day, index) => {
    const item = makeItem('learn-' + index, day, 19, true);
    item.courseId = 'course';
    item.sessionId = 'session-' + index;
    item.lectureEndSec = item.startSec + 30 * 60;
    item.endSec = item.startSec + 45 * 60;
    item.actualElapsedSec = 30 * 60;
    return item;
  });
  const result = analyzeRoutine(items, now.getTime());
  assert.equal(result.duration.medianPlannedMinutes, 30);
  assert.equal(result.duration.medianActualMinutes, 30);
  assert.equal(result.duration.recommendation, null);
});

test('workload intelligence flags concentrated days only after five active days', () => {
  const now = new Date(2026, 11, 14, 23, 0, 0);
  const days = [3, 4, 5, 6, 7].map((day) => new Date(2026, 11, day));
  const items = days.map((day, index) => {
    const item = makeItem('load-' + index, day, 10, true);
    item.endSec = item.startSec + (index === 4 ? 240 : 60) * 60;
    return item;
  });
  const result = analyzeRoutine(items, now.getTime());
  assert.equal(result.workload.activeDays, 5);
  assert.equal(result.workload.medianPlannedMinutes, 60);
  assert.equal(result.workload.peakPlannedMinutes, 240);
  assert.match(result.workload.recommendation ?? '', /lighter days/);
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
  const partial: PlanItem = {
    ...makeItem('partial', new Date(2026, 11, 14), 10, true),
    courseraSessionStatus: 'partial',
    courseraTargetAchieved: false,
  };
  assert.equal(planItemStatus(completed, now), 'completed');
  assert.equal(planItemStatus(partial, now), 'partial');
  assert.equal(planItemStatus(missed, now), 'missed');
  assert.equal(planItemStatus(active, now), 'in-progress');
  const routineResult = analyzeRoutine([partial], now + 7200_000);
  assert.equal(routineResult.completed, 0);
  assert.equal(routineResult.missed, 0);
});
