import type {
  IanaTimezone,
  LocalDateString,
  ProtectedReason,
  UtcIsoString,
  UuidV7,
} from './models.ts';

/**
 * Stable internal tier identifiers independent of localized display names or colour tokens.
 */
export type RankTierId = 'origin' | 'motion' | 'discipline' | 'ascent' | 'mastery' | 'legacy';

export type ProgressionPolicyVersion = '2026.02.1';

export type ProgressionRewardCategory =
  | 'task_complete'
  | 'focus_block'
  | 'study_segment'
  | 'revision_block'
  | 'assessment_pass'
  | 'course_complete'
  | 'custom_challenge';

export type ProgressionPenaltyCategory =
  | 'missed_commitment'
  | 'abandonment_penalty'
  | 'inactivity_streak';

export type ProgressionTransactionKind = 'reward' | 'penalty' | 'reversal' | 'restoration';

export type ProgressionEventType =
  | 'XP_EARNED'
  | 'XP_DEDUCTED'
  | 'XP_REVERSED'
  | 'REWARD_CAPPED'
  | 'REWARD_REJECTED'
  | 'LEVEL_PROMOTED'
  | 'LEVEL_DEMOTED'
  | 'LEVEL_RECLAIMED'
  | 'TIER_PROMOTED'
  | 'TIER_DEMOTED'
  | 'TIER_RECLAIMED'
  | 'MAX_LEVEL_REACHED';

export interface RankTierSpec {
  tierIndex: 1 | 2 | 3 | 4 | 5 | 6;
  id: RankTierId;
  name: string;
  minLevel: number;
  maxLevel: number;
  minCumulativeXp: number;
}

export interface LevelThresholdEntry {
  level: number;
  cumulativeXp: number;
  xpToNextLevel: number; // 0 at max level 100
  tierId: RankTierId;
  tierIndex: 1 | 2 | 3 | 4 | 5 | 6;
}

export interface AuthoritativeLevelSnapshot {
  level: number;
  activeXp: number;
  tierId: RankTierId;
  tierIndex: 1 | 2 | 3 | 4 | 5 | 6;
  currentLevelMinXp: number;
  nextLevelMinXp: number | null;
  xpIntoCurrentLevel: number;
  xpRequiredForNextLevel: number;
  progressPercent: number; // Integer/rounded 0..100
  isMaxLevel: boolean;
}

export type RewardEligibilityDecision =
  | 'granted'
  | 'partial_capped'
  | 'rejected_duplicate'
  | 'rejected_category_cap'
  | 'rejected_daily_cap'
  | 'rejected_max_active_xp'
  | 'rejected_ineligible'
  | 'rejected_protected'
  | 'reversed'
  | 'restored';

export interface ProgressionTransactionRecord {
  id: string;
  idempotencyKey: string;
  sourceEventId: string;
  sourceIdentity: string;
  category: ProgressionRewardCategory | ProgressionPenaltyCategory | 'correction';
  classification: ProgressionTransactionKind;
  requestedXp: number;
  eligibleXp: number;
  appliedXp: number;
  previousActiveXp: number;
  resultingActiveXp: number;
  effectiveActivityUtc: UtcIsoString;
  processedAtUtc: UtcIsoString;
  localDate: LocalDateString;
  timezoneId: IanaTimezone;
  reason: string;
  eligibilityResult: RewardEligibilityDecision;
  capOrRejectionReason?: string;
  associatedTaskId?: UuidV7;
  associatedCourseId?: UuidV7;
  associatedSessionId?: UuidV7;
  reversedTransactionId?: string;
  policyVersion: ProgressionPolicyVersion;
}

export interface ProgressionDomainEvent {
  eventId: string;
  type: ProgressionEventType;
  transactionId: string;
  idempotencyKey: string;
  occurredAtUtc: UtcIsoString;
  localDate: LocalDateString;
  previousLevel: number;
  newLevel: number;
  previousTierId: RankTierId;
  newTierId: RankTierId;
  previousTierIndex: 1 | 2 | 3 | 4 | 5 | 6;
  newTierIndex: 1 | 2 | 3 | 4 | 5 | 6;
  appliedDeltaXp: number;
  isFirstTimeStanding: boolean;
  isReclaimedStanding: boolean;
  firstTimeLevelsCrossed?: number[];
  reclaimedLevelsCrossed?: number[];
  policyVersion: ProgressionPolicyVersion;
}

export interface ProgressionStandingSnapshot {
  activeXp: number;
  level: number;
  tierId: RankTierId;
  tierIndex: 1 | 2 | 3 | 4 | 5 | 6;
  xpIntoCurrentLevel: number;
  xpRequiredForNextLevel: number;
  progressPercent: number;
  isMaxLevel: boolean;
  highestLevelReached: number;
  highestTierId: RankTierId;
  highestTierIndex: 1 | 2 | 3 | 4 | 5 | 6;
  highestActiveXpReached: number;
  totalHistoricalEarnedXp: number;
  totalHistoricalPenaltyXp: number;
  promotionCount: number;
  demotionCount: number;
  recoveryCount: number;
  maxLevelReachedOnce: boolean;
  policyVersion: ProgressionPolicyVersion;
}

export interface StandaloneTaskRewardInput {
  idempotencyKey: string;
  sourceEventId: string;
  taskId: UuidV7;
  parentTaskId?: UuidV7;
  accomplishmentFingerprint?: string;
  xpEligible: boolean;
  statusBeforeCompletion: string;
  effectiveActivityUtc: UtcIsoString;
  processedAtUtc: UtcIsoString;
  localDate: LocalDateString;
  timezoneId: IanaTimezone;
}

export interface TimeActivityRewardInput {
  idempotencyKey: string;
  sourceEventId: string;
  stream: 'focus_block' | 'study_segment' | 'revision_block';
  sessionId: UuidV7;
  courseId?: UuidV7;
  intervalStartUtc: UtcIsoString;
  intervalEndUtc: UtcIsoString;
  processedAtUtc: UtcIsoString;
  localDate: LocalDateString;
  timezoneId: IanaTimezone;
  pausedSeconds: number;
  idleSeconds: number;
  knownAdSeconds?: number;
  verifiedContentSeconds?: number;
  segmentIdentity?: string;
  isEligible: boolean;
}

export interface AssessmentRewardInput {
  idempotencyKey: string;
  sourceEventId: string;
  assessmentId: UuidV7;
  courseId?: UuidV7;
  mode: 'graded' | 'practice';
  scorePercent: number;
  passThresholdPercent: number;
  passed: boolean;
  effectiveActivityUtc: UtcIsoString;
  processedAtUtc: UtcIsoString;
  localDate: LocalDateString;
  timezoneId: IanaTimezone;
}

export interface CourseCompletionRewardInput {
  idempotencyKey: string;
  sourceEventId: string;
  courseId: UuidV7;
  courseFingerprint?: string;
  allRequiredSessionsCompleted: boolean;
  requiresFinalAssessment: boolean;
  finalAssessmentPassed: boolean;
  effectiveActivityUtc: UtcIsoString;
  processedAtUtc: UtcIsoString;
  localDate: LocalDateString;
  timezoneId: IanaTimezone;
}

export interface CustomChallengeRewardInput {
  idempotencyKey: string;
  sourceEventId: string;
  challengeId: UuidV7;
  approvedByRule: boolean;
  proposedXp: number;
  effectiveActivityUtc: UtcIsoString;
  processedAtUtc: UtcIsoString;
  localDate: LocalDateString;
  timezoneId: IanaTimezone;
}

export interface MissedCommitmentPenaltyInput {
  idempotencyKey: string;
  sourceEventId: string;
  commitmentId: UuidV7;
  sourceDomain: 'task' | 'study_session' | 'faith' | 'private_habit';
  explicitlyScheduled: boolean;
  deadlineUtc: UtcIsoString;
  evaluatedAtUtc: UtcIsoString;
  localDate: LocalDateString;
  timezoneId: IanaTimezone;
  completed: boolean;
  protectedReason: ProtectedReason;
  hasActiveRecoveryPlan?: boolean;
  privateHabitOptedIntoScoring?: boolean;
  isHighlySensitiveHabit?: boolean;
}

export interface CourseAbandonmentPenaltyInput {
  idempotencyKey: string;
  sourceEventId: string;
  courseId: UuidV7;
  abandonmentEventId: string;
  explicitlyAbandoned: boolean;
  pausedOrLegitimatelyDiscontinued: boolean;
  hasApprovedRecoveryOrReschedule: boolean;
  protectedReason: ProtectedReason;
  effectiveActivityUtc: UtcIsoString;
  processedAtUtc: UtcIsoString;
  localDate: LocalDateString;
  timezoneId: IanaTimezone;
}

export interface InactivityDayEvaluationInput {
  idempotencyKey: string;
  sourceEventId: string;
  localDate: LocalDateString;
  timezoneId: IanaTimezone;
  evaluatedAtUtc: UtcIsoString;
  isEligibleCommitmentDay: boolean;
  hasQualifyingProgress: boolean;
  protectedReason: ProtectedReason;
  isVacationMode?: boolean;
  hasApprovedRecoveryPlan?: boolean;
}

export interface ProtectedWindowRule {
  id: string;
  startDate: LocalDateString;
  endDate: LocalDateString;
  reason: Exclude<ProtectedReason, 'none'> | 'vacation' | 'recovery_plan';
}

export interface ProgressionTransactionResult {
  transaction: ProgressionTransactionRecord;
  events: ProgressionDomainEvent[];
  standing: ProgressionStandingSnapshot;
  duplicateIgnored: boolean;
}

/**
 * Persistence interface decoupling the pure progression engine from SQLite/SQLCipher adapters (Phase 05).
 */
export interface IProgressionLedgerRepository {
  loadTransactions(): Promise<ProgressionTransactionRecord[]>;
  appendTransaction(tx: ProgressionTransactionRecord): Promise<void>;
  loadProtectedWindows(): Promise<ProtectedWindowRule[]>;
  saveProtectedWindow(windowRule: ProtectedWindowRule): Promise<void>;
}
