import type {
  GeneratedLearningPlan,
  IanaTimezone,
  LearningScheduleConfig,
  LocalDateString,
  PlannedLearningSession,
  ScheduleConflict,
  ScheduledLearningSession,
  UtcIsoString,
  WeekdayIndex,
} from '@me/contracts';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidLocalDateString(dateStr: string): boolean {
  if (!DATE_RE.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function isValidTime24h(timeStr: string): boolean {
  return TIME_RE.test(timeStr.trim());
}

export function isValidIanaTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function addDaysToLocalDate(dateStr: LocalDateString, deltaDays: number): LocalDateString {
  if (!isValidLocalDateString(dateStr)) {
    throw new RangeError(`Invalid local date "${dateStr}"`);
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getWeekdayForLocalDate(dateStr: LocalDateString): WeekdayIndex {
  if (!isValidLocalDateString(dateStr)) {
    throw new RangeError(`Invalid local date "${dateStr}"`);
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() as WeekdayIndex;
}

/**
 * Resolves exact UTC ISO timestamp for a civil date + wall-clock HH:MM in an IANA timezone,
 * honoring daylight-saving shifts cleanly without third-party date libraries.
 */
export function resolveLocalDateTimeToUtcIso(
  dateStr: LocalDateString,
  timeLocal: string,
  timezoneId: IanaTimezone
): UtcIsoString {
  if (!isValidLocalDateString(dateStr)) {
    throw new RangeError(`Invalid local date "${dateStr}"`);
  }
  if (!isValidTime24h(timeLocal)) {
    throw new RangeError(`Invalid HH:MM 24-hour time "${timeLocal}"`);
  }
  if (!isValidIanaTimezone(timezoneId)) {
    throw new RangeError(`Unsupported IANA timezone "${timezoneId}"`);
  }

  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeLocal.split(':').map(Number);

  // Iterative fixed-point offset refinement handles spring/fall DST accurately
  let guessMs = Date.UTC(y, m - 1, d, hh, mm, 0, 0);
  const dtf = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezoneId,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  for (let pass = 0; pass < 3; pass += 1) {
    const parts = dtf.formatToParts(new Date(guessMs));
    const map: Record<string, number> = {};
    for (const p of parts) {
      if (p.type !== 'literal') {
        map[p.type] = Number.parseInt(p.value, 10);
      }
    }
    const tzWallHour = map.hour === 24 ? 0 : map.hour;
    const observedWallMs = Date.UTC(
      map.year,
      map.month - 1,
      map.day,
      tzWallHour,
      map.minute,
      map.second,
      0
    );
    const desiredWallMs = Date.UTC(y, m - 1, d, hh, mm, 0, 0);
    const diffMs = desiredWallMs - observedWallMs;
    if (diffMs === 0) break;
    guessMs += diffMs;
  }

  return new Date(guessMs).toISOString();
}

export interface ExistingCommitmentSlot {
  readonly courseId?: string;
  readonly title: string;
  readonly startUtc: UtcIsoString;
  readonly endUtc: UtcIsoString;
}

export function detectScheduleConflicts(
  sessions: readonly Pick<
    ScheduledLearningSession,
    'scheduledDateLocal' | 'scheduledStartUtc' | 'scheduledEndUtc'
  >[],
  existingCommitments: readonly ExistingCommitmentSlot[]
): ScheduleConflict[] {
  const conflicts: ScheduleConflict[] = [];
  for (const s of sessions) {
    const sStart = Date.parse(s.scheduledStartUtc);
    const sEnd = Date.parse(s.scheduledEndUtc);
    for (const ex of existingCommitments) {
      const eStart = Date.parse(ex.startUtc);
      const eEnd = Date.parse(ex.endUtc);
      if (Number.isFinite(sStart) && Number.isFinite(eStart) && sStart < eEnd && sEnd > eStart) {
        conflicts.push({
          scheduledDateLocal: s.scheduledDateLocal,
          requestedStartUtc: s.scheduledStartUtc,
          requestedEndUtc: s.scheduledEndUtc,
          conflictingTitle: ex.title,
          conflictingCourseId: ex.courseId,
        });
      }
    }
  }
  return conflicts;
}

/**
 * Generates concrete calendar-anchored session dates & UTC windows skipping non-selected
 * weekdays across month/year/leap-year/DST boundaries cleanly.
 */
export function generateLearningSchedule(
  courseId: string,
  planId: string,
  plannedSessions: readonly PlannedLearningSession[],
  config: LearningScheduleConfig,
  options: {
    dailyMinutes: number;
    segmentationMode?: 'fixed_duration' | 'chapter_assisted';
    existingCommitments?: readonly ExistingCommitmentSlot[];
    nowLocalDate?: LocalDateString;
  }
): GeneratedLearningPlan {
  if (!isValidLocalDateString(config.startDateLocal)) {
    throw new RangeError(`Invalid start date "${config.startDateLocal}"`);
  }
  if (!isValidTime24h(config.preferredTimeLocal)) {
    throw new RangeError(`Invalid preferred local time "${config.preferredTimeLocal}"`);
  }
  if (!isValidIanaTimezone(config.timezoneId)) {
    throw new RangeError(`Invalid IANA timezone "${config.timezoneId}"`);
  }

  const weekdaySet = new Set<WeekdayIndex>(config.selectedWeekdays);
  if (weekdaySet.size === 0) {
    throw new RangeError('At least one weekday must be selected for learning.');
  }

  const orderedWeekdays = [...weekdaySet].sort((a, b) => a - b);
  const scheduled: ScheduledLearningSession[] = [];
  let cursorDate = config.startDateLocal;
  const referenceToday = options.nowLocalDate ?? config.startDateLocal;

  let guardDays = 0;
  for (const session of plannedSessions) {
    while (!weekdaySet.has(getWeekdayForLocalDate(cursorDate))) {
      cursorDate = addDaysToLocalDate(cursorDate, 1);
      guardDays += 1;
      if (guardDays > 3650 * 2) {
        throw new Error('Exceeded maximum scheduling horizon');
      }
    }

    const startUtc = resolveLocalDateTimeToUtcIso(
      cursorDate,
      config.preferredTimeLocal,
      config.timezoneId
    );
    const endUtc = new Date(Date.parse(startUtc) + session.totalDurationSec * 1000).toISOString();

    const initialState: ScheduledLearningSession['state'] =
      cursorDate <= referenceToday && scheduled.length === 0 ? 'ready' : 'upcoming';

    scheduled.push({
      ...session,
      courseId,
      planId,
      scheduledDateLocal: cursorDate,
      scheduledStartUtc: startUtc,
      scheduledEndUtc: endUtc,
      timezoneId: config.timezoneId,
      state: initialState,
      actualElapsedSec: 0,
      verifiedCoverageSec: 0,
      coveragePercent: 0,
      assessmentStatus: 'not_implemented',
    });

    cursorDate = addDaysToLocalDate(cursorDate, 1);
  }

  const conflicts = detectScheduleConflicts(scheduled, options.existingCommitments ?? []);
  const estimatedCompletionDateLocal =
    scheduled.length > 0
      ? scheduled[scheduled.length - 1].scheduledDateLocal
      : config.startDateLocal;

  const totalDurationSec = scheduled.reduce((sum, s) => sum + s.totalDurationSec, 0);

  return {
    planId,
    segmentationMode: options.segmentationMode ?? 'fixed_duration',
    dailyMinutes: options.dailyMinutes,
    totalDurationSec,
    totalSessions: scheduled.length,
    startDateLocal: config.startDateLocal,
    estimatedCompletionDateLocal,
    selectedWeekdays: orderedWeekdays,
    preferredTimeLocal: config.preferredTimeLocal,
    timezoneId: config.timezoneId,
    sessions: scheduled,
    conflicts,
  };
}
