import type {
  GeneratedLearningPlan,
  LearningCourseAggregate,
  LearningScheduleConfig,
  PlannedSessionSegment,
  ScheduledLearningSession,
  SegmentBoundaryInput,
  WatchedTimeInterval,
} from '@me/contracts';
import { maxAllowedMissingSeconds, mergeWatchedIntervals, sumMergedIntervalsSec } from './progressTracker.ts';
import {
  buildLinearVideoExtents,
  linearOffsetToVideoPosition,
  subtractIntervals,
  type LinearVideoExtent,
} from './skipAllowance.ts';
import { buildAuthoritativeLearningPlan, type ExistingCommitmentSlot } from './scheduler.ts';

export interface AdaptiveSessionProgressResult {
  readonly sessionStartLinearSec: number;
  readonly adaptiveEndLinearSec: number;
  readonly requiredWatchSec: number;
  readonly uniqueWatchedSec: number;
  readonly skippedSecInSession: number;
  readonly remainingWatchSec: number;
  readonly coveragePercent: number;
  readonly eligibleForExam: boolean;
  readonly nextSessionCursorLinearSec: number;
  readonly effectiveWindowEndPosition: ReturnType<typeof linearOffsetToVideoPosition>;
  readonly adaptiveSegments: readonly PlannedSessionSegment[];
}

/**
 * Finds the exact linear end cursor such that [startLinearSec, endLinearSec) contains
 * `requiredWatchSec` of non-skipped content, automatically pushing boundaries forward
 * past accepted skips until either quota is met or course end is reached.
 */
export function findAdaptiveWindowEndLinearSec(params: {
  readonly startLinearSec: number;
  readonly totalCourseDurationSec: number;
  readonly requiredWatchSec: number;
  readonly skippedLinearIntervals: readonly WatchedTimeInterval[];
}): number {
  const start = Math.max(0, Math.min(params.totalCourseDurationSec, Math.floor(params.startLinearSec)));
  let needed = Math.max(0, Math.floor(params.requiredWatchSec));
  if (needed === 0) return start;

  const skipped = mergeWatchedIntervals(
    params.skippedLinearIntervals,
    start,
    params.totalCourseDurationSec
  );

  let cursor = start;
  for (const sk of skipped) {
    const availBeforeSkip = Math.max(0, sk.startSec - cursor);
    if (needed <= availBeforeSkip) {
      return Math.min(params.totalCourseDurationSec, Math.round(cursor + needed));
    }
    needed -= availBeforeSkip;
    cursor = Math.max(cursor, sk.endSec);
  }
  return Math.min(params.totalCourseDurationSec, Math.round(cursor + needed));
}

function buildSegmentsBetweenLinearOffsets(
  extents: readonly LinearVideoExtent[],
  startLinearSec: number,
  endLinearSec: number,
  sessionIdPrefix: string
): PlannedSessionSegment[] {
  if (endLinearSec <= startLinearSec) return [];
  const segments: PlannedSessionSegment[] = [];
  let segOrder = 0;
  for (const ext of extents) {
    if (ext.linearEndSec <= startLinearSec) continue;
    if (ext.linearStartSec >= endLinearSec) break;
    const clippedStart = Math.max(0, Math.floor(Math.max(ext.linearStartSec, startLinearSec) - ext.linearStartSec));
    const clippedEnd = Math.min(
      ext.durationSec,
      Math.ceil(Math.min(ext.linearEndSec, endLinearSec) - ext.linearStartSec)
    );
    if (clippedEnd <= clippedStart) continue;
    segments.push({
      id: `${sessionIdPrefix}_g${segOrder}`,
      orderIndex: segOrder,
      sourceVideoId: ext.sourceVideoId,
      videoId: ext.videoId,
      videoTitle: ext.videoTitle,
      startSec: clippedStart,
      endSec: clippedEnd,
      durationSec: clippedEnd - clippedStart,
      sourcePosition: {
        kind: 'video_seconds',
        videoId: ext.videoId,
        positionSec: clippedStart,
      },
    });
    segOrder += 1;
  }
  return segments;
}

/**
 * Computes exact adaptive quota, boundary extension across skipped intervals,
 * non-inflated unique watched coverage, and next-session starting cursor.
 */
export function calculateAdaptiveSessionProgress(params: {
  readonly sessionId: string;
  readonly videos: readonly SegmentBoundaryInput[];
  readonly sessionStartLinearSec: number;
  readonly baseDailyTargetSec: number;
  readonly rawWatchedLinear: readonly WatchedTimeInterval[];
  readonly rawSkippedLinear: readonly WatchedTimeInterval[];
}): AdaptiveSessionProgressResult {
  const { extents, totalDurationSec } = buildLinearVideoExtents(params.videos);
  const start = Math.max(0, Math.min(totalDurationSec, Math.floor(params.sessionStartLinearSec)));

  const mergedSkipped = mergeWatchedIntervals(params.rawSkippedLinear, start, totalDurationSec);
  // Strict exclusion: skipped seconds NEVER count toward unique watched seconds.
  const mergedWatchedAll = mergeWatchedIntervals(params.rawWatchedLinear, start, totalDurationSec);
  const netWatched = subtractIntervals(mergedWatchedAll, mergedSkipped);

  const uniqueWatchedSec = Math.round(sumMergedIntervalsSec(netWatched));
  const skippedSecInSession = Math.round(sumMergedIntervalsSec(mergedSkipped));

  const unskippedRemainingInCourse = Math.max(0, totalDurationSec - start - skippedSecInSession);
  const requiredWatchSec = Math.min(
    Math.max(1, Math.floor(params.baseDailyTargetSec)),
    unskippedRemainingInCourse
  );

  // Adaptive end boundary: extend beyond skipped ranges until `requiredWatchSec` of unskipped content
  // can still be watched, never dropping below the user's furthest reached cursor.
  const nominalEnd = findAdaptiveWindowEndLinearSec({
    startLinearSec: start,
    totalCourseDurationSec: totalDurationSec,
    requiredWatchSec,
    skippedLinearIntervals: mergedSkipped,
  });

  const furthestWatchedEnd =
    netWatched.length > 0 ? netWatched[netWatched.length - 1].endSec : start;
  const furthestSkippedEnd =
    mergedSkipped.length > 0 ? mergedSkipped[mergedSkipped.length - 1].endSec : start;

  const adaptiveEndLinearSec = Math.max(nominalEnd, furthestWatchedEnd, furthestSkippedEnd);
  const tolerance = maxAllowedMissingSeconds(requiredWatchSec);
  const remainingWatchSec = Math.max(0, requiredWatchSec - uniqueWatchedSec);
  const eligibleForExam =
    requiredWatchSec === 0
      ? unskippedRemainingInCourse === 0 && skippedSecInSession > 0
      : remainingWatchSec <= tolerance && uniqueWatchedSec > 0;

  const coveragePercent =
    requiredWatchSec === 0
      ? eligibleForExam
        ? 100
        : 0
      : Math.min(100, Math.max(0, Math.round((uniqueWatchedSec / requiredWatchSec) * 100)));

  const nextSessionCursorLinearSec = Math.min(
    totalDurationSec,
    Math.max(start, Math.round(Math.max(furthestWatchedEnd, furthestSkippedEnd)))
  );

  const adaptiveSegments = buildSegmentsBetweenLinearOffsets(
    extents,
    start,
    adaptiveEndLinearSec,
    params.sessionId
  );

  return {
    sessionStartLinearSec: start,
    adaptiveEndLinearSec: Math.min(totalDurationSec, Math.round(adaptiveEndLinearSec)),
    requiredWatchSec,
    uniqueWatchedSec,
    skippedSecInSession,
    remainingWatchSec,
    coveragePercent,
    eligibleForExam,
    nextSessionCursorLinearSec,
    effectiveWindowEndPosition: linearOffsetToVideoPosition(extents, adaptiveEndLinearSec),
    adaptiveSegments,
  };
}

/**
 * Rebuilds remaining future sessions cleanly from an authoritative linear course offset cursor
 * after adaptive skips/extension complete the active session early or shift boundaries.
 */
export function buildAdaptiveRemainingSources(
  videos: readonly SegmentBoundaryInput[],
  cursorLinearSec: number
): SegmentBoundaryInput[] {
  const { extents } = buildLinearVideoExtents(videos);
  const safeCursor = Math.max(0, Math.floor(cursorLinearSec));
  const remaining: SegmentBoundaryInput[] = [];

  for (const ext of extents) {
    if (ext.linearEndSec <= safeCursor) continue;
    const localStart = Math.max(0, safeCursor - ext.linearStartSec);
    if (localStart >= ext.durationSec) continue;
    remaining.push({
      sourceVideoId: ext.sourceVideoId,
      videoId: ext.videoId,
      videoTitle: ext.videoTitle,
      orderIndex: ext.orderIndex,
      durationSec: ext.durationSec,
      startOffsetSec: localStart,
      chapters: ext.originalChapters,
    });
  }
  return remaining;
}

export function recalculateAdaptiveRemainingPlan(params: {
  readonly courseId: string;
  readonly planId: string;
  readonly videos: readonly SegmentBoundaryInput[];
  readonly cursorLinearSec: number;
  readonly nextSessionNumber: number;
  readonly dailyMinutes: number;
  readonly examDurationMinutes?: number;
  readonly config: LearningScheduleConfig;
  readonly segmentationMode?: 'fixed_duration' | 'chapter_assisted';
  readonly existingCommitments?: readonly ExistingCommitmentSlot[];
  readonly nowLocalDate?: string;
}): GeneratedLearningPlan | null {
  const remainingSources = buildAdaptiveRemainingSources(params.videos, params.cursorLinearSec);
  if (remainingSources.length === 0) return null;

  return buildAuthoritativeLearningPlan({
    courseId: params.courseId,
    planId: params.planId,
    sources: remainingSources,
    dailyMinutes: params.dailyMinutes,
    examDurationMinutes: params.examDurationMinutes,
    config: params.config,
    segmentationMode: params.segmentationMode,
    startSessionNumber: params.nextSessionNumber,
    existingCommitments: params.existingCommitments,
    nowLocalDate: params.nowLocalDate,
  });
}

/**
 * Single authoritative resume position helper shared by Today Workspace, Learn Cards,
 * Course Detail, and the Learning Theatre so all surfaces never disagree.
 */
export function computeAuthoritativeResumePoint(course: LearningCourseAggregate): {
  readonly session: ScheduledLearningSession | undefined;
  readonly videoId: string | undefined;
  readonly positionSec: number;
  readonly remainingInSessionSec: number;
} {
  const activeSession =
    course.sessions.find((s) => s.state === 'exam_ready' || s.state === 'exam_active') ??
    course.sessions.find((s) => s.state === 'in_progress' || s.state === 'ready') ??
    course.sessions.find((s) => s.state === 'missed' || s.state === 'upcoming');

  if (!activeSession) {
    return {
      session: undefined,
      videoId: undefined,
      positionSec: 0,
      remainingInSessionSec: 0,
    };
  }

  const checkpoint = course.checkpoints[activeSession.id];
  const seg =
    (checkpoint
      ? activeSession.segments.find((s) => s.id === checkpoint.segmentId)
      : undefined) ?? activeSession.segments[0];

  const positionSec = checkpoint
    ? Math.max(seg?.startSec ?? 0, Math.round(checkpoint.positionSec))
    : Math.max(0, Math.round(seg?.startSec ?? activeSession.cursorStartSec ?? 0));

  const quotaSec = activeSession.targetQuotaSec ?? activeSession.totalDurationSec;
  const coveredSec = activeSession.uniqueCoveredSec ?? activeSession.verifiedCoverageSec ?? 0;

  return {
    session: activeSession,
    videoId: checkpoint?.videoId ?? seg?.videoId ?? course.videos[0]?.videoId,
    positionSec,
    remainingInSessionSec: Math.max(0, quotaSec - coveredSec),
  };
}

/**
 * Identifies unresolved non-skipped coverage gaps inside a session's segments so a user
 * stopped near a segment boundary (e.g., 115s / 120s) is routed cleanly back to the exact
 * earliest unwatched span rather than being trapped at an exhausted upper boundary.
 */
export function findSessionUnresolvedGaps(params: {
  readonly segments: readonly Pick<PlannedSessionSegment, 'sourceVideoId' | 'videoId' | 'startSec' | 'endSec'>[];
  readonly watchedIntervalsBySourceVideo: Readonly<Record<string, readonly WatchedTimeInterval[]>>;
  readonly skippedIntervalsBySourceVideo: Readonly<Record<string, readonly WatchedTimeInterval[]>>;
}): Array<{
  readonly sourceVideoId: string;
  readonly videoId: string;
  readonly startSec: number;
  readonly endSec: number;
  readonly durationSec: number;
}> {
  const gaps: Array<{
    readonly sourceVideoId: string;
    readonly videoId: string;
    readonly startSec: number;
    readonly endSec: number;
    readonly durationSec: number;
  }> = [];

  for (const seg of params.segments) {
    const rawW = params.watchedIntervalsBySourceVideo[seg.sourceVideoId] ?? [];
    const rawSk = params.skippedIntervalsBySourceVideo[seg.sourceVideoId] ?? [];
    const coveredOrSkipped = mergeWatchedIntervals([...rawW, ...rawSk], seg.startSec, seg.endSec);
    const missing = subtractIntervals([{ startSec: seg.startSec, endSec: seg.endSec }], coveredOrSkipped);
    for (const m of missing) {
      const dur = Math.max(0, m.endSec - m.startSec);
      if (dur >= 1) {
        gaps.push({
          sourceVideoId: seg.sourceVideoId,
          videoId: seg.videoId,
          startSec: Math.floor(m.startSec),
          endSec: Math.ceil(m.endSec),
          durationSec: Math.round(dur),
        });
      }
    }
  }
  return gaps;
}
