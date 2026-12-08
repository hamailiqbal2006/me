import {
  LEARNING_POLICY_VERSION,
  MIN_ORDINARY_DAILY_MINUTES,
  type DeadlineAnalysis,
  type GeneratedLearningPlan,
  type IanaTimezone,
  type LearningScheduleConfig,
  type LocalDateString,
  type PlannedLearningSession,
  type ScheduleConflict,
  type ScheduledLearningSession,
  type SegmentBoundaryInput,
  type UtcIsoString,
  type WeekdayIndex,
} from '@me/contracts';
import { segmentOrderedVideos } from './segmentation.ts';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export const PRACTICAL_DAILY_WARNING_MINUTES = 240; // 4 hours default soft threshold
export const DEFAULT_EXAM_DURATION_MINUTES = 15;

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

/**
 * Formats civil `YYYY-MM-DD` unambiguously as `8 Dec 2026` regardless of OS locale.
 */
export function formatDisplayDate(dateStr: LocalDateString): string {
  if (!isValidLocalDateString(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  return `${d} ${MONTH_SHORT[m - 1]} ${y}`;
}

export function isValidTime24h(timeStr: string): boolean {
  return TIME_RE.test(timeStr.trim());
}

/** Display only: never convert persisted HH:mm or video duration clocks. */
export function formatStudyTime12h(time: string): string {
  if (!isValidTime24h(time)) return time;
  const [hour, minute] = time.trim().split(':').map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
}

const TZ_DTF_CACHE = new Map<string, Intl.DateTimeFormat>();

function getTzDtf(timezoneId: string): Intl.DateTimeFormat {
  let dtf = TZ_DTF_CACHE.get(timezoneId);
  if (!dtf) {
    dtf = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezoneId,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    TZ_DTF_CACHE.set(timezoneId, dtf);
  }
  return dtf;
}

export function isValidIanaTimezone(tz: string): boolean {
  try {
    getTzDtf(tz);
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

  let guessMs = Date.UTC(y, m - 1, d, hh, mm, 0, 0);
  const dtf = getTzDtf(timezoneId);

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

export function getCivilDateInTimezone(utcIso: UtcIsoString, timezoneId: IanaTimezone): LocalDateString {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezoneId,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(utcIso));
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  return `${map.year}-${map.month}-${map.day}`;
}

export function countInclusiveStudyDates(
  startDateLocal: LocalDateString,
  targetDateLocal: LocalDateString,
  selectedWeekdays: readonly WeekdayIndex[]
): LocalDateString[] {
  if (!isValidLocalDateString(startDateLocal) || !isValidLocalDateString(targetDateLocal)) {
    return [];
  }
  if (targetDateLocal < startDateLocal || selectedWeekdays.length === 0) {
    return [];
  }
  const set = new Set<WeekdayIndex>(selectedWeekdays);
  const out: LocalDateString[] = [];
  let cursor = startDateLocal;
  for (let i = 0; i < 365 * 5; i += 1) {
    if (set.has(getWeekdayForLocalDate(cursor))) {
      out.push(cursor);
    }
    if (cursor >= targetDateLocal) break;
    cursor = addDaysToLocalDate(cursor, 1);
  }
  return out;
}

export function analyzeDeadlineFeasibility(params: {
  readonly totalDurationSec: number;
  readonly startDateLocal: LocalDateString;
  readonly targetDateLocal: LocalDateString;
  readonly selectedWeekdays: readonly WeekdayIndex[];
  readonly preferredTimeLocal: string;
  readonly timezoneId: IanaTimezone;
  readonly practicalDailyWarningMinutes?: number;
  readonly examDurationMinutes?: number;
}): DeadlineAnalysis {
  const warnMin = params.practicalDailyWarningMinutes ?? PRACTICAL_DAILY_WARNING_MINUTES;
  if (!isValidLocalDateString(params.startDateLocal) || !isValidLocalDateString(params.targetDateLocal)) {
    return {
      eligibleStudyDatesCount: 0,
      requiredDailySeconds: 0,
      requiredDailyMinutes: 0,
      feasible: false,
      exceedsPracticalWarning: false,
      infeasibilityReason: 'Provide valid start and target dates.',
    };
  }
  if (params.targetDateLocal < params.startDateLocal) {
    return {
      eligibleStudyDatesCount: 0,
      requiredDailySeconds: 0,
      requiredDailyMinutes: 0,
      feasible: false,
      exceedsPracticalWarning: false,
      infeasibilityReason: 'Target deadline precedes start date.',
    };
  }
  if (params.selectedWeekdays.length === 0) {
    return {
      eligibleStudyDatesCount: 0,
      requiredDailySeconds: 0,
      requiredDailyMinutes: 0,
      feasible: false,
      exceedsPracticalWarning: false,
      infeasibilityReason: 'Select at least one learning day per week.',
    };
  }

  const dates = countInclusiveStudyDates(
    params.startDateLocal,
    params.targetDateLocal,
    params.selectedWeekdays
  );
  if (dates.length === 0) {
    return {
      eligibleStudyDatesCount: 0,
      requiredDailySeconds: 0,
      requiredDailyMinutes: 0,
      feasible: false,
      exceedsPracticalWarning: false,
      infeasibilityReason: 'No selected study weekdays occur between start date and target deadline.',
      missingDaysNeeded: 1,
    };
  }

  const requiredDailySeconds = Math.ceil(params.totalDurationSec / dates.length);
  const requiredDailyMinutes = Math.ceil(requiredDailySeconds / 60);
  const examSec = Math.max(0, Math.round(params.examDurationMinutes ?? DEFAULT_EXAM_DURATION_MINUTES)) * 60;

  // Check whether daily study + exam duration physically exceeds a civil day or runs past deadline day
  const lastDate = dates[dates.length - 1];
  const lastStartUtc = resolveLocalDateTimeToUtcIso(
    lastDate,
    params.preferredTimeLocal,
    params.timezoneId
  );
  const lastEndUtc = new Date(Date.parse(lastStartUtc) + (requiredDailySeconds + examSec) * 1000).toISOString();
  const lastEndLocalDate = getCivilDateInTimezone(lastEndUtc, params.timezoneId);

  const hardInfeasible =
    requiredDailySeconds + examSec > 86400 ||
    lastEndLocalDate > params.targetDateLocal;

  let infeasibilityReason: string | undefined;
  let missingDaysNeeded: number | undefined;

  if (requiredDailySeconds + examSec > 86400) {
    const minDays = Math.ceil(params.totalDurationSec / Math.max(1, 86400 - examSec));
    missingDaysNeeded = Math.max(1, minDays - dates.length);
    infeasibilityReason = `Requires ${Math.round(requiredDailyMinutes / 60)}h+ per session plus exam across ${dates.length} study day(s), exceeding 24 hours per day.`;
  } else if (lastEndLocalDate > params.targetDateLocal) {
    infeasibilityReason = `Starting at ${formatStudyTime12h(params.preferredTimeLocal)} on ${formatDisplayDate(lastDate)}, a ${requiredDailyMinutes}-minute session + exam spills past midnight beyond ${formatDisplayDate(params.targetDateLocal)}.`;
  }

  return {
    eligibleStudyDatesCount: dates.length,
    requiredDailySeconds,
    requiredDailyMinutes,
    feasible: !hardInfeasible,
    exceedsPracticalWarning: requiredDailyMinutes > warnMin,
    infeasibilityReason,
    missingDaysNeeded,
  };
}

export interface ExistingCommitmentSlot {
  readonly courseId?: string;
  readonly title: string;
  readonly startUtc: UtcIsoString;
  readonly endUtc: UtcIsoString;
  readonly kind?: 'course_overlap' | 'task_overlap';
}

export function detectScheduleConflicts(
  sessions: readonly Pick<
    ScheduledLearningSession,
    'scheduledDateLocal' | 'scheduledStartUtc' | 'scheduledEndUtc' | 'reservedEndUtc' | 'timezoneId'
  >[],
  existingCommitments: readonly ExistingCommitmentSlot[],
  targetCompletionDateLocal?: LocalDateString
): ScheduleConflict[] {
  const conflicts: ScheduleConflict[] = [];
  for (const s of sessions) {
    const sStart = Date.parse(s.scheduledStartUtc);
    const sEnd = Date.parse(s.reservedEndUtc ?? s.scheduledEndUtc);
    for (const ex of existingCommitments) {
      const eStart = Date.parse(ex.startUtc);
      const eEnd = Date.parse(ex.endUtc);
      if (Number.isFinite(sStart) && Number.isFinite(eStart) && sStart < eEnd && sEnd > eStart) {
        conflicts.push({
          scheduledDateLocal: s.scheduledDateLocal,
          requestedStartUtc: s.scheduledStartUtc,
          requestedEndUtc: s.reservedEndUtc ?? s.scheduledEndUtc,
          conflictingTitle: ex.title,
          conflictingCourseId: ex.courseId,
          kind: ex.kind ?? 'course_overlap',
        });
      }
    }

    if (s.timezoneId && Number.isFinite(sEnd)) {
      const effectiveEndIso = s.reservedEndUtc ?? s.scheduledEndUtc;
      const endLocalDate = getCivilDateInTimezone(effectiveEndIso, s.timezoneId);
      if (targetCompletionDateLocal && endLocalDate > targetCompletionDateLocal) {
        conflicts.push({
          scheduledDateLocal: s.scheduledDateLocal,
          requestedStartUtc: s.scheduledStartUtc,
          requestedEndUtc: effectiveEndIso,
          conflictingTitle: `Ends after target deadline (${formatDisplayDate(targetCompletionDateLocal)})`,
          kind: 'past_deadline',
        });
      } else if (endLocalDate > s.scheduledDateLocal) {
        conflicts.push({
          scheduledDateLocal: s.scheduledDateLocal,
          requestedStartUtc: s.scheduledStartUtc,
          requestedEndUtc: effectiveEndIso,
          conflictingTitle: `Session + exam crosses midnight into ${formatDisplayDate(endLocalDate)}`,
          kind: 'day_overflow',
        });
      }
    }
  }
  return conflicts;
}

export function suggestConflictFreeTimeSlots(params: {
  readonly sampleDatesLocal: readonly LocalDateString[];
  readonly timezoneId: IanaTimezone;
  readonly blockDurationSec: number;
  readonly existingCommitments: readonly ExistingCommitmentSlot[];
  readonly preferredTimeLocal?: string;
}): string[] {
  const candidates = [
    params.preferredTimeLocal,
    '07:30',
    '09:00',
    '12:30',
    '16:00',
    '18:00',
    '19:00',
    '20:15',
    '21:00',
    '21:30',
  ].filter((t): t is string => Boolean(t && isValidTime24h(t)));

  // Prefer nearby quarter-hour alternatives, but validate every scheduled date.
  const preferred = params.preferredTimeLocal?.split(':').map(Number);
  const anchor = preferred && preferred.length===2 ? preferred[0]*60+preferred[1] : 19*60+30;
  const allTimes = Array.from({length:96},(_,i)=>i*15).sort((a,b)=>Math.abs(a-anchor)-Math.abs(b-anchor)).map(m=>`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`);
  const uniqueTimes = [...new Set([...allTimes,...candidates])];
  const free: string[] = [];
  const sampleDates = [...new Set(params.sampleDatesLocal)];

  for (const time of uniqueTimes) {
    let blocked = false;
    for (const dateLocal of sampleDates) {
      const startIso = resolveLocalDateTimeToUtcIso(dateLocal, time, params.timezoneId);
      const endIso = new Date(Date.parse(startIso) + params.blockDurationSec * 1000).toISOString();
      if (getCivilDateInTimezone(endIso, params.timezoneId) > dateLocal) {
        blocked = true;
        break;
      }
      const hits = detectScheduleConflicts(
        [
          {
            scheduledDateLocal: dateLocal,
            scheduledStartUtc: startIso,
            scheduledEndUtc: endIso,
            reservedEndUtc: endIso,
            timezoneId: params.timezoneId,
          },
        ],
        params.existingCommitments
      );
      if (hits.length > 0) {
        blocked = true;
        break;
      }
    }
    if (!blocked && sampleDates.length > 0) {
      free.push(time);
    }
    if (free.length >= 3) break;
  }
  return free;
}

export function computePlanConfigHash(params: {
  readonly sources: readonly SegmentBoundaryInput[];
  readonly schedulingMode: LearningScheduleConfig['schedulingMode'];
  readonly dailyMinutes: number;
  readonly startDateLocal: string;
  readonly selectedWeekdays: readonly WeekdayIndex[];
  readonly preferredTimeLocal: string;
  readonly timezoneId: string;
  readonly targetCompletionDateLocal?: string;
  readonly preferChapterBoundaries?: boolean;
}): string {
  const canonical = JSON.stringify({
    s: params.sources.map((v) => `${v.sourceVideoId}:${v.startOffsetSec ?? 0}:${v.durationSec}`),
    m: params.schedulingMode,
    d: params.dailyMinutes,
    st: params.startDateLocal,
    w: [...params.selectedWeekdays].sort((a, b) => a - b),
    t: params.preferredTimeLocal,
    z: params.timezoneId,
    td: params.targetCompletionDateLocal ?? '',
    ch: Boolean(params.preferChapterBoundaries),
  });
  let hash = 2166136261;
  for (let i = 0; i < canonical.length; i += 1) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `cfg_${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Generates an authoritative learning plan strictly distinguishing Fixed Daily Commitment
 * vs Finish by Deadline modes without ever silently mutating user choices.
 */
export function buildAuthoritativeLearningPlan(params: {
  readonly courseId: string;
  readonly planId: string;
  readonly sources: readonly SegmentBoundaryInput[];
  readonly config: LearningScheduleConfig;
  readonly dailyMinutes: number;
  readonly segmentationMode?: 'fixed_duration' | 'chapter_assisted';
  readonly startSessionNumber?: number;
  readonly examDurationMinutes?: number;
  readonly existingCommitments?: readonly ExistingCommitmentSlot[];
  readonly nowLocalDate?: LocalDateString;
  readonly nowUtcIso?: UtcIsoString;
}): GeneratedLearningPlan {
  const { config, sources } = params;
  if (!isValidLocalDateString(config.startDateLocal)) {
    throw new RangeError(`Invalid start date "${config.startDateLocal}"`);
  }
  if (!isValidTime24h(config.preferredTimeLocal)) {
    throw new RangeError(`Invalid preferred local time "${config.preferredTimeLocal}"`);
  }
  if (!isValidIanaTimezone(config.timezoneId)) {
    throw new RangeError(`Unsupported IANA timezone "${config.timezoneId}"`);
  }
  const weekdaySet = new Set<WeekdayIndex>(config.selectedWeekdays);
  if (weekdaySet.size === 0) {
    throw new RangeError('Select at least one weekday for learning.');
  }

  const totalRemainingSec = sources.reduce(
    (sum, s) => sum + Math.max(0, Math.floor(s.durationSec) - Math.max(0, Math.floor(s.startOffsetSec ?? 0))),
    0
  );
  if (totalRemainingSec <= 0) {
    throw new RangeError('Included source videos must have positive remaining duration.');
  }

  const todayLocal = params.nowLocalDate ?? getCivilDateInTimezone(params.nowUtcIso ?? new Date().toISOString(), config.timezoneId);
  if (config.startDateLocal < todayLocal && !config.allowPastStartToday) {
    throw new RangeError(`Start date ${formatDisplayDate(config.startDateLocal)} is in the past.`);
  }

  let effectiveDailySec: number;
  let effectiveDailyMin: number;
  let deadlineAnalysis: DeadlineAnalysis | undefined;

  if (config.schedulingMode === 'target_deadline') {
    if (!config.targetCompletionDateLocal) {
      throw new RangeError('Target deadline mode requires a target completion date.');
    }
    deadlineAnalysis = analyzeDeadlineFeasibility({
      totalDurationSec: totalRemainingSec,
      startDateLocal: config.startDateLocal,
      targetDateLocal: config.targetCompletionDateLocal,
      selectedWeekdays: config.selectedWeekdays,
      preferredTimeLocal: config.preferredTimeLocal,
      timezoneId: config.timezoneId,
      examDurationMinutes: params.examDurationMinutes,
    });
    if (!deadlineAnalysis.feasible || deadlineAnalysis.requiredDailySeconds <= 0) {
      throw new RangeError(
        deadlineAnalysis.infeasibilityReason ?? 'Requested deadline is infeasible under current schedule.'
      );
    }
    effectiveDailySec = deadlineAnalysis.requiredDailySeconds;
    effectiveDailyMin = deadlineAnalysis.requiredDailyMinutes;
    if (
      !config.allowQaFixtureDuration &&
      totalRemainingSec >= MIN_ORDINARY_DAILY_MINUTES * 60 &&
      effectiveDailyMin < MIN_ORDINARY_DAILY_MINUTES
    ) {
      effectiveDailyMin = MIN_ORDINARY_DAILY_MINUTES;
      effectiveDailySec = MIN_ORDINARY_DAILY_MINUTES * 60;
    }
  } else {
    const minMinutes = config.allowQaFixtureDuration ? 1 : MIN_ORDINARY_DAILY_MINUTES;
    if (!Number.isFinite(params.dailyMinutes) || params.dailyMinutes < minMinutes) {
      throw new RangeError(
        config.allowQaFixtureDuration
          ? 'Daily study duration must be at least 1 minute.'
          : `Daily learning commitment must be at least ${MIN_ORDINARY_DAILY_MINUTES} minutes.`
      );
    }
    effectiveDailyMin = Math.round(params.dailyMinutes);
    effectiveDailySec = effectiveDailyMin * 60;
    if (config.targetCompletionDateLocal) {
      deadlineAnalysis = analyzeDeadlineFeasibility({
        totalDurationSec: totalRemainingSec,
        startDateLocal: config.startDateLocal,
        targetDateLocal: config.targetCompletionDateLocal,
        selectedWeekdays: config.selectedWeekdays,
        preferredTimeLocal: config.preferredTimeLocal,
        timezoneId: config.timezoneId,
        examDurationMinutes: params.examDurationMinutes,
      });
    }
  }

  const plannedSessions = segmentOrderedVideos(sources, {
    dailyTargetSeconds: effectiveDailySec,
    startSessionNumber: params.startSessionNumber,
    preferChapterBoundaries: params.segmentationMode === 'chapter_assisted',
  });

  const examDurationMinutes = Math.max(
    0,
    Math.round(params.examDurationMinutes ?? DEFAULT_EXAM_DURATION_MINUTES)
  );
  const plan = generateLearningSchedule(params.courseId, params.planId, plannedSessions, config, {
    dailyMinutes: effectiveDailyMin,
    dailyTargetSeconds: effectiveDailySec,
    examDurationMinutes,
    segmentationMode: params.segmentationMode,
    existingCommitments: params.existingCommitments,
    nowLocalDate: todayLocal,
    deadlineAnalysis,
    configHash: computePlanConfigHash({
      sources,
      schedulingMode: config.schedulingMode,
      dailyMinutes: effectiveDailyMin,
      startDateLocal: config.startDateLocal,
      selectedWeekdays: config.selectedWeekdays,
      preferredTimeLocal: config.preferredTimeLocal,
      timezoneId: config.timezoneId,
      targetCompletionDateLocal: config.targetCompletionDateLocal,
      preferChapterBoundaries: params.segmentationMode === 'chapter_assisted',
    }),
  });

  return plan;
}

/**
 * Generates concrete calendar-anchored session dates & UTC windows skipping non-selected
 * weekdays across month/year/leap-year/DST boundaries cleanly.
 */
export function generateLearningSchedule(
  courseId: string,
  planId: string,
  plannedSessions: readonly PlannedLearningSession[],
  config: Pick<
    LearningScheduleConfig,
    'startDateLocal' | 'selectedWeekdays' | 'preferredTimeLocal' | 'timezoneId' | 'targetCompletionDateLocal'
  > & { readonly schedulingMode?: LearningScheduleConfig['schedulingMode'] },
  options: {
    dailyMinutes: number;
    dailyTargetSeconds?: number;
    examDurationMinutes?: number;
    segmentationMode?: 'fixed_duration' | 'chapter_assisted';
    existingCommitments?: readonly ExistingCommitmentSlot[];
    nowLocalDate?: LocalDateString;
    deadlineAnalysis?: DeadlineAnalysis;
    configHash?: string;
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

  const examDurationMinutes = Math.max(
    0,
    Math.round(options.examDurationMinutes ?? DEFAULT_EXAM_DURATION_MINUTES)
  );
  const examDurationSec = examDurationMinutes * 60;

  let guardDays = 0;
  for (const session of plannedSessions) {
    while (!weekdaySet.has(getWeekdayForLocalDate(cursorDate))) {
      cursorDate = addDaysToLocalDate(cursorDate, 1);
      guardDays += 1;
      if (guardDays > 3650 * 3) {
        throw new Error('Exceeded maximum scheduling horizon');
      }
    }

    const startUtc = resolveLocalDateTimeToUtcIso(
      cursorDate,
      config.preferredTimeLocal,
      config.timezoneId
    );
    const studyEndMs = Date.parse(startUtc) + session.totalDurationSec * 1000;
    const endUtc = new Date(studyEndMs).toISOString();
    const reservedEndUtc = new Date(studyEndMs + examDurationSec * 1000).toISOString();

    const initialState: ScheduledLearningSession['state'] =
      cursorDate <= referenceToday && scheduled.length === 0 ? 'ready' : 'upcoming';

    const firstSeg = session.segments[0];
    const sessionId = `${planId}_s${session.sessionNumber}`;
    scheduled.push({
      ...session,
      id: sessionId,
      segments: session.segments.map((seg, segIdx) => ({
        ...seg,
        id: `${sessionId}_g${segIdx}`,
      })),
      courseId,
      planId,
      scheduledDateLocal: cursorDate,
      scheduledStartUtc: startUtc,
      scheduledEndUtc: endUtc,
      reservedEndUtc,
      examDurationSec,
      timezoneId: config.timezoneId,
      state: initialState,
      sessionMode: 'adaptive_daily',
      cursorStartSec: firstSeg?.startSec ?? 0,
      cursorStartVideoIndex: 0,
      targetQuotaSec: session.totalDurationSec,
      uniqueCoveredSec: 0,
      skippedSec: 0,
      actualElapsedSec: 0,
      verifiedCoverageSec: 0,
      coveragePercent: 0,
      assessmentStatus: examDurationMinutes > 0 ? 'pending' : 'not_implemented',
    });

    cursorDate = addDaysToLocalDate(cursorDate, 1);
  }

  const conflicts = detectScheduleConflicts(
    scheduled,
    options.existingCommitments ?? [],
    config.targetCompletionDateLocal
  );
  const estimatedCompletionDateLocal =
    scheduled.length > 0
      ? scheduled[scheduled.length - 1].scheduledDateLocal
      : config.startDateLocal;

  const totalDurationSec = scheduled.reduce((sum, s) => sum + s.totalDurationSec, 0);
  const exceedsTargetDeadline = Boolean(
    config.targetCompletionDateLocal &&
      estimatedCompletionDateLocal > config.targetCompletionDateLocal
  );

  return {
    planId,
    schedulingMode: config.schedulingMode ?? 'fixed_duration',
    segmentationMode: options.segmentationMode ?? 'fixed_duration',
    policyVersion: LEARNING_POLICY_VERSION,
    configHash: options.configHash ?? '',
    dailyMinutes: options.dailyMinutes,
    dailyTargetSeconds: options.dailyTargetSeconds ?? options.dailyMinutes * 60,
    examDurationMinutes,
    totalDurationSec,
    totalSessions: scheduled.length,
    startDateLocal: config.startDateLocal,
    estimatedCompletionDateLocal,
    targetCompletionDateLocal: config.targetCompletionDateLocal,
    exceedsTargetDeadline,
    deadlineAnalysis: options.deadlineAnalysis,
    selectedWeekdays: orderedWeekdays,
    preferredTimeLocal: config.preferredTimeLocal,
    timezoneId: config.timezoneId,
    sessions: scheduled,
    conflicts,
  };
}
