import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPredictiveSchedule } from '../src/plan/predictiveScheduling.ts';
import type { PlanItem } from '../src/plan/planApi.ts';

function makeItem(
  id: string,
  date: Date,
  hour: number,
  completed: boolean,
  durationMinutes = 30,
): PlanItem {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, 0, 0);
  const startSec = Math.floor(start.getTime() / 1000);
  return {
    id,
    title: id,
    category: 'Personal',
    startSec,
    endSec: startSec + durationMinutes * 60,
    seriesId: null,
    completed,
    courseId: null,
    sessionId: null,
    state: completed ? 'completed' : 'missed',
    lectureEndSec: null,
    actualElapsedSec: 0,
    verifiedCoverageSec: 0,
  };
}

function makeUpcoming(id: string, date: Date, hour: number, durationMinutes: number, completed = false): PlanItem {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, 0, 0);
  const startSec = Math.floor(start.getTime() / 1000);
  return {
    id,
    title: id,
    category: 'Personal',
    startSec,
    endSec: startSec + durationMinutes * 60,
    seriesId: null,
    completed,
    courseId: null,
    sessionId: null,
    state: completed ? 'completed' : null,
    lectureEndSec: null,
    actualElapsedSec: 0,
    verifiedCoverageSec: 0,
  };
}

test('forecast stays honest when ME has no history and still finds calendar openings', () => {
  const now = new Date(2026, 11, 14, 12, 0, 0).getTime();
  const result = buildPredictiveSchedule([], [], now, 60);
  assert.equal(result.confidence, 'learning');
  assert.equal(result.observations, 0);
  assert.equal(result.typicalCompletedMinutes, null);
  assert.equal(result.days.length, 7);
  assert.equal(result.slots.length, 3);
  assert.ok(result.slots.every((slot) => slot.score === null && slot.evidence === 'availability'));
  assert.equal(new Set(result.slots.map((slot) => slot.dateKey)).size, result.slots.length);
});

test('forecast ranks open slots using proven time-of-day completion patterns', () => {
  const now = new Date(2026, 11, 14, 12, 0, 0);
  const dates = [4, 5, 6, 7].map((day) => new Date(2026, 11, day));
  const history = [
    ...dates.map((day, index) => makeItem('evening-' + index, day, 18, true)),
    ...dates.map((day, index) => makeItem('morning-' + index, day, 9, false)),
  ];
  const result = buildPredictiveSchedule(history, [], now.getTime(), 60);
  assert.equal(result.slots.length, 3);
  assert.equal(result.slots[0].score, 100);
  assert.equal(new Date(result.slots[0].startSec * 1000).getHours(), 18);
  assert.match(result.slots[0].reason, /completed 100% of the time/);
});

test('forecast never recommends a slot that overlaps an upcoming commitment', () => {
  const now = new Date(2026, 11, 14, 12, 0, 0);
  const busy = makeUpcoming('busy', new Date(2026, 11, 15), 8, 180);
  const result = buildPredictiveSchedule([], [busy], now.getTime(), 60);
  assert.ok(result.slots.every((slot) => slot.startSec >= busy.endSec || slot.endSec <= busy.startSec));
});

test('forecast excludes completed future blocks from availability conflicts', () => {
  const now = new Date(2026, 11, 14, 23, 30, 0);
  const completed = makeUpcoming('already-done', new Date(2026, 11, 15), 8, 120, true);
  const result = buildPredictiveSchedule([], [completed], now.getTime(), 60);
  const firstDay = result.days[1];
  assert.equal(result.slots[0].dateKey, firstDay.dateKey);
  assert.equal(new Date(result.slots[0].startSec * 1000).getHours(), 8);
});

test('forecast flags unusually loaded days against a five-day completed baseline', () => {
  const now = new Date(2026, 11, 14, 12, 0, 0);
  const historicalDays = [20, 21, 22, 23, 24].map((day) => new Date(2026, 10, day));
  const history = historicalDays.map((day, index) => makeItem('baseline-' + index, day, 9, true, 60));
  const heavyDay = makeUpcoming('heavy', new Date(2026, 11, 15), 8, 240);
  const balancedDay = makeUpcoming('balanced', new Date(2026, 11, 16), 8, 60);
  const result = buildPredictiveSchedule(history, [heavyDay, balancedDay], now.getTime(), 60);
  assert.equal(result.typicalCompletedDays, 5);
  assert.equal(result.typicalCompletedMinutes, 60);
  assert.equal(result.days.find((day) => day.dateKey === '2026-12-15')?.load, 'heavy');
  assert.equal(result.days.find((day) => day.dateKey === '2026-12-16')?.load, 'balanced');
  assert.ok(!result.slots.some((slot) => slot.dateKey === '2026-12-15'));
});

test('forecast honours the selected focus duration and never suggests overlapping days twice', () => {
  const now = new Date(2026, 11, 14, 12, 0, 0);
  const result = buildPredictiveSchedule([], [], now.getTime(), 90);
  assert.ok(result.slots.every((slot) => slot.durationMinutes === 90));
  assert.ok(result.slots.every((slot) => slot.endSec - slot.startSec === 90 * 60));
  assert.equal(new Set(result.slots.map((slot) => slot.dateKey)).size, result.slots.length);
});

test('invalid focus duration safely falls back to sixty minutes', () => {
  const result = buildPredictiveSchedule([], [], new Date(2026, 11, 14, 12, 0, 0).getTime(), 999);
  assert.equal(result.durationMinutes, 60);
});
