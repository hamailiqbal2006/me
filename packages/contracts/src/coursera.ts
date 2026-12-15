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

export type CourseraSessionStatus = 'scheduled' | 'completed' | 'skipped';

export interface CourseraLessonDto {
  readonly id: string;
  readonly courseId: string;
  readonly moduleId: string;
  readonly orderIndex: number;
  readonly title: string;
  readonly lessonType: CourseraLessonType;
  readonly estimatedMinutes: number | null;
  readonly externalUrl: string | null;
  readonly progressStatus: CourseraLessonProgressStatus;
  readonly completedAtUtc: UtcIsoString | null;
  readonly actualStudyMinutes: number | null;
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
  readonly scheduledStartSec: number;
  readonly scheduledEndSec: number;
  readonly scheduledDateLocal: LocalDateString;
  readonly durationMinutes: number;
  readonly actualElapsedSeconds: number;
  readonly status: CourseraSessionStatus;
  readonly isOverdue: boolean;
}

export interface CourseraCourseAggregateDto {
  readonly id: string;
  readonly platform: ExternalLearningPlatform;
  readonly canonicalUrl: string;
  readonly entryUrl?: string | null;
  readonly normalizedCourseKey: string;
  readonly title: string;
  readonly instructor: string | null;
  readonly description: string | null;
  readonly estimatedTotalMinutes: number | null;
  readonly status: CourseraCourseStatus;
  readonly dailyMinutes: number;
  readonly preferredTimeLocal: string;
  readonly selectedWeekdays: readonly WeekdayIndex[];
  readonly startDateLocal: LocalDateString;
  readonly deadlineDateLocal: LocalDateString | null;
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
