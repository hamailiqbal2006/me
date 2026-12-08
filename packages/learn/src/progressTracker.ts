import type {
  LearningCompletionRecord,
  PlannedSessionSegment,
  SegmentWatchSummary,
  WatchedTimeInterval,
} from '@me/contracts';

export const YT_PLAYER_STATE = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
} as const;

export const MAX_VALID_POLL_GAP_MS = 3500;
export const MAX_TOLERANCE_SECONDS_PER_SESSION = 2;

/**
 * Computes the strict allowed missing duration tolerance for a session:
 * smaller of 2 seconds OR 1% of session duration (never accumulating across segments).
 */
export function maxAllowedMissingSeconds(sessionTotalDurationSec: number): number {
  const safe = Math.max(0, Math.floor(sessionTotalDurationSec));
  return Math.min(MAX_TOLERANCE_SECONDS_PER_SESSION, Math.floor(safe * 0.01));
}

/**
 * Merges overlapping or adjacent watched intervals clipped cleanly to `[clampStart, clampEnd]`
 * so re-watching identical seconds never double-credits unique source coverage.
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
    // Bridge sub-half-second float sampling jitter while rejecting seek skips cleanly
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
  readonly previousPlaybackRate?: number;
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
    | 'rate_changed'
    | 'gap_interrupted'
    | 'unknown_state';
  readonly shouldResetBaseline: boolean;
  readonly intervalToRecord: WatchedTimeInterval | null;
  readonly creditElapsedSec: number;
}

/**
 * Classifies player telemetry samples conservatively:
 * - Rejects pauses, buffering, unknown states, seek jumps, and long polling gaps (> 3.5s)
 * - Resets tracking baseline on playback rate changes, seeks, pauses, buffering, or gaps
 * - Separates unique source coverage (`intervalToRecord`) from monotonic wall-clock study time (`creditElapsedSec`)
 */
export function evaluateWatchTick(input: WatchTickInput): WatchTickOutcome {
  if (input.playerState === YT_PLAYER_STATE.PAUSED || input.playerState === YT_PLAYER_STATE.CUED) {
    return {
      classification: 'paused_or_idle',
      shouldResetBaseline: true,
      intervalToRecord: null,
      creditElapsedSec: 0,
    };
  }
  if (input.playerState === YT_PLAYER_STATE.BUFFERING) {
    return {
      classification: 'buffering',
      shouldResetBaseline: true,
      intervalToRecord: null,
      creditElapsedSec: 0,
    };
  }
  if (input.playerState !== YT_PLAYER_STATE.PLAYING) {
    return {
      classification: 'unknown_state',
      shouldResetBaseline: true,
      intervalToRecord: null,
      creditElapsedSec: 0,
    };
  }

  if (
    !Number.isFinite(input.deltaWallMs) ||
    input.deltaWallMs <= 0 ||
    !Number.isFinite(input.currentPlayheadSec) ||
    !Number.isFinite(input.previousPlayheadSec)
  ) {
    return {
      classification: 'paused_or_idle',
      shouldResetBaseline: true,
      intervalToRecord: null,
      creditElapsedSec: 0,
    };
  }

  // Never bridge unknown sleep / suspend / focus-loss interruptions
  if (input.deltaWallMs > MAX_VALID_POLL_GAP_MS) {
    return {
      classification: 'gap_interrupted',
      shouldResetBaseline: true,
      intervalToRecord: null,
      creditElapsedSec: 0,
    };
  }

  const rate = Math.max(0.25, Math.min(4.0, input.playbackRate || 1));
  if (
    input.previousPlaybackRate !== undefined &&
    Math.abs(rate - input.previousPlaybackRate) > 0.05
  ) {
    return {
      classification: 'rate_changed',
      shouldResetBaseline: true,
      intervalToRecord: null,
      creditElapsedSec: 0,
    };
  }

  const wallSec = input.deltaWallMs / 1000;
  const deltaPlayhead = input.currentPlayheadSec - input.previousPlayheadSec;

  if (deltaPlayhead < -0.5) {
    return {
      classification: 'backward_seek',
      shouldResetBaseline: true,
      intervalToRecord: null,
      creditElapsedSec: 0,
    };
  }

  const maxExpectedAdvance = wallSec * rate + 1.5;
  if (deltaPlayhead > maxExpectedAdvance || deltaPlayhead < 0) {
    return {
      classification: 'forward_seek_skipped',
      shouldResetBaseline: true,
      intervalToRecord: null,
      creditElapsedSec: 0,
    };
  }

  const clippedStart = Math.max(
    input.segmentStartSec,
    Math.min(input.segmentEndSec, input.previousPlayheadSec)
  );
  const clippedEnd = Math.max(
    input.segmentStartSec,
    Math.min(input.segmentEndSec, input.currentPlayheadSec)
  );

  if (clippedEnd <= clippedStart) {
    return {
      classification: 'normal_playback',
      shouldResetBaseline: false,
      intervalToRecord: null,
      creditElapsedSec: Number(Math.min(wallSec, 3.5).toFixed(3)),
    };
  }

  return {
    classification: 'normal_playback',
    shouldResetBaseline: false,
    intervalToRecord: { startSec: clippedStart, endSec: clippedEnd },
    creditElapsedSec: Number(Math.min(wallSec, 3.5).toFixed(3)),
  };
}

/**
 * Evaluates strict session completion eligibility:
 * - Total missing source coverage across the entire session must be <= min(2s, floor(1% of duration))
 * - Every constituent segment must have > 0 covered duration and miss at most min(2s, floor(1%)) individually
 */
export function summarizeSessionCoverage(
  segments: readonly PlannedSessionSegment[],
  intervalsBySegmentId: Readonly<Record<string, readonly WatchedTimeInterval[]>>
): {
  readonly perSegment: readonly SegmentWatchSummary[];
  readonly totalSegmentDurationSec: number;
  readonly totalCoveredSec: number;
  readonly totalMissingSec: number;
  readonly allowedMissingSec: number;
  readonly overallCoveragePercent: number;
  readonly isEligibleForCompletion: boolean;
  readonly incompleteReason?: string;
} {
  let totalSegmentDurationSec = 0;
  let totalCoveredRawSec = 0;
  const perSegment: SegmentWatchSummary[] = [];

  for (const seg of segments) {
    const raw = intervalsBySegmentId[seg.id] ?? [];
    const merged = mergeWatchedIntervals(raw, seg.startSec, seg.endSec);
    const coveredRaw = sumMergedIntervalsSec(merged);
    const covered = Math.min(seg.durationSec, Math.round(coveredRaw));
    const total = seg.durationSec;
    const missing = Math.max(0, total - covered);
    const pct = total > 0 ? Math.min(100, Math.round((covered / total) * 100)) : 0;
    const segTolerance = maxAllowedMissingSeconds(total);

    totalSegmentDurationSec += total;
    totalCoveredRawSec += Math.min(total, coveredRaw);

    perSegment.push({
      segmentId: seg.id,
      videoId: seg.videoId,
      segmentStartSec: seg.startSec,
      segmentEndSec: seg.endSec,
      coveredSec: covered,
      totalSec: total,
      missingSec: missing,
      coveragePercent: pct,
      withinTolerance: covered > 0 && missing <= segTolerance,
      mergedIntervals: merged,
    });
  }

  const totalCoveredSec = Math.min(totalSegmentDurationSec, Math.round(totalCoveredRawSec));
  const totalMissingSec = Math.max(0, totalSegmentDurationSec - totalCoveredSec);
  const allowedMissingSec = maxAllowedMissingSeconds(totalSegmentDurationSec);
  const overallCoveragePercent =
    totalSegmentDurationSec > 0
      ? Math.min(100, Math.round((totalCoveredSec / totalSegmentDurationSec) * 100))
      : 0;

  const missingSeg = perSegment.find((s) => !s.withinTolerance);
  const eligible =
    perSegment.length > 0 &&
    totalSegmentDurationSec > 0 &&
    totalMissingSec <= allowedMissingSec &&
    !missingSeg;

  let incompleteReason: string | undefined;
  if (!eligible) {
    if (missingSeg) {
      incompleteReason = `${missingSeg.videoId} still has ${missingSeg.missingSec}s unwatched (${missingSeg.coveredSec}s / ${missingSeg.totalSec}s verified).`;
    } else {
      incompleteReason = `${totalMissingSec}s of this session remains unwatched (${totalCoveredSec}s / ${totalSegmentDurationSec}s verified).`;
    }
  }

  return {
    perSegment,
    totalSegmentDurationSec,
    totalCoveredSec,
    totalMissingSec,
    allowedMissingSec,
    overallCoveragePercent,
    isEligibleForCompletion: eligible,
    incompleteReason,
  };
}

/**
 * Prepares the deterministic completion record strictly from verified source & elapsed bounds.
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
  // Strict real-time XP floor: never inflate XP above real elapsed seconds or covered content seconds;
  // sub-minute short videos (< 60s real elapsed) yield 0 XP minutes cleanly instead of inflating 1s -> 1 XP!
  const boundedSec = Math.min(safeElapsedSec, summary.totalCoveredSec);
  const xpEligibleMinutes = Math.floor(boundedSec / 60);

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
