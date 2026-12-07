import type {
  AssessmentRewardInput,
  CourseAbandonmentPenaltyInput,
  CourseCompletionRewardInput,
  CustomChallengeRewardInput,
  IanaTimezone,
  InactivityDayEvaluationInput,
  LocalDateString,
  MissedCommitmentPenaltyInput,
  ProgressionDomainEvent,
  ProgressionEventType,
  ProgressionPenaltyCategory,
  ProgressionRewardCategory,
  ProgressionStandingSnapshot,
  ProgressionTransactionRecord,
  ProgressionTransactionResult,
  ProtectedWindowRule,
  RewardEligibilityDecision,
  StandaloneTaskRewardInput,
  TimeActivityRewardInput,
  UtcIsoString,
} from '@me/contracts';
import {
  MAX_ACTIVE_XP,
  MAX_LEVEL,
  MIN_ACTIVE_XP,
  MIN_LEVEL,
  PROGRESSION_POLICY_VERSION,
  xpToLevelSnapshot,
} from './math.ts';
import {
  addDaysToLocalDate,
  evaluateAssessmentEligibility,
  evaluateCourseAbandonmentPenaltyEligibility,
  evaluateCourseCompletionEligibility,
  evaluateCustomChallengeEligibility,
  evaluateInactivityDayTransition,
  evaluateMissedCommitmentPenaltyEligibility,
  evaluateStandaloneTaskEligibility,
  evaluateTimeActivityEligibility,
  isValidLocalDate,
  PROGRESSION_POLICY_LIMITS,
  verifyRewardLocalDateMatchesUtc,
} from './policy.ts';

interface DailyBucket {
  ordinaryEarnedXp: number;
  taskCount: number;
  timeXp: number;
  revisionXp: number;
  assessmentCount: number;
  missedCommitmentPenaltyXp: number;
  inactivityPenaltyXp: number;
  schedulePenaltyAppliedXp: number;
  totalPenaltyAppliedXp: number;
}

interface RewardIdentityRecord {
  originalTxId: string;
  sourceIdentity: string;
  category: ProgressionRewardCategory;
  localDate: LocalDateString;
  currentlyHeldAppliedXp: number;
  lastReversedAppliedXp: number;
  state: 'active' | 'reversed';
  restorationCount: number;
}

export interface ProgressionLedgerOptions {
  trackingStartedAtUtc?: UtcIsoString;
  initialProtectedWindows?: ProtectedWindowRule[];
}

export class ProgressionLedger {
  private readonly transactions: ProgressionTransactionRecord[] = [];
  private readonly events: ProgressionDomainEvent[] = [];
  private readonly protectedWindows: ProtectedWindowRule[] = [];
  private readonly trackingStartedAtUtc?: UtcIsoString;

  private readonly processedIdempotencyKeys = new Map<string, ProgressionTransactionResult>();
  private readonly processedSourceEventIds = new Set<string>();
  private readonly dailyBuckets = new Map<LocalDateString, DailyBucket>();

  // Authoritative identity / anti-farming tracking
  private readonly rewardIdentities = new Map<string, RewardIdentityRecord>();
  private readonly rewardedTaskFingerprints = new Set<string>();
  private readonly rewardedSegmentIdentities = new Set<string>();
  private readonly awardedIntervalsByUtcDay = new Map<number, Array<readonly [number, number]>>();
  private readonly rewardedAssessmentIdsByDay = new Map<string, Set<string>>();
  private readonly assessmentAwardedById = new Map<string, number>();
  private readonly rewardedCourseKeys = new Set<string>();
  private readonly rewardedChallengeIds = new Set<string>();
  private readonly penalizedIdentities = new Set<string>();
  private readonly inactivityEvaluatedDates = new Set<LocalDateString>();

  // Standing state
  private activeXp = MIN_ACTIVE_XP;
  private currentLevel = MIN_LEVEL;
  private currentTierId = xpToLevelSnapshot(0).tierId;
  private currentTierIndex = xpToLevelSnapshot(0).tierIndex;

  private highestLevelReached = MIN_LEVEL;
  private highestTierId = xpToLevelSnapshot(0).tierId;
  private highestTierIndex = xpToLevelSnapshot(0).tierIndex;
  private highestActiveXpReached = MIN_ACTIVE_XP;

  private totalHistoricalEarnedXp = 0;
  private totalHistoricalPenaltyXp = 0;
  private promotionCount = 0;
  private demotionCount = 0;
  private recoveryCount = 0;
  private maxLevelReachedOnce = false;
  private consecutiveUnexcusedDays = 0;
  private seqCounter = 0;

  constructor(options: ProgressionLedgerOptions = {}) {
    this.trackingStartedAtUtc = options.trackingStartedAtUtc;
    if (options.initialProtectedWindows) {
      this.protectedWindows.push(...options.initialProtectedWindows);
    }
  }

  public addProtectedWindow(rule: ProtectedWindowRule): void {
    if (!this.protectedWindows.some((w) => w.id === rule.id)) {
      this.protectedWindows.push(rule);
    }
  }

  public getProtectedWindows(): readonly ProtectedWindowRule[] {
    return [...this.protectedWindows];
  }

  public getTransactions(): readonly ProgressionTransactionRecord[] {
    return [...this.transactions];
  }

  public getEvents(): readonly ProgressionDomainEvent[] {
    return [...this.events];
  }

  public getConsecutiveUnexcusedDays(): number {
    return this.consecutiveUnexcusedDays;
  }

  public getDailySummary(localDate: LocalDateString): Readonly<DailyBucket> {
    return { ...this.getOrCreateBucket(localDate) };
  }

  public getStanding(): ProgressionStandingSnapshot {
    const snap = xpToLevelSnapshot(this.activeXp);
    return {
      activeXp: snap.activeXp,
      level: snap.level,
      tierId: snap.tierId,
      tierIndex: snap.tierIndex,
      xpIntoCurrentLevel: snap.xpIntoCurrentLevel,
      xpRequiredForNextLevel: snap.xpRequiredForNextLevel,
      progressPercent: snap.progressPercent,
      isMaxLevel: snap.isMaxLevel,
      highestLevelReached: this.highestLevelReached,
      highestTierId: this.highestTierId,
      highestTierIndex: this.highestTierIndex,
      highestActiveXpReached: this.highestActiveXpReached,
      totalHistoricalEarnedXp: this.totalHistoricalEarnedXp,
      totalHistoricalPenaltyXp: this.totalHistoricalPenaltyXp,
      promotionCount: this.promotionCount,
      demotionCount: this.demotionCount,
      recoveryCount: this.recoveryCount,
      maxLevelReachedOnce: this.maxLevelReachedOnce,
      policyVersion: PROGRESSION_POLICY_VERSION,
    };
  }

  /**
   * 1. Standalone Scheduled Task Completion (+10 XP, max 5/day, anti-subtask & replay guard).
   */
  public recordTaskCompletion(input: StandaloneTaskRewardInput): ProgressionTransactionResult {
    const existing = this.checkDuplicate(input.idempotencyKey, input.sourceEventId);
    if (existing) return existing;

    const dateCheck = verifyRewardLocalDateMatchesUtc(
      input.effectiveActivityUtc,
      input.localDate,
      input.timezoneId
    );
    if (!dateCheck.valid) {
      return this.commitRejectedReward({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity: `task:${input.taskId}`,
        category: 'task_complete',
        requestedXp: PROGRESSION_POLICY_LIMITS.taskRewardXp,
        effectiveActivityUtc: input.effectiveActivityUtc,
        processedAtUtc: input.processedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Reward timestamp/timezone/localDate consistency check failed',
        eligibilityResult: 'rejected_ineligible',
        capOrRejectionReason: dateCheck.reason,
        associatedTaskId: input.taskId,
      });
    }

    const sourceIdentity = `task:${input.taskId}`;

    // Check if reversing/restoring existing completion for same taskId
    const prior = this.rewardIdentities.get(sourceIdentity);
    if (prior) {
      if (prior.state === 'reversed') {
        return this.restoreReversedRewardInternal(prior, {
          idempotencyKey: input.idempotencyKey,
          sourceEventId: input.sourceEventId,
          effectiveActivityUtc: input.effectiveActivityUtc,
          processedAtUtc: input.processedAtUtc,
          localDate: input.localDate,
          timezoneId: input.timezoneId,
        });
      }
      return this.commitRejectedReward({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: 'task_complete',
        requestedXp: PROGRESSION_POLICY_LIMITS.taskRewardXp,
        effectiveActivityUtc: input.effectiveActivityUtc,
        processedAtUtc: input.processedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Task reward already active',
        eligibilityResult: 'rejected_duplicate',
        capOrRejectionReason: 'DUPLICATE_TASK_REWARD',
        associatedTaskId: input.taskId,
      });
    }

    // Check deleted-and-recreated task accomplishment fingerprint
    const normalizedFingerprint = input.accomplishmentFingerprint?.trim();
    if (normalizedFingerprint && this.rewardedTaskFingerprints.has(normalizedFingerprint)) {
      return this.commitRejectedReward({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: 'task_complete',
        requestedXp: PROGRESSION_POLICY_LIMITS.taskRewardXp,
        effectiveActivityUtc: input.effectiveActivityUtc,
        processedAtUtc: input.processedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Accomplishment already rewarded previously',
        eligibilityResult: 'rejected_duplicate',
        capOrRejectionReason: 'ACCOMPLISHMENT_FINGERPRINT_DUPLICATE',
        associatedTaskId: input.taskId,
      });
    }

    const elig = evaluateStandaloneTaskEligibility(input);
    if (!elig.eligible) {
      return this.commitRejectedReward({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: 'task_complete',
        requestedXp: PROGRESSION_POLICY_LIMITS.taskRewardXp,
        effectiveActivityUtc: input.effectiveActivityUtc,
        processedAtUtc: input.processedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Task ineligible for XP reward',
        eligibilityResult: 'rejected_ineligible',
        capOrRejectionReason: elig.rejectionReason,
        associatedTaskId: input.taskId,
      });
    }

    const bucket = this.getOrCreateBucket(input.localDate);
    if (bucket.taskCount >= PROGRESSION_POLICY_LIMITS.taskDailyMaxCount) {
      return this.commitRejectedReward({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: 'task_complete',
        requestedXp: PROGRESSION_POLICY_LIMITS.taskRewardXp,
        effectiveActivityUtc: input.effectiveActivityUtc,
        processedAtUtc: input.processedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Daily standalone task reward limit (5/day) reached',
        eligibilityResult: 'rejected_category_cap',
        capOrRejectionReason: 'DAILY_TASK_LIMIT_5_REACHED',
        associatedTaskId: input.taskId,
      });
    }

    const res = this.commitPositiveReward({
      idempotencyKey: input.idempotencyKey,
      sourceEventId: input.sourceEventId,
      sourceIdentity,
      category: 'task_complete',
      requestedXp: PROGRESSION_POLICY_LIMITS.taskRewardXp,
      eligibleXp: elig.eligibleXp,
      effectiveActivityUtc: input.effectiveActivityUtc,
      processedAtUtc: input.processedAtUtc,
      localDate: input.localDate,
      timezoneId: input.timezoneId,
      reason: 'Standalone scheduled task completed',
      associatedTaskId: input.taskId,
      onGranted: (applied) => {
        bucket.taskCount += 1;
        if (normalizedFingerprint) {
          this.rewardedTaskFingerprints.add(normalizedFingerprint);
        }
        this.rewardIdentities.set(sourceIdentity, {
          originalTxId: '',
          sourceIdentity,
          category: 'task_complete',
          localDate: input.localDate,
          currentlyHeldAppliedXp: applied,
          lastReversedAppliedXp: 0,
          state: 'active',
          restorationCount: 0,
        });
      },
    });

    const savedRec = this.rewardIdentities.get(sourceIdentity);
    if (savedRec && !savedRec.originalTxId) {
      savedRec.originalTxId = res.transaction.id;
    }
    return res;
  }

  /**
   * Reverse a previously granted task completion reward without negative balance or cap inflation.
   */
  public reverseTaskCompletion(params: {
    idempotencyKey: string;
    sourceEventId: string;
    taskId: string;
    effectiveActivityUtc: UtcIsoString;
    processedAtUtc: UtcIsoString;
    timezoneId: IanaTimezone;
    reason?: string;
  }): ProgressionTransactionResult {
    const existing = this.checkDuplicate(params.idempotencyKey, params.sourceEventId);
    if (existing) return existing;

    const sourceIdentity = `task:${params.taskId}`;
    const record = this.rewardIdentities.get(sourceIdentity);

    if (!record || record.state === 'reversed') {
      return this.commitNoOpReversal({
        idempotencyKey: params.idempotencyKey,
        sourceEventId: params.sourceEventId,
        sourceIdentity,
        localDate: record?.localDate ?? params.effectiveActivityUtc.slice(0, 10),
        timezoneId: params.timezoneId,
        effectiveActivityUtc: params.effectiveActivityUtc,
        processedAtUtc: params.processedAtUtc,
        reason: params.reason ?? 'No active reward to reverse',
        eligibilityResult: 'rejected_ineligible',
        capOrRejectionReason: 'NO_ACTIVE_REWARD_FOR_REVERSAL',
        associatedTaskId: params.taskId,
      });
    }

    const previousActiveXp = this.activeXp;
    const requestedReversal = record.currentlyHeldAppliedXp;
    const actualReversed = Math.min(requestedReversal, this.activeXp);
    const resultingActiveXp = Math.max(MIN_ACTIVE_XP, previousActiveXp - actualReversed);
    const appliedDelta = resultingActiveXp - previousActiveXp; // negative or 0

    // Reconcile original civil day bucket accurately without creating extra daily allowance beyond what was removed
    const bucket = this.getOrCreateBucket(record.localDate);
    bucket.ordinaryEarnedXp = Math.max(0, bucket.ordinaryEarnedXp - actualReversed);

    record.currentlyHeldAppliedXp = 0;
    record.lastReversedAppliedXp = actualReversed;
    record.state = 'reversed';

    this.activeXp = resultingActiveXp;

    const tx: ProgressionTransactionRecord = {
      id: this.nextId('tx'),
      idempotencyKey: params.idempotencyKey,
      sourceEventId: params.sourceEventId,
      sourceIdentity,
      category: 'correction',
      classification: 'reversal',
      requestedXp: -requestedReversal,
      eligibleXp: -requestedReversal,
      appliedXp: appliedDelta,
      previousActiveXp,
      resultingActiveXp,
      effectiveActivityUtc: params.effectiveActivityUtc,
      processedAtUtc: params.processedAtUtc,
      localDate: record.localDate,
      timezoneId: params.timezoneId,
      reason: params.reason ?? 'Task completion reversed',
      eligibilityResult: 'reversed',
      associatedTaskId: params.taskId,
      reversedTransactionId: record.originalTxId,
      policyVersion: PROGRESSION_POLICY_VERSION,
    };

    return this.finalizeTransaction(tx, 'XP_REVERSED');
  }

  /**
   * 2. Tracked Time-Based Productive Activity (Learn, Focus, Revision).
   * Shared 120 XP/day cap; revision capped at 20 XP/day inside the 120 budget; excludes overlaps & skips.
   */
  public recordTimeActivity(input: TimeActivityRewardInput): ProgressionTransactionResult {
    const existing = this.checkDuplicate(input.idempotencyKey, input.sourceEventId);
    if (existing) return existing;

    const sourceIdentity = `${input.stream}:${input.sessionId}:${input.intervalStartUtc}:${input.intervalEndUtc}`;
    const dateCheck = verifyRewardLocalDateMatchesUtc(
      input.intervalEndUtc,
      input.localDate,
      input.timezoneId,
      input.intervalStartUtc
    );
    if (!dateCheck.valid) {
      return this.commitRejectedReward({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: input.stream,
        requestedXp: 0,
        effectiveActivityUtc: input.intervalEndUtc,
        processedAtUtc: input.processedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Time activity timestamp/timezone/localDate consistency check failed',
        eligibilityResult: 'rejected_ineligible',
        capOrRejectionReason: dateCheck.reason,
        associatedCourseId: input.courseId,
        associatedSessionId: input.sessionId,
      });
    }

    const candidateIntervals = this.getCandidateIntervals(input.intervalStartUtc, input.intervalEndUtc);
    const elig = evaluateTimeActivityEligibility(
      input,
      candidateIntervals,
      this.rewardedSegmentIdentities
    );

    if (!elig.eligible || !elig.intervalBoundsMs) {
      return this.commitRejectedReward({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: input.stream,
        requestedXp: 0,
        effectiveActivityUtc: input.intervalEndUtc,
        processedAtUtc: input.processedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Time activity interval rejected',
        eligibilityResult:
          elig.rejectionReason === 'DUPLICATE_SEGMENT_REPLAY_BLOCKED'
            ? 'rejected_duplicate'
            : 'rejected_ineligible',
        capOrRejectionReason: elig.rejectionReason,
        associatedCourseId: input.courseId,
        associatedSessionId: input.sessionId,
      });
    }

    const bucket = this.getOrCreateBucket(input.localDate);
    const timeRemaining = Math.max(0, PROGRESSION_POLICY_LIMITS.timeDailyMaxXp - bucket.timeXp);
    const revRemaining =
      input.stream === 'revision_block'
        ? Math.max(0, PROGRESSION_POLICY_LIMITS.revisionDailyMaxXp - bucket.revisionXp)
        : timeRemaining;

    const categoryAllowed = Math.min(elig.eligibleXp, timeRemaining, revRemaining);
    if (categoryAllowed <= 0) {
      return this.commitRejectedReward({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: input.stream,
        requestedXp: elig.eligibleXp,
        effectiveActivityUtc: input.intervalEndUtc,
        processedAtUtc: input.processedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason:
          input.stream === 'revision_block' && revRemaining <= 0
            ? 'Daily revision XP limit (20 XP/day) reached'
            : 'Daily time-based XP limit (120 XP/day) reached',
        eligibilityResult: 'rejected_category_cap',
        capOrRejectionReason:
          input.stream === 'revision_block' && revRemaining <= 0
            ? 'REVISION_DAILY_CAP_20_REACHED'
            : 'TIME_DAILY_CAP_120_REACHED',
        associatedCourseId: input.courseId,
        associatedSessionId: input.sessionId,
      });
    }

    const intervalBounds = elig.intervalBoundsMs;
    return this.commitPositiveReward({
      idempotencyKey: input.idempotencyKey,
      sourceEventId: input.sourceEventId,
      sourceIdentity,
      category: input.stream,
      requestedXp: elig.eligibleXp,
      eligibleXp: categoryAllowed,
      effectiveActivityUtc: input.intervalEndUtc,
      processedAtUtc: input.processedAtUtc,
      localDate: input.localDate,
      timezoneId: input.timezoneId,
      reason: `Qualified ${input.stream.replace('_', ' ')} minutes credited`,
      associatedCourseId: input.courseId,
      associatedSessionId: input.sessionId,
      onGranted: (applied) => {
        bucket.timeXp += applied;
        if (input.stream === 'revision_block') {
          bucket.revisionXp += applied;
        }
        this.indexAwardedInterval(intervalBounds);
        const normalizedSeg = input.segmentIdentity?.trim();
        if (normalizedSeg) {
          this.rewardedSegmentIdentities.add(normalizedSeg);
        }
      },
    });
  }

  /**
   * 3. Assessment Attempt (+20 XP pass, +30 XP for >=90% & passed; non-stacking; max 2 assessment IDs/day).
   */
  public recordAssessmentAttempt(input: AssessmentRewardInput): ProgressionTransactionResult {
    const existing = this.checkDuplicate(input.idempotencyKey, input.sourceEventId);
    if (existing) return existing;

    const sourceIdentity = `assessment:${input.assessmentId}`;
    const dateCheck = verifyRewardLocalDateMatchesUtc(
      input.effectiveActivityUtc,
      input.localDate,
      input.timezoneId
    );
    if (!dateCheck.valid) {
      return this.commitRejectedReward({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: 'assessment_pass',
        requestedXp: input.mode === 'practice' ? 0 : PROGRESSION_POLICY_LIMITS.assessmentPassXp,
        effectiveActivityUtc: input.effectiveActivityUtc,
        processedAtUtc: input.processedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Assessment timestamp/timezone/localDate consistency check failed',
        eligibilityResult: 'rejected_ineligible',
        capOrRejectionReason: dateCheck.reason,
        associatedCourseId: input.courseId,
      });
    }

    const priorAwarded = this.assessmentAwardedById.get(sourceIdentity) ?? 0;
    const elig = evaluateAssessmentEligibility(input, priorAwarded);

    if (!elig.eligible) {
      return this.commitRejectedReward({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: 'assessment_pass',
        requestedXp: input.mode === 'practice' ? 0 : PROGRESSION_POLICY_LIMITS.assessmentPassXp,
        effectiveActivityUtc: input.effectiveActivityUtc,
        processedAtUtc: input.processedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Assessment attempt not eligible for XP',
        eligibilityResult:
          elig.rejectionReason === 'ASSESSMENT_ALREADY_REWARDED'
            ? 'rejected_duplicate'
            : 'rejected_ineligible',
        capOrRejectionReason: elig.rejectionReason,
        associatedCourseId: input.courseId,
      });
    }

    const bucket = this.getOrCreateBucket(input.localDate);
    let dayAssessments = this.rewardedAssessmentIdsByDay.get(input.localDate);
    if (!dayAssessments) {
      dayAssessments = new Set();
      this.rewardedAssessmentIdsByDay.set(input.localDate, dayAssessments);
    }

    const isNewAssessmentToday = !dayAssessments.has(sourceIdentity);
    if (isNewAssessmentToday && bucket.assessmentCount >= PROGRESSION_POLICY_LIMITS.assessmentDailyMaxCount) {
      return this.commitRejectedReward({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: 'assessment_pass',
        requestedXp: elig.eligibleDeltaXp,
        effectiveActivityUtc: input.effectiveActivityUtc,
        processedAtUtc: input.processedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Daily rewarded assessment limit (2/day) reached',
        eligibilityResult: 'rejected_category_cap',
        capOrRejectionReason: 'DAILY_ASSESSMENT_LIMIT_2_REACHED',
        associatedCourseId: input.courseId,
      });
    }

    return this.commitPositiveReward({
      idempotencyKey: input.idempotencyKey,
      sourceEventId: input.sourceEventId,
      sourceIdentity,
      category: 'assessment_pass',
      requestedXp: elig.eligibleDeltaXp,
      eligibleXp: elig.eligibleDeltaXp,
      effectiveActivityUtc: input.effectiveActivityUtc,
      processedAtUtc: input.processedAtUtc,
      localDate: input.localDate,
      timezoneId: input.timezoneId,
      reason:
        input.scorePercent >= PROGRESSION_POLICY_LIMITS.assessmentHighScoreThreshold
          ? 'Assessment passed with >=90% score'
          : 'Assessment passed',
      associatedCourseId: input.courseId,
      onGranted: () => {
        if (isNewAssessmentToday) {
          bucket.assessmentCount += 1;
          dayAssessments!.add(sourceIdentity);
        }
        // Record authoritative total tier achieved (20 or 30) so daily-cap clipping never leaks remainder next day
        this.assessmentAwardedById.set(sourceIdentity, Math.max(priorAwarded, elig.targetTotalXp));
      },
    });
  }

  /**
   * 4. One-Time Course Completion (+100 XP; fingerprint-guarded against delete/reimport farming).
   */
  public recordCourseCompletion(input: CourseCompletionRewardInput): ProgressionTransactionResult {
    const existing = this.checkDuplicate(input.idempotencyKey, input.sourceEventId);
    if (existing) return existing;

    const dateCheck = verifyRewardLocalDateMatchesUtc(
      input.effectiveActivityUtc,
      input.localDate,
      input.timezoneId
    );
    if (!dateCheck.valid) {
      return this.commitRejectedReward({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity: `course:${input.courseFingerprint?.trim() || input.courseId}`,
        category: 'course_complete',
        requestedXp: PROGRESSION_POLICY_LIMITS.courseCompletionXp,
        effectiveActivityUtc: input.effectiveActivityUtc,
        processedAtUtc: input.processedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Course completion timestamp/timezone/localDate consistency check failed',
        eligibilityResult: 'rejected_ineligible',
        capOrRejectionReason: dateCheck.reason,
        associatedCourseId: input.courseId,
      });
    }

    const elig = evaluateCourseCompletionEligibility(input, this.rewardedCourseKeys);
    if (!elig.eligible) {
      return this.commitRejectedReward({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity: elig.courseIdentityKey,
        category: 'course_complete',
        requestedXp: PROGRESSION_POLICY_LIMITS.courseCompletionXp,
        effectiveActivityUtc: input.effectiveActivityUtc,
        processedAtUtc: input.processedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Course completion not eligible for XP',
        eligibilityResult:
          elig.rejectionReason === 'COURSE_ALREADY_REWARDED'
            ? 'rejected_duplicate'
            : 'rejected_ineligible',
        capOrRejectionReason: elig.rejectionReason,
        associatedCourseId: input.courseId,
      });
    }

    return this.commitPositiveReward({
      idempotencyKey: input.idempotencyKey,
      sourceEventId: input.sourceEventId,
      sourceIdentity: elig.courseIdentityKey,
      category: 'course_complete',
      requestedXp: PROGRESSION_POLICY_LIMITS.courseCompletionXp,
      eligibleXp: elig.eligibleXp,
      effectiveActivityUtc: input.effectiveActivityUtc,
      processedAtUtc: input.processedAtUtc,
      localDate: input.localDate,
      timezoneId: input.timezoneId,
      reason: 'Course completion verified',
      associatedCourseId: input.courseId,
      onGranted: () => {
        this.rewardedCourseKeys.add(elig.courseIdentityKey);
      },
    });
  }

  /**
   * 5. Custom Challenge Reward Extension Hook (balanced in Phase 02.3).
   */
  public recordCustomChallenge(input: CustomChallengeRewardInput): ProgressionTransactionResult {
    const existing = this.checkDuplicate(input.idempotencyKey, input.sourceEventId);
    if (existing) return existing;

    const sourceIdentity = `challenge:${input.challengeId.trim()}`;
    const dateCheck = verifyRewardLocalDateMatchesUtc(
      input.effectiveActivityUtc,
      input.localDate,
      input.timezoneId
    );
    if (!dateCheck.valid) {
      return this.commitRejectedReward({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: 'custom_challenge',
        requestedXp: Number.isFinite(input.proposedXp) ? Math.max(0, Math.floor(input.proposedXp)) : 0,
        effectiveActivityUtc: input.effectiveActivityUtc,
        processedAtUtc: input.processedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Custom challenge timestamp/timezone/localDate consistency check failed',
        eligibilityResult: 'rejected_ineligible',
        capOrRejectionReason: dateCheck.reason,
      });
    }

    if (this.rewardedChallengeIds.has(sourceIdentity)) {
      return this.commitRejectedReward({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: 'custom_challenge',
        requestedXp: Number.isFinite(input.proposedXp) ? Math.max(0, Math.floor(input.proposedXp)) : 0,
        effectiveActivityUtc: input.effectiveActivityUtc,
        processedAtUtc: input.processedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Challenge reward already granted',
        eligibilityResult: 'rejected_duplicate',
        capOrRejectionReason: 'DUPLICATE_CHALLENGE_REWARD',
      });
    }

    const elig = evaluateCustomChallengeEligibility(input);
    if (!elig.eligible) {
      return this.commitRejectedReward({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: 'custom_challenge',
        requestedXp: input.proposedXp,
        effectiveActivityUtc: input.effectiveActivityUtc,
        processedAtUtc: input.processedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Custom challenge reward deferred/ineligible',
        eligibilityResult: 'rejected_ineligible',
        capOrRejectionReason: elig.rejectionReason,
      });
    }

    return this.commitPositiveReward({
      idempotencyKey: input.idempotencyKey,
      sourceEventId: input.sourceEventId,
      sourceIdentity,
      category: 'custom_challenge',
      requestedXp: input.proposedXp,
      eligibleXp: elig.eligibleXp,
      effectiveActivityUtc: input.effectiveActivityUtc,
      processedAtUtc: input.processedAtUtc,
      localDate: input.localDate,
      timezoneId: input.timezoneId,
      reason: 'Approved personal challenge milestone',
      onGranted: () => {
        this.rewardedChallengeIds.add(sourceIdentity);
      },
    });
  }

  /**
   * 6. Missed Scheduled Commitment Penalty (-10 XP after 24h grace, max -30 XP/day, non-stacking with inactivity).
   */
  public applyMissedCommitmentPenalty(input: MissedCommitmentPenaltyInput): ProgressionTransactionResult {
    const existing = this.checkDuplicate(input.idempotencyKey, input.sourceEventId);
    if (existing) return existing;

    const sourceIdentity = `penalty:missed:${input.commitmentId}`;
    if (!isValidLocalDate(input.localDate)) {
      return this.commitRejectedPenalty({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: 'missed_commitment',
        requestedPenaltyXp: PROGRESSION_POLICY_LIMITS.missedCommitmentPenaltyXp,
        effectiveActivityUtc: input.deadlineUtc,
        processedAtUtc: input.evaluatedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Invalid localDate rejected cleanly',
        eligibilityResult: 'rejected_ineligible',
        capOrRejectionReason: 'INVALID_LOCAL_DATE',
        associatedTaskId: input.sourceDomain === 'task' ? input.commitmentId : undefined,
      });
    }

    if (this.penalizedIdentities.has(sourceIdentity)) {
      return this.commitRejectedPenalty({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: 'missed_commitment',
        requestedPenaltyXp: PROGRESSION_POLICY_LIMITS.missedCommitmentPenaltyXp,
        effectiveActivityUtc: input.deadlineUtc,
        processedAtUtc: input.evaluatedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Missed commitment already penalized previously',
        eligibilityResult: 'rejected_duplicate',
        capOrRejectionReason: 'DUPLICATE_PENALTY_EVENT',
        associatedTaskId: input.sourceDomain === 'task' ? input.commitmentId : undefined,
      });
    }

    const elig = evaluateMissedCommitmentPenaltyEligibility(
      input,
      this.protectedWindows,
      this.trackingStartedAtUtc
    );

    if (!elig.eligible) {
      return this.commitRejectedPenalty({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: 'missed_commitment',
        requestedPenaltyXp: PROGRESSION_POLICY_LIMITS.missedCommitmentPenaltyXp,
        effectiveActivityUtc: input.deadlineUtc,
        processedAtUtc: input.evaluatedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Commitment exempt from penalty',
        eligibilityResult: 'rejected_protected',
        capOrRejectionReason: elig.rejectionReason,
        associatedTaskId: input.sourceDomain === 'task' ? input.commitmentId : undefined,
      });
    }

    const bucket = this.getOrCreateBucket(input.localDate);
    const missedCapRemaining = Math.max(
      0,
      PROGRESSION_POLICY_LIMITS.missedCommitmentDailyMaxXp - bucket.missedCommitmentPenaltyXp
    );
    const nextMissedTotal = Math.min(
      PROGRESSION_POLICY_LIMITS.missedCommitmentDailyMaxXp,
      bucket.missedCommitmentPenaltyXp + elig.eligiblePenaltyXp
    );
    const combinedScheduleTarget = Math.max(nextMissedTotal, bucket.inactivityPenaltyXp);
    const deltaNeededForNonStacking = Math.max(
      0,
      combinedScheduleTarget - bucket.schedulePenaltyAppliedXp
    );

    const eligibleAfterCategory = Math.min(missedCapRemaining, deltaNeededForNonStacking);
    if (eligibleAfterCategory <= 0) {
      return this.commitRejectedPenalty({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: 'missed_commitment',
        requestedPenaltyXp: elig.eligiblePenaltyXp,
        effectiveActivityUtc: input.deadlineUtc,
        processedAtUtc: input.evaluatedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason:
          missedCapRemaining <= 0
            ? 'Missed commitment daily cap (30 XP/day) reached'
            : 'Superseded by non-stacking inactivity penalty',
        eligibilityResult: 'rejected_category_cap',
        capOrRejectionReason:
          missedCapRemaining <= 0 ? 'MISSED_COMMITMENT_CAP_30' : 'NON_STACKING_INACTIVITY_HIGHER',
        associatedTaskId: input.sourceDomain === 'task' ? input.commitmentId : undefined,
      });
    }

    return this.commitPenalty({
      idempotencyKey: input.idempotencyKey,
      sourceEventId: input.sourceEventId,
      sourceIdentity,
      category: 'missed_commitment',
      requestedPenaltyXp: elig.eligiblePenaltyXp,
      eligiblePenaltyXp: eligibleAfterCategory,
      effectiveActivityUtc: input.deadlineUtc,
      processedAtUtc: input.evaluatedAtUtc,
      localDate: input.localDate,
      timezoneId: input.timezoneId,
      reason: 'Unexcused missed scheduled commitment after 24h recovery window',
      associatedTaskId: input.sourceDomain === 'task' ? input.commitmentId : undefined,
      onDeducted: (actualDeducted) => {
        this.penalizedIdentities.add(sourceIdentity);
        bucket.missedCommitmentPenaltyXp = Math.min(
          PROGRESSION_POLICY_LIMITS.missedCommitmentDailyMaxXp,
          bucket.missedCommitmentPenaltyXp + actualDeducted
        );
        bucket.schedulePenaltyAppliedXp += actualDeducted;
      },
    });
  }

  /**
   * 7. Course Abandonment Penalty (-50 XP once per explicit abandonment event).
   */
  public applyCourseAbandonmentPenalty(
    input: CourseAbandonmentPenaltyInput
  ): ProgressionTransactionResult {
    const existing = this.checkDuplicate(input.idempotencyKey, input.sourceEventId);
    if (existing) return existing;

    const sourceIdentity = `penalty:abandon:${input.courseId}:${input.abandonmentEventId}`;
    if (!isValidLocalDate(input.localDate)) {
      return this.commitRejectedPenalty({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: 'abandonment_penalty',
        requestedPenaltyXp: PROGRESSION_POLICY_LIMITS.courseAbandonmentPenaltyXp,
        effectiveActivityUtc: input.effectiveActivityUtc,
        processedAtUtc: input.processedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Invalid localDate rejected cleanly',
        eligibilityResult: 'rejected_ineligible',
        capOrRejectionReason: 'INVALID_LOCAL_DATE',
        associatedCourseId: input.courseId,
      });
    }

    if (this.penalizedIdentities.has(sourceIdentity)) {
      return this.commitRejectedPenalty({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: 'abandonment_penalty',
        requestedPenaltyXp: PROGRESSION_POLICY_LIMITS.courseAbandonmentPenaltyXp,
        effectiveActivityUtc: input.effectiveActivityUtc,
        processedAtUtc: input.processedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Course abandonment event already penalized previously',
        eligibilityResult: 'rejected_duplicate',
        capOrRejectionReason: 'DUPLICATE_PENALTY_EVENT',
        associatedCourseId: input.courseId,
      });
    }

    const elig = evaluateCourseAbandonmentPenaltyEligibility(
      input,
      this.protectedWindows,
      this.trackingStartedAtUtc
    );

    if (!elig.eligible) {
      return this.commitRejectedPenalty({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: 'abandonment_penalty',
        requestedPenaltyXp: PROGRESSION_POLICY_LIMITS.courseAbandonmentPenaltyXp,
        effectiveActivityUtc: input.effectiveActivityUtc,
        processedAtUtc: input.processedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Course discontinuation not penalized',
        eligibilityResult: 'rejected_protected',
        capOrRejectionReason: elig.rejectionReason,
        associatedCourseId: input.courseId,
      });
    }

    return this.commitPenalty({
      idempotencyKey: input.idempotencyKey,
      sourceEventId: input.sourceEventId,
      sourceIdentity,
      category: 'abandonment_penalty',
      requestedPenaltyXp: PROGRESSION_POLICY_LIMITS.courseAbandonmentPenaltyXp,
      eligiblePenaltyXp: elig.eligiblePenaltyXp,
      effectiveActivityUtc: input.effectiveActivityUtc,
      processedAtUtc: input.processedAtUtc,
      localDate: input.localDate,
      timezoneId: input.timezoneId,
      reason: 'Course abandoned without recovery plan',
      associatedCourseId: input.courseId,
      onDeducted: () => {
        this.penalizedIdentities.add(sourceIdentity);
      },
    });
  }

  /**
   * 8. Consecutive Unplanned Inactivity Daily Evaluation (Days 1-2: 0, Days 3-6: -40, Day 7+: -60; non-stacking).
   */
  public evaluateInactivityDay(input: InactivityDayEvaluationInput): ProgressionTransactionResult {
    const existing = this.checkDuplicate(input.idempotencyKey, input.sourceEventId);
    if (existing) return existing;

    const sourceIdentity = `inactivity:${input.localDate}`;
    if (!isValidLocalDate(input.localDate)) {
      return this.commitRejectedPenalty({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: 'inactivity_streak',
        requestedPenaltyXp: 0,
        effectiveActivityUtc: input.evaluatedAtUtc,
        processedAtUtc: input.evaluatedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Invalid localDate rejected cleanly',
        eligibilityResult: 'rejected_ineligible',
        capOrRejectionReason: 'INVALID_LOCAL_DATE',
      });
    }

    if (this.inactivityEvaluatedDates.has(input.localDate)) {
      return this.commitRejectedPenalty({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: 'inactivity_streak',
        requestedPenaltyXp: 0,
        effectiveActivityUtc: input.evaluatedAtUtc,
        processedAtUtc: input.evaluatedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Local date inactivity already evaluated',
        eligibilityResult: 'rejected_duplicate',
        capOrRejectionReason: 'DUPLICATE_INACTIVITY_DAY_EVALUATION',
      });
    }
    this.inactivityEvaluatedDates.add(input.localDate);

    const transition = evaluateInactivityDayTransition(
      input,
      this.consecutiveUnexcusedDays,
      this.protectedWindows,
      this.trackingStartedAtUtc
    );
    this.consecutiveUnexcusedDays = transition.nextStreakDays;

    if (transition.eligiblePenaltyXp <= 0) {
      return this.commitRejectedPenalty({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: 'inactivity_streak',
        requestedPenaltyXp: 0,
        effectiveActivityUtc: input.evaluatedAtUtc,
        processedAtUtc: input.evaluatedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: transition.rejectionReason ?? 'No inactivity penalty for day',
        eligibilityResult: transition.rejectionReason ? 'rejected_protected' : 'rejected_ineligible',
        capOrRejectionReason: transition.rejectionReason ?? `STREAK_${transition.nextStreakDays}_NO_PENALTY`,
      });
    }

    const bucket = this.getOrCreateBucket(input.localDate);
    const nextInactivityTarget = Math.max(bucket.inactivityPenaltyXp, transition.eligiblePenaltyXp);
    const combinedScheduleTarget = Math.max(nextInactivityTarget, bucket.missedCommitmentPenaltyXp);
    const nonStackingDelta = Math.max(0, combinedScheduleTarget - bucket.schedulePenaltyAppliedXp);

    if (nonStackingDelta <= 0) {
      return this.commitRejectedPenalty({
        idempotencyKey: input.idempotencyKey,
        sourceEventId: input.sourceEventId,
        sourceIdentity,
        category: 'inactivity_streak',
        requestedPenaltyXp: transition.eligiblePenaltyXp,
        effectiveActivityUtc: input.evaluatedAtUtc,
        processedAtUtc: input.evaluatedAtUtc,
        localDate: input.localDate,
        timezoneId: input.timezoneId,
        reason: 'Overlapping missed-commitment penalty already applied',
        eligibilityResult: 'rejected_category_cap',
        capOrRejectionReason: 'NON_STACKING_SCHEDULE_PENALTY_APPLIED',
      });
    }

    return this.commitPenalty({
      idempotencyKey: input.idempotencyKey,
      sourceEventId: input.sourceEventId,
      sourceIdentity,
      category: 'inactivity_streak',
      requestedPenaltyXp: transition.eligiblePenaltyXp,
      eligiblePenaltyXp: nonStackingDelta,
      effectiveActivityUtc: input.evaluatedAtUtc,
      processedAtUtc: input.evaluatedAtUtc,
      localDate: input.localDate,
      timezoneId: input.timezoneId,
      reason: `Consecutive unexcused inactivity day ${transition.nextStreakDays}`,
      onDeducted: (actualDeducted) => {
        bucket.inactivityPenaltyXp = transition.eligiblePenaltyXp;
        bucket.schedulePenaltyAppliedXp += actualDeducted;
      },
    });
  }

  private getCandidateIntervals(startIso: UtcIsoString, endIso: UtcIsoString): Array<readonly [number, number]> {
    const startMs = Date.parse(startIso);
    const endMs = Date.parse(endIso);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return [];
    const firstDay = Math.floor(startMs / 86_400_000);
    const lastDay = Math.floor((endMs - 1) / 86_400_000);
    if (firstDay === lastDay) {
      return this.awardedIntervalsByUtcDay.get(firstDay) ?? [];
    }
    const seen = new Set<readonly [number, number]>();
    const combined: Array<readonly [number, number]> = [];
    for (let d = firstDay; d <= lastDay; d++) {
      const list = this.awardedIntervalsByUtcDay.get(d);
      if (!list) continue;
      for (const iv of list) {
        if (!seen.has(iv)) {
          seen.add(iv);
          combined.push(iv);
        }
      }
    }
    return combined;
  }

  private indexAwardedInterval(bounds: readonly [number, number]): void {
    const [startMs, endMs] = bounds;
    const firstDay = Math.floor(startMs / 86_400_000);
    const lastDay = Math.floor((endMs - 1) / 86_400_000);
    for (let d = firstDay; d <= lastDay; d++) {
      let bucket = this.awardedIntervalsByUtcDay.get(d);
      if (!bucket) {
        bucket = [];
        this.awardedIntervalsByUtcDay.set(d, bucket);
      }
      bucket.push(bounds);
    }
  }

  public getRolling7DayPenaltyTotal(localDate: LocalDateString): number {
    let total = 0;
    for (let offset = 0; offset >= -6; offset--) {
      const dateStr = addDaysToLocalDate(localDate, offset);
      total += this.dailyBuckets.get(dateStr)?.totalPenaltyAppliedXp ?? 0;
    }
    return total;
  }

  /**
   * Maximum rolling 7-day penalty across every 7-day civil window containing `localDate`,
   * guaranteeing delayed out-of-order offline penalty events can never breach 250 XP/7d.
   */
  public getMaxRolling7DayPenaltyAcrossContainingWindows(localDate: LocalDateString): number {
    let maxTotal = 0;
    for (let endOffset = 0; endOffset <= 6; endOffset++) {
      const windowEnd = addDaysToLocalDate(localDate, endOffset);
      const sum = this.getRolling7DayPenaltyTotal(windowEnd);
      if (sum > maxTotal) maxTotal = sum;
    }
    return maxTotal;
  }

  // --------------------------------------------------------------------------
  // INTERNAL DETERMINISTIC TRANSACTION & EVENT PIPELINE
  // --------------------------------------------------------------------------

  private checkDuplicate(
    idempotencyKey: string,
    sourceEventId: string
  ): ProgressionTransactionResult | null {
    const byKey = this.processedIdempotencyKeys.get(idempotencyKey);
    if (byKey) {
      return { ...byKey, events: [], duplicateIgnored: true };
    }
    if (this.processedSourceEventIds.has(sourceEventId)) {
      const fallbackStanding = this.getStanding();
      const dummyTx: ProgressionTransactionRecord = {
        id: this.nextId('dup'),
        idempotencyKey,
        sourceEventId,
        sourceIdentity: `dup:${sourceEventId}`,
        category: 'correction',
        classification: 'reward',
        requestedXp: 0,
        eligibleXp: 0,
        appliedXp: 0,
        previousActiveXp: this.activeXp,
        resultingActiveXp: this.activeXp,
        effectiveActivityUtc: new Date().toISOString(),
        processedAtUtc: new Date().toISOString(),
        localDate: '1970-01-01',
        timezoneId: 'UTC',
        reason: 'Duplicate source event suppressed',
        eligibilityResult: 'rejected_duplicate',
        capOrRejectionReason: 'DUPLICATE_SOURCE_EVENT_ID',
        policyVersion: PROGRESSION_POLICY_VERSION,
      };
      return {
        transaction: dummyTx,
        events: [],
        standing: fallbackStanding,
        duplicateIgnored: true,
      };
    }
    return null;
  }

  private restoreReversedRewardInternal(
    prior: RewardIdentityRecord,
    params: {
      idempotencyKey: string;
      sourceEventId: string;
      effectiveActivityUtc: UtcIsoString;
      processedAtUtc: UtcIsoString;
      localDate: LocalDateString;
      timezoneId: IanaTimezone;
    }
  ): ProgressionTransactionResult {
    const restorableCap = prior.lastReversedAppliedXp;
    const origBucket = this.getOrCreateBucket(prior.localDate);
    const currBucket =
      prior.localDate === params.localDate ? origBucket : this.getOrCreateBucket(params.localDate);

    const remainingOrigAllowance = Math.max(
      0,
      PROGRESSION_POLICY_LIMITS.ordinaryDailyCapXp - origBucket.ordinaryEarnedXp
    );
    const remainingCurrAllowance = Math.max(
      0,
      PROGRESSION_POLICY_LIMITS.ordinaryDailyCapXp - currBucket.ordinaryEarnedXp
    );
    const remainingDailyAllowance = Math.min(remainingOrigAllowance, remainingCurrAllowance);
    const remainingActiveRoom = Math.max(0, MAX_ACTIVE_XP - this.activeXp);
    const appliedXp = Math.min(restorableCap, remainingDailyAllowance, remainingActiveRoom);

    const previousActiveXp = this.activeXp;
    const resultingActiveXp = previousActiveXp + appliedXp;

    origBucket.ordinaryEarnedXp += appliedXp;
    if (currBucket !== origBucket) {
      currBucket.ordinaryEarnedXp += appliedXp;
    }
    this.activeXp = resultingActiveXp;

    prior.state = 'active';
    prior.currentlyHeldAppliedXp = appliedXp;
    prior.restorationCount += 1;

    const resultDecision: RewardEligibilityDecision =
      appliedXp === 0 && restorableCap === 0
        ? 'rejected_ineligible'
        : appliedXp === 0 && remainingActiveRoom === 0
        ? 'rejected_max_active_xp'
        : appliedXp === 0
        ? 'rejected_daily_cap'
        : appliedXp < restorableCap
        ? 'partial_capped'
        : 'restored';

    const tx: ProgressionTransactionRecord = {
      id: this.nextId('tx'),
      idempotencyKey: params.idempotencyKey,
      sourceEventId: params.sourceEventId,
      sourceIdentity: prior.sourceIdentity,
      category: prior.category,
      classification: 'restoration',
      requestedXp: restorableCap,
      eligibleXp: restorableCap,
      appliedXp,
      previousActiveXp,
      resultingActiveXp,
      effectiveActivityUtc: params.effectiveActivityUtc,
      processedAtUtc: params.processedAtUtc,
      localDate: prior.localDate,
      timezoneId: params.timezoneId,
      reason: 'Previously reversed reward legitimately restored',
      eligibilityResult: resultDecision,
      capOrRejectionReason:
        appliedXp === 0 && restorableCap === 0
          ? 'NO_ACTIVE_XP_WAS_REVERSED'
          : remainingActiveRoom === 0 && restorableCap > 0
          ? 'AT_MAX_ACTIVE_XP_205920'
          : appliedXp < restorableCap
          ? 'RESTORATION_CAPPED_BY_DAILY_OR_MAX'
          : undefined,
      policyVersion: PROGRESSION_POLICY_VERSION,
    };

    return this.finalizeTransaction(tx, appliedXp > 0 ? 'XP_EARNED' : 'REWARD_REJECTED');
  }

  private commitPositiveReward(params: {
    idempotencyKey: string;
    sourceEventId: string;
    sourceIdentity: string;
    category: ProgressionRewardCategory;
    requestedXp: number;
    eligibleXp: number;
    effectiveActivityUtc: UtcIsoString;
    processedAtUtc: UtcIsoString;
    localDate: LocalDateString;
    timezoneId: IanaTimezone;
    reason: string;
    associatedTaskId?: string;
    associatedCourseId?: string;
    associatedSessionId?: string;
    onGranted?: (appliedXp: number) => void;
  }): ProgressionTransactionResult {
    const bucket = this.getOrCreateBucket(params.localDate);
    const remainingDaily = Math.max(
      0,
      PROGRESSION_POLICY_LIMITS.ordinaryDailyCapXp - bucket.ordinaryEarnedXp
    );

    if (remainingDaily <= 0) {
      return this.commitRejectedReward({
        idempotencyKey: params.idempotencyKey,
        sourceEventId: params.sourceEventId,
        sourceIdentity: params.sourceIdentity,
        category: params.category,
        requestedXp: params.requestedXp,
        eligibleXpOverride: params.eligibleXp,
        effectiveActivityUtc: params.effectiveActivityUtc,
        processedAtUtc: params.processedAtUtc,
        localDate: params.localDate,
        timezoneId: params.timezoneId,
        reason: 'Daily ordinary XP cap (250 XP/day) reached; accomplishment recorded without extra XP',
        eligibilityResult: 'rejected_daily_cap',
        capOrRejectionReason: 'DAILY_CAP_250_REACHED',
        associatedTaskId: params.associatedTaskId,
        associatedCourseId: params.associatedCourseId,
        associatedSessionId: params.associatedSessionId,
      });
    }

    const dailyAllowedXp = Math.min(params.eligibleXp, remainingDaily);
    const activeHeadroom = Math.max(0, MAX_ACTIVE_XP - this.activeXp);
    const appliedXp = Math.min(dailyAllowedXp, activeHeadroom);

    const previousActiveXp = this.activeXp;
    const resultingActiveXp = previousActiveXp + appliedXp;

    bucket.ordinaryEarnedXp += appliedXp;
    this.activeXp = resultingActiveXp;
    this.totalHistoricalEarnedXp += params.eligibleXp;

    params.onGranted?.(appliedXp);

    let eligibilityResult: RewardEligibilityDecision = 'granted';
    let capReason: string | undefined;
    let baseEvent: ProgressionEventType = 'XP_EARNED';

    if (activeHeadroom === 0 && dailyAllowedXp > 0) {
      eligibilityResult = 'rejected_max_active_xp';
      capReason = 'ACTIVE_XP_AT_MAX_205920';
      baseEvent = 'REWARD_CAPPED';
    } else if (appliedXp < params.eligibleXp || params.eligibleXp < params.requestedXp) {
      eligibilityResult = 'partial_capped';
      capReason =
        dailyAllowedXp < params.eligibleXp
          ? 'DAILY_CAP_250_PARTIAL'
          : activeHeadroom < dailyAllowedXp
          ? 'MAX_ACTIVE_XP_205920_PARTIAL'
          : 'CATEGORY_CAP_PARTIAL';
      baseEvent = 'REWARD_CAPPED';
    }

    const tx: ProgressionTransactionRecord = {
      id: this.nextId('tx'),
      idempotencyKey: params.idempotencyKey,
      sourceEventId: params.sourceEventId,
      sourceIdentity: params.sourceIdentity,
      category: params.category,
      classification: 'reward',
      requestedXp: params.requestedXp,
      eligibleXp: params.eligibleXp,
      appliedXp,
      previousActiveXp,
      resultingActiveXp,
      effectiveActivityUtc: params.effectiveActivityUtc,
      processedAtUtc: params.processedAtUtc,
      localDate: params.localDate,
      timezoneId: params.timezoneId,
      reason: params.reason,
      eligibilityResult,
      capOrRejectionReason: capReason,
      associatedTaskId: params.associatedTaskId,
      associatedCourseId: params.associatedCourseId,
      associatedSessionId: params.associatedSessionId,
      policyVersion: PROGRESSION_POLICY_VERSION,
    };

    return this.finalizeTransaction(tx, baseEvent);
  }

  private commitPenalty(params: {
    idempotencyKey: string;
    sourceEventId: string;
    sourceIdentity: string;
    category: ProgressionPenaltyCategory;
    requestedPenaltyXp: number;
    eligiblePenaltyXp: number;
    effectiveActivityUtc: UtcIsoString;
    processedAtUtc: UtcIsoString;
    localDate: LocalDateString;
    timezoneId: IanaTimezone;
    reason: string;
    associatedTaskId?: string;
    associatedCourseId?: string;
    onDeducted?: (actualDeducted: number) => void;
  }): ProgressionTransactionResult {
    const bucket = this.getOrCreateBucket(params.localDate);
    const dailyPenaltyRemaining = Math.max(
      0,
      PROGRESSION_POLICY_LIMITS.dailyMaxPenaltyXp - bucket.totalPenaltyAppliedXp
    );
    const rolling7Total = this.getMaxRolling7DayPenaltyAcrossContainingWindows(params.localDate);
    const rolling7Remaining = Math.max(
      0,
      PROGRESSION_POLICY_LIMITS.rolling7DayMaxPenaltyXp - rolling7Total
    );

    const cappedPenalty = Math.min(params.eligiblePenaltyXp, dailyPenaltyRemaining, rolling7Remaining);
    if (cappedPenalty <= 0) {
      return this.commitRejectedPenalty({
        idempotencyKey: params.idempotencyKey,
        sourceEventId: params.sourceEventId,
        sourceIdentity: params.sourceIdentity,
        category: params.category,
        requestedPenaltyXp: params.requestedPenaltyXp,
        effectiveActivityUtc: params.effectiveActivityUtc,
        processedAtUtc: params.processedAtUtc,
        localDate: params.localDate,
        timezoneId: params.timezoneId,
        reason:
          dailyPenaltyRemaining <= 0
            ? 'Daily penalty cap (60 XP/day) reached'
            : 'Rolling 7-day penalty cap (250 XP/7d) reached',
        eligibilityResult: 'rejected_daily_cap',
        capOrRejectionReason:
          dailyPenaltyRemaining <= 0 ? 'DAILY_PENALTY_CAP_60_REACHED' : 'ROLLING_7D_PENALTY_CAP_250_REACHED',
        associatedTaskId: params.associatedTaskId,
        associatedCourseId: params.associatedCourseId,
      });
    }

    const previousActiveXp = this.activeXp;
    const actualDeducted = Math.min(cappedPenalty, previousActiveXp);
    const resultingActiveXp = Math.max(MIN_ACTIVE_XP, previousActiveXp - actualDeducted);
    const appliedDelta = -actualDeducted;

    bucket.totalPenaltyAppliedXp += actualDeducted;
    this.activeXp = resultingActiveXp;
    this.totalHistoricalPenaltyXp += actualDeducted;
    params.onDeducted?.(actualDeducted);

    const tx: ProgressionTransactionRecord = {
      id: this.nextId('tx'),
      idempotencyKey: params.idempotencyKey,
      sourceEventId: params.sourceEventId,
      sourceIdentity: params.sourceIdentity,
      category: params.category,
      classification: 'penalty',
      requestedXp: -params.requestedPenaltyXp,
      eligibleXp: -params.eligiblePenaltyXp,
      appliedXp: appliedDelta,
      previousActiveXp,
      resultingActiveXp,
      effectiveActivityUtc: params.effectiveActivityUtc,
      processedAtUtc: params.processedAtUtc,
      localDate: params.localDate,
      timezoneId: params.timezoneId,
      reason: params.reason,
      eligibilityResult: actualDeducted < params.eligiblePenaltyXp ? 'partial_capped' : 'granted',
      capOrRejectionReason:
        actualDeducted < cappedPenalty
          ? 'ACTIVE_XP_FLOOR_ZERO'
          : cappedPenalty < params.eligiblePenaltyXp
          ? 'PENALTY_CAP_PARTIAL'
          : undefined,
      associatedTaskId: params.associatedTaskId,
      associatedCourseId: params.associatedCourseId,
      policyVersion: PROGRESSION_POLICY_VERSION,
    };

    return this.finalizeTransaction(tx, actualDeducted > 0 ? 'XP_DEDUCTED' : 'REWARD_CAPPED');
  }

  private commitRejectedReward(params: {
    idempotencyKey: string;
    sourceEventId: string;
    sourceIdentity: string;
    category: ProgressionRewardCategory;
    requestedXp: number;
    eligibleXpOverride?: number;
    effectiveActivityUtc: UtcIsoString;
    processedAtUtc: UtcIsoString;
    localDate: LocalDateString;
    timezoneId: IanaTimezone;
    reason: string;
    eligibilityResult: RewardEligibilityDecision;
    capOrRejectionReason?: string;
    associatedTaskId?: string;
    associatedCourseId?: string;
    associatedSessionId?: string;
  }): ProgressionTransactionResult {
    const tx: ProgressionTransactionRecord = {
      id: this.nextId('tx'),
      idempotencyKey: params.idempotencyKey,
      sourceEventId: params.sourceEventId,
      sourceIdentity: params.sourceIdentity,
      category: params.category,
      classification: 'reward',
      requestedXp: params.requestedXp,
      eligibleXp: params.eligibleXpOverride ?? 0,
      appliedXp: 0,
      previousActiveXp: this.activeXp,
      resultingActiveXp: this.activeXp,
      effectiveActivityUtc: params.effectiveActivityUtc,
      processedAtUtc: params.processedAtUtc,
      localDate: params.localDate,
      timezoneId: params.timezoneId,
      reason: params.reason,
      eligibilityResult: params.eligibilityResult,
      capOrRejectionReason: params.capOrRejectionReason,
      associatedTaskId: params.associatedTaskId,
      associatedCourseId: params.associatedCourseId,
      associatedSessionId: params.associatedSessionId,
      policyVersion: PROGRESSION_POLICY_VERSION,
    };
    return this.finalizeTransaction(tx, 'REWARD_REJECTED');
  }

  private commitNoOpReversal(params: {
    idempotencyKey: string;
    sourceEventId: string;
    sourceIdentity: string;
    localDate: LocalDateString;
    timezoneId: IanaTimezone;
    effectiveActivityUtc: UtcIsoString;
    processedAtUtc: UtcIsoString;
    reason: string;
    eligibilityResult: RewardEligibilityDecision;
    capOrRejectionReason?: string;
    associatedTaskId?: string;
  }): ProgressionTransactionResult {
    const tx: ProgressionTransactionRecord = {
      id: this.nextId('tx'),
      idempotencyKey: params.idempotencyKey,
      sourceEventId: params.sourceEventId,
      sourceIdentity: params.sourceIdentity,
      category: 'correction',
      classification: 'reversal',
      requestedXp: 0,
      eligibleXp: 0,
      appliedXp: 0,
      previousActiveXp: this.activeXp,
      resultingActiveXp: this.activeXp,
      effectiveActivityUtc: params.effectiveActivityUtc,
      processedAtUtc: params.processedAtUtc,
      localDate: params.localDate,
      timezoneId: params.timezoneId,
      reason: params.reason,
      eligibilityResult: params.eligibilityResult,
      capOrRejectionReason: params.capOrRejectionReason,
      associatedTaskId: params.associatedTaskId,
      policyVersion: PROGRESSION_POLICY_VERSION,
    };
    return this.finalizeTransaction(tx, 'REWARD_REJECTED');
  }

  private commitRejectedPenalty(params: {
    idempotencyKey: string;
    sourceEventId: string;
    sourceIdentity: string;
    category: ProgressionPenaltyCategory;
    requestedPenaltyXp: number;
    effectiveActivityUtc: UtcIsoString;
    processedAtUtc: UtcIsoString;
    localDate: LocalDateString;
    timezoneId: IanaTimezone;
    reason: string;
    eligibilityResult: RewardEligibilityDecision;
    capOrRejectionReason?: string;
    associatedTaskId?: string;
    associatedCourseId?: string;
  }): ProgressionTransactionResult {
    const tx: ProgressionTransactionRecord = {
      id: this.nextId('tx'),
      idempotencyKey: params.idempotencyKey,
      sourceEventId: params.sourceEventId,
      sourceIdentity: params.sourceIdentity,
      category: params.category,
      classification: 'penalty',
      requestedXp: -params.requestedPenaltyXp,
      eligibleXp: 0,
      appliedXp: 0,
      previousActiveXp: this.activeXp,
      resultingActiveXp: this.activeXp,
      effectiveActivityUtc: params.effectiveActivityUtc,
      processedAtUtc: params.processedAtUtc,
      localDate: params.localDate,
      timezoneId: params.timezoneId,
      reason: params.reason,
      eligibilityResult: params.eligibilityResult,
      capOrRejectionReason: params.capOrRejectionReason,
      associatedTaskId: params.associatedTaskId,
      associatedCourseId: params.associatedCourseId,
      policyVersion: PROGRESSION_POLICY_VERSION,
    };
    return this.finalizeTransaction(tx, 'REWARD_REJECTED');
  }

  private finalizeTransaction(
    tx: ProgressionTransactionRecord,
    baseEventType: ProgressionEventType
  ): ProgressionTransactionResult {
    this.transactions.push(tx);
    this.processedSourceEventIds.add(tx.sourceEventId);

    const prevLevel = this.currentLevel;
    const prevTierId = this.currentTierId;
    const prevTierIndex = this.currentTierIndex;
    const prevHighestLevel = this.highestLevelReached;
    const prevHighestTierIndex = this.highestTierIndex;

    const nextSnap = xpToLevelSnapshot(this.activeXp);
    const nextLevel = nextSnap.level;
    const nextTierId = nextSnap.tierId;
    const nextTierIndex = nextSnap.tierIndex;

    this.currentLevel = nextLevel;
    this.currentTierId = nextTierId;
    this.currentTierIndex = nextTierIndex;

    if (this.activeXp > this.highestActiveXpReached) {
      this.highestActiveXpReached = this.activeXp;
    }

    const emitted: ProgressionDomainEvent[] = [];
    const buildEvent = (
      type: ProgressionEventType,
      extras?: Partial<ProgressionDomainEvent>
    ): ProgressionDomainEvent => ({
      eventId: this.nextId('ev'),
      type,
      transactionId: tx.id,
      idempotencyKey: tx.idempotencyKey,
      occurredAtUtc: tx.processedAtUtc,
      localDate: tx.localDate,
      previousLevel: prevLevel,
      newLevel: nextLevel,
      previousTierId: prevTierId,
      newTierId: nextTierId,
      previousTierIndex: prevTierIndex,
      newTierIndex: nextTierIndex,
      appliedDeltaXp: tx.appliedXp,
      isFirstTimeStanding: false,
      isReclaimedStanding: false,
      policyVersion: PROGRESSION_POLICY_VERSION,
      ...extras,
    });

    emitted.push(buildEvent(baseEventType));

    // Level transition detection (supports multi-level jumps & separates first-time vs reclaimed)
    if (nextLevel > prevLevel) {
      const firstTimeLevels: number[] = [];
      const reclaimedLevels: number[] = [];
      for (let l = prevLevel + 1; l <= nextLevel; l++) {
        if (l > prevHighestLevel) firstTimeLevels.push(l);
        else reclaimedLevels.push(l);
      }

      if (reclaimedLevels.length > 0) {
        this.recoveryCount += 1;
        emitted.push(
          buildEvent('LEVEL_RECLAIMED', {
            isReclaimedStanding: true,
            reclaimedLevelsCrossed: reclaimedLevels,
          })
        );
      }

      if (firstTimeLevels.length > 0) {
        this.promotionCount += 1;
        this.highestLevelReached = nextLevel;
        emitted.push(
          buildEvent('LEVEL_PROMOTED', {
            isFirstTimeStanding: true,
            firstTimeLevelsCrossed: firstTimeLevels,
          })
        );
      }
    } else if (nextLevel < prevLevel) {
      this.demotionCount += 1;
      emitted.push(buildEvent('LEVEL_DEMOTED'));
    }

    // Tier transition detection (separates first-time promotion vs reclaimed tier)
    if (nextTierIndex > prevTierIndex) {
      if (nextTierIndex > prevHighestTierIndex) {
        this.highestTierIndex = nextTierIndex;
        this.highestTierId = nextTierId;
        emitted.push(
          buildEvent('TIER_PROMOTED', {
            isFirstTimeStanding: true,
          })
        );
      } else {
        emitted.push(
          buildEvent('TIER_RECLAIMED', {
            isReclaimedStanding: true,
          })
        );
      }
    } else if (nextTierIndex < prevTierIndex) {
      emitted.push(buildEvent('TIER_DEMOTED'));
    }

    // One-time Level 100 ceremony flag
    if (nextLevel === MAX_LEVEL && prevLevel < MAX_LEVEL && !this.maxLevelReachedOnce) {
      this.maxLevelReachedOnce = true;
      emitted.push(
        buildEvent('MAX_LEVEL_REACHED', {
          isFirstTimeStanding: prevHighestLevel < MAX_LEVEL,
          isReclaimedStanding: prevHighestLevel === MAX_LEVEL,
        })
      );
    }

    this.events.push(...emitted);
    const standing = this.getStanding();
    const result: ProgressionTransactionResult = {
      transaction: tx,
      events: emitted,
      standing,
      duplicateIgnored: false,
    };
    this.processedIdempotencyKeys.set(tx.idempotencyKey, result);
    return result;
  }

  private getOrCreateBucket(localDate: LocalDateString): DailyBucket {
    let bucket = this.dailyBuckets.get(localDate);
    if (!bucket) {
      bucket = {
        ordinaryEarnedXp: 0,
        taskCount: 0,
        timeXp: 0,
        revisionXp: 0,
        assessmentCount: 0,
        missedCommitmentPenaltyXp: 0,
        inactivityPenaltyXp: 0,
        schedulePenaltyAppliedXp: 0,
        totalPenaltyAppliedXp: 0,
      };
      this.dailyBuckets.set(localDate, bucket);
    }
    return bucket;
  }

  private nextId(prefix: string): string {
    this.seqCounter += 1;
    return `${prefix}_${String(this.seqCounter).padStart(6, '0')}`;
  }
}

export type { ProgressionRewardCategory };
