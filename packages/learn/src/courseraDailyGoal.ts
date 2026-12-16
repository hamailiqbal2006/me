/**
 * Pure daily-goal engine. No network requests, browser access or persistence.
 * Activity timestamps are UTC milliseconds; day bounds are supplied by the
 * timezone-aware caller. Estimated activity is not verified video playback.
 */
export interface LearningActivityInterval {
  readonly courseId: string;
  readonly startMs: number;
  readonly endMs: number;
}

export interface LearningActivitySample {
  readonly courseId: string | null;
  readonly contextId: string;
  readonly wallMs: number;
  readonly monotonicMs: number;
  readonly eligible: boolean;
}

/** A context ID must change on focus/tab/idle transitions and tracker restarts. */
export function estimateLearningInterval(
  previous: LearningActivitySample,
  current: LearningActivitySample,
  maxGapMs = 45_000,
): LearningActivityInterval | null {
  if (!previous.eligible || !current.eligible || !current.courseId ||
      previous.courseId !== current.courseId || !current.contextId ||
      previous.contextId !== current.contextId) return null;
  const elapsed = current.monotonicMs - previous.monotonicMs;
  const wallElapsed = current.wallMs - previous.wallMs;
  if (![previous.wallMs, current.wallMs, previous.monotonicMs, current.monotonicMs,
    maxGapMs].every(Number.isFinite) || elapsed <= 0 || wallElapsed <= 0 ||
    maxGapMs <= 0 || elapsed > maxGapMs || wallElapsed > maxGapMs ||
    Math.abs(wallElapsed - elapsed) > 1000) return null;
  // Conservatively count the shorter duration if the clocks differ slightly.
  return {
    courseId: current.courseId,
    startMs: current.wallMs - Math.min(elapsed, wallElapsed),
    endMs: current.wallMs,
  };
}

export type LearningDailyGoalStatus = 'not_started' | 'in_progress' | 'completed';

export function calculateLearningDailyGoal(input: {
  readonly courseId: string;
  readonly dayStartMs: number;
  readonly dayEndMs: number;
  readonly goalSeconds: number;
  readonly intervals: readonly LearningActivityInterval[];
}): {
  readonly studiedSeconds: number;
  readonly remainingSeconds: number;
  readonly progressPercent: number;
  readonly status: LearningDailyGoalStatus;
} {
  const { courseId, dayStartMs, dayEndMs, goalSeconds, intervals } = input;
  if (!courseId || !Number.isSafeInteger(dayStartMs) || !Number.isSafeInteger(dayEndMs) ||
      dayEndMs <= dayStartMs || !Number.isSafeInteger(goalSeconds) || goalSeconds <= 0) {
    throw new RangeError('Invalid daily learning goal or day bounds.');
  }
  const clipped = intervals
    .filter(i => i.courseId === courseId && Number.isFinite(i.startMs) &&
      Number.isFinite(i.endMs) && i.endMs > i.startMs)
    .map(i => ({ start: Math.max(dayStartMs, i.startMs), end: Math.min(dayEndMs, i.endMs) }))
    .filter(i => i.end > i.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  let totalMs = 0;
  let start = 0;
  let end = 0;
  for (const interval of clipped) {
    if (interval.start > end || end === start) {
      totalMs += end - start;
      start = interval.start;
      end = interval.end;
    } else {
      end = Math.max(end, interval.end);
    }
  }
  totalMs += end - start;
  const studiedSeconds = Math.floor(totalMs / 1000);
  const remainingSeconds = Math.max(0, goalSeconds - studiedSeconds);
  return {
    studiedSeconds,
    remainingSeconds,
    progressPercent: Math.min(100, Math.floor(studiedSeconds / goalSeconds * 100)),
    status: remainingSeconds === 0 ? 'completed' : studiedSeconds > 0 ? 'in_progress' : 'not_started',
  };
}
