import type {
  CourseraCourseAggregateDto,
  CourseraModuleDto,
  CourseraProgressMetrics,
  CourseraScheduleConflictItem,
  CourseraSchedulePlanSummary,
  CourseraScheduleProposalItem,
  CourseraStudySessionDto,
  CourseraUrlValidationResult,
  LocalDateString,
  WeekdayIndex,
} from '@me/contracts';
import { addDaysToLocalDate, isValidLocalDateString } from './scheduler.ts';

const TRACKING_QUERY_PREFIXES = ['utm_', 'trk', 'fbclid', 'gclid', 'mc_', 'ref', 'referrer'];
const DISALLOWED_PATHS = ['/login', '/signup', '/register', '/account', '/payments', '/cart', '/checkout', '/oauth'];
const COURSERA_COURSE_ROOT_PREFIXES = [
  '/learn/',
  '/specializations/',
  '/professional-certificates/',
  '/projects/',
  '/degrees/',
  '/mastertrack/',
  '/programs/',
];

const DEFAULT_FALLBACK_LESSON_MINUTES = 30;

function isCourseraHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower.includes('xn--')) return false;
  if (lower === 'coursera.org' || lower === 'www.coursera.org') return true;
  if (!lower.endsWith('.coursera.org')) return false;
  const sub = lower.slice(0, -'.coursera.org'.length);
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(sub);
}

/**
 * Strictly validates Coursera-owned HTTPS course and lesson URLs locally without
 * network calls, scraping, login automation, or credential handling.
 */
export function validateCourseraUrl(
  rawUrl: string,
  options: { requireCoursePath?: boolean } = {}
): CourseraUrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Paste a Coursera HTTPS course URL.' };
  }
  if (/[\s<>]/.test(trimmed)) {
    return { valid: false, reason: 'URL must not contain spaces or invalid characters.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Enter a valid HTTPS URL (for example https://www.coursera.org/learn/...).' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Only HTTPS Coursera links are permitted.' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'URL must not contain embedded credentials.' };
  }
  if (parsed.port && parsed.port !== '443') {
    return { valid: false, reason: 'Non-standard URL ports are not permitted.' };
  }
  if (!isCourseraHostname(parsed.hostname)) {
    return { valid: false, reason: 'Enter an official coursera.org URL.' };
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '') || '/';
  const lowerPath = normalizedPath.toLowerCase();
  if (DISALLOWED_PATHS.some((prefix) => lowerPath === prefix || lowerPath.startsWith(`${prefix}/`))) {
    return { valid: false, reason: 'Account, payment, and login links cannot be added as courses.' };
  }

  const isCoursePath = COURSERA_COURSE_ROOT_PREFIXES.some((prefix) => lowerPath.startsWith(prefix));
  const segments = normalizedPath.split('/').filter(Boolean);
  const requireCoursePath = options.requireCoursePath ?? true;
  if (requireCoursePath && (!isCoursePath || segments.length < 2)) {
    return {
      valid: false,
      reason: 'Use a specific Coursera course link such as https://www.coursera.org/learn/course-name.',
    };
  }

  // Course imports always point to the course home, even when the user pasted
  // a deep link to one lecture. Lesson URLs remain unchanged when validation is
  // called with requireCoursePath:false.
  const canonicalPath = requireCoursePath && isCoursePath
    ? '/' + segments[0] + '/' + segments[1]
    : normalizedPath;

  const keptParams = new URLSearchParams();
  for (const [k, v] of parsed.searchParams.entries()) {
    const lk = k.toLowerCase();
    if (!TRACKING_QUERY_PREFIXES.some((p) => lk === p || lk.startsWith(p))) {
      keptParams.append(k, v);
    }
  }
  const canonicalHost = parsed.hostname.toLowerCase() === 'coursera.org'
    ? 'www.coursera.org'
    : parsed.hostname.toLowerCase();
  const querySuffix = keptParams.toString() ? `?${keptParams.toString()}` : '';
  const canonicalUrl = `https://${canonicalHost}${canonicalPath}${querySuffix}`;
  const slug = segments[1] ?? null;

  return {
    valid: true,
    canonicalUrl,
    normalizedCourseKey: `coursera:${canonicalPath.toLowerCase()}`,
    slug,
    isCourseHome: segments.length === 2 && isCoursePath,
  };
}

export function deriveTitleFromCourseraSlug(slug: string | null): string {
  if (!slug) return '';
  const acronyms: Record<string, string> = {
    ai: 'AI',
    ml: 'ML',
    dl: 'DL',
    dlai: 'DLAI',
    api: 'API',
    aws: 'AWS',
    llm: 'LLM',
    gpt: 'GPT',
    sql: 'SQL',
    nlp: 'NLP',
    ux: 'UX',
    ui: 'UI',
    devops: 'DevOps',
    gcp: 'GCP',
    ibm: 'IBM',
  };
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => acronyms[word.toLowerCase()] ?? word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * Calculates honest manual Coursera progress. Uses duration-weighted progress
 * when every lesson has a positive estimated duration; otherwise uses lesson counts.
 */
export function calculateCourseraProgress(
  modules: readonly CourseraModuleDto[],
  fallbackCourseEstimatedMinutes?: number | null
): CourseraProgressMetrics {
  const lessons = modules.flatMap((m) => m.lessons);
  const totalLessonsCount = lessons.length;
  let completedLessonsCount = 0;
  let skippedLessonsCount = 0;
  let inProgressLessonsCount = 0;
  let remainingLessonsCount = 0;
  let actualStudyMinutesTotal = 0;

  let allHaveDuration = totalLessonsCount > 0;
  let totalDurationMinutes = 0;
  let completedDurationMinutes = 0;
  let remainingDurationMinutes = 0;

  for (const lesson of lessons) {
    actualStudyMinutesTotal += Math.max(0, Math.round(lesson.actualStudyMinutes ?? 0));
    const est = lesson.estimatedMinutes != null && lesson.estimatedMinutes > 0
      ? Math.round(lesson.estimatedMinutes)
      : null;
    if (est == null) {
      allHaveDuration = false;
    } else {
      totalDurationMinutes += est;
    }

    switch (lesson.progressStatus) {
      case 'completed':
        completedLessonsCount += 1;
        if (est != null) completedDurationMinutes += est;
        break;
      case 'skipped':
        skippedLessonsCount += 1;
        break;
      case 'in_progress':
        inProgressLessonsCount += 1;
        remainingLessonsCount += 1;
        if (est != null) remainingDurationMinutes += est;
        break;
      case 'not_started':
      default:
        remainingLessonsCount += 1;
        if (est != null) remainingDurationMinutes += est;
        break;
    }
  }

  let progressBasis: 'duration_weighted' | 'lesson_count' = 'lesson_count';
  let progressPercent = 0;
  if (totalLessonsCount > 0) {
    if (allHaveDuration && totalDurationMinutes > 0) {
      progressBasis = 'duration_weighted';
      progressPercent = Math.round((completedDurationMinutes / totalDurationMinutes) * 100);
    } else {
      progressPercent = Math.round((completedLessonsCount / totalLessonsCount) * 100);
    }
  }

  let remainingEstimatedMinutes = remainingDurationMinutes;
  if (!allHaveDuration && remainingLessonsCount > 0) {
    if (fallbackCourseEstimatedMinutes && fallbackCourseEstimatedMinutes > 0 && totalLessonsCount > 0) {
      const prorated = Math.round(
        (fallbackCourseEstimatedMinutes * remainingLessonsCount) / totalLessonsCount
      );
      remainingEstimatedMinutes = Math.max(remainingDurationMinutes, prorated);
    } else if (remainingDurationMinutes === 0) {
      remainingEstimatedMinutes = remainingLessonsCount * DEFAULT_FALLBACK_LESSON_MINUTES;
    }
  }

  return {
    completedLessonsCount,
    skippedLessonsCount,
    inProgressLessonsCount,
    remainingLessonsCount,
    totalLessonsCount,
    progressPercent: Math.max(0, Math.min(100, progressPercent)),
    progressBasis,
    remainingEstimatedMinutes,
    actualStudyMinutesTotal,
  };
}

export function localDateTimeToEpochSec(dateLocal: LocalDateString, timeLocal: string): number {
  const [y, m, d] = dateLocal.split('-').map(Number);
  const [hh, mm] = timeLocal.split(':').map(Number);
  const dt = new Date(y, m - 1, d, hh, mm, 0, 0);
  return Math.floor(dt.getTime() / 1000);
}

export function epochSecToLocalDate(epochSec: number): LocalDateString {
  const dt = new Date(epochSec * 1000);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function epochSecToLocalTime(epochSec: number): string {
  const dt = new Date(epochSec * 1000);
  return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
}

export interface ExistingPlanWindowBlock {
  readonly id: string;
  readonly title: string;
  readonly startSec: number;
  readonly endSec: number;
  readonly category: string;
  readonly completed?: boolean;
  readonly courseId?: string | null;
  readonly externalCourseId?: string | null;
}

export interface BuildCourseraScheduleInput {
  readonly courseId?: string;
  readonly modules: readonly CourseraModuleDto[];
  readonly dailyMinutes: number;
  /** Optional per-weekday capacity; weekday keys use JS Sunday=0 through Saturday=6. */
  readonly dailyMinutesByWeekday?: Readonly<Partial<Record<WeekdayIndex, number>>>;
  readonly preferredTimeLocal: string;
  readonly selectedWeekdays: readonly WeekdayIndex[];
  readonly startDateLocal: LocalDateString;
  readonly deadlineDateLocal?: LocalDateString | null;
  readonly estimatedTotalMinutes?: number | null;
  readonly existingBlocks: readonly ExistingPlanWindowBlock[];
  readonly overridesBySessionIndex?: Readonly<Record<number, { dateLocal?: string; timeLocal?: string }>>;
  readonly nowEpochSec?: number;
}

function findFreeSlotTimesForDate(
  dateLocal: LocalDateString,
  durationMinutes: number,
  existingBlocks: readonly ExistingPlanWindowBlock[],
  courseId?: string,
  nowEpochSec?: number
): string[] {
  const out: string[] = [];
  const durSec = Math.max(15, durationMinutes) * 60;
  for (let minute = 7 * 60; minute + durationMinutes <= 22 * 60 + 30; minute += 30) {
    const timeLocal = `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
    const startSec = localDateTimeToEpochSec(dateLocal, timeLocal);
    const endSec = startSec + durSec;
    if (nowEpochSec != null && startSec < nowEpochSec) continue;
    const collides = existingBlocks.some((block) => {
      if (courseId && block.externalCourseId === courseId && !block.completed) return false;
      if (block.courseId && block.completed) return false;
      return startSec < block.endSec && block.startSec < endSec;
    });
    if (!collides) out.push(timeLocal);
    if (out.length >= 4) break;
  }
  return out;
}

function weekdayForDate(dateLocal: LocalDateString): WeekdayIndex {
  const [year, month, day] = dateLocal.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay() as WeekdayIndex;
}

/**
 * Builds one study block per selected study day, packing whole lessons up to
 * that weekday's available minutes. A single lesson longer than the selected
 * budget remains intact in its own block so its video can be resumed on Coursera.
 */
export function buildCourseraSchedulePlan(input: BuildCourseraScheduleInput): CourseraSchedulePlanSummary {
  const fallbackDailyMinutes = Math.max(15, Math.min(360, Math.round(input.dailyMinutes || 45)));
  const preferredTimeLocal = /^([01]\\d|2[0-3]):[0-5]\\d$/.test(input.preferredTimeLocal)
    ? input.preferredTimeLocal
    : '19:00';
  const selectedDays = [...new Set(input.selectedWeekdays.filter((day) =>
    Number.isInteger(day) && day >= 0 && day <= 6
  ))];
  const activeWeekdays: WeekdayIndex[] = selectedDays.length > 0
    ? selectedDays
    : [1, 2, 3, 4, 5];
  const activeDaySet = new Set<WeekdayIndex>(activeWeekdays);
  const minutesForDay = (weekday: WeekdayIndex) => {
    const configured = input.dailyMinutesByWeekday?.[weekday];
    return Math.max(15, Math.min(360, Math.round(
      Number.isFinite(configured) && configured != null ? configured : fallbackDailyMinutes
    )));
  };
  let weeklyMinutes = 0;
  for (const weekday of activeWeekdays) weeklyMinutes += minutesForDay(weekday);
  const averageDailyMinutes = Math.round(weeklyMinutes / activeWeekdays.length);

  const remainingLessons = input.modules
    .flatMap((module) => module.lessons)
    .filter((lesson) => lesson.progressStatus === 'not_started' || lesson.progressStatus === 'in_progress');
  const estimatedTotalForCourse = input.estimatedTotalMinutes && input.estimatedTotalMinutes > 0
    ? Math.round(input.estimatedTotalMinutes)
    : null;
  const grouped: {
    lessonIds: string[];
    lessonTitles: string[];
    durationMinutes: number;
    dateLocal: LocalDateString;
  }[] = [];

  const baseDate = isValidLocalDateString(input.startDateLocal)
    ? input.startDateLocal
    : epochSecToLocalDate(Math.floor(Date.now() / 1000));

  if (remainingLessons.length > 0) {
    const missingCount = remainingLessons.filter((lesson) =>
      !lesson.estimatedMinutes || lesson.estimatedMinutes <= 0
    ).length;
    const knownMinutes = remainingLessons.reduce((sum, lesson) =>
      sum + (lesson.estimatedMinutes && lesson.estimatedMinutes > 0 ? lesson.estimatedMinutes : 0), 0
    );
    const remainingBudget = estimatedTotalForCourse != null && estimatedTotalForCourse > knownMinutes && missingCount > 0
      ? Math.max(1, Math.round((estimatedTotalForCourse - knownMinutes) / missingCount))
      : DEFAULT_FALLBACK_LESSON_MINUTES;

    let lessonIndex = 0;
    const remainingMinutesByLessonId = new Map<string, number>(
      remainingLessons.map((lesson): [string, number] => [
        lesson.id,
        lesson.estimatedMinutes && lesson.estimatedMinutes > 0
          ? Math.round(lesson.estimatedMinutes)
          : remainingBudget,
      ])
    );
    const partNumberByLessonId = new Map<string, number>();

    for (let offset = 0; offset < 730 && lessonIndex < remainingLessons.length && grouped.length < 366; offset += 1) {
      const dateLocal = addDaysToLocalDate(baseDate, offset);
      const weekday = weekdayForDate(dateLocal);
      if (!activeDaySet.has(weekday)) continue;
      if (
        input.nowEpochSec != null &&
        localDateTimeToEpochSec(dateLocal, preferredTimeLocal) < input.nowEpochSec
      ) continue;

      const dayCapacity = minutesForDay(weekday);
      const lessonIds: string[] = [];
      const lessonTitles: string[] = [];
      let durationMinutes = 0;

      while (lessonIndex < remainingLessons.length) {
        const lesson = remainingLessons[lessonIndex];
        const lessonMinutes = remainingMinutesByLessonId.get(lesson.id) ?? remainingBudget;
        const previousPartNumber = partNumberByLessonId.get(lesson.id) ?? 0;
        const needsOwnSession = lessonMinutes > dayCapacity || previousPartNumber > 0;

        if (needsOwnSession) {
          // Long readings, assignments and labs become resumable time-boxed
          // sessions. The same lesson ID is retained so one final completion
          // action records the actual Coursera item only once.
          if (lessonIds.length > 0) break;

          const partNumber = previousPartNumber + 1;
          const chunkMinutes = Math.min(dayCapacity, lessonMinutes);
          lessonIds.push(lesson.id);
          lessonTitles.push(`${lesson.title} · Part ${partNumber}`);
          durationMinutes += chunkMinutes;

          const minutesLeft = lessonMinutes - chunkMinutes;
          if (minutesLeft > 0) {
            remainingMinutesByLessonId.set(lesson.id, minutesLeft);
            partNumberByLessonId.set(lesson.id, partNumber);
          } else {
            remainingMinutesByLessonId.delete(lesson.id);
            partNumberByLessonId.delete(lesson.id);
            lessonIndex += 1;
          }
          break;
        }

        if (lessonIds.length > 0 && durationMinutes + lessonMinutes > dayCapacity) break;

        lessonIds.push(lesson.id);
        lessonTitles.push(lesson.title);
        durationMinutes += lessonMinutes;
        remainingMinutesByLessonId.delete(lesson.id);
        lessonIndex += 1;

        if (durationMinutes >= dayCapacity) break;
      }

      if (lessonIds.length > 0) {
        grouped.push({ lessonIds, lessonTitles, durationMinutes, dateLocal });
      }
    }

    if (lessonIndex < remainingLessons.length) {
      throw new Error('This curriculum needs more than 366 study sessions. Increase your daily study time or select more study days.');
    }
  } else if (estimatedTotalForCourse != null && input.modules.every((module) => module.lessons.length === 0)) {
    let remainingMinutes = estimatedTotalForCourse;
    let sessionIndex = 1;
    for (let offset = 0; offset < 730 && remainingMinutes > 0 && grouped.length < 366; offset += 1) {
      const dateLocal = addDaysToLocalDate(baseDate, offset);
      const weekday = weekdayForDate(dateLocal);
      if (!activeDaySet.has(weekday)) continue;
      if (
        input.nowEpochSec != null &&
        localDateTimeToEpochSec(dateLocal, preferredTimeLocal) < input.nowEpochSec
      ) continue;

      const durationMinutes = Math.min(minutesForDay(weekday), remainingMinutes);
      grouped.push({
        lessonIds: [],
        lessonTitles: [`Study session ${String(sessionIndex).padStart(2, '0')}`],
        durationMinutes,
        dateLocal,
      });
      remainingMinutes -= durationMinutes;
      sessionIndex += 1;
    }
    if (remainingMinutes > 0) {
      throw new Error('The estimated course duration needs more than 366 study sessions. Increase your daily study time or select more study days.');
    }
  }

  const sessions: CourseraScheduleProposalItem[] = grouped.map((bucket, idx) => {
    const override = input.overridesBySessionIndex?.[idx];
    const dateLocal = override?.dateLocal && isValidLocalDateString(override.dateLocal)
      ? override.dateLocal
      : bucket.dateLocal;
    const timeLocal = override?.timeLocal && /^([01]\\d|2[0-3]):[0-5]\\d$/.test(override.timeLocal)
      ? override.timeLocal
      : preferredTimeLocal;

    const startSec = localDateTimeToEpochSec(dateLocal, timeLocal);
    const endSec = startSec + bucket.durationMinutes * 60;
    const conflicts: CourseraScheduleConflictItem[] = input.existingBlocks
      .filter((block) => {
        if (input.courseId && block.externalCourseId === input.courseId && !block.completed) return false;
        if (block.courseId && block.completed) return false;
        return startSec < block.endSec && block.startSec < endSec;
      })
      .map((block) => ({
        id: block.id,
        title: block.title,
        startSec: block.startSec,
        endSec: block.endSec,
        category: block.category,
      }));
    const suggestedAlternativeTimes = conflicts.length > 0
      ? findFreeSlotTimesForDate(dateLocal, bucket.durationMinutes, input.existingBlocks, input.courseId, input.nowEpochSec)
      : [];

    return {
      id: `proposal_${idx + 1}`,
      sessionNumber: idx + 1,
      scheduledDateLocal: dateLocal,
      preferredTimeLocal: timeLocal,
      startSec,
      endSec,
      durationMinutes: bucket.durationMinutes,
      lessonIds: bucket.lessonIds,
      lessonTitles: bucket.lessonTitles,
      conflicts,
      suggestedAlternativeTimes,
    };
  });

  const totalEstimatedMinutes = grouped.reduce((sum, group) => sum + group.durationMinutes, 0);
  const estimatedCompletionDateLocal = sessions.length > 0
    ? sessions[sessions.length - 1].scheduledDateLocal
    : null;
  let deadlineFit: 'fits' | 'exceeds_deadline' | 'no_deadline' = 'no_deadline';
  if (input.deadlineDateLocal && isValidLocalDateString(input.deadlineDateLocal)) {
    deadlineFit = !estimatedCompletionDateLocal || estimatedCompletionDateLocal <= input.deadlineDateLocal
      ? 'fits'
      : 'exceeds_deadline';
  }

  return {
    totalEstimatedMinutes,
    remainingLessonsCount: remainingLessons.length,
    requiredSessionsCount: sessions.length,
    estimatedCompletionDateLocal,
    dailyMinutes: averageDailyMinutes,
    weeklyMinutes,
    deadlineFit,
    sessions,
  };
}

export function findOverdueCourseraSessions(
  course: Pick<CourseraCourseAggregateDto, 'sessions'>,
  nowEpochSec: number
): CourseraStudySessionDto[] {
  return course.sessions.filter(
    (s) => s.status === 'scheduled' && s.scheduledEndSec < nowEpochSec
  );
}

/**
 * Selects the session shown on the Today dashboard.
 * A deliberate Plan highlight wins; otherwise today's block wins over a
 * previously selected lesson, then the next chronological pending block.
 */
export function selectCourseraStudySession(
  sessions: readonly CourseraStudySessionDto[],
  todayDateLocal: string,
  highlightedLessonId?: string | null
): CourseraStudySessionDto | null {
  const pending = sessions
    .filter((session) => session.status === 'scheduled')
    .slice()
    .sort((a, b) => a.scheduledStartSec - b.scheduledStartSec);

  if (highlightedLessonId) {
    const highlighted = pending.find((session) => session.lessonIds.includes(highlightedLessonId));
    if (highlighted) return highlighted;
  }

  return pending.find((session) => session.scheduledDateLocal === todayDateLocal)
    ?? pending[0]
    ?? null;
}

/** Accrues a timer from real elapsed milliseconds, including delayed background ticks. */
export function advanceCourseraTimerClock(
  elapsedSeconds: number,
  lastTickAtMs: number,
  nowMs: number
): { elapsedSeconds: number; lastTickAtMs: number } {
  const elapsed = Number.isFinite(elapsedSeconds) ? Math.max(0, Math.floor(elapsedSeconds)) : 0;
  const lastTick = Number.isFinite(lastTickAtMs) ? Math.max(0, Math.floor(lastTickAtMs)) : 0;
  const now = Number.isFinite(nowMs) ? Math.max(lastTick, Math.floor(nowMs)) : lastTick;
  const wholeSeconds = Math.floor((now - lastTick) / 1000);
  return {
    elapsedSeconds: elapsed + wholeSeconds,
    // Preserve sub-second remainder so repeated slightly-late ticks do not drift.
    lastTickAtMs: lastTick + wholeSeconds * 1000,
  };
}

export function suggestCourseraRecoverySlots(
  durationMinutes: number,
  fromDateLocal: LocalDateString,
  existingBlocks: readonly ExistingPlanWindowBlock[],
  courseId?: string,
  nowEpochSec?: number
): { dateLocal: LocalDateString; timeLocal: string; startSec: number; endSec: number }[] {
  const candidates: { dateLocal: LocalDateString; timeLocal: string; startSec: number; endSec: number }[] = [];
  const durSec = Math.max(15, durationMinutes) * 60;
  for (let offset = 0; offset < 7 && candidates.length < 4; offset += 1) {
    const dateLocal = addDaysToLocalDate(fromDateLocal, offset);
    const freeTimes = findFreeSlotTimesForDate(dateLocal, durationMinutes, existingBlocks, courseId, nowEpochSec);
    for (const timeLocal of freeTimes) {
      const startSec = localDateTimeToEpochSec(dateLocal, timeLocal);
      candidates.push({
        dateLocal,
        timeLocal,
        startSec,
        endSec: startSec + durSec,
      });
      if (candidates.length >= 4) break;
    }
  }
  return candidates;
}
