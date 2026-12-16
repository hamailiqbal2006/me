import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateLearningDailyGoal, estimateLearningInterval } from '../src/courseraDailyGoal.ts';

describe('Learning daily goal engine', () => {
  const base = { courseId: 'c1', dayStartMs: 0, dayEndMs: 86_400_000, goalSeconds: 3600 };
  const interval = (startMs: number, endMs: number, courseId = 'c1') => ({ courseId, startMs, endMs });

  it('calculates 42 minutes of a 60-minute goal', () => {
    assert.deepEqual(calculateLearningDailyGoal({ ...base, intervals: [interval(0, 2_520_000)] }), {
      studiedSeconds: 2520, remainingSeconds: 1080, progressPercent: 70, status: 'in_progress',
    });
  });
  it('deduplicates overlapping activity and ignores other courses', () => {
    const result = calculateLearningDailyGoal({ ...base, intervals: [
      interval(0, 1_800_000), interval(0, 1_800_000), interval(900_000, 3_600_000),
      interval(3_600_000, 7_200_000, 'c2'),
    ] });
    assert.equal(result.studiedSeconds, 3600);
    assert.equal(result.status, 'completed');
  });
  it('clips intervals crossing either day boundary', () => {
    const result = calculateLearningDailyGoal({ ...base, intervals: [
      interval(-60_000, 60_000), interval(86_340_000, 86_460_000),
    ] });
    assert.equal(result.studiedSeconds, 120);
  });
  it('keeps extra time and never displays premature completion', () => {
    assert.equal(calculateLearningDailyGoal({ ...base, intervals: [interval(0, 3_599_000)] }).progressPercent, 99);
    const result = calculateLearningDailyGoal({ ...base, intervals: [interval(0, 4_500_000)] });
    assert.equal(result.studiedSeconds, 4500);
    assert.equal(result.remainingSeconds, 0);
    assert.equal(result.progressPercent, 100);
  });
  it('rejects invalid targets and ignores malformed intervals', () => {
    assert.throws(() => calculateLearningDailyGoal({ ...base, goalSeconds: 0, intervals: [] }), RangeError);
    assert.equal(calculateLearningDailyGoal({ ...base, intervals: [
      interval(1000, 0), interval(NaN, 10_000),
    ] }).status, 'not_started');
  });
});

describe('Conservative study activity estimation', () => {
  const previous = { courseId: 'c1', contextId: 'a', wallMs: 100_000, monotonicMs: 1000, eligible: true };
  const current = { ...previous, wallMs: 130_000, monotonicMs: 31_000 };
  it('accepts a continuous eligible sample pair', () => {
    assert.deepEqual(estimateLearningInterval(previous, current), { courseId: 'c1', startMs: 100_000, endMs: 130_000 });
  });
  it('does not count focus loss, idle, course switches or context transitions', () => {
    assert.equal(estimateLearningInterval(previous, { ...current, eligible: false }), null);
    assert.equal(estimateLearningInterval(previous, { ...current, courseId: 'c2' }), null);
    assert.equal(estimateLearningInterval(previous, { ...current, contextId: 'b' }), null);
  });
  it('does not credit a sleep gap, clock jump or duplicate sample', () => {
    assert.equal(estimateLearningInterval(previous, { ...current, wallMs: 200_000, monotonicMs: 101_000 }), null);
    assert.equal(estimateLearningInterval(previous, { ...current, wallMs: 140_000 }), null);
    assert.equal(estimateLearningInterval(previous, previous), null);
  });
});
