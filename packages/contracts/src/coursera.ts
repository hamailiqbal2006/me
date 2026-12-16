import type { LocalDateString, UtcIsoString } from './models.ts';
import type { WeekdayIndex } from './learning.ts';

export type ExternalLearningPlatform = 'coursera';

export type CourseraLessonType =
  | 'video'
  | 'reading'
  | 'quiz'
  | 'assignment'
  | 'lab'
  | 'other';

export type CourseraLessonProgressStatus =
  | 'not_started'
  | 'in_progress'
  | 'completed'
  | 'skipped';

export type CourseraCourseStatus = 'active' | 'paused' | 'completed' | 'archived';

export type CourseraSessionStatus =
  | 'scheduled'
  | 'running'
  | 'paused'
  | 'partial'
  | 'completed'
  | 'missed'
  | 'interrupted'
  | 'cancelled';

export type CourseraUrlVerificationStatus =
  | 'missing'
  | 'unverified'
  | 'access_dependent'
  | 'user_confirmed'
  | 'provider_verified'
  | 'invalid';

export type CourseraTargetOutcome =
  | 'pending'
  | 'achieved'
  | 'partial'
  | 'unverified_historical';

export type CourseraTodayStateKind =
  | 'ACTIVE_SESSION'
  | 'RESUMABLE_SESSION'
  | 'TODAY_READY'
  | 'TARGET_ACHIEVED'
  | 'REST_DAY'
  | 'RECOVERY_AVAILABLE'
  | 'UPCOMING_SESSION'
  | 'COURSE_COMPLETE'
  | 'PLAN_REQUIRED';

export interface CourseraTimerSnapshotDto {
  readonly ownerInstanceId: string;
  readonly courseId: string;
  readonly sessionId: string;
  readonly activeAllocationId: string | null;
  readonly activeLessonId: string | null;
  readonly state: 'running';
  readonly elapsedSeconds: number;
  readonly targetSeconds: number;
  readonly suspendAdjustedCount: number;
  readonly checkpointIntervalSeconds: number;
  readonly lastCheckpointAtUtc: UtcIsoString;
}

export interface CourseraDailyProgressSummary {
  readonly dateLocal: LocalDateString;
  readonly eligibleSecondsToday: number;
  readonly dailyTargetSeconds: number;
  readonly rawPercent: number;
  readonly visualPercent: number;
  readonly targetAchieved: boolean;
  readonly exceededBySeconds: number;
}

export interface CourseraTodayStateSummary {
  readonly state: CourseraTodayStateKind;
  readonly session: CourseraStudySessionDto | null;
  readonly missedSessionsCount: number;
  readonly dailyProgress: CourseraDailyProgressSummary;
  readonly isRestDay: boolean;
}
export type CourseraAccessStatus =
  | 'unknown'
  | 'sign_in_required'
  | 'signing_in'
  | 'access_check_required'
  | 'user_confirmed'
  | 'provider_verified'
  | 'expired'
  | 'unavailable'
  | 'external_browser_required'
  | 'connection_error';

export type CourseraAuthMethod = 'email_password' | 'external_browser' | 'provider_oauth';

export type CourseraCurriculumSourceType =
  | 'authorized_api'
  | 'snapshot'
  | 'learner_import'
  | 'manual'
  | 'partial'
  | 'unavailable';

export type CourseraCapabilitySupportLevel =
  | 'supported'
  | 'limited'
  | 'requires_authorization'
  | 'unsupported'
  | 'unverified';

export interface CourseraCapabilityItem {
  readonly id: string;
  readonly label: string;
  readonly level: CourseraCapabilitySupportLevel;
  readonly note: string;
}

export interface CourseraBrowserStateDto {
  readonly exists: boolean;
  readonly visible: boolean;
  readonly profileId: string;
  readonly currentUrl: string | null;
  readonly lastEventReason: string | null;
  readonly lastError: string | null;
  readonly externalFallbackRecommended: boolean;
  readonly profileDirectory: string;
}

export interface CourseraLessonResolution {
  readonly lessonId: string;
  readonly targetUrl: string;
  readonly resolutionKind: 'direct_confirmed' | 'candidate_access_dependent' | 'navigation_required';
  readonly verificationStatus: CourseraUrlVerificationStatus;
  readonly requiresLearnerConfirmation: boolean;
  readonly matchedFromOriginalUrl: boolean;
}

export interface CourseraLessonUrlStats {
  readonly verifiedCount: number;
  readonly accessDependentCount: number;
  readonly unverifiedCount: number;
  readonly missingCount: number;
  readonly invalidCount: number;
  readonly unresolvedCount: number;
  readonly totalCount: number;
}

export interface CourseraSessionAllocationDto {
  readonly id: string;
  readonly sessionId: string;
  readonly courseId: string;
  readonly lessonId: string;
  readonly lessonTitle: string;
  readonly sequenceIndex: number;
  readonly partNumber: number | null;
  readonly allocatedMinutes: number;
  readonly recordedStudySeconds: number;
}

export interface CourseraRecoveryOutcomeDto {
  readonly recoveredCount: number;
  readonly recoveredSessionIds: readonly string[];
  readonly missedReconciledCount: number;
}

export interface CourseraLessonDto {
  readonly id: string;
  readonly courseId: string;
  readonly moduleId: string;
  readonly orderIndex: number;
  readonly title: string;
  readonly lessonType: CourseraLessonType;
  readonly estimatedMinutes: number | null;
  readonly externalUrl: string | null;
  readonly urlVerificationStatus: CourseraUrlVerificationStatus;
  readonly progressStatus: CourseraLessonProgressStatus;
  readonly completedAtUtc: UtcIsoString | null;
  readonly actualStudyMinutes: number | null;
  readonly loggedStudySeconds: number;
  readonly scheduledDateLocal: LocalDateString | null;
  readonly scheduledStartSec: number | null;
}

export interface CourseraModuleDto {
  readonly id: string;
  readonly courseId: string;
  readonly orderIndex: number;
  readonly title: string;
  readonly lessons: readonly CourseraLessonDto[];
}

export interface CourseraStudySessionDto {
  readonly id: string;
  readonly courseId: string;
  readonly planBlockId: string | null;
  readonly sessionNumber: number;
  readonly lessonIds: readonly string[];
  readonly lessonTitles: readonly string[];
  readonly allocations: readonly CourseraSessionAllocationDto[];
  readonly scheduledStartSec: number;
  readonly scheduledEndSec: number;
  readonly scheduledDateLocal: LocalDateString;
  readonly timezoneId: string;
  readonly durationMinutes: number;
  readonly plannedDurationMinutes: number;
  readonly actualElapsedSeconds: number;
  readonly status: CourseraSessionStatus;
  readonly targetAchieved: boolean;
  readonly targetOutcome?: CourseraTargetOutcome;
  readonly activeAllocationId?: string | null;
  readonly activeLessonId?: string | null;
  readonly isOverdue: boolean;
  readonly startedAtUtc: UtcIsoString | null;
  readonly lastCheckpointAtUtc: UtcIsoString | null;
  readonly finishedAtUtc: UtcIsoString | null;
  readonly version: number;
}

export interface CourseraCourseAggregateDto {
  readonly id: string;
  readonly platform: ExternalLearningPlatform;
  readonly canonicalUrl: string;
  readonly originalUserUrl: string | null;
  readonly entryUrl?: string | null;
  readonly normalizedCourseKey: string;
  readonly title: string;
  readonly instructor: string | null;
  readonly description: string | null;
  readonly estimatedTotalMinutes: number | null;
  readonly status: CourseraCourseStatus;
  readonly accessStatus: CourseraAccessStatus;
  readonly accessBrowserProfileId?: string;
  readonly accessAccountLabel: string | null;
  readonly accessAuthMethod?: CourseraAuthMethod | null;
  readonly accessLastError?: string | null;
  readonly accessConfirmedAtUtc: UtcIsoString | null;
  readonly accessExpiresAtUtc: UtcIsoString | null;
  readonly curriculumSourceType?: CourseraCurriculumSourceType;
  readonly curriculumSnapshotVersion?: string | null;
  readonly dailyMinutes: number;
  readonly weekdayMinutes?: Readonly<Record<string, number>>;
  readonly preferredTimeLocal: string;
  readonly selectedWeekdays: readonly WeekdayIndex[];
  readonly restDates?: readonly LocalDateString[];
  readonly startDateLocal: LocalDateString;
  readonly deadlineDateLocal: LocalDateString | null;
  readonly timezoneId: string;
  readonly allowLessonSplitting?: boolean;
  readonly modules: readonly CourseraModuleDto[];
  readonly sessions: readonly CourseraStudySessionDto[];
  readonly completedLessonsCount: number;
  readonly skippedLessonsCount: number;
  readonly inProgressLessonsCount: number;
  readonly totalLessonsCount: number;
  readonly progressPercent: number;
  readonly progressBasis: 'duration_weighted' | 'lesson_count';
  readonly remainingEstimatedMinutes: number;
  readonly actualStudyMinutesTotal: number;
  readonly trackedStudyMinutesTotal: number;
  readonly trackedStudySecondsTotal: number;
  readonly nextLessonId: string | null;
  readonly nextLessonTitle: string | null;
  readonly nextScheduledDateLocal: LocalDateString | null;
  readonly nextScheduledStartSec: number | null;
  readonly overdueSessionsCount: number;
  readonly createdAtUtc: UtcIsoString;
  readonly updatedAtUtc: UtcIsoString;
}

export type CourseraUrlValidationResult =
  | {
      readonly valid: true;
      readonly canonicalUrl: string;
      readonly normalizedCourseKey: string;
      readonly slug: string | null;
      readonly isCourseHome: boolean;
    }
  | {
      readonly valid: false;
      readonly reason: string;
    };

export interface CourseraScheduleConflictItem {
  readonly id: string;
  readonly title: string;
  readonly startSec: number;
  readonly endSec: number;
  readonly category: string;
}

export interface CourseraScheduleProposalItem {
  readonly id: string;
  readonly sessionNumber: number;
  readonly scheduledDateLocal: LocalDateString;
  readonly preferredTimeLocal: string;
  readonly startSec: number;
  readonly endSec: number;
  readonly durationMinutes: number;
  readonly lessonIds: readonly string[];
  readonly lessonTitles: readonly string[];
  readonly allocations?: readonly {
    readonly lessonId: string;
    readonly allocatedMinutes: number;
    readonly partNumber?: number | null;
  }[];
  readonly conflicts: readonly CourseraScheduleConflictItem[];
  readonly suggestedAlternativeTimes: readonly string[];
}

export interface CourseraSchedulePlanSummary {
  readonly totalEstimatedMinutes: number;
  readonly remainingLessonsCount: number;
  readonly requiredSessionsCount: number;
  readonly estimatedCompletionDateLocal: LocalDateString | null;
  readonly dailyMinutes: number;
  readonly weeklyMinutes: number;
  readonly deadlineFit: 'fits' | 'exceeds_deadline' | 'no_deadline';
  readonly unscheduledMinutes: number;
  readonly unscheduledLessonIds: readonly string[];
  readonly exhaustedEstimateLessonIds: readonly string[];
  readonly missingDurationLessonsCount: number;
  readonly preservedActiveSessionsCount: number;
  readonly terminationReason:
    | 'completed'
    | 'no_incomplete_lessons'
    | 'no_study_days'
    | 'horizon_exhausted'
    | 'no_calendar_capacity'
    | 'unsplittable_lesson_exceeds_budget'
    | 'impossible_deadline';
  readonly constraintWarning?: string | null;
  readonly sessions: readonly CourseraScheduleProposalItem[];
}

export interface CourseraProgressMetrics {
  readonly completedLessonsCount: number;
  readonly skippedLessonsCount: number;
  readonly inProgressLessonsCount: number;
  readonly remainingLessonsCount: number;
  readonly totalLessonsCount: number;
  readonly progressPercent: number;
  readonly progressBasis: 'duration_weighted' | 'lesson_count';
  readonly remainingEstimatedMinutes: number;
  readonly actualStudyMinutesTotal: number;
}
