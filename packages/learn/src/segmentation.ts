import type {
  ChapterMarker,
  PlannedLearningSession,
  PlannedSessionSegment,
  SegmentBoundaryInput,
} from '@me/contracts';

export interface SegmentationOptions {
  readonly dailyTargetMinutes: number;
  readonly startSessionNumber?: number;
  readonly preferChapterBoundaries?: boolean;
}

function assertPositiveIntegerSeconds(value: number, label: string): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive finite integer number of seconds.`);
  }
  return Math.floor(value);
}

/**
 * Formats integer seconds cleanly as HH:MM:SS.
 */
export function formatSecondsClock(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Finds an authorized/user-provided chapter boundary within a modest window near `idealEndSec`
 * without ever inventing chapter titles or silently exceeding daily learning commitments.
 */
function resolveChapterAssistedEndSec(
  chapters: readonly ChapterMarker[] | undefined,
  cursorSec: number,
  idealEndSec: number,
  videoDurationSec: number,
  dailyTargetSec: number
): { endSec: number; chapterLabel?: string } {
  if (!chapters || chapters.length === 0) {
    return { endSec: idealEndSec };
  }

  const activeChapter = chapters.find((c) => cursorSec >= c.startSec && cursorSec < c.endSec);
  if (!activeChapter) {
    return { endSec: idealEndSec };
  }

  // Only align to chapter end if it doesn't exceed daily commitment and covers at least 55% of target
  const maxAllowedSnap = Math.min(videoDurationSec, cursorSec + dailyTargetSec);
  const minAllowedSnap = cursorSec + Math.max(60, Math.floor(dailyTargetSec * 0.55));
  const candidate = chapters.find((c) => c.endSec >= minAllowedSnap && c.endSec <= maxAllowedSnap);
  if (candidate) {
    return {
      endSec: candidate.endSec,
      chapterLabel: activeChapter.title,
    };
  }

  return {
    endSec: idealEndSec,
    chapterLabel: activeChapter.title,
  };
}

/**
 * Deterministically partitions one or more ordered source videos into exact integer-second
 * learning sessions matching the daily commitment without gaps, overlaps, or tail loss.
 */
export function segmentOrderedVideos(
  sources: readonly SegmentBoundaryInput[],
  options: SegmentationOptions
): PlannedLearningSession[] {
  if (!Number.isFinite(options.dailyTargetMinutes) || options.dailyTargetMinutes <= 0) {
    throw new RangeError('dailyTargetMinutes must be greater than zero.');
  }
  const dailyTargetSec = Math.max(60, Math.round(options.dailyTargetMinutes * 60));
  const startSessionNum = Math.max(1, Math.floor(options.startSessionNumber ?? 1));

  if (sources.length === 0) {
    return [];
  }

  const normalizedSources = sources
    .map((src, idx) => {
      const durationSec = assertPositiveIntegerSeconds(src.durationSec, `Video "${src.videoTitle}" duration`);
      const startOffsetSec = Math.max(0, Math.min(durationSec, Math.floor(src.startOffsetSec ?? 0)));
      return {
        ...src,
        orderIndex: src.orderIndex ?? idx,
        durationSec,
        startOffsetSec,
      };
    })
    .filter((src) => src.startOffsetSec < src.durationSec);

  if (normalizedSources.length === 0) {
    return [];
  }

  const sessions: PlannedLearningSession[] = [];
  let sessionIndex = startSessionNum;
  let currentSegments: PlannedSessionSegment[] = [];
  let remainingCapacitySec = dailyTargetSec;
  let segSeq = 0;

  const flushSession = () => {
    if (currentSegments.length === 0) return;
    const totalDurationSec = currentSegments.reduce((sum, s) => sum + s.durationSec, 0);
    const numLabel = String(sessionIndex).padStart(2, '0');
    const firstSeg = currentSegments[0];
    const title =
      normalizedSources.length === 1
        ? `Session ${numLabel} · ${formatSecondsClock(firstSeg.startSec)}–${formatSecondsClock(
            currentSegments[currentSegments.length - 1].endSec
          )}`
        : currentSegments.length === 1
          ? `Session ${numLabel} · ${firstSeg.videoTitle}`
          : `Session ${numLabel} · ${firstSeg.videoTitle} + ${currentSegments.length - 1} more`;

    sessions.push({
      id: `plan_sess_${sessionIndex}`,
      sessionNumber: sessionIndex,
      title,
      totalDurationSec,
      segments: currentSegments,
    });
    sessionIndex += 1;
    currentSegments = [];
    remainingCapacitySec = dailyTargetSec;
  };

  for (const video of normalizedSources) {
    let cursorSec = video.startOffsetSec;

    while (cursorSec < video.durationSec) {
      if (remainingCapacitySec <= 0) {
        flushSession();
      }

      const maxIdealEnd = Math.min(video.durationSec, cursorSec + remainingCapacitySec);
      let chosenEndSec = maxIdealEnd;
      let chapterLabel: string | undefined;

      if (options.preferChapterBoundaries && video.chapters && video.chapters.length > 0) {
        const assisted = resolveChapterAssistedEndSec(
          video.chapters,
          cursorSec,
          maxIdealEnd,
          video.durationSec,
          remainingCapacitySec
        );
        chosenEndSec = assisted.endSec;
        chapterLabel = assisted.chapterLabel;
      }

      const sliceDur = chosenEndSec - cursorSec;
      if (sliceDur <= 0) break;

      segSeq += 1;
      currentSegments.push({
        id: `seg_${sessionIndex}_${segSeq}`,
        orderIndex: currentSegments.length,
        sourceVideoId: video.sourceVideoId,
        videoId: video.videoId,
        videoTitle: video.videoTitle,
        startSec: cursorSec,
        endSec: chosenEndSec,
        durationSec: sliceDur,
        chapterLabel,
        sourcePosition: {
          kind: 'video_seconds',
          videoId: video.videoId,
          positionSec: cursorSec,
        },
      });

      cursorSec = chosenEndSec;
      remainingCapacitySec -= sliceDur;

      // Flush if capacity exhausted or snapped neatly to a chapter boundary >= 55% of target
      if (remainingCapacitySec <= 0 || (chapterLabel && chosenEndSec < maxIdealEnd)) {
        flushSession();
      }
    }
  }

  flushSession();
  return sessions;
}

/**
 * Convenience single-video segmentation entry point.
 */
export function segmentSingleVideo(
  videoId: string,
  videoTitle: string,
  durationSec: number,
  dailyTargetMinutes: number,
  options?: { startOffsetSec?: number; chapters?: readonly ChapterMarker[]; preferChapterBoundaries?: boolean }
): PlannedLearningSession[] {
  return segmentOrderedVideos(
    [
      {
        sourceVideoId: `src_${videoId}`,
        videoId,
        videoTitle,
        orderIndex: 0,
        durationSec,
        startOffsetSec: options?.startOffsetSec,
        chapters: options?.chapters,
      },
    ],
    {
      dailyTargetMinutes,
      preferChapterBoundaries: options?.preferChapterBoundaries,
    }
  );
}

/**
 * Computes uncovered remaining source slices after existing completed sessions so
 * editing future daily study duration preserves completed history without duplication.
 */
export function computeRemainingSourceBoundaries(
  originalSources: readonly SegmentBoundaryInput[],
  completedSessions: readonly PlannedLearningSession[]
): SegmentBoundaryInput[] {
  const maxCoveredBySourceVideo = new Map<string, number>();

  for (const sess of completedSessions) {
    for (const seg of sess.segments) {
      const prev = maxCoveredBySourceVideo.get(seg.sourceVideoId) ?? 0;
      if (seg.endSec > prev) {
        maxCoveredBySourceVideo.set(seg.sourceVideoId, seg.endSec);
      }
    }
  }

  const remaining: SegmentBoundaryInput[] = [];
  for (const src of originalSources) {
    const doneUntil = maxCoveredBySourceVideo.get(src.sourceVideoId) ?? (src.startOffsetSec ?? 0);
    if (doneUntil < src.durationSec) {
      remaining.push({
        ...src,
        startOffsetSec: doneUntil,
      });
    }
  }
  return remaining;
}
