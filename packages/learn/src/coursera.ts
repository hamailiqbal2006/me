import type {
  CourseraAccessStatus,
  CourseraCapabilityItem,
  CourseraCourseAggregateDto,
  CourseraCurriculumSourceType,
  CourseraDailyProgressSummary,
  CourseraLessonDto,
  CourseraLessonResolution,
  CourseraLessonUrlStats,
  CourseraModuleDto,
  CourseraProgressMetrics,
  CourseraScheduleConflictItem,
  CourseraSchedulePlanSummary,
  CourseraScheduleProposalItem,
  CourseraStudySessionDto,
  CourseraTodayStateSummary,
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

export function detectLocalTimezoneId(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && tz.trim() ? tz.trim() : 'UTC';
  } catch {
    return 'UTC';
  }
}

export function normalizeTimeZoneId(timeZone?: string | null): string | null {
  const trimmed = timeZone?.trim();
  if (!trimmed) return null;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
    return trimmed;
  } catch {
    return null;
  }
}

function getZonedParts(epochMs: number, timeZone: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(epochMs));
  const num = (type: string): number => {
    const val = parts.find((p) => p.type === type)?.value ?? '0';
    return Number.parseInt(val, 10) || 0;
  };
  return {
    year: num('year'),
    month: num('month'),
    day: num('day'),
    hour: num('hour') === 24 ? 0 : num('hour'),
    minute: num('minute'),
    second: num('second'),
  };
}

export function localDateTimeToEpochSec(
  dateLocal: LocalDateString,
  timeLocal: string,
  timeZone?: string | null
): number {
  const [y, m, d] = dateLocal.split('-').map(Number);
  const [hh, mm] = timeLocal.split(':').map(Number);
  const tz = normalizeTimeZoneId(timeZone);
  if (!tz) {
    const dt = new Date(y, m - 1, d, hh, mm, 0, 0);
    return Math.floor(dt.getTime() / 1000);
  }
  const targetMs = Date.UTC(y, m - 1, d, hh, mm, 0, 0);
  let candidate = targetMs;
  let lastDiff = 0;
  for (let i = 0; i < 4; i += 1) {
    const z = getZonedParts(candidate, tz);
    const renderedMs = Date.UTC(z.year, z.month - 1, z.day, z.hour, z.minute, 0, 0);
    const diff = targetMs - renderedMs;
    if (diff === 0) break;
    if (i > 0 && diff === -lastDiff) {
      candidate = Math.max(candidate, candidate + diff);
      break;
    }
    lastDiff = diff;
    candidate += diff;
  }
  return Math.floor(candidate / 1000);
}

export function epochSecToLocalDate(epochSec: number, timeZone?: string | null): LocalDateString {
  const tz = normalizeTimeZoneId(timeZone);
  if (tz) {
    const z = getZonedParts(epochSec * 1000, tz);
    return `${String(z.year).padStart(4, '0')}-${String(z.month).padStart(2, '0')}-${String(z.day).padStart(2, '0')}`;
  }
  const dt = new Date(epochSec * 1000);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function epochSecToLocalTime(epochSec: number, timeZone?: string | null): string {
  const tz = normalizeTimeZoneId(timeZone);
  if (tz) {
    const z = getZonedParts(epochSec * 1000, tz);
    return `${String(z.hour).padStart(2, '0')}:${String(z.minute).padStart(2, '0')}`;
  }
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
  readonly restDates?: readonly LocalDateString[];
  readonly startDateLocal: LocalDateString;
  readonly deadlineDateLocal?: LocalDateString | null;
  readonly timezoneId?: string | null;
  readonly estimatedTotalMinutes?: number | null;
  readonly existingBlocks: readonly ExistingPlanWindowBlock[];
  readonly existingSessions?: readonly CourseraStudySessionDto[];
  readonly allowLessonSplitting?: boolean;
  readonly extraMinutesByLessonId?: Readonly<Record<string, number>>;
  readonly overridesBySessionIndex?: Readonly<Record<number, { dateLocal?: string; timeLocal?: string }>>;
  readonly nowEpochSec?: number;
  readonly maxHorizonDays?: number;
}

function findFreeSlotTimesForDate(
  dateLocal: LocalDateString,
  durationMinutes: number,
  existingBlocks: readonly ExistingPlanWindowBlock[],
  courseId?: string,
  nowEpochSec?: number,
  timeZone?: string | null
): string[] {
  const out: string[] = [];
  const durSec = Math.max(15, durationMinutes) * 60;
  for (let minute = 7 * 60; minute + durationMinutes <= 22 * 60 + 30; minute += 30) {
    const timeLocal = `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
    const startSec = localDateTimeToEpochSec(dateLocal, timeLocal, timeZone);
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

function buildEmptyTermination(params: {
  remainingLessonsCount: number;
  dailyMinutes: number;
  weeklyMinutes: number;
  unscheduledMinutes: number;
  unscheduledLessonIds: string[];
  exhaustedEstimateLessonIds: string[];
  missingDurationLessonsCount: number;
  preservedActiveSessionsCount: number;
  deadlineDateLocal?: LocalDateString | null;
  terminationReason: CourseraSchedulePlanSummary['terminationReason'];
  constraintWarning?: string | null;
}): CourseraSchedulePlanSummary {
  return {
    totalEstimatedMinutes: params.unscheduledMinutes,
    remainingLessonsCount: params.remainingLessonsCount,
    requiredSessionsCount: 0,
    estimatedCompletionDateLocal: null,
    dailyMinutes: params.dailyMinutes,
    weeklyMinutes: params.weeklyMinutes,
    deadlineFit: params.deadlineDateLocal ? 'exceeds_deadline' : 'no_deadline',
    unscheduledMinutes: params.unscheduledMinutes,
    unscheduledLessonIds: params.unscheduledLessonIds,
    exhaustedEstimateLessonIds: params.exhaustedEstimateLessonIds,
    missingDurationLessonsCount: params.missingDurationLessonsCount,
    preservedActiveSessionsCount: params.preservedActiveSessionsCount,
    terminationReason: params.terminationReason,
    constraintWarning: params.constraintWarning ?? null,
    sessions: [],
  };
}

/**
 * Deterministic Phase 03 study scheduler.
 * - Preserves active ('running' | 'paused' | 'interrupted') and historical sessions,
 *   deducting already reserved allocations and date capacity cleanly.
 * - Packs activities sequentially against per-weekday budgets, splitting long or
 *   straddling items cleanly across daily boundaries unless allowLessonSplitting is false.
 * - Keeps unfinished lessons available even if estimated minutes are exhausted.
 * - Safely terminates when study days, capacity, or horizon cannot satisfy workload
 *   and reports all unscheduled workload explicitly.
 */
export function buildCourseraSchedulePlan(input: BuildCourseraScheduleInput): CourseraSchedulePlanSummary {
  const fallbackDailyMinutes = Math.max(15, Math.min(360, Math.round(input.dailyMinutes || 30)));
  const preferredTimeLocal = /^([01]\d|2[0-3]):[0-5]\d$/.test(input.preferredTimeLocal)
    ? input.preferredTimeLocal
    : '19:00';
  const timeZone = normalizeTimeZoneId(input.timezoneId) ?? detectLocalTimezoneId();
  const allowLessonSplitting = input.allowLessonSplitting ?? true;
  const maxHorizonDays = Math.max(1, Math.min(730, input.maxHorizonDays ?? 730));
  const restDateSet = new Set(
    (input.restDates ?? []).filter((d) => isValidLocalDateString(d))
  );

  const selectedDays = [...new Set(input.selectedWeekdays.filter((day) =>
    Number.isInteger(day) && day >= 0 && day <= 6
  ))];
  const minutesForDay = (weekday: WeekdayIndex) => {
    const configured = input.dailyMinutesByWeekday?.[weekday];
    return Math.max(15, Math.min(360, Math.round(
      Number.isFinite(configured) && configured != null ? configured : fallbackDailyMinutes
    )));
  };

  let weeklyMinutes = 0;
  for (const weekday of selectedDays) weeklyMinutes += minutesForDay(weekday);
  const averageDailyMinutes = selectedDays.length > 0
    ? Math.round(weeklyMinutes / selectedDays.length)
    : fallbackDailyMinutes;

  const remainingLessons = input.modules
    .flatMap((module) => module.lessons)
    .filter((lesson) => lesson.progressStatus === 'not_started' || lesson.progressStatus === 'in_progress');
  const estimatedTotalForCourse = input.estimatedTotalMinutes && input.estimatedTotalMinutes > 0
    ? Math.round(input.estimatedTotalMinutes)
    : null;

  const preservedActiveSessions = (input.existingSessions ?? []).filter((s) =>
    s.status === 'running' || s.status === 'paused' || s.status === 'interrupted'
  );
  const reservedMinutesByLessonId = new Map<string, number>();
  const reservedMinutesByDate = new Map<LocalDateString, number>();
  for (const activeSess of preservedActiveSessions) {
    reservedMinutesByDate.set(
      activeSess.scheduledDateLocal,
      (reservedMinutesByDate.get(activeSess.scheduledDateLocal) ?? 0) + Math.max(0, activeSess.durationMinutes)
    );
    if (activeSess.allocations.length > 0) {
      for (const alloc of activeSess.allocations) {
        const loggedMinOnAlloc = Math.floor(Math.max(0, alloc.recordedStudySeconds) / 60);
        const remReserved = Math.max(0, alloc.allocatedMinutes - loggedMinOnAlloc);
        reservedMinutesByLessonId.set(
          alloc.lessonId,
          (reservedMinutesByLessonId.get(alloc.lessonId) ?? 0) + remReserved
        );
      }
    } else if (activeSess.lessonIds.length > 0) {
      const share = Math.max(1, Math.round(activeSess.durationMinutes / activeSess.lessonIds.length));
      for (const lid of activeSess.lessonIds) {
        reservedMinutesByLessonId.set(lid, (reservedMinutesByLessonId.get(lid) ?? 0) + share);
      }
    }
  }

  const missingDurationLessons = remainingLessons.filter(
    (lesson) => !lesson.estimatedMinutes || lesson.estimatedMinutes <= 0
  );
  const knownMinutes = remainingLessons.reduce(
    (sum, lesson) => sum + (lesson.estimatedMinutes && lesson.estimatedMinutes > 0 ? lesson.estimatedMinutes : 0),
    0
  );
  const remainingBudget =
    estimatedTotalForCourse != null && estimatedTotalForCourse > knownMinutes && missingDurationLessons.length > 0
      ? Math.max(1, Math.round((estimatedTotalForCourse - knownMinutes) / missingDurationLessons.length))
      : DEFAULT_FALLBACK_LESSON_MINUTES;

  const remainingMinutesByLessonId = new Map<string, number>();
  const exhaustedEstimateLessonIds: string[] = [];
  const schedulableQueue: typeof remainingLessons = [];

  for (const lesson of remainingLessons) {
    const baseEst = lesson.estimatedMinutes && lesson.estimatedMinutes > 0
      ? Math.round(lesson.estimatedMinutes)
      : remainingBudget;
    const extraMins = Math.max(0, Math.round(input.extraMinutesByLessonId?.[lesson.id] ?? 0));
    const loggedMins = Math.floor(Math.max(0, lesson.loggedStudySeconds ?? 0) / 60);
    const reservedMins = reservedMinutesByLessonId.get(lesson.id) ?? 0;

    if (loggedMins >= baseEst) {
      exhaustedEstimateLessonIds.push(lesson.id);
    }

    const rawRemaining = baseEst + extraMins - loggedMins - reservedMins;
    if (rawRemaining > 0) {
      remainingMinutesByLessonId.set(lesson.id, rawRemaining);
      schedulableQueue.push(lesson);
    } else if (reservedMins === 0) {
      remainingMinutesByLessonId.set(lesson.id, Math.min(fallbackDailyMinutes, 15));
      schedulableQueue.push(lesson);
    }
  }

  const computeTotalUnscheduled = (fromIdx: number): { mins: number; ids: string[] } => {
    let mins = 0;
    const ids: string[] = [];
    for (let k = fromIdx; k < schedulableQueue.length; k += 1) {
      const lid = schedulableQueue[k].id;
      const rem = remainingMinutesByLessonId.get(lid) ?? 0;
      if (rem > 0) {
        mins += rem;
        ids.push(lid);
      }
    }
    return { mins, ids };
  };

  if (remainingLessons.length === 0 && input.modules.some((m) => m.lessons.length > 0)) {
    return {
      totalEstimatedMinutes: 0,
      remainingLessonsCount: 0,
      requiredSessionsCount: 0,
      estimatedCompletionDateLocal: null,
      dailyMinutes: averageDailyMinutes,
      weeklyMinutes,
      deadlineFit: input.deadlineDateLocal ? 'fits' : 'no_deadline',
      unscheduledMinutes: 0,
      unscheduledLessonIds: [],
      exhaustedEstimateLessonIds,
      missingDurationLessonsCount: missingDurationLessons.length,
      preservedActiveSessionsCount: preservedActiveSessions.length,
      terminationReason: 'no_incomplete_lessons',
      constraintWarning: null,
      sessions: [],
    };
  }

  if (selectedDays.length === 0) {
    const unsch = schedulableQueue.length > 0
      ? computeTotalUnscheduled(0)
      : {
          mins: estimatedTotalForCourse ?? 0,
          ids: [],
        };
    return buildEmptyTermination({
      remainingLessonsCount: remainingLessons.length,
      dailyMinutes: fallbackDailyMinutes,
      weeklyMinutes: 0,
      unscheduledMinutes: unsch.mins,
      unscheduledLessonIds: unsch.ids,
      exhaustedEstimateLessonIds,
      missingDurationLessonsCount: missingDurationLessons.length,
      preservedActiveSessionsCount: preservedActiveSessions.length,
      deadlineDateLocal: input.deadlineDateLocal,
      terminationReason: 'no_study_days',
      constraintWarning: 'Select at least one study day to build a schedule.',
    });
  }

  const activeDaySet = new Set<WeekdayIndex>(selectedDays);
  const grouped: {
    lessonIds: string[];
    lessonTitles: string[];
    allocations: { lessonId: string; allocatedMinutes: number; partNumber: number | null }[];
    durationMinutes: number;
    dateLocal: LocalDateString;
  }[] = [];

  const baseDate = isValidLocalDateString(input.startDateLocal)
    ? input.startDateLocal
    : epochSecToLocalDate(Math.floor(Date.now() / 1000), timeZone);

  let constraintWarning: string | null = null;
  let stoppedForUnsplittable = false;
  let lessonIndex = 0;

  if (schedulableQueue.length > 0) {
    const partNumberByLessonId = new Map<string, number>();

    for (
      let offset = 0;
      offset < maxHorizonDays && lessonIndex < schedulableQueue.length && grouped.length < 366;
      offset += 1
    ) {
      const dateLocal = addDaysToLocalDate(baseDate, offset);
      const weekday = weekdayForDate(dateLocal);
      if (!activeDaySet.has(weekday)) continue;
      if (restDateSet.has(dateLocal)) continue;
      if (
        input.nowEpochSec != null &&
        localDateTimeToEpochSec(dateLocal, preferredTimeLocal, timeZone) < input.nowEpochSec
      ) continue;

      const dayTarget = minutesForDay(weekday);
      const alreadyReservedOnDate = reservedMinutesByDate.get(dateLocal) ?? 0;
      let availableCapacity = Math.max(0, dayTarget - alreadyReservedOnDate);
      if (availableCapacity < 1) continue;

      const lessonIds: string[] = [];
      const lessonTitles: string[] = [];
      const allocations: { lessonId: string; allocatedMinutes: number; partNumber: number | null }[] = [];
      let durationMinutes = 0;

      while (lessonIndex < schedulableQueue.length && availableCapacity > 0) {
        const lesson = schedulableQueue[lessonIndex];
        const lessonMinutes = remainingMinutesByLessonId.get(lesson.id) ?? remainingBudget;
        const previousPartNumber = partNumberByLessonId.get(lesson.id) ?? 0;

        if (!allowLessonSplitting) {
          if (lessonMinutes > dayTarget && alreadyReservedOnDate === 0) {
            stoppedForUnsplittable = true;
            constraintWarning = `"${lesson.title}" (${lessonMinutes}m) exceeds your ${dayTarget}m daily target while lesson splitting is disabled.`;
            break;
          }
          if (lessonMinutes > availableCapacity) {
            break;
          }
          lessonIds.push(lesson.id);
          lessonTitles.push(lesson.title);
          allocations.push({ lessonId: lesson.id, allocatedMinutes: lessonMinutes, partNumber: null });
          durationMinutes += lessonMinutes;
          availableCapacity -= lessonMinutes;
          remainingMinutesByLessonId.delete(lesson.id);
          lessonIndex += 1;
          continue;
        }

        const needsSplitChunk = lessonMinutes > availableCapacity || previousPartNumber > 0;
        if (needsSplitChunk) {
          const partNumber = previousPartNumber + 1;
          const chunkMinutes = Math.min(availableCapacity, lessonMinutes);
          lessonIds.push(lesson.id);
          lessonTitles.push(`${lesson.title} · Part ${partNumber}`);
          allocations.push({ lessonId: lesson.id, allocatedMinutes: chunkMinutes, partNumber });
          durationMinutes += chunkMinutes;
          availableCapacity -= chunkMinutes;

          const minutesLeft = lessonMinutes - chunkMinutes;
          if (minutesLeft > 0) {
            remainingMinutesByLessonId.set(lesson.id, minutesLeft);
            partNumberByLessonId.set(lesson.id, partNumber);
          } else {
            remainingMinutesByLessonId.delete(lesson.id);
            partNumberByLessonId.delete(lesson.id);
            lessonIndex += 1;
          }
          continue;
        }

        lessonIds.push(lesson.id);
        lessonTitles.push(lesson.title);
        allocations.push({ lessonId: lesson.id, allocatedMinutes: lessonMinutes, partNumber: null });
        durationMinutes += lessonMinutes;
        availableCapacity -= lessonMinutes;
        remainingMinutesByLessonId.delete(lesson.id);
        lessonIndex += 1;
      }

      if (lessonIds.length > 0) {
        grouped.push({ lessonIds, lessonTitles, allocations, durationMinutes, dateLocal });
      }
      if (stoppedForUnsplittable) break;
    }
  } else if (estimatedTotalForCourse != null && remainingLessons.length === 0 && input.modules.every((module) => module.lessons.length === 0)) {
    let remainingMinutes = estimatedTotalForCourse;
    let sessionIndex = 1;
    for (let offset = 0; offset < maxHorizonDays && remainingMinutes > 0 && grouped.length < 366; offset += 1) {
      const dateLocal = addDaysToLocalDate(baseDate, offset);
      const weekday = weekdayForDate(dateLocal);
      if (!activeDaySet.has(weekday)) continue;
      if (restDateSet.has(dateLocal)) continue;
      if (
        input.nowEpochSec != null &&
        localDateTimeToEpochSec(dateLocal, preferredTimeLocal, timeZone) < input.nowEpochSec
      ) continue;

      const dayTarget = minutesForDay(weekday);
      const reservedOnDate = reservedMinutesByDate.get(dateLocal) ?? 0;
      const availableCapacity = Math.max(0, dayTarget - reservedOnDate);
      if (availableCapacity < 1) continue;

      const durationMinutes = Math.min(availableCapacity, remainingMinutes);
      grouped.push({
        lessonIds: [],
        lessonTitles: [`Study session ${String(sessionIndex).padStart(2, '0')}`],
        allocations: [],
        durationMinutes,
        dateLocal,
      });
      remainingMinutes -= durationMinutes;
      sessionIndex += 1;
    }
    if (remainingMinutes > 0) {
      const completionDate = grouped.length > 0 ? grouped[grouped.length - 1].dateLocal : null;
      return {
        totalEstimatedMinutes: grouped.reduce((s, g) => s + g.durationMinutes, 0) + remainingMinutes,
        remainingLessonsCount: 0,
        requiredSessionsCount: grouped.length,
        estimatedCompletionDateLocal: completionDate,
        dailyMinutes: averageDailyMinutes,
        weeklyMinutes,
        deadlineFit: input.deadlineDateLocal ? 'exceeds_deadline' : 'no_deadline',
        unscheduledMinutes: remainingMinutes,
        unscheduledLessonIds: [],
        exhaustedEstimateLessonIds,
        missingDurationLessonsCount: 0,
        preservedActiveSessionsCount: preservedActiveSessions.length,
        terminationReason: 'horizon_exhausted',
        constraintWarning: `${remainingMinutes} minutes could not fit inside the available schedule horizon.`,
        sessions: [],
      };
    }
  }

  const sessions: CourseraScheduleProposalItem[] = grouped.map((bucket, idx) => {
    const override = input.overridesBySessionIndex?.[idx];
    const dateLocal = override?.dateLocal && isValidLocalDateString(override.dateLocal)
      ? override.dateLocal
      : bucket.dateLocal;
    const timeLocal = override?.timeLocal && /^([01]\d|2[0-3]):[0-5]\d$/.test(override.timeLocal)
      ? override.timeLocal
      : preferredTimeLocal;

    const startSec = localDateTimeToEpochSec(dateLocal, timeLocal, timeZone);
    const endSec = startSec + bucket.durationMinutes * 60;
    const conflicts: CourseraScheduleConflictItem[] = input.existingBlocks
      .filter((block) => {
        if (input.courseId && block.externalCourseId === input.courseId && !block.completed) {
          const isPreservedBlock = preservedActiveSessions.some((ps) => ps.planBlockId === block.id);
          if (!isPreservedBlock) return false;
        }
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
      ? findFreeSlotTimesForDate(dateLocal, bucket.durationMinutes, input.existingBlocks, input.courseId, input.nowEpochSec, timeZone)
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
      allocations: bucket.allocations,
      conflicts,
      suggestedAlternativeTimes,
    };
  });

  const unsch = computeTotalUnscheduled(lessonIndex);
  const scheduledMinutesTotal = grouped.reduce((sum, group) => sum + group.durationMinutes, 0);
  const totalEstimatedMinutes = scheduledMinutesTotal + unsch.mins;
  const estimatedCompletionDateLocal = sessions.length > 0
    ? sessions[sessions.length - 1].scheduledDateLocal
    : null;

  let deadlineFit: 'fits' | 'exceeds_deadline' | 'no_deadline' = 'no_deadline';
  if (input.deadlineDateLocal && isValidLocalDateString(input.deadlineDateLocal)) {
    const exceedsCompletion = estimatedCompletionDateLocal != null && estimatedCompletionDateLocal > input.deadlineDateLocal;
    deadlineFit = exceedsCompletion || unsch.mins > 0 ? 'exceeds_deadline' : 'fits';
  }

  let terminationReason: CourseraSchedulePlanSummary['terminationReason'] = 'completed';
  if (stoppedForUnsplittable) {
    terminationReason = 'unsplittable_lesson_exceeds_budget';
  } else if (unsch.mins > 0 && grouped.length === 0) {
    terminationReason = 'no_calendar_capacity';
    constraintWarning = 'No eligible calendar study days or available capacity exist inside the scheduling window.';
  } else if (unsch.mins > 0) {
    terminationReason = 'horizon_exhausted';
    constraintWarning = `${unsch.mins} minutes of curriculum remain unscheduled after exhausting the horizon.`;
  } else if (deadlineFit === 'exceeds_deadline') {
    terminationReason = 'impossible_deadline';
    constraintWarning = `Estimated completion (${estimatedCompletionDateLocal}) falls after your ${input.deadlineDateLocal} target deadline.`;
  }

  return {
    totalEstimatedMinutes,
    remainingLessonsCount: remainingLessons.length,
    requiredSessionsCount: sessions.length,
    estimatedCompletionDateLocal,
    dailyMinutes: averageDailyMinutes,
    weeklyMinutes,
    deadlineFit,
    unscheduledMinutes: unsch.mins,
    unscheduledLessonIds: unsch.ids,
    exhaustedEstimateLessonIds,
    missingDurationLessonsCount: missingDurationLessons.length,
    preservedActiveSessionsCount: preservedActiveSessions.length,
    terminationReason,
    constraintWarning,
    sessions,
  };
}

export function findOverdueCourseraSessions(
  course: Pick<CourseraCourseAggregateDto, 'sessions'>,
  nowEpochSec: number
): CourseraStudySessionDto[] {
  return course.sessions.filter(
    (s) => s.status === 'missed' || (s.status === 'scheduled' && s.scheduledEndSec < nowEpochSec)
  );
}

/**
 * Selects the session shown for active/upcoming study.
 * In-flight active/interrupted sessions win first so unfinished study is never stranded;
 * otherwise a highlighted scheduled block, today's scheduled block, or next scheduled block wins.
 * Explicitly finished ('completed' / 'partial' / 'cancelled') and stale 'missed' sessions
 * are never re-queued automatically.
 */
export function selectCourseraStudySession(
  sessions: readonly CourseraStudySessionDto[],
  todayDateLocal: string,
  highlightedLessonId?: string | null
): CourseraStudySessionDto | null {
  const activePriority = (s: CourseraStudySessionDto): number => {
    if (s.status === 'running') return 0;
    if (s.status === 'paused') return 1;
    if (s.status === 'interrupted') return 2;
    return 9;
  };
  const active = sessions
    .filter((s) => s.status === 'running' || s.status === 'paused' || s.status === 'interrupted')
    .slice()
    .sort((a, b) => activePriority(a) - activePriority(b) || a.scheduledStartSec - b.scheduledStartSec);
  if (active.length > 0) {
    return active[0];
  }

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

export function calculateCourseraDailyProgress(params: {
  readonly sessions: readonly CourseraStudySessionDto[];
  readonly todayDateLocal: LocalDateString;
  readonly dailyMinutes: number;
  readonly weekdayMinutes?: Readonly<Record<string, number>> | Readonly<Partial<Record<WeekdayIndex, number>>>;
  readonly timezoneId?: string | null;
}): CourseraDailyProgressSummary {
  const weekday = weekdayForDate(params.todayDateLocal);
  const weekdayCfg = (params.weekdayMinutes as Record<string, number> | undefined)?.[String(weekday)]
    ?? (params.weekdayMinutes as Partial<Record<WeekdayIndex, number>> | undefined)?.[weekday];
  const targetMin = Math.max(15, Math.min(360, Math.round(weekdayCfg ?? params.dailyMinutes ?? 30)));
  const dailyTargetSeconds = targetMin * 60;

  let eligibleSecondsToday = 0;
  for (const s of params.sessions) {
    if (s.status === 'cancelled') continue;
    const isToday = s.scheduledDateLocal === params.todayDateLocal;
    const recordedDate = s.lastCheckpointAtUtc
      ? epochSecToLocalDate(Math.floor(Date.parse(s.lastCheckpointAtUtc) / 1000), params.timezoneId)
      : null;
    if (isToday || recordedDate === params.todayDateLocal) {
      eligibleSecondsToday += Math.max(0, s.actualElapsedSeconds);
    }
  }

  const rawPercent = dailyTargetSeconds > 0
    ? Math.round((eligibleSecondsToday / dailyTargetSeconds) * 100)
    : 0;
  const visualPercent = Math.min(100, rawPercent);
  const targetAchieved = dailyTargetSeconds > 0 && eligibleSecondsToday >= dailyTargetSeconds;
  const exceededBySeconds = Math.max(0, eligibleSecondsToday - dailyTargetSeconds);

  return {
    dateLocal: params.todayDateLocal,
    eligibleSecondsToday,
    dailyTargetSeconds,
    rawPercent,
    visualPercent,
    targetAchieved,
    exceededBySeconds,
  };
}

/**
 * Authoritative 9-state daily selection state machine (`GET_TODAY_STATE`).
 * Yesterday's or tomorrow's session never silently replaces today's session.
 */
export function resolveCourseraTodayState(params: {
  readonly course: Pick<
    CourseraCourseAggregateDto,
    'sessions' | 'dailyMinutes' | 'weekdayMinutes' | 'selectedWeekdays' | 'restDates' | 'totalLessonsCount' | 'completedLessonsCount' | 'skippedLessonsCount' | 'timezoneId'
  >;
  readonly todayDateLocal: LocalDateString;
  readonly nowEpochSec: number;
}): CourseraTodayStateSummary {
  const { course, todayDateLocal, nowEpochSec } = params;
  const sessions = course.sessions;
  const dailyProgress = calculateCourseraDailyProgress({
    sessions,
    todayDateLocal,
    dailyMinutes: course.dailyMinutes,
    weekdayMinutes: course.weekdayMinutes,
    timezoneId: course.timezoneId,
  });

  const restDateSet = new Set(course.restDates ?? []);
  const weekday = weekdayForDate(todayDateLocal);
  const isRestDay = restDateSet.has(todayDateLocal) || !course.selectedWeekdays.includes(weekday);

  const missedList = sessions.filter(
    (s) => s.status === 'missed' || (s.status === 'scheduled' && (s.scheduledDateLocal < todayDateLocal || s.scheduledEndSec < nowEpochSec))
  );

  const active = sessions.find((s) => s.status === 'running') ?? null;
  if (active) {
    return { state: 'ACTIVE_SESSION', session: active, missedSessionsCount: missedList.length, dailyProgress, isRestDay };
  }

  const resumable = sessions
    .filter((s) => s.status === 'paused' || s.status === 'interrupted')
    .slice()
    .sort((a, b) => a.scheduledStartSec - b.scheduledStartSec)[0] ?? null;
  if (resumable) {
    return { state: 'RESUMABLE_SESSION', session: resumable, missedSessionsCount: missedList.length, dailyProgress, isRestDay };
  }

  const todayReady = sessions
    .filter((s) => s.status === 'scheduled' && s.scheduledDateLocal === todayDateLocal)
    .slice()
    .sort((a, b) => a.scheduledStartSec - b.scheduledStartSec)[0] ?? null;
  if (todayReady) {
    return { state: 'TODAY_READY', session: todayReady, missedSessionsCount: missedList.length, dailyProgress, isRestDay };
  }

  const todayFinishedTarget = sessions.some(
    (s) => s.scheduledDateLocal === todayDateLocal && s.status === 'completed' && s.targetAchieved
  );
  if (dailyProgress.targetAchieved || todayFinishedTarget) {
    return { state: 'TARGET_ACHIEVED', session: null, missedSessionsCount: missedList.length, dailyProgress, isRestDay };
  }

  if (isRestDay) {
    return { state: 'REST_DAY', session: null, missedSessionsCount: missedList.length, dailyProgress, isRestDay };
  }

  if (missedList.length > 0) {
    return { state: 'RECOVERY_AVAILABLE', session: null, missedSessionsCount: missedList.length, dailyProgress, isRestDay };
  }

  const upcoming = sessions
    .filter((s) => s.status === 'scheduled' && s.scheduledDateLocal > todayDateLocal)
    .slice()
    .sort((a, b) => a.scheduledStartSec - b.scheduledStartSec)[0] ?? null;
  if (upcoming) {
    return { state: 'UPCOMING_SESSION', session: upcoming, missedSessionsCount: 0, dailyProgress, isRestDay };
  }

  const unfinishedCount = Math.max(
    0,
    course.totalLessonsCount - course.completedLessonsCount - course.skippedLessonsCount
  );
  if (course.totalLessonsCount > 0 && unfinishedCount === 0) {
    return { state: 'COURSE_COMPLETE', session: null, missedSessionsCount: 0, dailyProgress, isRestDay };
  }

  return { state: 'PLAN_REQUIRED', session: null, missedSessionsCount: 0, dailyProgress, isRestDay };
}

export function suggestCourseraRecoverySlots(
  durationMinutes: number,
  fromDateLocal: LocalDateString,
  existingBlocks: readonly ExistingPlanWindowBlock[],
  courseId?: string,
  nowEpochSec?: number,
  timeZone?: string | null
): { dateLocal: LocalDateString; timeLocal: string; startSec: number; endSec: number }[] {
  const candidates: { dateLocal: LocalDateString; timeLocal: string; startSec: number; endSec: number }[] = [];
  const durSec = Math.max(15, durationMinutes) * 60;
  for (let offset = 0; offset < 7 && candidates.length < 4; offset += 1) {
    const dateLocal = addDaysToLocalDate(fromDateLocal, offset);
    const freeTimes = findFreeSlotTimesForDate(dateLocal, durationMinutes, existingBlocks, courseId, nowEpochSec, timeZone);
    for (const timeLocal of freeTimes) {
      const startSec = localDateTimeToEpochSec(dateLocal, timeLocal, timeZone);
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

export function slugifyTitleForMatch(title: string): string {
  return title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function isCourseraAccessGranted(status: CourseraAccessStatus): boolean {
  return (
    status === 'user_confirmed' ||
    status === 'provider_verified' ||
    status === 'external_browser_required'
  );
}

export function doesCourseraAccessRequireAuth(status: CourseraAccessStatus): boolean {
  return (
    status === 'unknown' ||
    status === 'sign_in_required' ||
    status === 'signing_in' ||
    status === 'access_check_required' ||
    status === 'expired' ||
    status === 'unavailable' ||
    status === 'connection_error'
  );
}

export function getCourseraAccessStateLabel(status: CourseraAccessStatus): string {
  switch (status) {
    case 'unknown':
      return 'Sign-in needed';
    case 'sign_in_required':
      return 'Sign-in required';
    case 'signing_in':
      return 'Signing in';
    case 'access_check_required':
      return 'Check My Learning';
    case 'user_confirmed':
      return 'Access confirmed';
    case 'provider_verified':
      return 'Provider verified';
    case 'expired':
      return 'Session expired';
    case 'unavailable':
      return 'Access unavailable';
    case 'external_browser_required':
      return 'External browser mode';
    case 'connection_error':
      return 'Connection error';
    default:
      return 'Sign-in needed';
  }
}

export function validateCourseraLessonCandidateUrl(
  course: Pick<CourseraCourseAggregateDto, 'normalizedCourseKey'>,
  rawUrl: string,
  options: { requireLessonPath?: boolean } = {}
): { valid: true; normalizedUrl: string } | { valid: false; reason: string } {
  const full = validateCourseraUrl(rawUrl, { requireCoursePath: false });
  if (!full.valid) {
    return { valid: false, reason: full.reason };
  }
  const home = validateCourseraUrl(rawUrl, { requireCoursePath: true });
  if (!home.valid) {
    return { valid: false, reason: home.reason };
  }
  if (home.normalizedCourseKey !== course.normalizedCourseKey) {
    return { valid: false, reason: 'This Coursera link belongs to a different course.' };
  }
  const lower = full.canonicalUrl.toLowerCase();
  if (lower.includes('action=enroll') || lower.includes('authmode=')) {
    return { valid: false, reason: 'Sign-in and enrollment pages cannot be saved as lesson URLs.' };
  }
  const requireLessonPath = options.requireLessonPath ?? true;
  if (requireLessonPath && full.canonicalUrl === home.canonicalUrl) {
    return {
      valid: false,
      reason: 'Navigate inside a specific lecture, reading, quiz, or lab before saving its link.',
    };
  }
  return { valid: true, normalizedUrl: full.canonicalUrl };
}

export function resolveCourseraLessonUrl(params: {
  readonly course: Pick<
    CourseraCourseAggregateDto,
    'canonicalUrl' | 'entryUrl' | 'originalUserUrl' | 'normalizedCourseKey'
  >;
  readonly lesson: Pick<
    CourseraLessonDto,
    'id' | 'title' | 'externalUrl' | 'urlVerificationStatus'
  >;
  readonly authorizedProviderUrl?: string | null;
}): CourseraLessonResolution {
  const { course, lesson, authorizedProviderUrl } = params;
  const fallbackCourseUrl = course.entryUrl ?? course.canonicalUrl;

  if (
    lesson.externalUrl &&
    (lesson.urlVerificationStatus === 'user_confirmed' || lesson.urlVerificationStatus === 'provider_verified')
  ) {
    const check = validateCourseraLessonCandidateUrl(course, lesson.externalUrl, { requireLessonPath: true });
    if (check.valid) {
      return {
        lessonId: lesson.id,
        targetUrl: check.normalizedUrl,
        resolutionKind: 'direct_confirmed',
        verificationStatus: lesson.urlVerificationStatus,
        requiresLearnerConfirmation: false,
        matchedFromOriginalUrl: false,
      };
    }
  }

  if (authorizedProviderUrl) {
    const providerCheck = validateCourseraLessonCandidateUrl(course, authorizedProviderUrl, {
      requireLessonPath: true,
    });
    if (providerCheck.valid) {
      return {
        lessonId: lesson.id,
        targetUrl: providerCheck.normalizedUrl,
        resolutionKind: 'direct_confirmed',
        verificationStatus: 'provider_verified',
        requiresLearnerConfirmation: false,
        matchedFromOriginalUrl: false,
      };
    }
  }

  if (
    lesson.externalUrl &&
    (lesson.urlVerificationStatus === 'access_dependent' || lesson.urlVerificationStatus === 'unverified')
  ) {
    const candidateCheck = validateCourseraLessonCandidateUrl(course, lesson.externalUrl, {
      requireLessonPath: false,
    });
    if (candidateCheck.valid) {
      return {
        lessonId: lesson.id,
        targetUrl: candidateCheck.normalizedUrl,
        resolutionKind: 'candidate_access_dependent',
        verificationStatus: lesson.urlVerificationStatus,
        requiresLearnerConfirmation: true,
        matchedFromOriginalUrl: false,
      };
    }
  }

  // Only associate the original pasted URL to a lesson when its lecture slug matches
  // this specific lesson title—never clone one lecture link across unrelated activities.
  if (course.originalUserUrl) {
    const origCheck = validateCourseraLessonCandidateUrl(course, course.originalUserUrl, {
      requireLessonPath: true,
    });
    if (origCheck.valid) {
      const cleanPath = origCheck.normalizedUrl.split('?')[0] ?? origCheck.normalizedUrl;
      const lastSeg = cleanPath.replace(/\/+$/, '').split('/').pop() ?? '';
      const urlSlug = slugifyTitleForMatch(lastSeg);
      const lessonSlug = slugifyTitleForMatch(lesson.title);
      if (urlSlug && lessonSlug && urlSlug === lessonSlug) {
        return {
          lessonId: lesson.id,
          targetUrl: origCheck.normalizedUrl,
          resolutionKind: 'candidate_access_dependent',
          verificationStatus: 'access_dependent',
          requiresLearnerConfirmation: true,
          matchedFromOriginalUrl: true,
        };
      }
    }
  }

  return {
    lessonId: lesson.id,
    targetUrl: fallbackCourseUrl,
    resolutionKind: 'navigation_required',
    verificationStatus: lesson.urlVerificationStatus,
    requiresLearnerConfirmation: true,
    matchedFromOriginalUrl: false,
  };
}

export function summarizeCourseLessonUrls(
  course: Pick<CourseraCourseAggregateDto, 'modules'>
): CourseraLessonUrlStats {
  let verifiedCount = 0;
  let accessDependentCount = 0;
  let unverifiedCount = 0;
  let missingCount = 0;
  let invalidCount = 0;
  let totalCount = 0;

  for (const mod of course.modules) {
    for (const lesson of mod.lessons) {
      totalCount += 1;
      switch (lesson.urlVerificationStatus) {
        case 'user_confirmed':
        case 'provider_verified':
          verifiedCount += 1;
          break;
        case 'access_dependent':
          accessDependentCount += 1;
          break;
        case 'unverified':
          unverifiedCount += 1;
          break;
        case 'invalid':
          invalidCount += 1;
          break;
        case 'missing':
        default:
          missingCount += 1;
          break;
      }
    }
  }

  return {
    verifiedCount,
    accessDependentCount,
    unverifiedCount,
    missingCount,
    invalidCount,
    unresolvedCount: totalCount - verifiedCount,
    totalCount,
  };
}

export function getCourseraCapabilityMatrix(): readonly CourseraCapabilityItem[] {
  return [
    {
      id: 'individual_email_auth',
      label: 'Coursera email/password sign-in inside persistent ME browser',
      level: 'limited',
      note: 'Supported inside isolated WebView2 profile unless anti-bot verification or an external IdP blocks embedded login.',
    },
    {
      id: 'google_oauth_embedded',
      label: 'Google Sign-In inside embedded WebView2',
      level: 'unsupported',
      note: 'Blocked by Google OAuth embedded-browser policy (403 disallowed_useragent); ME redirects to the external system browser.',
    },
    {
      id: 'organization_rest_api',
      label: 'Authorized Coursera REST Catalog / Enrollment APIs',
      level: 'requires_authorization',
      note: 'Coursera REST APIs require an enterprise/campus organization credential; personal and Coursera Plus accounts do not issue developer keys.',
    },
    {
      id: 'curriculum_retrieval',
      label: 'Curriculum structure loading',
      level: 'limited',
      note: 'Uses versioned course snapshots where available plus learner CSV/JSON or manual outlines.',
    },
    {
      id: 'lesson_url_resolution',
      label: 'Direct individual lesson URL resolution',
      level: 'limited',
      note: 'Unauthenticated lecture requests may return 404; ME resolves saved links and supports learner-directed URL capture after sign-in.',
    },
    {
      id: 'persistent_browser_session',
      label: 'Persistent Coursera browser session inside ME',
      level: 'supported',
      note: 'Dedicated persistent WebView2 profile reused across lessons without full teardown.',
    },
    {
      id: 'official_progress_sync',
      label: 'Automatic Coursera playback & gradebook completion sync',
      level: 'unsupported',
      note: 'Coursera tracks official course completion internally; ME tracks study sessions via Rust timer and learner-confirmed lesson completion.',
    },
  ];
}

export function getCourseraCurriculumProviderInfo(params: {
  readonly sourceType?: CourseraCurriculumSourceType | null;
  readonly snapshotVersion?: string | null;
  readonly totalLessonsCount: number;
}): {
  readonly sourceType: CourseraCurriculumSourceType;
  readonly label: string;
  readonly description: string;
} {
  const effectiveSource: CourseraCurriculumSourceType =
    params.totalLessonsCount === 0
      ? params.sourceType === 'unavailable'
        ? 'unavailable'
        : 'manual'
      : params.sourceType ?? 'learner_import';

  switch (effectiveSource) {
    case 'authorized_api':
      return {
        sourceType: 'authorized_api',
        label: 'Authorized API',
        description: 'Synchronized through an organization-authorized Coursera integration.',
      };
    case 'snapshot':
      return {
        sourceType: 'snapshot',
        label: params.snapshotVersion ? `Verified snapshot (${params.snapshotVersion})` : 'Verified snapshot',
        description: 'Versioned static syllabus snapshot (not a live Coursera API sync).',
      };
    case 'learner_import':
      return {
        sourceType: 'learner_import',
        label: 'Learner outline import',
        description: 'Course outline structured from learner-supplied file or manual entries.',
      };
    case 'partial':
      return {
        sourceType: 'partial',
        label: 'Partial curriculum',
        description: 'Only part of the course outline has been added so far.',
      };
    case 'unavailable':
      return {
        sourceType: 'unavailable',
        label: 'Provider unavailable',
        description: 'Automatic catalog retrieval requires organization credentials unavailable to personal accounts.',
      };
    case 'manual':
    default:
      return {
        sourceType: 'manual',
        label: 'Custom outline',
        description: 'No automatic catalog provider exists for personal Coursera accounts; build modules manually or import JSON/CSV.',
      };
  }
}
