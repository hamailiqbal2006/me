import type {
  AssessmentRewardInput,
  CourseAbandonmentPenaltyInput,
  CourseCompletionRewardInput,
  CustomChallengeRewardInput,
  InactivityDayEvaluationInput,
  LocalDateString,
  MissedCommitmentPenaltyInput,
  ProtectedReason,
  ProtectedWindowRule,
  StandaloneTaskRewardInput,
  TimeActivityRewardInput,
} from '@me/contracts';

export const PROGRESSION_POLICY_LIMITS = {
  ordinaryDailyCapXp: 250,
  taskRewardXp: 10,
  taskDailyMaxCount: 5,
  taskDailyMaxXp: 50,
  timeXpPerMinute: 1,
  timeDailyMaxXp: 120,
  revisionDailyMaxXp: 20,
  assessmentPassXp: 20,
  assessmentHighScoreXp: 30,
  assessmentHighScoreThreshold: 90,
  assessmentDailyMaxCount: 2,
  courseCompletionXp: 100,

  missedCommitmentPenaltyXp: 10,
  missedCommitmentDailyMaxXp: 30,
  missedCommitmentGraceHours: 24,
  courseAbandonmentPenaltyXp: 50,
  inactivityTier1Days: 2, // Days 1-2: 0 XP
  inactivityTier2MaxDays: 6, // Days 3-6: 40 XP/day
  inactivityTier2PenaltyXp: 40,
  inactivityTier3PenaltyXp: 60, // Day 7+: 60 XP/day
  dailyMaxPenaltyXp: 60,
  rolling7DayMaxPenaltyXp: 250,
} as const;

const PROTECTED_REASONS = new Set<string>([
  'planned_rest',
  'illness',
  'emergency',
  'approved_reschedule',
  'vacation',
  'recovery_plan',
]);

export function isValidLocalDate(localDate: LocalDateString): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(localDate)) return false;
  const [y, m, d] = localDate.split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d);
  const parsed = new Date(utc);
  return (
    parsed.getUTCFullYear() === y &&
    parsed.getUTCMonth() === m - 1 &&
    parsed.getUTCDate() === d
  );
}

/**
 * Civil calendar day index (days since 1970-01-01) immune to DST offsets.
 */
export function localDateToEpochDay(localDate: LocalDateString): number {
  if (!isValidLocalDate(localDate)) {
    throw new RangeError(`Invalid YYYY-MM-DD localDate: ${localDate}`);
  }
  const [y, m, d] = localDate.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

export function epochDayToLocalDate(epochDay: number): LocalDateString {
  const d = new Date(epochDay * 86_400_000);
  const year = String(d.getUTCFullYear()).padStart(4, '0');
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysToLocalDate(localDate: LocalDateString, deltaDays: number): LocalDateString {
  return epochDayToLocalDate(localDateToEpochDay(localDate) + deltaDays);
}

export function isProtectedReason(reason: ProtectedReason | string | undefined): boolean {
  return Boolean(reason && reason !== 'none' && PROTECTED_REASONS.has(reason));
}

export function isDateInProtectedWindows(
  localDate: LocalDateString,
  windows: readonly ProtectedWindowRule[]
): ProtectedWindowRule | null {
  for (const w of windows) {
    if (localDate >= w.startDate && localDate <= w.endDate) {
      return w;
    }
  }
  return null;
}

/**
 * Compute how many seconds of [startMs, endMs] overlap with previously rewarded UTC intervals.
 */
export function computeIntervalOverlapSeconds(
  startMs: number,
  endMs: number,
  existingIntervals: ReadonlyArray<readonly [number, number]>
): number {
  if (endMs <= startMs) return 0;
  let overlapMs = 0;
  for (const [eStart, eEnd] of existingIntervals) {
    const s = Math.max(startMs, eStart);
    const e = Math.min(endMs, eEnd);
    if (e > s) {
      overlapMs += e - s;
    }
  }
  return Math.min(Math.floor((endMs - startMs) / 1000), Math.floor(overlapMs / 1000));
}

/**
 * Evaluate standalone task base XP eligibility (excluding subtask proliferation and invalid status).
 */
export function evaluateStandaloneTaskEligibility(input: StandaloneTaskRewardInput): {
  eligible: boolean;
  eligibleXp: number;
  rejectionReason?: string;
} {
  if (!input.xpEligible) {
    return { eligible: false, eligibleXp: 0, rejectionReason: 'TASK_NOT_XP_ELIGIBLE' };
  }
  if (input.parentTaskId) {
    return {
      eligible: false,
      eligibleXp: 0,
      rejectionReason: 'SUBTASK_PROLIFERATION_BLOCKED',
    };
  }
  if (input.statusBeforeCompletion === 'completed' || input.statusBeforeCompletion === 'cancelled') {
    return {
      eligible: false,
      eligibleXp: 0,
      rejectionReason: 'INVALID_PRE_COMPLETION_STATUS',
    };
  }
  return { eligible: true, eligibleXp: PROGRESSION_POLICY_LIMITS.taskRewardXp };
}

/**
 * Evaluate time-based Learning, Focus, or Revision XP eligibility while removing overlap,
 * paused time, idle time, known advertisement stalls, and unverified video skips.
 */
export function evaluateTimeActivityEligibility(
  input: TimeActivityRewardInput,
  existingIntervals: ReadonlyArray<readonly [number, number]>,
  alreadyRewardedSegmentIdentities: ReadonlySet<string>
): {
  eligible: boolean;
  eligibleXp: number;
  qualifiedMinutes: number;
  intervalBoundsMs: readonly [number, number] | null;
  rejectionReason?: string;
} {
  if (!input.isEligible) {
    return {
      eligible: false,
      eligibleXp: 0,
      qualifiedMinutes: 0,
      intervalBoundsMs: null,
      rejectionReason: 'ACTIVITY_NOT_ELIGIBLE',
    };
  }

  if (input.segmentIdentity && alreadyRewardedSegmentIdentities.has(input.segmentIdentity)) {
    return {
      eligible: false,
      eligibleXp: 0,
      qualifiedMinutes: 0,
      intervalBoundsMs: null,
      rejectionReason: 'DUPLICATE_SEGMENT_REPLAY_BLOCKED',
    };
  }

  const startMs = Date.parse(input.intervalStartUtc);
  const endMs = Date.parse(input.intervalEndUtc);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return {
      eligible: false,
      eligibleXp: 0,
      qualifiedMinutes: 0,
      intervalBoundsMs: null,
      rejectionReason: 'INVALID_TIME_INTERVAL',
    };
  }

  const rawSeconds = Math.floor((endMs - startMs) / 1000);
  const overlapSeconds = computeIntervalOverlapSeconds(startMs, endMs, existingIntervals);
  const nonOverlapSeconds = Math.max(0, rawSeconds - overlapSeconds);

  if (nonOverlapSeconds === 0) {
    return {
      eligible: false,
      eligibleXp: 0,
      qualifiedMinutes: 0,
      intervalBoundsMs: null,
      rejectionReason: 'OVERLAPPING_INTERVAL_REJECTED',
    };
  }

  const paused = Math.max(0, Math.floor(input.pausedSeconds));
  const idle = Math.max(0, Math.floor(input.idleSeconds));
  const adStall = Math.max(0, Math.floor(input.knownAdSeconds ?? 0));
  const activeSeconds = Math.max(0, nonOverlapSeconds - paused - idle - adStall);

  // Guard against video scrubbing/skipping: cannot exceed verified monotonic content seconds
  const verifiedContentSec =
    input.verifiedContentSeconds !== undefined
      ? Math.max(0, Math.floor(input.verifiedContentSeconds))
      : activeSeconds;

  const qualifiedSeconds = Math.min(activeSeconds, verifiedContentSec);
  const qualifiedMinutes = Math.floor(qualifiedSeconds / 60);

  if (qualifiedMinutes <= 0) {
    return {
      eligible: false,
      eligibleXp: 0,
      qualifiedMinutes: 0,
      intervalBoundsMs: null,
      rejectionReason: 'INSUFFICIENT_QUALIFIED_MINUTES',
    };
  }

  return {
    eligible: true,
    eligibleXp: qualifiedMinutes * PROGRESSION_POLICY_LIMITS.timeXpPerMinute,
    qualifiedMinutes,
    intervalBoundsMs: [startMs, endMs],
  };
}

/**
 * Evaluate assessment passing / >=90% non-stacking XP eligibility.
 */
export function evaluateAssessmentEligibility(
  input: AssessmentRewardInput,
  priorAwardedForAssessmentXp: number
): {
  eligible: boolean;
  targetTotalXp: number;
  eligibleDeltaXp: number;
  rejectionReason?: string;
} {
  if (input.mode === 'practice') {
    return {
      eligible: false,
      targetTotalXp: 0,
      eligibleDeltaXp: 0,
      rejectionReason: 'PRACTICE_ATTEMPT_NO_XP',
    };
  }

  const meetsScoreThreshold = input.scorePercent >= input.passThresholdPercent;
  if (!input.passed || !meetsScoreThreshold) {
    return {
      eligible: false,
      targetTotalXp: 0,
      eligibleDeltaXp: 0,
      rejectionReason: 'ASSESSMENT_FAILED',
    };
  }

  const targetTotalXp =
    input.scorePercent >= PROGRESSION_POLICY_LIMITS.assessmentHighScoreThreshold
      ? PROGRESSION_POLICY_LIMITS.assessmentHighScoreXp
      : PROGRESSION_POLICY_LIMITS.assessmentPassXp;

  const delta = Math.max(0, targetTotalXp - priorAwardedForAssessmentXp);
  if (delta === 0) {
    return {
      eligible: false,
      targetTotalXp,
      eligibleDeltaXp: 0,
      rejectionReason: 'ASSESSMENT_ALREADY_REWARDED',
    };
  }

  return { eligible: true, targetTotalXp, eligibleDeltaXp: delta };
}

/**
 * Evaluate one-time Course Completion reward eligibility.
 */
export function evaluateCourseCompletionEligibility(
  input: CourseCompletionRewardInput,
  alreadyRewardedCourseKeys: ReadonlySet<string>
): {
  eligible: boolean;
  eligibleXp: number;
  courseIdentityKey: string;
  rejectionReason?: string;
} {
  const courseIdentityKey = `course:${input.courseFingerprint || input.courseId}`;
  if (alreadyRewardedCourseKeys.has(courseIdentityKey)) {
    return {
      eligible: false,
      eligibleXp: 0,
      courseIdentityKey,
      rejectionReason: 'COURSE_ALREADY_REWARDED',
    };
  }
  if (!input.allRequiredSessionsCompleted) {
    return {
      eligible: false,
      eligibleXp: 0,
      courseIdentityKey,
      rejectionReason: 'INCOMPLETE_COURSE_SESSIONS',
    };
  }
  if (input.requiresFinalAssessment && !input.finalAssessmentPassed) {
    return {
      eligible: false,
      eligibleXp: 0,
      courseIdentityKey,
      rejectionReason: 'FINAL_ASSESSMENT_NOT_PASSED',
    };
  }
  return {
    eligible: true,
    eligibleXp: PROGRESSION_POLICY_LIMITS.courseCompletionXp,
    courseIdentityKey,
  };
}

/**
 * Extension hook for custom personal challenges (specific formulas balanced in Phase 02.3).
 */
export function evaluateCustomChallengeEligibility(input: CustomChallengeRewardInput): {
  eligible: boolean;
  eligibleXp: number;
  rejectionReason?: string;
} {
  if (!input.approvedByRule) {
    return {
      eligible: false,
      eligibleXp: 0,
      rejectionReason: 'CHALLENGE_POLICY_DEFERRED_PHASE_02_3',
    };
  }
  const clean = Math.max(0, Math.floor(input.proposedXp));
  return clean > 0
    ? { eligible: true, eligibleXp: clean }
    : { eligible: false, eligibleXp: 0, rejectionReason: 'NON_POSITIVE_CHALLENGE_XP' };
}

/**
 * Evaluate missed commitment penalty respecting 24h grace, Faith/PrivateHabit immunity, and protected reasons.
 */
export function evaluateMissedCommitmentPenaltyEligibility(
  input: MissedCommitmentPenaltyInput,
  windows: readonly ProtectedWindowRule[],
  trackingStartedAtUtc?: string
): {
  eligible: boolean;
  eligiblePenaltyXp: number;
  rejectionReason?: string;
} {
  if (input.sourceDomain === 'faith') {
    return { eligible: false, eligiblePenaltyXp: 0, rejectionReason: 'FAITH_NON_PUNITIVE' };
  }
  if (input.sourceDomain === 'private_habit') {
    if (input.isHighlySensitiveHabit || !input.privateHabitOptedIntoScoring) {
      return { eligible: false, eligiblePenaltyXp: 0, rejectionReason: 'PRIVATE_HABIT_PROTECTED' };
    }
  }
  if (input.completed || !input.explicitlyScheduled || input.hasActiveRecoveryPlan) {
    return { eligible: false, eligiblePenaltyXp: 0, rejectionReason: 'COMMITMENT_EXCUSED_OR_COMPLETED' };
  }
  if (isProtectedReason(input.protectedReason) || isDateInProtectedWindows(input.localDate, windows)) {
    return { eligible: false, eligiblePenaltyXp: 0, rejectionReason: 'PROTECTED_REASON_ACTIVE' };
  }

  const deadlineMs = Date.parse(input.deadlineUtc);
  const evalMs = Date.parse(input.evaluatedAtUtc);
  if (!Number.isFinite(deadlineMs) || !Number.isFinite(evalMs)) {
    return { eligible: false, eligiblePenaltyXp: 0, rejectionReason: 'INVALID_PENALTY_TIMESTAMPS' };
  }
  if (trackingStartedAtUtc) {
    const trackMs = Date.parse(trackingStartedAtUtc);
    if (Number.isFinite(trackMs) && deadlineMs < trackMs) {
      return { eligible: false, eligiblePenaltyXp: 0, rejectionReason: 'PRE_TRACKING_HISTORY_EXEMPT' };
    }
  }

  const graceEndsMs = deadlineMs + PROGRESSION_POLICY_LIMITS.missedCommitmentGraceHours * 3_600_000;
  if (evalMs < graceEndsMs) {
    return { eligible: false, eligiblePenaltyXp: 0, rejectionReason: 'GRACE_WINDOW_ACTIVE' };
  }

  return {
    eligible: true,
    eligiblePenaltyXp: PROGRESSION_POLICY_LIMITS.missedCommitmentPenaltyXp,
  };
}

/**
 * Evaluate explicit Course Abandonment penalty (-50 XP).
 */
export function evaluateCourseAbandonmentPenaltyEligibility(
  input: CourseAbandonmentPenaltyInput,
  windows: readonly ProtectedWindowRule[],
  trackingStartedAtUtc?: string
): {
  eligible: boolean;
  eligiblePenaltyXp: number;
  rejectionReason?: string;
} {
  if (
    !input.explicitlyAbandoned ||
    input.pausedOrLegitimatelyDiscontinued ||
    input.hasApprovedRecoveryOrReschedule
  ) {
    return { eligible: false, eligiblePenaltyXp: 0, rejectionReason: 'LEGITIMATE_COURSE_TRANSITION' };
  }
  if (isProtectedReason(input.protectedReason) || isDateInProtectedWindows(input.localDate, windows)) {
    return { eligible: false, eligiblePenaltyXp: 0, rejectionReason: 'PROTECTED_REASON_ACTIVE' };
  }
  if (trackingStartedAtUtc) {
    const actMs = Date.parse(input.effectiveActivityUtc);
    const trackMs = Date.parse(trackingStartedAtUtc);
    if (Number.isFinite(actMs) && Number.isFinite(trackMs) && actMs < trackMs) {
      return { eligible: false, eligiblePenaltyXp: 0, rejectionReason: 'PRE_TRACKING_HISTORY_EXEMPT' };
    }
  }
  return {
    eligible: true,
    eligiblePenaltyXp: PROGRESSION_POLICY_LIMITS.courseAbandonmentPenaltyXp,
  };
}

/**
 * Compute consecutive unplanned inactivity deduction from current unexcused streak length.
 */
export function computeInactivityPenaltyForStreak(consecutiveUnexcusedDays: number): number {
  if (consecutiveUnexcusedDays <= PROGRESSION_POLICY_LIMITS.inactivityTier1Days) return 0;
  if (consecutiveUnexcusedDays <= PROGRESSION_POLICY_LIMITS.inactivityTier2MaxDays) {
    return PROGRESSION_POLICY_LIMITS.inactivityTier2PenaltyXp;
  }
  return PROGRESSION_POLICY_LIMITS.inactivityTier3PenaltyXp;
}

export function evaluateInactivityDayTransition(
  input: InactivityDayEvaluationInput,
  currentConsecutiveUnexcusedDays: number,
  windows: readonly ProtectedWindowRule[],
  trackingStartedAtUtc?: string
): {
  nextStreakDays: number;
  eligiblePenaltyXp: number;
  rejectionReason?: string;
} {
  if (trackingStartedAtUtc) {
    const evalMs = Date.parse(input.evaluatedAtUtc);
    const trackMs = Date.parse(trackingStartedAtUtc);
    if (Number.isFinite(evalMs) && Number.isFinite(trackMs) && evalMs < trackMs) {
      return {
        nextStreakDays: currentConsecutiveUnexcusedDays,
        eligiblePenaltyXp: 0,
        rejectionReason: 'PRE_TRACKING_HISTORY_EXEMPT',
      };
    }
  }

  // Qualifying progress resets inactivity streak completely
  if (input.hasQualifyingProgress) {
    return { nextStreakDays: 0, eligiblePenaltyXp: 0 };
  }

  // Planned rest, vacation, illness, emergency, active recovery, or non-commitment day preserves streak without penalty
  if (
    !input.isEligibleCommitmentDay ||
    input.isVacationMode ||
    input.hasApprovedRecoveryPlan ||
    isProtectedReason(input.protectedReason) ||
    isDateInProtectedWindows(input.localDate, windows)
  ) {
    return {
      nextStreakDays: currentConsecutiveUnexcusedDays,
      eligiblePenaltyXp: 0,
      rejectionReason: 'PROTECTED_OR_NON_COMMITMENT_DAY',
    };
  }

  const nextStreakDays = currentConsecutiveUnexcusedDays + 1;
  return {
    nextStreakDays,
    eligiblePenaltyXp: computeInactivityPenaltyForStreak(nextStreakDays),
  };
}
