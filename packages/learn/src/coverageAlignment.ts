import type {
  ContentIntelligenceAvailability,
  ExamCoverageSnapshot,
  LearningContentReference,
  SegmentBoundaryInput,
  TranscriptEntry,
  WatchedTranscriptExcerpt,
  WatchedTimeInterval,
} from '@me/contracts';
import { mergeWatchedIntervals, sumMergedIntervalsSec } from './progressTracker.ts';
import { buildLinearVideoExtents, subtractIntervals } from './skipAllowance.ts';

export const MIN_GROUNDED_EXCERPTS_FOR_30Q_EXAM = 12;
export const MIN_GROUNDED_WORDS_FOR_30Q_EXAM = 160;

export interface CoverageAlignmentResult {
  readonly snapshot: ExamCoverageSnapshot;
  readonly excerpts: readonly WatchedTranscriptExcerpt[];
  readonly totalGroundedWords: number;
  readonly sufficiencyReason?: string;
}

function hashSnapshotPayload(payload: string): string {
  let h = 2166136261;
  for (let i = 0; i < payload.length; i += 1) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `snap_${(h >>> 0).toString(16).padStart(8, '0')}`;
}

export interface CompilationMappingWindow {
  readonly sourceVideoId: string;
  readonly compilationStartSec: number;
  readonly compilationEndSec: number;
  readonly verifiedStatus: 'verified' | 'unverified_manual' | 'mismatch_excluded' | string;
}

/**
 * Aligns exact verified watched video intervals (excluding any intentionally skipped spans
 * and strictly excluding future unwatched course intervals) against available transcripts
 * and user study notes inside watched bounds.
 */
export function alignWatchedCoverageWithTranscript(params: {
  readonly snapshotId: string;
  readonly courseId: string;
  readonly sessionId: string;
  readonly civilDateLocal: string;
  readonly videos: readonly SegmentBoundaryInput[];
  readonly sessionStartLinearSec: number;
  readonly watchedLinearIntervals: readonly WatchedTimeInterval[];
  readonly skippedLinearIntervals: readonly WatchedTimeInterval[];
  readonly transcriptEntries: readonly TranscriptEntry[];
  readonly compilationMappings?: readonly CompilationMappingWindow[];
  readonly notes?: readonly LearningContentReference[];
  readonly nowUtcIso?: string;
}): CoverageAlignmentResult {
  const { extents, totalDurationSec } = buildLinearVideoExtents(params.videos);
  const safeStart = Math.max(0, Math.floor(params.sessionStartLinearSec));

  const mergedSkipped = mergeWatchedIntervals(
    params.skippedLinearIntervals,
    safeStart,
    totalDurationSec
  );
  const mergedWatched = mergeWatchedIntervals(
    params.watchedLinearIntervals,
    safeStart,
    totalDurationSec
  );
  const netWatched = subtractIntervals(mergedWatched, mergedSkipped);

  const uniqueWatchedSec = Math.round(sumMergedIntervalsSec(netWatched));
  const skippedSec = Math.round(sumMergedIntervalsSec(mergedSkipped));
  const furthestEnd = Math.max(
    safeStart,
    netWatched.length > 0 ? Math.round(netWatched[netWatched.length - 1].endSec) : safeStart,
    mergedSkipped.length > 0 ? Math.round(mergedSkipped[mergedSkipped.length - 1].endSec) : safeStart
  );

  // Map transcript entries to linear offsets and filter STRICTLY inside netWatched (never skipped/future)
  const extentBySourceId = new Map(extents.map((e) => [e.sourceVideoId, e]));
  const mappingsBySource = new Map<string, CompilationMappingWindow[]>();
  for (const m of params.compilationMappings ?? []) {
    const arr = mappingsBySource.get(m.sourceVideoId) ?? [];
    arr.push(m);
    mappingsBySource.set(m.sourceVideoId, arr);
  }

  const excerpts: WatchedTranscriptExcerpt[] = [];
  let rejectedByCompilationMapping = 0;

  for (const entry of params.transcriptEntries) {
    const ext = extentBySourceId.get(entry.sourceVideoId);
    if (!ext || ext.videoId !== entry.videoId || !Number.isFinite(entry.startSec) ||
        !Number.isFinite(entry.endSec) || entry.startSec < 0 ||
        entry.endSec <= entry.startSec || entry.endSec > ext.durationSec) continue;

    // For compilation courses with explicit mapping records, strictly admit ONLY 'verified' offset windows
    const svMappings = mappingsBySource.get(entry.sourceVideoId);
    if (svMappings && svMappings.length > 0) {
      const inVerifiedWindow = svMappings.some(
        (m) =>
          m.verifiedStatus === 'verified' &&
          entry.startSec >= m.compilationStartSec &&
          entry.endSec <= m.compilationEndSec
      );
      if (!inVerifiedWindow) {
        rejectedByCompilationMapping += 1;
        continue;
      }
    }

    const linStart = ext.linearStartSec + entry.startSec;
    const linEnd = ext.linearStartSec + entry.endSec;

    // A cue's text cannot be safely divided by its time overlap. Reject the
    // entire cue unless its full time span was watched and not skipped.
    if (netWatched.some((w) => linStart >= w.startSec && linEnd <= w.endSec)) {
      excerpts.push({
        entryId: entry.id,
        sourceVideoId: entry.sourceVideoId,
        videoId: entry.videoId,
        startSec: entry.startSec,
        endSec: entry.endSec,
        text: entry.text,
      });
    }
  }

  // Group dense short subtitle cues into comprehension-sized windows if raw subtitles are tiny (~3s chunks)
  const transcriptWordCount = excerpts.reduce(
    (sum, ex) => sum + ex.text.split(/\s+/).filter(Boolean).length,
    0
  );

  let availabilityStatus: ContentIntelligenceAvailability;
  let totalGroundedWords = transcriptWordCount;
  let groundedExcerpts = excerpts;
  let sufficiencyReason: string | undefined;

  if (
    excerpts.length >= MIN_GROUNDED_EXCERPTS_FOR_30Q_EXAM &&
    transcriptWordCount >= MIN_GROUNDED_EXCERPTS_FOR_30Q_EXAM &&
    transcriptWordCount >= MIN_GROUNDED_WORDS_FOR_30Q_EXAM
  ) {
    availabilityStatus = 'verified_transcript_available';
  } else {
    // Check user study notes anchored within watched ranges cleanly
    const watchedNotes = (params.notes ?? []).filter((n) => {
      if (n.contentText.trim().split(/\s+/).length < 5) return false;
      if (n.anchorSec === undefined) return n.sessionId === params.sessionId;
      const vid = extents[0];
      if (!vid) return false;
      const lin = vid.linearStartSec + n.anchorSec;
      return netWatched.some((w) => lin >= w.startSec - 15 && lin <= w.endSec + 15);
    });

    const noteExcerpts: WatchedTranscriptExcerpt[] = [];
    for (const note of watchedNotes) {
      const sentences = note.contentText
        .split(/(?<=[.!?])\s+|\n+/)
        .map((s) => s.trim())
        .filter((s) => s.split(/\s+/).length >= 5);
      sentences.forEach((sentence, idx) => {
        noteExcerpts.push({
          entryId: `${note.id}_s${idx}`,
          sourceVideoId: extents[0]?.sourceVideoId ?? 'sv0',
          videoId: extents[0]?.videoId ?? 'video',
          startSec: note.anchorSec ?? 0,
          endSec: (note.anchorSec ?? 0) + 30,
          text: sentence,
        });
      });
    }

    const combined = [...excerpts, ...noteExcerpts];
    const combinedWords = combined.reduce(
      (sum, ex) => sum + ex.text.split(/\s+/).filter(Boolean).length,
      0
    );
    groundedExcerpts = combined;
    totalGroundedWords = combinedWords;

    if (
      combined.length >= MIN_GROUNDED_EXCERPTS_FOR_30Q_EXAM &&
      combinedWords >= MIN_GROUNDED_WORDS_FOR_30Q_EXAM
    ) {
      availabilityStatus = 'notes_only_sufficient';
    } else {
      availabilityStatus = 'insufficient_grounded_material';
      sufficiencyReason =
        params.transcriptEntries.length === 0
          ? 'No transcript or caption file is attached for the watched portion of this course yet. Attach an .srt, .vtt, creator transcript, or detailed notes before generating a grounded 30-question exam.'
          : rejectedByCompilationMapping > 0 && excerpts.length === 0
          ? 'Transcript cues exist for this compilation video, but none fall inside a verified timestamp mapping for your watched segment yet.'
          : `Only ${combinedWords} words across ${combined.length} excerpts matched your non-skipped watched segment (minimum ${MIN_GROUNDED_WORDS_FOR_30Q_EXAM} words across ${MIN_GROUNDED_EXCERPTS_FOR_30Q_EXAM} segments needed for a non-repetitive 30-question exam).`;
    }
  }

  const watchedJson = JSON.stringify(netWatched);
  const skippedJson = JSON.stringify(mergedSkipped);
  const nowUtc = params.nowUtcIso ?? new Date().toISOString();

  const snapshot: ExamCoverageSnapshot = {
    id: params.snapshotId,
    sessionId: params.sessionId,
    courseId: params.courseId,
    snapshotHash: hashSnapshotPayload(`${params.sessionId}:${watchedJson}:${skippedJson}:${totalGroundedWords}`),
    civilDateLocal: params.civilDateLocal,
    cursorStartSec: safeStart,
    cursorEndSec: Math.max(safeStart, furthestEnd),
    uniqueWatchedSec,
    skippedSec,
    watchedIntervalsJson: watchedJson,
    skippedIntervalsJson: skippedJson,
    groundedExcerptCount: groundedExcerpts.length,
    totalGroundedWords,
    availabilityStatus,
    createdAtUtc: nowUtc,
  };

  return {
    snapshot,
    excerpts: groundedExcerpts,
    totalGroundedWords,
    sufficiencyReason,
  };
}
