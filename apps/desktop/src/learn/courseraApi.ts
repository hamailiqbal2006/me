import { invoke } from '@tauri-apps/api/core';
import type {
  CourseraCourseAggregateDto,
  CourseraCourseStatus,
  CourseraLessonProgressStatus,
  CourseraLessonType,
  WeekdayIndex,
} from '@me/contracts';

export interface CreateCourseraCoursePayload {
  url: string;
  title: string;
  instructor?: string | null;
  description?: string | null;
  estimatedTotalMinutes?: number | null;
  dailyMinutes?: number | null;
  preferredTimeLocal?: string | null;
  selectedWeekdays?: WeekdayIndex[] | null;
  startDateLocal?: string | null;
  deadlineDateLocal?: string | null;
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
  preferredTimeLocal?: string;
  selectedWeekdays?: WeekdayIndex[];
  startDateLocal?: string;
  deadlineDateLocal?: string | null;
  entryUrl?: string | null;
}

export interface SaveCourseraScheduleBlockPayload {
  sessionNumber: number;
  lessonIds: string[];
  lessonTitles: string[];
  startSec: number;
  endSec: number;
  scheduledDateLocal: string;
  durationMinutes: number;
}

export interface ConfirmCourseraSchedulePayload {
  courseId: string;
  dailyMinutes: number;
  preferredTimeLocal: string;
  selectedWeekdays: WeekdayIndex[];
  startDateLocal: string;
  deadlineDateLocal?: string | null;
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

export const openExternalUrl = (url: string) =>
  invoke<void>('open_external_link', { url });
