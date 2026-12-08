import {
  DAILY_INTENTIONAL_SKIP_LIMIT_SEC,
  type DailySkipBudgetRecord,
  type IanaTimezone,
  type LocalDateString,
  type SegmentBoundaryInput,
  type SkippedContentInterval,
  type UtcIsoString,
  type WatchedTimeInterval,
} from '@me/contracts';
import { mergeWatchedIntervals, sumMergedIntervalsSec } from './progressTracker.ts';

export const MAX_DAILY_SKIP_ALLOWANCE_SEC = DAILY_INTENTIONAL_SKIP_LIMIT_SEC; // 600s (10 min/day)

export interface LinearVideoExtent {
  readonly sourceVideoId: string;
  readonly videoId: string;
  readonly videoTitle: string;
  readonly orderIndex: number;
  readonly durationSec: number;
  readonly startOffsetSec: number;
  readonly linearStartSec: number;
  readonly linearEndSec: number;
  readonly originalChapters?: SegmentBoundaryInput['chapters'];
}

export function buildLinearVideoExtents(
  videos: readonly SegmentBoundaryInput[]
): { readonly extents: readonly LinearVideoExtent[]; readonly totalDurationSec: number } {
  const sorted = [...videos].sort((a, b) => a.orderIndex - b.orderIndex);
  let cursor = 0;
  const extents: LinearVideoExtent[] = [];
  for (const v of sorted) {
    const dur = Math.max(0, Math.floor(v.durationSec));
    if (dur <= 0) continue;
    extents.push({
      sourceVideoId: v.sourceVideoId,
      videoId: v.videoId,
      videoTitle: v.videoTitle,
      orderIndex: v.orderIndex,
      durationSec: dur,
      startOffsetSec: Math.max(0, Math.floor(v.startOffsetSec ?? 0)),
      linearStartSec: cursor,
      linearEndSec: cursor + dur,
      originalChapters: v.chapters,
    });
    cursor += dur;
  }
  return { extents, totalDurationSec: cursor };
}

export function videoPositionToLinearOffset(
  extents: readonly LinearVideoExtent[],
  sourceVideoId: string,
  videoSecond: number
): number {
  const ext = extents.find((e) => e.sourceVideoId === sourceVideoId);
  if (!ext) return Math.max(0, videoSecond);
  const clamped = Math.max(0, Math.min(ext.durationSec, videoSecond));
  return ext.linearStartSec + clamped;
}

export function linearOffsetToVideoPosition(
  extents: readonly LinearVideoExtent[],
  linearOffsetSec: number
): {
  readonly orderIndex: number;
  readonly sourceVideoId: string;
  readonly videoId: string;
  readonly positionSec: number;
} | null {
  if (extents.length === 0) return null;
  const maxEnd = extents[extents.length - 1].linearEndSec;
  const clamped = Math.max(0, Math.min(maxEnd, linearOffsetSec));
  for (const ext of extents) {
    if (clamped < ext.linearEndSec || ext === extents[extents.length - 1]) {
      return {
        orderIndex: ext.orderIndex,
        sourceVideoId: ext.sourceVideoId,
        videoId: ext.videoId,
        positionSec: Math.max(0, Math.min(ext.durationSec, clamped - ext.linearStartSec)),
      };
    }
  }
  return null;
}

/**
 * Returns `a \ b` (all intervals in `a` strictly excluding intervals covered by `b`).
 */
export function subtractIntervals(
  a: readonly WatchedTimeInterval[],
  b: readonly WatchedTimeInterval[]
): WatchedTimeInterval[] {
  const mergedA = mergeWatchedIntervals(a);
  const mergedB = mergeWatchedIntervals(b);
  if (mergedA.length === 0) return [];
  if (mergedB.length === 0) return mergedA;

  const out: WatchedTimeInterval[] = [];
  for (const iv of mergedA) {
    let curStart = iv.startSec;
    for (const sub of mergedB) {
      if (sub.endSec <= curStart) continue;
      if (sub.startSec >= iv.endSec) break;
      if (sub.startSec > curStart) {
        out.push({ startSec: curStart, endSec: Math.min(iv.endSec, sub.startSec) });
      }
      curStart = Math.max(curStart, sub.endSec);
      if (curStart >= iv.endSec) break;
    }
    if (curStart < iv.endSec) {
      out.push({ startSec: curStart, endSec: iv.endSec });
    }
  }
  return out;
}

export function createDailySkipBudget(params: {
  readonly courseId: string;
  readonly civilDateLocal: LocalDateString;
  readonly timezoneId: IanaTimezone;
  readonly usedSec?: number;
  readonly limitSec?: number;
  readonly nowUtcIso?: UtcIsoString;
}): DailySkipBudgetRecord {
  const limit = Math.max(0, Math.floor(params.limitSec ?? MAX_DAILY_SKIP_ALLOWANCE_SEC));
  const used = Math.max(0, Math.min(limit, Math.round(params.usedSec ?? 0)));
  return {
    courseId: params.courseId,
    civilDateLocal: params.civilDateLocal,
    timezoneId: params.timezoneId,
    limitSec: limit,
    usedSec: used,
    remainingSec: Math.max(0, limit - used),
    updatedAtUtc: params.nowUtcIso ?? new Date().toISOString(),
  };
}

export interface IntentionalSkipInput {
  readonly budget: DailySkipBudgetRecord;
  readonly sessionId: string;
  readonly sourceVideoId: string;
  readonly videoId: string;
  readonly fromSec: number;
  readonly toSec: number;
  readonly videoDurationSec: number;
  readonly reason: SkippedContentInterval['reason'];
  readonly watchedInVideo?: readonly WatchedTimeInterval[];
  readonly skippedInVideo?: readonly WatchedTimeInterval[];
  readonly skipId?: string;
  readonly nowUtcIso?: UtcIsoString;
}

export interface IntentionalSkipEvaluation {
  readonly accepted: boolean;
  readonly shouldSnapBack: boolean;
  readonly snapBackSec: number;
  readonly targetSec: number;
  readonly netSkippedSec: number;
  readonly updatedBudget: DailySkipBudgetRecord;
  readonly createdIntervals: readonly SkippedContentInterval[];
  readonly denialReason?:
    | 'invalid_direction'
    | 'daily_skip_allowance_exhausted'
    | 'exceeds_remaining_allowance';
  readonly message: string;
}

/**
 * Evaluates either an explicit Skip control click or a detected native player forward seek
 * against the course's 600s per civil day allowance. Only net previously-unwatched,
 * previously-unskipped seconds consume allowance.
 */
export function evaluateIntentionalSkip(input: IntentionalSkipInput): IntentionalSkipEvaluation {
  const nowIso = input.nowUtcIso ?? new Date().toISOString();
  const safeFrom = Math.max(0, Math.min(input.videoDurationSec, input.fromSec));
  const safeTo = Math.max(0, Math.min(input.videoDurationSec, input.toSec));

  if (!Number.isFinite(safeFrom) || !Number.isFinite(safeTo) || safeTo <= safeFrom) {
    return {
      accepted: false,
      shouldSnapBack: false,
      snapBackSec: safeFrom,
      targetSec: safeFrom,
      netSkippedSec: 0,
      updatedBudget: input.budget,
      createdIntervals: [],
      denialReason: 'invalid_direction',
      message: 'Backward seeking does not require skip allowance.',
    };
  }

  const coveredOrSkipped = mergeWatchedIntervals([
    ...(input.watchedInVideo ?? []),
    ...(input.skippedInVideo ?? []),
  ]);
  const netUncovered = subtractIntervals([{ startSec: safeFrom, endSec: safeTo }], coveredOrSkipped);
  const netSkippedSec = Math.round(sumMergedIntervalsSec(netUncovered));

  if (netSkippedSec <= 0) {
    return {
      accepted: true,
      shouldSnapBack: false,
      snapBackSec: safeFrom,
      targetSec: safeTo,
      netSkippedSec: 0,
      updatedBudget: input.budget,
      createdIntervals: [],
      message: 'Jumped within already covered material.',
    };
  }

  if (input.budget.remainingSec <= 0) {
    return {
      accepted: false,
      shouldSnapBack: input.reason === 'native_seek_forward',
      snapBackSec: safeFrom,
      targetSec: safeFrom,
      netSkippedSec: 0,
      updatedBudget: input.budget,
      createdIntervals: [],
      denialReason: 'daily_skip_allowance_exhausted',
      message: "Today's 10-minute skip allowance is exhausted. Watch remaining content to unlock today's exam.",
    };
  }

  if (netSkippedSec > input.budget.remainingSec) {
    const minsLeft = Math.floor(input.budget.remainingSec / 60);
    const secsLeft = input.budget.remainingSec % 60;
    const remText = minsLeft > 0 ? `${minsLeft}m ${secsLeft}s` : `${secsLeft}s`;
    return {
      accepted: false,
      shouldSnapBack: input.reason === 'native_seek_forward',
      snapBackSec: safeFrom,
      targetSec: safeFrom,
      netSkippedSec: 0,
      updatedBudget: input.budget,
      createdIntervals: [],
      denialReason: 'exceeds_remaining_allowance',
      message: `Skip exceeds today's remaining ${remText} allowance.`,
    };
  }

  const newUsed = Math.min(input.budget.limitSec, input.budget.usedSec + netSkippedSec);
  const updatedBudget: DailySkipBudgetRecord = {
    ...input.budget,
    usedSec: newUsed,
    remainingSec: Math.max(0, input.budget.limitSec - newUsed),
    updatedAtUtc: nowIso,
  };

  const baseId = input.skipId ?? `skip_${Date.now()}`;
  const createdIntervals: SkippedContentInterval[] = netUncovered.map((iv, idx) => ({
    id: netUncovered.length === 1 ? baseId : `${baseId}_${idx}`,
    courseId: input.budget.courseId,
    sessionId: input.sessionId,
    civilDateLocal: input.budget.civilDateLocal,
    sourceVideoId: input.sourceVideoId,
    videoId: input.videoId,
    startSec: Math.round(iv.startSec),
    endSec: Math.round(iv.endSec),
    skippedSec: Math.max(1, Math.round(iv.endSec - iv.startSec)),
    reason: input.reason,
    createdAtUtc: nowIso,
  }));

  return {
    accepted: true,
    shouldSnapBack: false,
    snapBackSec: safeFrom,
    targetSec: safeTo,
    netSkippedSec,
    updatedBudget,
    createdIntervals,
    message: `Skipped ${Math.max(1, Math.round(netSkippedSec))}s (${Math.ceil(updatedBudget.remainingSec / 60)}m allowance left today).`,
  };
}
