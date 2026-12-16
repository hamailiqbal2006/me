import type { PlanItem } from './planApi';

export type RoutineConfidence = 'learning' | 'emerging' | 'established';
export type RoutineTrendDirection = 'insufficient' | 'improving' | 'declining' | 'steady';

export interface RoutineWindow {
  label: string;
  startHour: number;
  endHour: number;
  startTime: string;
  completionRate: number;
  completed: number;
  total: number;
}

export interface RoutineDay {
  label: string;
  completionRate: number;
  completed: number;
  total: number;
}

export interface RoutineTrend {
  direction: RoutineTrendDirection;
  recentRate: number | null;
  previousRate: number | null;
  deltaPoints: number | null;
  recentObservations: number;
  previousObservations: number;
  message: string;
}

export interface RoutineDurationInsight {
  trackedActivities: number;
  medianPlannedMinutes: number | null;
  medianActualMinutes: number | null;
  medianRatio: number | null;
  recommendation: string | null;
  message: string;
}

export interface RoutineWorkloadInsight {
  activeDays: number;
  averagePlannedMinutes: number | null;
  medianPlannedMinutes: number | null;
  peakDay: string | null;
  peakPlannedMinutes: number | null;
  peakVsMedian: number | null;
  trackedMinutes: number;
  recommendation: string | null;
  message: string;
}

export interface RoutineIntelligence {
  confidence: RoutineConfidence;
  observations: number;
  completed: number;
  missed: number;
  completionRate: number | null;
  bestWindow: RoutineWindow | null;
  weakestWindow: RoutineWindow | null;
  bestDay: RoutineDay | null;
  recommendation: string | null;
  trend: RoutineTrend;
  duration: RoutineDurationInsight;
  workload: RoutineWorkloadInsight;
  message: string;
}

const LOOKBACK_DAYS = 60;
const MIN_WINDOW_SAMPLES = 3;
const MIN_TREND_SAMPLES = 3;
const WINDOWS = [
  { label: '6–9 AM', startHour: 6, endHour: 9 },
  { label: '9 AM–12 PM', startHour: 9, endHour: 12 },
  { label: '12–3 PM', startHour: 12, endHour: 15 },
  { label: '3–6 PM', startHour: 15, endHour: 18 },
  { label: '6–9 PM', startHour: 18, endHour: 21 },
  { label: '9 PM–12 AM', startHour: 21, endHour: 24 },
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

type Bucket = { completed: number; total: number };
type Outcome = { item: PlanItem; completed: boolean };

export function planItemStatus(item: PlanItem, nowMs = Date.now()):
  'completed' | 'partial' | 'missed' | 'in-progress' | 'exam-ready' | 'scheduled' {
  if(item.dailyGoalDayEndSec !== undefined) {
    if(item.completed) return 'completed';
    if(item.dailyGoalDayEndSec*1000 <= nowMs) return 'missed';
    return item.actualElapsedSec>0?'in-progress':'scheduled';
  }
  if (
    item.courseraSessionStatus === 'partial' ||
    (item.courseraSessionStatus != null &&
      item.completed &&
      item.courseraTargetAchieved === false)
  ) {
    return 'partial';
  }
  if (item.completed || item.state === 'completed') return 'completed';
  if (item.state === 'missed') return 'missed';
  if (item.state === 'in_progress') return 'in-progress';
  if (item.state === 'exam_ready' || item.state === 'exam_active' || item.state === 'content_complete') return 'exam-ready';
  if (item.endSec * 1000 < nowMs) return 'missed';
  if (item.startSec * 1000 <= nowMs) return 'in-progress';
  return 'scheduled';
}

function toWindow(window: { label: string; startHour: number; endHour: number }, bucket: Bucket): RoutineWindow {
  const hour = window.startHour;
  return {
    ...window,
    startTime: String(hour).padStart(2, '0') + ':00',
    completionRate: bucket.total ? Math.round((bucket.completed / bucket.total) * 100) : 0,
    completed: bucket.completed,
    total: bucket.total,
  };
}

function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function localDateKey(epochSec: number): string {
  const date = new Date(epochSec * 1000);
  return date.getFullYear() + '-' +
    String(date.getMonth() + 1).padStart(2, '0') + '-' +
    String(date.getDate()).padStart(2, '0');
}

function analyzeTrend(outcomes: readonly Outcome[], nowSec: number): RoutineTrend {
  const recentStart = nowSec - 14 * 86400;
  const previousStart = nowSec - 28 * 86400;
  const recent = outcomes.filter(({ item }) => item.startSec >= recentStart && item.startSec <= nowSec);
  const previous = outcomes.filter(({ item }) => item.startSec >= previousStart && item.startSec < recentStart);

  if (recent.length < MIN_TREND_SAMPLES || previous.length < MIN_TREND_SAMPLES) {
    return {
      direction: 'insufficient',
      recentRate: null,
      previousRate: null,
      deltaPoints: null,
      recentObservations: recent.length,
      previousObservations: previous.length,
      message: 'ME needs at least three recorded outcomes in each 14-day period before it can identify a reliable change.',
    };
  }

  const rate = (items: readonly Outcome[]) =>
    Math.round(items.filter((item) => item.completed).length / items.length * 100);
  const recentRate = rate(recent);
  const previousRate = rate(previous);
  const deltaPoints = recentRate - previousRate;
  const direction: RoutineTrendDirection = deltaPoints >= 10
    ? 'improving'
    : deltaPoints <= -10
      ? 'declining'
      : 'steady';

  let message: string;
  if (direction === 'improving') {
    message = 'Completion is up ' + deltaPoints + ' percentage points compared with the previous 14 days.';
  } else if (direction === 'declining') {
    message = 'Completion is down ' + Math.abs(deltaPoints) + ' percentage points compared with the previous 14 days.';
  } else {
    message = 'Your completion rate is broadly steady across the two 14-day periods.';
  }

  return {
    direction,
    recentRate,
    previousRate,
    deltaPoints,
    recentObservations: recent.length,
    previousObservations: previous.length,
    message,
  };
}

function analyzeDuration(outcomes: readonly Outcome[]): RoutineDurationInsight {
  const tracked = outcomes
    .filter(({ item, completed }) => completed && item.actualElapsedSec > 0)
    .map(({ item }) => {
      const plannedEnd = item.lectureEndSec && item.lectureEndSec > item.startSec
        ? item.lectureEndSec
        : item.endSec;
      const plannedSec = Math.max(60, plannedEnd - item.startSec);
      return {
        plannedMinutes: plannedSec / 60,
        actualMinutes: item.actualElapsedSec / 60,
        ratio: item.actualElapsedSec / plannedSec,
      };
    });

  const medianPlannedMinutes = median(tracked.map((item) => item.plannedMinutes));
  const medianActualMinutes = median(tracked.map((item) => item.actualMinutes));
  const medianRatio = median(tracked.map((item) => item.ratio));
  let recommendation: string | null = null;
  let message: string;

  if (tracked.length < 3) {
    message = 'Track at least three completed activities to compare planned time with actual time. Learn sessions contribute their recorded watch time automatically.';
  } else if (medianRatio !== null && medianRatio >= 1.2) {
    recommendation = 'Similar activities typically take longer than planned. Consider adding a small time buffer when scheduling them.';
    message = 'Median tracked time is ' + Math.round((medianRatio - 1) * 100) +
      '% above the planned duration across ' + tracked.length + ' completed activities.';
  } else if (medianRatio !== null && medianRatio <= 0.8) {
    recommendation = 'Similar activities typically finish sooner than planned. You may be able to shorten those commitments.';
    message = 'Median tracked time is ' + Math.round((1 - medianRatio) * 100) +
      '% below the planned duration across ' + tracked.length + ' completed activities.';
  } else {
    message = 'Your median tracked time is close to the duration you planned across ' + tracked.length + ' completed activities.';
  }

  return {
    trackedActivities: tracked.length,
    medianPlannedMinutes: medianPlannedMinutes === null ? null : Math.round(medianPlannedMinutes),
    medianActualMinutes: medianActualMinutes === null ? null : Math.round(medianActualMinutes),
    medianRatio,
    recommendation,
    message,
  };
}

function analyzeWorkload(items: readonly PlanItem[], nowSec: number): RoutineWorkloadInsight {
  const cutoff = nowSec - 14 * 86400;
  const days = new Map<string, { plannedSec: number; trackedSec: number }>();

  for (const item of items) {
    if (item.startSec < cutoff || item.startSec > nowSec || item.endSec <= item.startSec) continue;
    const key = localDateKey(item.startSec);
    const bucket = days.get(key) ?? { plannedSec: 0, trackedSec: 0 };
    bucket.plannedSec += item.endSec - item.startSec;
    bucket.trackedSec += Math.max(0, item.actualElapsedSec);
    days.set(key, bucket);
  }

  const daily = [...days.entries()].map(([key, bucket]) => ({
    key,
    plannedMinutes: bucket.plannedSec / 60,
    trackedMinutes: bucket.trackedSec / 60,
  })).sort((a, b) => a.key.localeCompare(b.key));

  const planned = daily.map((day) => day.plannedMinutes);
  const medianPlanned = median(planned);
  const averagePlanned = planned.length
    ? planned.reduce((sum, value) => sum + value, 0) / planned.length
    : null;
  const peak = [...daily].sort((a, b) => b.plannedMinutes - a.plannedMinutes)[0] ?? null;
  const peakVsMedian = peak && medianPlanned && medianPlanned > 0
    ? peak.plannedMinutes / medianPlanned
    : null;
  const trackedMinutes = daily.reduce((sum, day) => sum + day.trackedMinutes, 0);

  let recommendation: string | null = null;
  let message: string;
  if (daily.length < 5) {
    message = 'ME needs five active days in the last 14 days before it can judge how evenly your workload is distributed.';
  } else if (peak && medianPlanned !== null && medianPlanned > 0 &&
      peak.plannedMinutes >= 180 && peak.plannedMinutes >= medianPlanned * 1.5) {
    recommendation = 'Your commitments are concentrated on ' +
      new Date(peak.key + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long' }) +
      '. Consider moving flexible activities to lighter days.';
    message = 'Your busiest day has ' + Math.round(peak.plannedMinutes) +
      ' planned minutes, compared with a typical ' + Math.round(medianPlanned) + ' minutes.';
  } else {
    message = 'Your planned time is reasonably distributed across the active days ME can see.';
  }

  return {
    activeDays: daily.length,
    averagePlannedMinutes: averagePlanned === null ? null : Math.round(averagePlanned),
    medianPlannedMinutes: medianPlanned === null ? null : Math.round(medianPlanned),
    peakDay: peak
      ? new Date(peak.key + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
      : null,
    peakPlannedMinutes: peak ? Math.round(peak.plannedMinutes) : null,
    peakVsMedian,
    trackedMinutes: Math.round(trackedMinutes),
    recommendation,
    message,
  };
}

export function analyzeRoutine(items: readonly PlanItem[], nowMs = Date.now()): RoutineIntelligence {
  const nowSec = Math.floor(nowMs / 1000);
  const cutoffSec = nowSec - LOOKBACK_DAYS * 86400;
  const windowBuckets = new Map<string, Bucket>();
  const dayBuckets = new Map<number, Bucket>();
  const outcomes: Outcome[] = [];
  let completed = 0;
  let missed = 0;

  for (const item of items) {
    if (item.startSec < cutoffSec || item.startSec > nowSec) continue;

    const isCourseraPartial =
      item.courseraSessionStatus === 'partial' ||
      (item.courseraSessionStatus != null &&
        item.completed &&
        item.courseraTargetAchieved === false);
    const isCompleted = !isCourseraPartial && (item.completed || item.state === 'completed');
    const isMissed = !isCourseraPartial && (
      item.state === 'missed' ||
      (!isCompleted && item.state !== 'in_progress' && item.state !== 'exam_ready' &&
        item.state !== 'exam_active' && item.state !== 'content_complete' && (item.dailyGoalDayEndSec ?? item.endSec) * 1000 < nowMs)
    );

    if (!isCompleted && !isMissed) continue;

    outcomes.push({ item, completed: isCompleted });
    if (isCompleted) completed += 1;
    else missed += 1;

    const scheduled = new Date(item.startSec * 1000);
    const hour = scheduled.getHours();
    const window = WINDOWS.find((candidate) => hour >= candidate.startHour && hour < candidate.endHour);
    if (window) {
      const bucket = windowBuckets.get(window.label) ?? { completed: 0, total: 0 };
      bucket.total += 1;
      if (isCompleted) bucket.completed += 1;
      windowBuckets.set(window.label, bucket);
    }

    const weekday = scheduled.getDay();
    const dayBucket = dayBuckets.get(weekday) ?? { completed: 0, total: 0 };
    dayBucket.total += 1;
    if (isCompleted) dayBucket.completed += 1;
    dayBuckets.set(weekday, dayBucket);
  }

  const observations = completed + missed;
  const completionRate = observations ? Math.round((completed / observations) * 100) : null;
  const eligibleWindows = WINDOWS
    .map((window) => {
      const bucket = windowBuckets.get(window.label);
      return bucket && bucket.total >= MIN_WINDOW_SAMPLES ? toWindow(window, bucket) : null;
    })
    .filter((window): window is RoutineWindow => window !== null)
    .sort((a, b) => b.completionRate - a.completionRate || b.total - a.total);
  const bestWindow = eligibleWindows[0] ?? null;
  const weakestWindow = eligibleWindows.length > 1
    ? [...eligibleWindows].sort((a, b) => a.completionRate - b.completionRate || b.total - a.total)[0]
    : null;

  const eligibleDays = [...dayBuckets.entries()]
    .filter(([, bucket]) => bucket.total >= MIN_WINDOW_SAMPLES)
    .map(([day, bucket]) => ({
      label: WEEKDAYS[day],
      completionRate: Math.round((bucket.completed / bucket.total) * 100),
      completed: bucket.completed,
      total: bucket.total,
    }))
    .sort((a, b) => b.completionRate - a.completionRate || b.total - a.total);
  const bestDay = eligibleDays[0] ?? null;

  const confidence: RoutineConfidence = observations >= 12 ? 'established' : observations >= 5 ? 'emerging' : 'learning';
  let message: string;
  if (observations === 0) {
    message = 'ME is learning from your Plan activities and Learn sessions. No routine setup is required.';
  } else if (observations < 5) {
    message = 'Your pattern is taking shape. A few more completed or missed activities will make the insights more reliable.';
  } else {
    message = 'Based on ' + observations + ' completed or missed commitments over the last 60 days.';
  }

  let recommendation: string | null = null;
  if (bestWindow && weakestWindow &&
      bestWindow.label !== weakestWindow.label &&
      bestWindow.completionRate - weakestWindow.completionRate >= 25) {
    recommendation = 'You complete ' + bestWindow.completionRate + '% of commitments in ' + bestWindow.label +
      ', compared with ' + weakestWindow.completionRate + '% in ' + weakestWindow.label +
      '. Consider moving flexible activities into your stronger window. ME will never move a commitment without your approval.';
  }

  return {
    confidence,
    observations,
    completed,
    missed,
    completionRate,
    bestWindow,
    weakestWindow,
    bestDay,
    recommendation,
    trend: analyzeTrend(outcomes, nowSec),
    duration: analyzeDuration(outcomes),
    workload: analyzeWorkload(items, nowSec),
    message,
  };
}
