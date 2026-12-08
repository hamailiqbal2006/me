import type { IanaTimezone, LocalDateString, UtcIsoString, UuidV7 } from './models.ts';

export type YouTubeSourceKind = 'youtube_video' | 'youtube_playlist';
export type FutureDocumentSourceKind = 'pdf_document' | 'epub_book' | 'text_notes';
export type LearningSourceKind = YouTubeSourceKind | FutureDocumentSourceKind;

export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Sun ... 6 = Sat

export type CourseStatus =
  | 'active'
  | 'paused'
  | 'completed'
  | 'archived'
  | 'repair_required'
  | 'unverified_draft';

export type MetadataVerificationState =
  | 'verified'
  | 'provisional'
  | 'unverified'
  | 'repair_required';

export type IntegrityStatus = 'ok' | 'repair_required' | 'unverified_draft';

export type SchedulingMode = 'fixed_duration' | 'target_deadline';

export type ImportVerificationState =
  | 'IDLE'
  | 'VALIDATING_URL'
  | 'FETCHING_METADATA'
  | 'WAITING_FOR_PLAYER'
  | 'WAITING_FOR_USER_GESTURE'
  | 'VERIFYING_DURATION'
  | 'VERIFIED'
  | 'PROVISIONAL'
  | 'UNAVAILABLE'
  | 'FAILED'
  | 'CANCELLED';

export type PlayerSessionLifecycleState =
  | 'SCHEDULED'
  | 'READY'
  | 'LOADING'
  | 'WAITING_FOR_USER_GESTURE'
  | 'PLAYING'
  | 'PAUSED'
  | 'BUFFERING'
  | 'INTERRUPTED'
  | 'BOUNDARY_REACHED'
  | 'INCOMPLETE_COVERAGE'
  | 'COMPLETION_ELIGIBLE'
  | 'COMPLETED'
  | 'ERROR'
  | 'REPAIR_REQUIRED';

export type LearningSessionStatus =
  | 'upcoming'
  | 'ready'
  | 'in_progress'
  | 'content_complete'
  | 'exam_ready'
  | 'exam_active'
  | 'completed'
  | 'missed'
  | 'paused'
  | 'rescheduled'
  | 'incomplete_coverage'
  | 'repair_required';

export type VideoAvailabilityStatus = 'available' | 'unavailable' | 'private' | 'excluded';

export type MetadataProviderKind =
  | 'youtube_data_api_v3'
  | 'youtube_player'
  | 'youtube_oembed'
  | 'manual';

export const LEARNING_POLICY_VERSION = '2026.03.1.3' as const;
export const MIN_ORDINARY_DAILY_MINUTES = 30 as const;
export const MIN_ORDINARY_DAILY_SECONDS = MIN_ORDINARY_DAILY_MINUTES * 60;
export const DAILY_INTENTIONAL_SKIP_LIMIT_SEC = 600 as const;

export type LearningActionType =
  | 'START_LEARNING'
  | 'RESUME_LEARNING'
  | 'PREPARE_EXAM'
  | 'START_EXAM'
  | 'RESUME_EXAM'
  | 'ADD_LEARNING_MATERIAL'
  | 'RETRY_EXAM_PREPARATION'
  | 'VIEW_RESULT'
  | 'REPAIR_COURSE'
  | 'NO_ACTION_AVAILABLE';

export type CourseMaterialStatus =
  | 'available'
  | 'partial'
  | 'required'
  | 'unavailable';

export interface StructuredDiagnosticEntry {
  readonly operationId: string;
  readonly courseId?: string;
  readonly sessionId?: string;
  readonly attemptId?: string;
  readonly stage: string;
  readonly category: 'network' | 'persistence' | 'validation' | 'provider' | 'navigation' | 'playback';
  readonly timestampUtc: string;
  readonly message: string;
}

export type CourseDisplayTitle = string;

export interface DailySkipBudgetRecord {
  readonly courseId: UuidV7;
  readonly civilDateLocal: LocalDateString;
  readonly timezoneId: IanaTimezone;
  readonly limitSec: number;
  readonly usedSec: number;
  readonly remainingSec: number;
  readonly updatedAtUtc: UtcIsoString;
}

export interface SkippedContentInterval {
  readonly id: string;
  readonly courseId: UuidV7;
  readonly sessionId: UuidV7;
  readonly civilDateLocal: LocalDateString;
  readonly sourceVideoId: string;
  readonly videoId: string;
  readonly startSec: number;
  readonly endSec: number;
  readonly skippedSec: number;
  readonly reason: 'explicit_skip_control' | 'native_seek_forward';
  readonly createdAtUtc: UtcIsoString;
}

/**
 * Typed position union decoupling future PDF/Text sources from YouTube timestamps.
 */
export type SourceLearningPosition =
  | {
      readonly kind: 'video_seconds';
      readonly videoId: string;
      readonly positionSec: number;
    }
  | {
      readonly kind: 'document_page';
      readonly pageNumber: number;
      readonly totalPages: number;
    }
  | {
      readonly kind: 'text_section';
      readonly chapterIndex: number;
      readonly charOffset: number;
    };

export interface ParsedYouTubeUrl {
  readonly valid: boolean;
  readonly rejectionReason?: string;
  readonly canonicalUrl?: string;
  readonly normalizedSourceKey?: string;
  readonly detectedKind?: 'video' | 'playlist' | 'video_with_playlist';
  readonly videoId?: string;
  readonly playlistId?: string;
  readonly startTimestampSec?: number;
}

export interface ChapterMarker {
  readonly title: string;
  readonly startSec: number;
  readonly endSec: number;
}

export interface SourceVideoDescriptor {
  readonly id: string;
  readonly orderIndex: number;
  readonly videoId: string;
  readonly title: string;
  readonly channelName?: string;
  readonly durationSec: number;
  readonly thumbnailUrl?: string;
  readonly availability: VideoAvailabilityStatus;
  readonly durationSource?: MetadataProviderKind;
  readonly isLiveOrUnbounded?: boolean;
  readonly chapters?: readonly ChapterMarker[];
}

export interface YouTubeMetadataResult {
  readonly provider: MetadataProviderKind;
  readonly sourceKind: YouTubeSourceKind;
  readonly normalizedSourceKey: string;
  readonly canonicalUrl: string;
  readonly title: string;
  readonly channelName: string;
  readonly thumbnailUrl?: string;
  readonly videos: readonly SourceVideoDescriptor[];
  readonly totalDurationSec: number;
  readonly missingDurationVideosCount: number;
  readonly unavailableVideosCount: number;
  readonly apiKeyConfigured: boolean;
  readonly requiresPlayerVerification: boolean;
  readonly requiresManualFallback: boolean;
  readonly warningMessage?: string;
}

export interface SegmentBoundaryInput {
  readonly sourceVideoId: string;
  readonly videoId: string;
  readonly videoTitle: string;
  readonly orderIndex: number;
  readonly durationSec: number;
  readonly startOffsetSec?: number;
  readonly chapters?: readonly ChapterMarker[];
}

export interface PlannedSessionSegment {
  readonly id: string;
  readonly orderIndex: number;
  readonly sourceVideoId: string;
  readonly videoId: string;
  readonly videoTitle: string;
  readonly startSec: number;
  readonly endSec: number;
  readonly durationSec: number;
  readonly chapterLabel?: string;
  readonly sourcePosition: SourceLearningPosition;
}

export interface PlannedLearningSession {
  readonly id: string;
  readonly sessionNumber: number;
  readonly title: string;
  readonly totalDurationSec: number;
  readonly segments: readonly PlannedSessionSegment[];
}

export interface ScheduledLearningSession extends PlannedLearningSession {
  readonly courseId: UuidV7;
  readonly planId: UuidV7;
  readonly scheduledDateLocal: LocalDateString;
  readonly scheduledStartUtc: UtcIsoString;
  readonly scheduledEndUtc: UtcIsoString;
  readonly reservedEndUtc?: UtcIsoString;
  readonly examDurationSec?: number;
  readonly timezoneId: IanaTimezone;
  readonly state: LearningSessionStatus;
  readonly sessionMode?: 'adaptive_daily' | 'fixed_legacy';
  readonly cursorStartSec?: number;
  readonly cursorStartVideoIndex?: number;
  readonly targetQuotaSec?: number;
  readonly uniqueCoveredSec?: number;
  readonly skippedSec?: number;
  readonly completedAtUtc?: UtcIsoString;
  readonly actualElapsedSec: number;
  readonly verifiedCoverageSec: number;
  readonly coveragePercent: number;
  readonly assessmentStatus:
    | 'not_implemented'
    | 'pending'
    | 'ready'
    | 'in_progress'
    | 'passed'
    | 'failed'
    | 'expired'
    | 'insufficient_material';
  readonly xpPendingEventId?: string;
}

export interface ScheduleConflict {
  readonly scheduledDateLocal: LocalDateString;
  readonly requestedStartUtc: UtcIsoString;
  readonly requestedEndUtc: UtcIsoString;
  readonly conflictingTitle: string;
  readonly conflictingCourseId?: string;
  readonly kind: 'course_overlap' | 'task_overlap' | 'day_overflow' | 'past_deadline';
}

export interface LearningScheduleConfig {
  readonly schedulingMode: SchedulingMode;
  readonly startDateLocal: LocalDateString;
  readonly selectedWeekdays: readonly WeekdayIndex[];
  readonly preferredTimeLocal: string; // HH:MM (24h)
  readonly timezoneId: IanaTimezone;
  readonly targetCompletionDateLocal?: LocalDateString;
  readonly allowPastStartToday?: boolean;
  /** Internal isolated test/fixture override; never exposed in ordinary UI or production IPC. */
  readonly allowQaFixtureDuration?: boolean;
}

export interface DeadlineAnalysis {
  readonly eligibleStudyDatesCount: number;
  readonly requiredDailySeconds: number;
  readonly requiredDailyMinutes: number;
  readonly feasible: boolean;
  readonly exceedsPracticalWarning: boolean;
  readonly infeasibilityReason?: string;
  readonly missingDaysNeeded?: number;
}

export interface GeneratedLearningPlan {
  readonly planId: string;
  readonly schedulingMode: SchedulingMode;
  readonly segmentationMode: 'fixed_duration' | 'chapter_assisted';
  readonly policyVersion: string;
  readonly configHash: string;
  readonly dailyMinutes: number;
  readonly dailyTargetSeconds: number;
  readonly examDurationMinutes?: number;
  readonly totalDurationSec: number;
  readonly totalSessions: number;
  readonly startDateLocal: LocalDateString;
  readonly estimatedCompletionDateLocal: LocalDateString;
  readonly targetCompletionDateLocal?: LocalDateString;
  readonly exceedsTargetDeadline: boolean;
  readonly deadlineAnalysis?: DeadlineAnalysis;
  readonly selectedWeekdays: readonly WeekdayIndex[];
  readonly preferredTimeLocal: string;
  readonly timezoneId: IanaTimezone;
  readonly sessions: readonly ScheduledLearningSession[];
  readonly conflicts: readonly ScheduleConflict[];
}

export interface WatchedTimeInterval {
  readonly startSec: number;
  readonly endSec: number;
}

export interface SegmentWatchSummary {
  readonly segmentId: string;
  readonly videoId: string;
  readonly segmentStartSec: number;
  readonly segmentEndSec: number;
  readonly coveredSec: number;
  readonly totalSec: number;
  readonly missingSec: number;
  readonly coveragePercent: number;
  readonly withinTolerance: boolean;
  readonly mergedIntervals: readonly WatchedTimeInterval[];
}

export interface LearningPlaybackCheckpoint {
  readonly sessionId: UuidV7;
  readonly courseId: UuidV7;
  readonly segmentId: string;
  readonly videoId: string;
  readonly positionSec: number;
  readonly playbackRate: number;
  readonly furthestReachedSec: number;
  readonly lastPlayerState: number;
  readonly writeSeq: number;
  readonly updatedAtUtc: UtcIsoString;
}

export interface LearningCompletionRecord {
  readonly id: string;
  readonly sessionId: UuidV7;
  readonly courseId: UuidV7;
  readonly completedAtUtc: UtcIsoString;
  readonly verifiedContentSec: number;
  readonly actualElapsedSec: number;
  readonly sourceCoveragePercent: number;
  readonly xpPendingEventId: string;
  readonly xpEligibleMinutes: number;
  readonly xpSyncState: 'pending_progression_persistence' | 'corrected_revoked';
}

export interface LearningContentReference {
  readonly id: string;
  readonly courseId: UuidV7;
  readonly sessionId?: UuidV7;
  readonly sourceKind: 'user_notes' | 'user_transcript' | 'course_document';
  readonly title: string;
  readonly contentText: string;
  readonly anchorSec?: number;
  readonly createdAtUtc: UtcIsoString;
}

export interface LearningCourseAggregate {
  readonly id: UuidV7;
  readonly title: string;
  readonly shortTitle?: string;
  readonly sourceKind: LearningSourceKind;
  readonly sourceUrl: string;
  readonly normalizedSourceKey: string;
  readonly channelName: string;
  readonly thumbnailUrl?: string;
  readonly status: CourseStatus;
  readonly metadataVerificationState: MetadataVerificationState;
  readonly metadataProvider: MetadataProviderKind;
  readonly metadataVerifiedAtUtc?: UtcIsoString;
  readonly integrityStatus: IntegrityStatus;
  readonly integrityReason?: string;
  readonly schedulingMode: SchedulingMode;
  readonly planVersion: number;
  readonly policyVersion: string;
  readonly dailyTargetMinutes: number;
  readonly examDurationMinutes?: number;
  readonly preferredStartTimeLocal: string;
  readonly selectedWeekdays: readonly WeekdayIndex[];
  readonly startDateLocal: LocalDateString;
  readonly targetCompletionDateLocal?: LocalDateString;
  readonly timezoneId: IanaTimezone;
  readonly totalDurationSec: number;
  readonly completedSessionsCount: number;
  readonly totalSessionsCount: number;
  readonly verifiedCoveredSec: number;
  readonly completionPercent: number;
  readonly createdAtUtc: UtcIsoString;
  readonly updatedAtUtc: UtcIsoString;
  readonly videos: readonly SourceVideoDescriptor[];
  readonly sessions: readonly ScheduledLearningSession[];
  readonly checkpoints: Readonly<Record<string, LearningPlaybackCheckpoint>>;
  readonly notes: readonly LearningContentReference[];
  readonly todaySkipAllowance?: DailySkipBudgetRecord;
}

export interface TodayLearningOverview {
  readonly hasActiveCourses: boolean;
  readonly repairRequiredCount: number;
  readonly nextCourseId?: UuidV7;
  readonly nextCourseTitle?: string;
  readonly nextCourseShortTitle?: string;
  readonly nextCourseThumbnail?: string;
  readonly nextSessionId?: UuidV7;
  readonly nextSessionTitle?: string;
  readonly nextSessionNumber?: number;
  readonly totalSessions?: number;
  readonly scheduledTimeLabel?: string;
  readonly scheduledDateLocal?: LocalDateString;
  readonly remainingDurationSec?: number;
  readonly courseProgressPercent?: number;
  readonly resumePositionSec?: number;
  readonly notesCount?: number;
  readonly nextAssessmentStatus?: ScheduledLearningSession['assessmentStatus'];
  readonly todaySessions: readonly {
    readonly courseId: UuidV7;
    readonly courseTitle: string;
    readonly courseShortTitle?: string;
    readonly sessionId: UuidV7;
    readonly sessionNumber: number;
    readonly totalSessions: number;
    readonly sessionTitle: string;
    readonly scheduledStartUtc: UtcIsoString;
    readonly scheduledEndUtc: UtcIsoString;
    readonly reservedEndUtc?: UtcIsoString;
    readonly durationMinutes: number;
    readonly examDurationMinutes?: number;
    readonly uniqueCoveredSec?: number;
    readonly targetQuotaSec?: number;
    readonly assessmentStatus?: ScheduledLearningSession['assessmentStatus'];
    readonly state: LearningSessionStatus;
  }[];
  readonly stats: {
    readonly totalVerifiedLearningSec: number;
    readonly completedSessionsCount: number;
    readonly activeCoursesCount: number;
    readonly completedCoursesCount: number;
    readonly weeklyActivityMinutes: readonly { readonly dateLocal: LocalDateString; readonly minutes: number }[];
  };
}

export interface AuthoritativeLearningResolution {
  readonly action: LearningActionType;
  readonly courseId?: UuidV7;
  readonly sessionId?: UuidV7;
  readonly planVersion?: number;
  readonly courseLifecycle?: CourseStatus;
  readonly sessionState?: LearningSessionStatus;
  readonly contentState?: IntegrityStatus;
  readonly assessmentStatus?: ScheduledLearningSession['assessmentStatus'];
  readonly displayTitle: string;
  readonly videoId?: string;
  readonly positionSec: number;
  readonly boundaryGapRecoverySec?: number;
  readonly uniqueCoveredSec: number;
  readonly targetQuotaSec: number;
  readonly remainingLearningSec: number;
  readonly examDurationSec: number;
  readonly scheduledTimeLabel?: string;
  readonly primaryLabel: string;
  readonly secondaryLabel: string;
  readonly reason?: string;
}

export interface LegacyShortPlanUpgradePreview {
  readonly courseId: UuidV7;
  readonly currentDailyMinutes: number;
  readonly proposedDailyMinutes: number;
  readonly remainingSourceSec: number;
  readonly completedSessionsPreserved: number;
  readonly estimatedRemainingSessions: number;
  readonly updatedCompletionDateLocal: LocalDateString;
  readonly examDurationMinutes: number;
  readonly conflictCount: number;
  readonly conflictSummary?: string;
}
