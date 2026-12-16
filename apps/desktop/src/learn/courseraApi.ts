import { invoke } from '@tauri-apps/api/core';
import { localDateTimeToEpochSec } from '@me/learn';
import type {
  CourseraAccessStatus,
  CourseraAuthMethod,
  CourseraBrowserStateDto,
  CourseraCourseAggregateDto,
  CourseraCourseStatus,
  CourseraCurriculumSourceType,
  CourseraLessonProgressStatus,
  CourseraLessonType,
  CourseraRecoveryOutcomeDto,
  CourseraTimerSnapshotDto,
  CourseraUrlVerificationStatus,
  WeekdayIndex,
} from '@me/contracts';

export interface CreateCourseraCoursePayload {
  url: string;
  originalUrl?: string | null;
  title: string;
  instructor?: string | null;
  description?: string | null;
  estimatedTotalMinutes?: number | null;
  dailyMinutes?: number | null;
  preferredTimeLocal?: string | null;
  selectedWeekdays?: WeekdayIndex[] | null;
  startDateLocal?: string | null;
  deadlineDateLocal?: string | null;
  timezoneId?: string | null;
  initialModules?: {
    title: string;
    lessons: {
      title: string;
      lessonType: CourseraLessonType;
      estimatedMinutes?: number | null;
      externalUrl?: string | null;
    }[];
  }[];
}

export interface UpdateCourseraCoursePayload {
  courseId: string;
  title?: string;
  instructor?: string | null;
  description?: string | null;
  estimatedTotalMinutes?: number | null;
  status?: CourseraCourseStatus;
  dailyMinutes?: number;
  weekdayMinutes?: Record<string, number>;
  preferredTimeLocal?: string;
  selectedWeekdays?: WeekdayIndex[];
  restDates?: string[];
  startDateLocal?: string;
  deadlineDateLocal?: string | null;
  timezoneId?: string;
  allowLessonSplitting?: boolean;
  entryUrl?: string | null;
}

export interface SaveCourseraAllocationPayload {
  lessonId: string;
  allocatedMinutes: number;
  partNumber?: number | null;
}

export interface SaveCourseraScheduleBlockPayload {
  sessionNumber: number;
  lessonIds: string[];
  lessonTitles: string[];
  allocations?: SaveCourseraAllocationPayload[];
  startSec: number;
  endSec: number;
  scheduledDateLocal: string;
  durationMinutes: number;
}

export interface ConfirmCourseraSchedulePayload {
  courseId: string;
  dailyMinutes: number;
  weekdayMinutes?: Record<string, number>;
  preferredTimeLocal: string;
  selectedWeekdays: WeekdayIndex[];
  restDates?: string[];
  startDateLocal: string;
  deadlineDateLocal?: string | null;
  timezoneId?: string;
  allowLessonSplitting?: boolean;
  sessions: SaveCourseraScheduleBlockPayload[];
}

export const listCourseraCourses = () =>
  invoke<CourseraCourseAggregateDto[]>('list_coursera_courses');

export const getCourseraCourse = (courseId: string) =>
  invoke<CourseraCourseAggregateDto>('get_coursera_course', { courseId });

export const createCourseraCourse = (input: CreateCourseraCoursePayload) =>
  invoke<CourseraCourseAggregateDto>('create_coursera_course', { input });

export interface ImportCourseraCurriculumPayload {
  courseId: string;
  replaceExisting: boolean;
  sourceType?: CourseraCurriculumSourceType | null;
  snapshotVersion?: string | null;
  modules: NonNullable<CreateCourseraCoursePayload['initialModules']>;
}

export const importCourseraCurriculum = (input: ImportCourseraCurriculumPayload) =>
  invoke<CourseraCourseAggregateDto>('import_coursera_curriculum', { input });

export const updateCourseraCourse = (input: UpdateCourseraCoursePayload) =>
  invoke<CourseraCourseAggregateDto>('update_coursera_course', { input });

export const deleteCourseraCourse = (courseId: string, confirmed: boolean) =>
  invoke<void>('delete_coursera_course', { courseId, confirmed });

export const upsertCourseraModule = (input: {
  courseId: string;
  moduleId?: string | null;
  title: string;
}) => invoke<CourseraCourseAggregateDto>('upsert_coursera_module', { input });

export const deleteCourseraModule = (courseId: string, moduleId: string) =>
  invoke<CourseraCourseAggregateDto>('delete_coursera_module', { courseId, moduleId });

export const reorderCourseraModules = (courseId: string, orderedModuleIds: string[]) =>
  invoke<CourseraCourseAggregateDto>('reorder_coursera_modules', {
    input: { courseId, orderedModuleIds },
  });

export const upsertCourseraLesson = (input: {
  courseId: string;
  moduleId: string;
  lessonId?: string | null;
  title: string;
  lessonType: CourseraLessonType;
  estimatedMinutes?: number | null;
  externalUrl?: string | null;
  urlVerificationStatus?: CourseraUrlVerificationStatus | null;
}) => invoke<CourseraCourseAggregateDto>('upsert_coursera_lesson', { input });

export const deleteCourseraLesson = (courseId: string, lessonId: string) =>
  invoke<CourseraCourseAggregateDto>('delete_coursera_lesson', { courseId, lessonId });

export const reorderCourseraLessons = (
  courseId: string,
  moduleId: string,
  orderedLessonIds: string[]
) =>
  invoke<CourseraCourseAggregateDto>('reorder_coursera_lessons', {
    input: { courseId, moduleId, orderedLessonIds },
  });

export const updateCourseraLessonProgress = (input: {
  courseId: string;
  lessonId: string;
  progressStatus: CourseraLessonProgressStatus;
  actualStudyMinutes?: number | null;
  confirmCompletion: boolean;
}) => invoke<CourseraCourseAggregateDto>('update_coursera_lesson_progress', { input });

export const confirmCourseraSchedule = (input: ConfirmCourseraSchedulePayload) =>
  invoke<CourseraCourseAggregateDto>('confirm_coursera_schedule', { input });

export const rescheduleCourseraSession = (input: {
  courseId: string;
  sessionId: string;
  newStartSec: number;
  newEndSec: number;
  newScheduledDateLocal: string;
}) => invoke<CourseraCourseAggregateDto>('reschedule_coursera_session', { input });

export const startCourseraSession = (input: {
  courseId: string;
  sessionId: string;
  initialLessonId?: string | null;
  checkpointId?: string | null;
  expectedVersion?: number | null;
}) => invoke<CourseraCourseAggregateDto>('start_coursera_session', { input });

export const pauseCourseraSession = (input: {
  courseId: string;
  sessionId: string;
  cumulativeElapsedSeconds: number;
  checkpointId: string;
  expectedVersion?: number | null;
}) => invoke<CourseraCourseAggregateDto>('pause_coursera_session', { input });

export const resumeCourseraSession = (input: {
  courseId: string;
  sessionId: string;
  initialLessonId?: string | null;
  checkpointId?: string | null;
  expectedVersion?: number | null;
}) => invoke<CourseraCourseAggregateDto>('resume_coursera_session', { input });

export const saveCourseraTimerCheckpoint = (input: {
  courseId: string;
  sessionId: string;
  cumulativeElapsedSeconds: number;
  checkpointId: string;
  expectedVersion?: number | null;
}) => invoke<CourseraCourseAggregateDto>('save_coursera_timer_checkpoint', { input });

export const finishCourseraSession = (input: {
  courseId: string;
  sessionId: string;
  cumulativeElapsedSeconds: number;
  checkpointId: string;
  expectedVersion?: number | null;
}) => invoke<CourseraCourseAggregateDto>('finish_coursera_session', { input });

export const switchCourseraActiveLesson = (input: {
  courseId: string;
  sessionId: string;
  lessonId: string;
  cumulativeElapsedSeconds?: number | null;
  checkpointId: string;
  expectedVersion?: number | null;
}) => invoke<CourseraCourseAggregateDto>('switch_coursera_active_lesson', { input });

export const getCourseraActiveTimerState = () =>
  invoke<CourseraTimerSnapshotDto | null>('get_coursera_active_timer_state');

export const notifyCourseraSystemSuspend = () =>
  invoke<void>('notify_coursera_system_suspend');

export const notifyCourseraSystemResume = () =>
  invoke<CourseraTimerSnapshotDto | null>('notify_coursera_system_resume');

export const recoverInterruptedCourseraSessions = () =>
  invoke<CourseraRecoveryOutcomeDto>('recover_interrupted_coursera_sessions');

export const extendCourseraLessonEstimate = (
  courseId: string,
  lessonId: string,
  additionalMinutes: number
) => invoke<CourseraCourseAggregateDto>('extend_coursera_lesson_estimate', { courseId, lessonId, additionalMinutes });

export const setCourseraCourseAccess = (input: {
  courseId: string;
  accessStatus: CourseraAccessStatus;
  accountLabel?: string | null;
  browserProfileId?: string | null;
  authMethod?: CourseraAuthMethod | null;
  lastError?: string | null;
}) => invoke<CourseraCourseAggregateDto>('set_coursera_course_access', { input });

export const switchCourseraAccount = (input: {
  browserProfileId?: string | null;
  newAccountLabel?: string | null;
}) => invoke<number>('switch_coursera_account', { input });

export interface CourseraBrowserBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
}

export const openOrNavigateCourseraWebview = (
  url: string,
  bounds: CourseraBrowserBounds,
  forceNavigate = false
) => invoke<CourseraBrowserStateDto>('open_or_navigate_coursera_webview', { url, bounds, forceNavigate });

export const setCourseraWebviewBounds = (bounds: CourseraBrowserBounds) =>
  invoke<CourseraBrowserStateDto>('set_coursera_webview_bounds', { bounds });

export const getCourseraWebviewState = () =>
  invoke<CourseraBrowserStateDto>('get_coursera_webview_state');

export const captureCurrentCourseraLessonUrl = (input: {
  courseId: string;
  lessonId: string;
  fallbackUrl?: string | null;
}) => invoke<CourseraCourseAggregateDto>('capture_current_coursera_lesson_url', input);

export const closeCourseraWebview = () =>
  invoke<void>('close_coursera_webview');

export const updateCourseraLessonUrl = (input: {
  courseId: string;
  lessonId: string;
  externalUrl?: string | null;
  urlVerificationStatus: CourseraUrlVerificationStatus;
}) => invoke<CourseraCourseAggregateDto>('update_coursera_lesson_url', { input });

export const openExternalUrl = (url: string) =>
  invoke<void>('open_external_link', { url });

export interface CourseraDailyGoal {
  dateLocal: string;
  goalSeconds: number;
  reportedSeconds: number;
  estimatedSeconds: number;
  studiedSeconds: number;
  hasSnapshot: boolean;
  hasManualReport: boolean;
}
export const getCourseraDailyGoal = (courseId: string, dateLocal: string, timezoneId: string, reportedSeconds?: number) => {
  const next = new Date(dateLocal+'T00:00:00Z');
  next.setUTCDate(next.getUTCDate()+1);
  return invoke<CourseraDailyGoal>('coursera_daily_goal', { courseId, dateLocal, reportedSeconds,
    dayStartSec:localDateTimeToEpochSec(dateLocal,'00:00',timezoneId),
    dayEndSec:localDateTimeToEpochSec(next.toISOString().slice(0,10),'00:00',timezoneId),
  });
};
export const syncCourseraCompanion = () => invoke<{connected:boolean;imported:number}>('sync_coursera_companion');

export const courseraDayBounds = (dateLocal: string, timezoneId: string) => {
  const next = new Date(dateLocal+'T00:00:00Z');
  next.setUTCDate(next.getUTCDate()+1);
  return {dateLocal,dayStartSec:localDateTimeToEpochSec(dateLocal,'00:00',timezoneId),
    dayEndSec:localDateTimeToEpochSec(next.toISOString().slice(0,10),'00:00',timezoneId)};
};
export const getCourseraGoalWindow = (courseId:string, dates:readonly string[], timezoneId:string) =>
  invoke<CourseraDailyGoal[]>('coursera_goal_window',{courseId,days:dates.map(date=>courseraDayBounds(date,timezoneId))});
