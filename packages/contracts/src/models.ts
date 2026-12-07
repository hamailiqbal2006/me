/**
 * ME. Canonical Domain Models (Phase 01 Contract Foundation)
 * Aligned with docs/DATA_CONTRACTS.md (22 domain entities).
 */

export type UuidV7 = string;
export type UtcIsoString = string;
export type IanaTimezone = string;
export type LocalDateString = string; // YYYY-MM-DD
export type HlcTimestamp = string;

export interface SyncMetadata {
  version: number;
  hlcTimestamp: HlcTimestamp;
  originDeviceId: UuidV7;
  deletedAtUtc?: UtcIsoString;
}

export type ProtectedReason =
  | 'none'
  | 'planned_rest'
  | 'illness'
  | 'emergency'
  | 'approved_reschedule';

export type TaskStatus =
  | 'backlog'
  | 'scheduled'
  | 'in_progress'
  | 'completed'
  | 'rescheduled'
  | 'abandoned'
  | 'cancelled';

export type TaskPriority = 'p1' | 'p2' | 'p3' | 'p4';

export interface Task extends SyncMetadata {
  id: UuidV7;
  title: string;
  notes?: string;
  status: TaskStatus;
  priority: TaskPriority;
  estimatedMinutes: number;
  actualMinutes?: number;
  dueAtUtc?: UtcIsoString;
  scheduledBlockId?: UuidV7;
  parentTaskId?: UuidV7;
  protectedReason: ProtectedReason;
  xpEligible: boolean;
  completedAtUtc?: UtcIsoString;
}

export interface RecurringCommitment extends SyncMetadata {
  id: UuidV7;
  title: string;
  rrule: string;
  timezoneId: IanaTimezone;
  defaultStartLocalTime: string;
  durationMinutes: number;
  category: 'work' | 'learning' | 'health' | 'admin';
  isProtectedFromDemotion: boolean;
  activeFromDate: LocalDateString;
  activeUntilDate?: LocalDateString;
  pausedWindows: Array<{
    startDate: LocalDateString;
    endDate: LocalDateString;
    reason: Exclude<ProtectedReason, 'none'>;
  }>;
}

export type CalendarSourceType =
  | 'manual'
  | 'task_block'
  | 'study_session'
  | 'prayer_block'
  | 'quran_block'
  | 'recovery_block';

export interface CalendarEvent extends SyncMetadata {
  id: UuidV7;
  title: string;
  sourceType: CalendarSourceType;
  sourceRefId?: UuidV7;
  startUtc: UtcIsoString;
  endUtc: UtcIsoString;
  timezoneId: IanaTimezone;
  localDate: LocalDateString;
  isHardBlock: boolean;
  status: 'planned' | 'active' | 'completed' | 'missed' | 'moved';
}

export interface Reminder {
  id: UuidV7;
  targetType: 'task' | 'study_session' | 'prayer' | 'quran' | 'habit' | 'recovery';
  targetId: UuidV7;
  triggerAtUtc: UtcIsoString;
  offsetMinutes: number;
  channel: 'standard' | 'urgent' | 'discreet';
  state: 'pending' | 'scheduled_os' | 'fired' | 'snoozed' | 'acknowledged' | 'cancelled';
  snoozeUntilUtc?: UtcIsoString;
  version: number;
  hlcTimestamp: HlcTimestamp;
}

export type CourseSourceKind =
  | 'youtube_video'
  | 'youtube_playlist'
  | 'pdf'
  | 'epub'
  | 'book_manual'
  | 'local_media';

export interface Course extends SyncMetadata {
  id: UuidV7;
  title: string;
  sourceKind: CourseSourceKind;
  sourceUrlOrHash?: string;
  localFileFingerprint?: string;
  totalUnits: number;
  completedUnits: number;
  targetDeadlineDate: LocalDateString;
  dailyTargetMinutes: number;
  defaultReminderOffsetMinutes: number;
  status: 'active' | 'paused' | 'completed' | 'archived';
  autoSegmented: boolean;
}

export interface VideoSegment {
  id: UuidV7;
  courseId: UuidV7;
  orderIndex: number;
  videoId: string;
  title: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  chapterLabel?: string;
  status: 'locked' | 'pending' | 'in_progress' | 'awaiting_assessment' | 'completed';
  assessmentId?: UuidV7;
  version: number;
  hlcTimestamp: HlcTimestamp;
}

export interface StudyNote {
  id: UuidV7;
  anchorSecOrPage: number;
  text: string;
  isBookmark: boolean;
  createdAtUtc: UtcIsoString;
}

export interface LearningSession {
  id: UuidV7;
  courseId: UuidV7;
  segmentId?: UuidV7;
  calendarEventId?: UuidV7;
  mode: 'youtube_iframe' | 'pdf_reader' | 'book_timer';
  state:
    | 'scheduled'
    | 'active'
    | 'paused_ad_or_idle'
    | 'paused_boundary'
    | 'awaiting_assessment'
    | 'completed'
    | 'interrupted';
  startedAtUtc?: UtcIsoString;
  endedAtUtc?: UtcIsoString;
  verifiedContentSeconds: number;
  notes: StudyNote[];
  idempotencyKey: string;
  version: number;
  hlcTimestamp: HlcTimestamp;
}

export interface PlaybackProgress {
  id: UuidV7;
  courseId: UuidV7;
  segmentId: UuidV7;
  videoOrDocRef: string;
  lastPositionSecOrPage: number;
  furthestPositionSecOrPage: number;
  totalDurationSecOrPages: number;
  lastUpdatedUtc: UtcIsoString;
  deviceId: UuidV7;
  hlcTimestamp: HlcTimestamp;
}

export interface Assessment {
  id: UuidV7;
  courseId: UuidV7;
  segmentId?: UuidV7;
  title: string;
  generationMode: 'local_ai_grounded' | 'manual_author' | 'fallback_self_check';
  sourceGroundingRefs: string[];
  status: 'draft' | 'ready' | 'in_progress' | 'submitted' | 'graded';
  scorePercent?: number;
  passThresholdPercent: number;
  passed?: boolean;
  createdAtUtc: UtcIsoString;
  gradedAtUtc?: UtcIsoString;
  idempotencyKey: string;
  version: number;
  hlcTimestamp: HlcTimestamp;
}

export interface Question {
  id: UuidV7;
  assessmentId: UuidV7;
  orderIndex: number;
  kind: 'mcq' | 'short_answer' | 'recall_prompt';
  prompt: string;
  options?: string[];
  expectedKeyPoints: string[];
  groundingCitation: string;
  maxScore: number;
}

export interface Answer {
  id: UuidV7;
  questionId: UuidV7;
  assessmentId: UuidV7;
  userResponse: string;
  selectedOptionIndex?: number;
  awardedScore: number;
  aiFeedback?: string;
  isCorrect: boolean;
  gradedBy: 'deterministic' | 'local_ai' | 'self_graded';
  answeredAtUtc: UtcIsoString;
}

export interface Flashcard extends SyncMetadata {
  id: UuidV7;
  courseId?: UuidV7;
  sourceNoteId?: UuidV7;
  front: string;
  back: string;
  tags: string[];
  schedulerModel: 'fsrs_v5';
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  state: 'new' | 'learning' | 'review' | 'relearning' | 'suspended';
  dueAtUtc: UtcIsoString;
  lastReviewedAtUtc?: UtcIsoString;
}

export interface FocusSession {
  id: UuidV7;
  linkedTaskId?: UuidV7;
  linkedLearningSessionId?: UuidV7;
  profileId: string;
  plannedMinutes: number;
  actualFocusedMinutes: number;
  restrictionLevel: 'soft_overlay' | 'app_block' | 'hosts_and_app_block';
  blockedTargets: string[];
  state: 'running' | 'paused' | 'completed' | 'aborted' | 'emergency_overridden' | 'crashed_recovered';
  startedAtUtc: UtcIsoString;
  endedAtUtc?: UtcIsoString;
  overrideReason?: string;
  idempotencyKey: string;
  version: number;
  hlcTimestamp: HlcTimestamp;
}

export type PrayerName = 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';
export type PrayerStatus = 'upcoming' | 'prayed_on_time' | 'prayed_late' | 'excused' | 'missed' | 'unlogged';

export interface PrayerRecord {
  id: UuidV7;
  localDate: LocalDateString;
  prayerName: PrayerName;
  calculatedTimeUtc: UtcIsoString;
  status: PrayerStatus;
  loggedAtUtc?: UtcIsoString;
  calculationMethod: string;
  madhhab: string;
  latitudeRounded: number;
  longitudeRounded: number;
  version: number;
  hlcTimestamp: HlcTimestamp;
}

export interface PrivateHabit extends SyncMetadata {
  id: UuidV7;
  encryptedPayload: string;
  sensitivityLevel: 'standard_private' | 'highly_sensitive';
  maskedDisplayLabel: string;
  cadence: 'daily' | 'weekly' | 'custom';
  isXpIsolated: boolean;
  status: 'active' | 'paused' | 'archived';
}

export type HabitLogStatus = 'honored' | 'slipped' | 'skipped_protected';

export interface PrivateHabitLog {
  id: UuidV7;
  habitId: UuidV7;
  localDate: LocalDateString;
  status: HabitLogStatus;
  encryptedReflection?: string;
  loggedAtUtc: UtcIsoString;
  hlcTimestamp: HlcTimestamp;
}

export interface RecoveryPlan {
  id: UuidV7;
  triggeredAtUtc: UtcIsoString;
  localDate: LocalDateString;
  triggerReason: 'missed_tasks' | 'missed_study_sessions' | 'tier_demotion_recovery' | 'excused_return';
  protectedContext: 'none' | 'rest' | 'illness' | 'emergency';
  missedItemRefs: UuidV7[];
  proposedActions: Array<{
    actionId: UuidV7;
    actionType: 'reschedule' | 'downsize' | 'defer';
    targetId: UuidV7;
    newScheduledUtc?: UtcIsoString;
    reducedMinutes?: number;
  }>;
  recoveryChallenge?: {
    title: string;
    requiredCompletions: number;
    bonusXpRestore: number;
  };
  status: 'proposed' | 'accepted' | 'in_progress' | 'completed' | 'dismissed';
  version: number;
  hlcTimestamp: HlcTimestamp;
}

export type XpCategory =
  | 'task_complete'
  | 'focus_block'
  | 'study_segment'
  | 'assessment_pass'
  | 'flashcard_batch'
  | 'recovery_challenge'
  | 'abandonment_penalty'
  | 'manual_adjustment';

export interface XpTransaction {
  id: UuidV7;
  idempotencyKey: string;
  occurredAtUtc: UtcIsoString;
  localDate: LocalDateString;
  deltaXp: number;
  category: XpCategory;
  sourceEntityType: string;
  sourceEntityId: UuidV7;
  reasonCode: string;
  balanceAfter: number;
  deviceId: UuidV7;
  hlcTimestamp: HlcTimestamp;
}

export interface LevelState {
  currentLevel: number;
  totalNetXp: number;
  xpIntoCurrentLevel: number;
  xpRequiredForNextLevel: number;
  highestLevelReached: number;
  lastRecomputedAtUtc: UtcIsoString;
}

export interface TierDefinition {
  tierIndex: 1 | 2 | 3 | 4 | 5 | 6;
  code: string;
  displayName: string; // Pending Phase 02 approval
  minActiveXpOrScore: number;
  sculpturalAssetKey: string;
  accentColorToken: string;
}

export interface TierState {
  activeTierIndex: 1 | 2 | 3 | 4 | 5 | 6;
  peakTierIndex: 1 | 2 | 3 | 4 | 5 | 6;
  demotionGraceRemainingDays: number;
  inRecoveryChallengeId?: UuidV7;
  lastTransitionAtUtc: UtcIsoString;
  lastTransitionKind: 'promoted' | 'demoted' | 'restored';
}

export type AwardRarity = 'small' | 'medium' | 'major' | 'rare';

export interface Achievement {
  id: UuidV7;
  code: string;
  title: string;
  rarity: AwardRarity;
  category: string;
  criteriaSpec: string;
  sculpturalObjectKey: string;
  hasCinematicReveal: boolean;
}

export interface AchievementUnlock {
  id: UuidV7;
  achievementId: UuidV7;
  unlockedAtUtc: UtcIsoString;
  evidenceRefIds: UuidV7[];
  isFeaturedInHallOfFame: boolean;
  revealViewedAtUtc?: UtcIsoString;
  idempotencyKey: string;
}

export interface Device {
  id: UuidV7;
  displayName: string;
  platform: 'windows_desktop' | 'android_mobile';
  ed25519PublicKey: string;
  pairedAtUtc: UtcIsoString;
  lastSeenAtUtc?: UtcIsoString;
  lastSyncHlc?: HlcTimestamp;
  trustState: 'trusted' | 'revoked';
  appVersion: string;
}

export interface SyncEvent {
  id: UuidV7;
  entityType: string;
  entityId: UuidV7;
  operation: 'upsert' | 'tombstone';
  hlcTimestamp: HlcTimestamp;
  originDeviceId: UuidV7;
  encryptedPayloadBytes: string;
  payloadSha256: string;
  ackedByDeviceIds: UuidV7[];
  createdAtUtc: UtcIsoString;
}

export interface AppPreferences {
  themeMode: 'editorial_light' | 'carbon_dark' | 'system';
  reducedMotion: boolean;
  timezoneId: IanaTimezone;
  studyReminderDefaultMinutes: number;
  prayerSettings: {
    lat: number;
    lon: number;
    method: string;
    madhhab: string;
    offsets: Record<PrayerName, number>;
  };
  ramadanModeEnabled: boolean;
  xpDeductionCapDaily: number;
  aiProviderConfig: {
    mode: 'disabled' | 'ollama' | 'llama_cpp' | 'byok_opt_in';
    endpoint?: string;
    modelName?: string;
  };
  vaultAutoLockMinutes: number;
  maskedPrivateMode: boolean;
  version: number;
  hlcTimestamp: HlcTimestamp;
}
