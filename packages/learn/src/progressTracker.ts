import type {
  LearningCompletionRecord,
  PlannedSessionSegment,
  SegmentWatchSummary,
  WatchedTimeInterval,
} from '@me/contracts';

export const SESSION_COMPLETION_THRESHOLD_PERCENT = 90;

export const YT_PLAYER_STATE = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
} as const;

/**
 * Merges overlapping or adjacent watched intervals clipped cleanly to `[clampStart, clampEnd]`
 * so rewinding or re-watching the same minutes never double-credits unique source coverage.
 */
export function mergeWatchedIntervals(
  intervals: readonly WatchedTimeInterval[],
  clampStart = 0,
  clampEnd = Number.POSITIVE_INFINITY
): WatchedTimeInterval[] {
  const valid = intervals
    .map((iv) => ({
      startSec: Math.max(clampStart, Math.min(clampEnd, iv.startSec)),
      endSec: Math.max(clampStart, Math.min(clampEnd, iv.endSec)),
    }))
    .filter((iv) => Number.isFinite(iv.startSec) && Number.isFinite(iv.endSec) && iv.endSec > iv.startSec)
    .sort((a, b) => a.startSec - b.startSec);

  if (valid.length === 0) return [];

  const merged: WatchedTimeInterval[] = [{ ...valid[0] }];
  for (let i = 1; i < valid.length; i += 1) {
    const next = valid[i];
    const top = merged[merged.length - 1];
    // Allow 0.5s micro-jitter bridge while refusing large forward seek skips!
    if (next.startSec <= top.endSec + 0.5) {
      merged[merged.length - 1] = {
        startSec: top.startSec,
        endSec: Math.max(top.endSec, next.endSec),
      };
    } else {
      merged.push({ ...next });
    }
  }
  return merged;
}

export function sumMergedIntervalsSec(intervals: readonly WatchedTimeInterval[]): number {
  return intervals.reduce((sum, iv) => sum + Math.max(0, iv.endSec - iv.startSec), 0);
}

export interface WatchTickInput {
  readonly previousPlayheadSec: number;
  readonly currentPlayheadSec: number;
  readonly deltaWallMs: number;
  readonly playbackRate: number;
  readonly playerState: number;
  readonly segmentStartSec: number;
  readonly segmentEndSec: number;
}

export interface WatchTickOutcome {
  readonly classification:
    | 'normal_playback'
    | 'paused_or_idle'
    | 'buffering'
    | 'forward_seek_skipped'
    | 'backward_seek'
    | 'unknown_state';
  readonly intervalToRecord: WatchedTimeInterval | null;
  readonly creditElapsedSec: number;
}

/**
 * Classifies an incoming player telemetry sample and rejects seeks, pauses, buffering,
 * and abnormal jumps so skipped content can NEVER falsely unlock session completion.
 * Separates verified source coverage (`intervalToRecord`) from real wall-clock study time (`creditElapsedSec`).
 */
export function evaluateWatchTick(input: WatchTickInput): WatchTickOutcome {
  if (input.playerState === YT_PLAYER_STATE.PAUSED || input.playerState === YT_PLAYER_STATE.CUED) {
    return { classification: 'paused_or_idle', intervalToRecord: null, creditElapsedSec: 0 };
  }
  if (input.playerState === YT_PLAYER_STATE.BUFFERING) {
    return { classification: 'buffering', intervalToRecord: null, creditElapsedSec: 0 };
  }
  if (input.playerState !== YT_PLAYER_STATE.PLAYING) {
    return { classification: 'unknown_state', intervalToRecord: null, creditElapsedSec: 0 };
  }

  const wallSec = Math.max(0, input.deltaWallMs / 1000);
  if (wallSec <= 0 || !Number.isFinite(input.currentPlayheadSec) || !Number.isFinite(input.previousPlayheadSec)) {
    return { classification: 'paused_or_idle', intervalToRecord: null, creditElapsedSec: 0 };
  }

  const rate = Math.max(0.25, Math.min(4.0, input.playbackRate || 1));
  const deltaPlayhead = input.currentPlayheadSec - input.previousPlayheadSec;

  if (deltaPlayhead < -0.5) {
    return { classification: 'backward_seek', intervalToRecord: null, creditElapsedSec: 0 };
  }

  // Max legitimate advancement in `wallSec` at `rate` + generous 1.75s timer jitter margin
  const maxExpectedAdvance = wallSec * rate + 1.75;
  if (deltaPlayhead > maxExpectedAdvance || deltaPlayhead < 0) {
    return { classification: 'forward_seek_skipped', intervalToRecord: null, creditElapsedSec: 0 };
  }

  const clippedStart = Math.max(input.segmentStartSec, Math.min(input.segmentEndSec, input.previousPlayheadSec));
  const clippedEnd = Math.max(input.segmentStartSec, Math.min(input.segmentEndSec, input.currentPlayheadSec));

  if (clippedEnd <= clippedStart) {
    return {
      classification: 'normal_playback',
      intervalToRecord: null,
      creditElapsedSec: Number(wallSec.toFixed(2)),
    };
  }

  return {
    classification: 'normal_playback',
    intervalToRecord: { startSec: clippedStart, endSec: clippedEnd },
    // Elapsed study time is real wall-clock seconds, NEVER inflated by 1.5x/2x video speed!
    creditElapsedSec: Number(Math.min(wallSec, 15).toFixed(2)),
  };
}

export function summarizeSessionCoverage(
  segments: readonly PlannedSessionSegment[],
  intervalsBySegmentId: Readonly<Record<string, readonly WatchedTimeInterval[]>>
): {
  readonly perSegment: readonly SegmentWatchSummary[];
  readonly totalSegmentDurationSec: number;
  readonly totalCoveredSec: number;
  readonly overallCoveragePercent: number;
  readonly isEligibleForCompletion: boolean;
  readonly incompleteReason?: string;
} {
  let totalSegmentDurationSec = 0;
  let totalCoveredSec = 0;
  const perSegment: SegmentWatchSummary[] = [];

  for (const seg of segments) {
    const raw = intervalsBySegmentId[seg.id] ?? [];
    const merged = mergeWatchedIntervals(raw, seg.startSec, seg.endSec);
    const covered = Math.round(sumMergedIntervalsSec(merged));
    const total = seg.durationSec;
    const pct = total > 0 ? Math.min(100, Math.round((covered / total) * 100)) : 0;

    totalSegmentDurationSec += total;
    totalCoveredSec += covered;

    perSegment.push({
      segmentId: seg.id,
      videoId: seg.videoId,
      segmentStartSec: seg.startSec,
      segmentEndSec: seg.endSec,
      coveredSec: covered,
      totalSec: total,
      coveragePercent: pct,
      mergedIntervals: merged,
    });
  }

  const overallCoveragePercent =
    totalSegmentDurationSec > 0
      ? Math.min(100, Math.round((totalCoveredSec / totalSegmentDurationSec) * 100))
      : 0;

  // Reject completion unless overall AND every constituent playlist segment hit >= 90% (protects multi-video sessions!)
  const missingSeg = perSegment.find((s) => s.coveragePercent < SESSION_COMPLETION_THRESHOLD_PERCENT);
  const eligible =
    perSegment.length > 0 &&
    overallCoveragePercent >= SESSION_COMPLETION_THRESHOLD_PERCENT &&
    !missingSeg;

  let incompleteReason: string | undefined;
  if (!eligible) {
    if (missingSeg) {
      incompleteReason = `Verified watch coverage across all segments must reach ${SESSION_COMPLETION_THRESHOLD_PERCENT}% (${missingSeg.videoId} is at ${missingSeg.coveragePercent}%).`;
    } else {
      incompleteReason = `Verified coverage is ${overallCoveragePercent}% (minimum ${SESSION_COMPLETION_THRESHOLD_PERCENT}% required).`;
    }
  }

  return {
    perSegment,
    totalSegmentDurationSec,
    totalCoveredSec,
    overallCoveragePercent,
    isEligibleForCompletion: eligible,
    incompleteReason,
  };
}

/**
 * Prepares the deterministic completion record + pending `@me/progression` event metadata
 * strictly preserving elapsed real-time boundaries (no 1.5x XP inflation).
 */
export function buildSessionCompletionRecord(
  courseId: string,
  sessionId: string,
  segments: readonly PlannedSessionSegment[],
  intervalsBySegmentId: Readonly<Record<string, readonly WatchedTimeInterval[]>>,
  actualElapsedSec: number,
  completedAtUtc: string
): LearningCompletionRecord {
  const summary = summarizeSessionCoverage(segments, intervalsBySegmentId);
  if (!summary.isEligibleForCompletion) {
    throw new Error(summary.incompleteReason ?? 'Session is not eligible for completion.');
  }

  const safeElapsedSec = Math.max(0, Math.round(actualElapsedSec));
  // Verified XP minutes bounded cleanly by the minimum of real elapsed minutes and verified covered content minutes
  const xpEligibleMinutes = Math.max(
    1,
    Math.floor(Math.min(safeElapsedSec, summary.totalCoveredSec) / 60)
  );

  return {
    id: `comp_${sessionId}`,
    sessionId,
    courseId,
    completedAtUtc,
    verifiedContentSec: summary.totalCoveredSec,
    actualElapsedSec: safeElapsedSec,
    sourceCoveragePercent: summary.overallCoveragePercent,
    xpPendingEventId: `learn_complete:${sessionId}`,
    xpEligibleMinutes,
    xpSyncState: 'pending_progression_persistence',
  };
}
