import type { PlanItem } from './planApi';
import { planItemStatus } from './planIntelligence.ts';

export type ForecastConfidence = 'learning' | 'emerging' | 'established';
export type ForecastLoad = 'open' | 'light' | 'balanced' | 'heavy' | 'learning';
export type ForecastEvidence = 'history' | 'availability';

export interface ForecastDay {
  dateKey: string;
  label: string;
  plannedMinutes: number;
  load: ForecastLoad;
  weekdayCompletionRate: number | null;
  weekdayObservations: number;
}

export interface ForecastSlot {
  startSec: number;
  endSec: number;
  dateKey: string;
  dayLabel: string;
  timeLabel: string;
  durationMinutes: number;
  score: number | null;
  evidence: ForecastEvidence;
  reason: string;
}

export interface PredictiveSchedule {
  confidence: ForecastConfidence;
  observations: number;
  typicalCompletedMinutes: number | null;
  typicalCompletedDays: number;
  durationMinutes: number;
  days: ForecastDay[];
  slots: ForecastSlot[];
  message: string;
}

const HISTORY_DAYS = 60;
const LOAD_DAYS = 28;
const MIN_PATTERN_SAMPLES = 3;
const MIN_COMPLETED_DAYS = 5;
const MAX_SUGGESTIONS = 3;
const WINDOWS = [
  { label: '6–9 AM', startHour: 6, endHour: 9 },
  { label: '9 AM–12 PM', startHour: 9, endHour: 12 },
  { label: '12–3 PM', startHour: 12, endHour: 15 },
  { label: '3–6 PM', startHour: 15, endHour: 18 },
  { label: '6–9 PM', startHour: 18, endHour: 21 },
  { label: '9 PM–12 AM', startHour: 21, endHour: 24 },
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

type OutcomeBucket = { completed: number; total: number };
type Candidate = ForecastSlot & { rankScore: number; dayIndex: number };

function localDateKey(date: Date): string {
  return date.getFullYear() + '-' +
    String(date.getMonth() + 1).padStart(2, '0') + '-' +
    String(date.getDate()).padStart(2, '0');
}

function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function completionRate(bucket: OutcomeBucket | undefined): number | null {
  if (!bucket || bucket.total < MIN_PATTERN_SAMPLES) return null;
  return Math.round(bucket.completed / bucket.total * 100);
}

function plannedMinutesForDay(items: readonly PlanItem[], startSec: number, endSec: number, nowSec: number): number {
  const seconds = items.reduce((total, item) => {
    if (item.completed || item.state === 'completed' || item.state === 'missed') return total;
    const overlapStart = Math.max(startSec, item.startSec, nowSec);
    const overlapEnd = Math.min(endSec, item.endSec);
    return total + Math.max(0, overlapEnd - overlapStart);
  }, 0);
  return Math.round(seconds / 60);
}

function loadForDay(plannedMinutes: number, typicalMinutes: number | null): ForecastLoad {
  if (plannedMinutes === 0) return 'open';
  if (typicalMinutes === null || typicalMinutes <= 0) return 'learning';
  const ratio = plannedMinutes / typicalMinutes;
  if (ratio >= 1.25) return 'heavy';
  if (ratio <= 0.7) return 'light';
  return 'balanced';
}

function overlaps(a: { startSec: number; endSec: number }, b: { startSec: number; endSec: number }): boolean {
  return a.startSec < b.endSec && b.startSec < a.endSec;
}

export function buildPredictiveSchedule(
  historyItems: readonly PlanItem[],
  upcomingItems: readonly PlanItem[],
  nowMs = Date.now(),
  requestedDurationMinutes = 60,
): PredictiveSchedule {
  const durationMinutes = Number.isInteger(requestedDurationMinutes) &&
    requestedDurationMinutes >= 15 && requestedDurationMinutes <= 240
    ? requestedDurationMinutes
    : 60;
  const nowSec = Math.floor(nowMs / 1000);
  const historyStartSec = nowSec - HISTORY_DAYS * 86400;
  const loadStartSec = nowSec - LOAD_DAYS * 86400;
  const windowBuckets = new Map<string, OutcomeBucket>();
  const weekdayBuckets = new Map<number, OutcomeBucket>();
  const completedLoadByDay = new Map<string, number>();
  let observations = 0;

  for (const item of historyItems) {
    if (item.startSec < historyStartSec || item.startSec > nowSec) continue;
    const status = planItemStatus(item, nowMs);
    if (status !== 'completed' && status !== 'missed') continue;

    observations += 1;
    const date = new Date(item.startSec * 1000);
    const hour = date.getHours();
    const window = WINDOWS.find((candidate) => hour >= candidate.startHour && hour < candidate.endHour);
    if (window) {
      const bucket = windowBuckets.get(window.label) ?? { completed: 0, total: 0 };
      bucket.total += 1;
      if (status === 'completed') bucket.completed += 1;
      windowBuckets.set(window.label, bucket);
    }

    const weekday = date.getDay();
    const dayBucket = weekdayBuckets.get(weekday) ?? { completed: 0, total: 0 };
    dayBucket.total += 1;
    if (status === 'completed') dayBucket.completed += 1;
    weekdayBuckets.set(weekday, dayBucket);

    if (status === 'completed' && item.startSec >= loadStartSec && item.endSec > item.startSec) {
      const key = localDateKey(date);
      completedLoadByDay.set(key, (completedLoadByDay.get(key) ?? 0) + (item.endSec - item.startSec) / 60);
    }
  }

  const completedDailyLoads = [...completedLoadByDay.values()];
  const typicalCompletedDays = completedDailyLoads.length;
  const typicalCompletedMinutes = typicalCompletedDays >= MIN_COMPLETED_DAYS
    ? median(completedDailyLoads)
    : null;
  const confidence: ForecastConfidence = observations >= 12
    ? 'established'
    : observations >= 5
      ? 'emerging'
      : 'learning';

  const today = new Date(nowMs);
  const forecastDays: ForecastDay[] = [];
  const candidateSlots: Candidate[] = [];
  const blockingItems = upcomingItems.filter((item) =>
    !item.completed && item.state !== 'completed' && item.state !== 'missed'
  );

  for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + dayIndex);
    const nextDay = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
    const dayStartSec = Math.floor(day.getTime() / 1000);
    const dayEndSec = Math.floor(nextDay.getTime() / 1000);
    const key = localDateKey(day);
    const weekdayBucket = weekdayBuckets.get(day.getDay());
    const weekdayRate = completionRate(weekdayBucket);
    const plannedMinutes = plannedMinutesForDay(blockingItems, dayStartSec, dayEndSec, nowSec);

    const forecastDay: ForecastDay = {
      dateKey: key,
      label: day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
      plannedMinutes,
      load: loadForDay(plannedMinutes, typicalCompletedMinutes),
      weekdayCompletionRate: weekdayRate,
      weekdayObservations: weekdayBucket?.total ?? 0,
    };
    forecastDays.push(forecastDay);

    for (let minuteOfDay = 8 * 60; minuteOfDay <= 21 * 60; minuteOfDay += 30) {
      const start = new Date(
        day.getFullYear(),
        day.getMonth(),
        day.getDate(),
        Math.floor(minuteOfDay / 60),
        minuteOfDay % 60,
        0,
        0,
      );
      const startSec = Math.floor(start.getTime() / 1000);
      const endSec = startSec + durationMinutes * 60;
      if (startSec <= nowSec || endSec > dayEndSec) continue;

      const slot = { startSec, endSec };
      if (blockingItems.some((item) => overlaps(item, slot))) continue;

      const hour = start.getHours();
      const timeWindow = WINDOWS.find((candidate) => hour >= candidate.startHour && hour < candidate.endHour);
      const timeBucket = timeWindow ? windowBuckets.get(timeWindow.label) : undefined;
      const timeRate = completionRate(timeBucket);
      const dayRate = weekdayRate;
      const evidenceRates = [timeRate, dayRate].filter((rate): rate is number => rate !== null);
      const score = evidenceRates.length === 0
        ? null
        : Math.round(
          evidenceRates.length === 2
            ? (timeRate! * 0.7) + (dayRate! * 0.3)
            : evidenceRates[0],
        );

      let reason: string;
      if (timeRate !== null && dayRate !== null && timeWindow) {
        reason = 'Past commitments in ' + timeWindow.label + ' were completed ' + timeRate +
          '% of the time; ' + WEEKDAYS[day.getDay()] + ' completion was ' + dayRate + '%.';
      } else if (timeRate !== null && timeWindow) {
        reason = 'Past commitments in ' + timeWindow.label + ' were completed ' + timeRate + '% of the time.';
      } else if (dayRate !== null) {
        reason = 'Past commitments on ' + WEEKDAYS[day.getDay()] + ' were completed ' + dayRate + '% of the time.';
      } else {
        reason = 'Open on your calendar. ME is still learning which times work best for you.';
      }

      const loadRatio = typicalCompletedMinutes && typicalCompletedMinutes > 0
        ? plannedMinutes / typicalCompletedMinutes
        : 0;
      const loadPenalty = typicalCompletedMinutes
        ? Math.min(25, Math.max(0, loadRatio - 0.75) * 20)
        : 0;
      const rankScore = (score ?? 50) - loadPenalty;

      candidateSlots.push({
        startSec,
        endSec,
        dateKey: key,
        dayLabel: forecastDay.label,
        timeLabel: start.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
        durationMinutes,
        score,
        evidence: score === null ? 'availability' : 'history',
        reason,
        rankScore,
        dayIndex,
      });
    }
  }

  candidateSlots.sort((a, b) =>
    b.rankScore - a.rankScore ||
    a.dayIndex - b.dayIndex ||
    a.startSec - b.startSec
  );
  const seenDays = new Set<string>();
  const slots: ForecastSlot[] = [];
  for (const candidate of candidateSlots) {
    if (seenDays.has(candidate.dateKey)) continue;
    seenDays.add(candidate.dateKey);
    slots.push({
      startSec: candidate.startSec,
      endSec: candidate.endSec,
      dateKey: candidate.dateKey,
      dayLabel: candidate.dayLabel,
      timeLabel: candidate.timeLabel,
      durationMinutes: candidate.durationMinutes,
      score: candidate.score,
      evidence: candidate.evidence,
      reason: candidate.reason,
    });
    if (slots.length >= MAX_SUGGESTIONS) break;
  }

  let message: string;
  if (observations < MIN_PATTERN_SAMPLES) {
    message = 'ME is using open calendar space while it learns which times work best for you.';
  } else {
    message = 'Open slots are ranked using your completion history and the commitments already in your calendar.';
  }
  if (typicalCompletedMinutes === null) {
    message += ' A typical completed-day workload will appear after five days with completed activities.';
  }
  if (slots.length === 0) {
    message = 'No open slot fits a ' + durationMinutes + '-minute focus block in the next seven days.';
  }

  return {
    confidence,
    observations,
    typicalCompletedMinutes: typicalCompletedMinutes === null ? null : Math.round(typicalCompletedMinutes),
    typicalCompletedDays,
    durationMinutes,
    days: forecastDays,
    slots,
    message,
  };
}

