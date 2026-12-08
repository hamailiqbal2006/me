import type {
  ChapterMarker,
  PlannedLearningSession,
  PlannedSessionSegment,
  SegmentBoundaryInput,
} from '@me/contracts';

export interface SegmentationOptions {
  readonly dailyTargetMinutes?: number;
  readonly dailyTargetSeconds?: number;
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
 * Formats integer seconds cleanly into human-readable summary ("27h 31m 52s" or "30m").
 */
export function formatHumanDuration(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const parts: string[] = [];
  if (hrs > 0) parts.push(`${hrs}h`);
  if (mins > 0) parts.push(`${mins}m`);
  if (secs > 0 || parts.length === 0) parts.push(`${secs}s`);
  return parts.join(' ');
}

/**
 * Sanitizes and validates user/source chapter markers strictly within [0, durationSec]
 * with monotonic strictly increasing bounds and non-overlapping spans.
 */
export function validateChapterMarkers(
  chapters: readonly ChapterMarker[] | undefined,
  durationSec: number
): ChapterMarker[] {
  if (!chapters || chapters.length === 0) return [];
  const sorted = [...chapters]
    .filter(
      (c) =>
        Number.isFinite(c.startSec) &&
        Number.isFinite(c.endSec) &&
        c.startSec >= 0 &&
        c.endSec > c.startSec &&
        c.endSec <= durationSec
    )
    .map((c) => ({
      title: c.title.replace(/[\r\n\t<>]/g, ' ').trim().slice(0, 140) || 'Chapter',
      startSec: Math.floor(c.startSec),
      endSec: Math.floor(c.endSec),
    }))
    .sort((a, b) => a.startSec - b.startSec);

  const nonOverlapping: ChapterMarker[] = [];
  let cursor = 0;
  for (const ch of sorted) {
    if (ch.startSec < cursor) continue;
    nonOverlapping.push(ch);
    cursor = ch.endSec;
  }
  return nonOverlapping;
}

function resolveChapterAssistedEndSec(
  chapters: readonly ChapterMarker[],
  cursorSec: number,
  idealEndSec: number,
  videoDurationSec: number,
  remainingCapacitySec: number
): { endSec: number; chapterLabel?: string } {
  if (chapters.length === 0) {
    return { endSec: idealEndSec };
  }
  const activeChapter = chapters.find((c) => cursorSec >= c.startSec && cursorSec < c.endSec);
  if (!activeChapter) {
    return { endSec: idealEndSec };
  }

  // Strictly obey daily cap while permitting clean chapter alignment >= 55% of remaining target
  const maxAllowedSnap = Math.min(videoDurationSec, cursorSec + remainingCapacitySec);
  const minAllowedSnap = cursorSec + Math.max(60, Math.floor(remainingCapacitySec * 0.55));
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
 * Independently verifies segmentation invariants before returning any generated syllabus.
 */
export function validateSegmentationInvariants(
  sources: readonly SegmentBoundaryInput[],
  sessions: readonly PlannedLearningSession[]
): void {
  const expectedTotal = sources.reduce(
    (sum, s) => sum + Math.max(0, Math.floor(s.durationSec) - Math.max(0, Math.floor(s.startOffsetSec ?? 0))),
    0
  );
  const actualTotal = sessions.reduce((sum, s) => sum + s.totalDurationSec, 0);
  if (actualTotal !== expectedTotal) {
    throw new Error(
      `Segmentation coverage mismatch: scheduled ${actualTotal}s vs expected ${expectedTotal}s.`
    );
  }

  const bySource = new Map<string, Array<{ start: number; end: number }>>();
  for (const src of sources) {
    bySource.set(src.sourceVideoId, []);
  }

  for (const sess of sessions) {
    if (sess.segments.length === 0 || sess.totalDurationSec <= 0) {
      throw new Error(`Session ${sess.sessionNumber} has empty segments or non-positive duration.`);
    }
    const segSum = sess.segments.reduce((acc, sg) => acc + sg.durationSec, 0);
    if (segSum !== sess.totalDurationSec) {
      throw new Error(`Session ${sess.sessionNumber} duration differs from sum of its segments.`);
    }
    for (const seg of sess.segments) {
      if (seg.startSec < 0 || seg.endSec <= seg.startSec || seg.durationSec !== seg.endSec - seg.startSec) {
        throw new Error(`Invalid segment bounds (${seg.startSec}..${seg.endSec}).`);
      }
      const list = bySource.get(seg.sourceVideoId);
      if (!list) {
        throw new Error(`Segment references unknown sourceVideoId "${seg.sourceVideoId}".`);
      }
      list.push({ start: seg.startSec, end: seg.endSec });
    }
  }

  // Ensure exact continuous non-overlapping range reconstruction per source video
  for (const src of sources) {
    const startOff = Math.max(0, Math.floor(src.startOffsetSec ?? 0));
    const endDur = Math.floor(src.durationSec);
    if (startOff >= endDur) continue;
    const ranges = (bySource.get(src.sourceVideoId) ?? []).sort((a, b) => a.start - b.start);
    let cursor = startOff;
    for (const r of ranges) {
      if (r.start !== cursor) {
        throw new Error(
          `Source "${src.sourceVideoId}" discontinuity or overlap at ${cursor}s vs ${r.start}s.`
        );
      }
      cursor = r.end;
    }
    if (cursor !== endDur) {
      throw new Error(`Source "${src.sourceVideoId}" truncated at ${cursor}s of ${endDur}s.`);
    }
  }
}

/**
 * Deterministically partitions ordered source videos into exact integer-second learning sessions
 * matching `dailyTargetSeconds` (or `dailyTargetMinutes * 60`) without gaps, overlaps, or tail loss.
 */
export function segmentOrderedVideos(
  sources: readonly SegmentBoundaryInput[],
  options: SegmentationOptions
): PlannedLearningSession[] {
  let dailyTargetSec: number;
  if (options.dailyTargetSeconds !== undefined) {
    if (!Number.isFinite(options.dailyTargetSeconds) || options.dailyTargetSeconds < 1) {
      throw new RangeError('dailyTargetSeconds must be at least 1 second.');
    }
    dailyTargetSec = Math.ceil(options.dailyTargetSeconds);
  } else if (options.dailyTargetMinutes !== undefined) {
    if (!Number.isFinite(options.dailyTargetMinutes) || options.dailyTargetMinutes <= 0) {
      throw new RangeError('dailyTargetMinutes must be greater than zero.');
    }
    dailyTargetSec = Math.max(60, Math.round(options.dailyTargetMinutes * 60));
  } else {
    throw new RangeError('Either dailyTargetSeconds or dailyTargetMinutes is required.');
  }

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
        chapters: validateChapterMarkers(src.chapters, durationSec),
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

      if (options.preferChapterBoundaries && video.chapters.length > 0) {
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

      if (remainingCapacitySec <= 0 || (chapterLabel && chosenEndSec < maxIdealEnd)) {
        flushSession();
      }
    }
  }

  flushSession();
  validateSegmentationInvariants(normalizedSources, sessions);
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
 * Computes uncovered remaining source boundaries after completed sessions and/or verified
 * partial progress intervals so plan regeneration never loses valid study history.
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
