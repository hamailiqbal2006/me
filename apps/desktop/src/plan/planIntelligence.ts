import type { PlanItem } from './planApi';

export type RoutineConfidence = 'learning' | 'emerging' | 'established';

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
  message: string;
}

const LOOKBACK_DAYS = 60;
const MIN_WINDOW_SAMPLES = 3;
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

export function planItemStatus(item: PlanItem, nowMs = Date.now()):
  'completed' | 'missed' | 'in-progress' | 'exam-ready' | 'scheduled' {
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

export function analyzeRoutine(items: readonly PlanItem[], nowMs = Date.now()): RoutineIntelligence {
  const nowSec = Math.floor(nowMs / 1000);
  const cutoffSec = nowSec - LOOKBACK_DAYS * 86400;
  const windowBuckets = new Map<string, Bucket>();
  const dayBuckets = new Map<number, Bucket>();
  let completed = 0;
  let missed = 0;

  for (const item of items) {
    if (item.startSec < cutoffSec || item.startSec > nowSec) continue;

    const isCompleted = item.completed || item.state === 'completed';
    const isMissed = item.state === 'missed' ||
      (!isCompleted && item.state !== 'in_progress' && item.state !== 'exam_ready' &&
        item.state !== 'exam_active' && item.state !== 'content_complete' && item.endSec * 1000 < nowMs);

    if (!isCompleted && !isMissed) continue;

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
    message,
  };
}
