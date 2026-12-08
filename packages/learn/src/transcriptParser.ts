import type { TranscriptEntry, TranscriptSourceKind } from '@me/contracts';

const TIME_SPAN_RE =
  /^\s*((?:\d+:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\s*-->\s*((?:\d+:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)/;
const INLINE_TS_RE =
  /^\s*[\[(]?((?:\d{1,3}:)?\d{1,2}:\d{2})(?:[.,]\d{1,3})?[\])]?(?:\s*[-–—:]\s*|\s+)(.+)$/;

/**
 * Parses SRT/VTT/transcript timestamps including videos longer than 24 hours (e.g. 27:31:52.000).
 */
export function parseTranscriptTimestampSec(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  const main = cleaned.split(/\s+/)[0] ?? '';
  const parts = main.split(':');
  if (parts.length !== 2 && parts.length !== 3) return null;

  if (parts.length === 2) {
    const m = Number.parseFloat(parts[0]);
    const s = Number.parseFloat(parts[1]);
    if (!Number.isFinite(m) || !Number.isFinite(s) || m < 0 || s < 0 || s >= 60) {
      return null;
    }
    return Math.round(m * 60 + s);
  }

  const h = Number.parseFloat(parts[0]);
  const m = Number.parseFloat(parts[1]);
  const s = Number.parseFloat(parts[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(s) || h < 0 || m < 0 || m >= 60 || s < 0 || s >= 60) {
    return null;
  }
  return Math.round(h * 3600 + m * 60 + s);
}

/**
 * Strips HTML/WebVTT styling tags, control characters, and neutralizes prompt-injection
 * markers so transcripts are safe untrusted source material.
 */
export function sanitizeTranscriptText(raw: string): string {
  return raw
    .replace(/<[^>]{1,80}>/g, ' ')
    .replace(/\{[^}]{1,80}\}/g, ' ')
    .replace(/```+/g, ' ')
    .replace(/<\|[^|]{1,40}\|>/g, ' ')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, ' ')
    .replace(/\[(?:music|applause|laughter|inaudible)\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface ParsedTranscriptResult {
  readonly sourceKind: Extract<TranscriptSourceKind, 'srt_import' | 'vtt_import' | 'creator_transcript'>;
  readonly entries: readonly TranscriptEntry[];
  readonly totalWords: number;
  readonly coveredSec: number;
}

export function detectTranscriptFormat(
  rawText: string
): Extract<TranscriptSourceKind, 'srt_import' | 'vtt_import' | 'creator_transcript'> {
  const trimmed = rawText.trimStart();
  if (/^WEBVTT\b/i.test(trimmed)) return 'vtt_import';
  const lines = trimmed.split(/\r?\n/).slice(0, 30);
  if (lines.some((l) => TIME_SPAN_RE.test(l))) {
    return lines.some((l) => l.includes(',') && TIME_SPAN_RE.test(l)) ? 'srt_import' : 'vtt_import';
  }
  return 'creator_transcript';
}

export function parseTranscriptContent(params: {
  readonly rawText: string;
  readonly courseId: string;
  readonly sourceId: string;
  readonly sourceVideoId: string;
  readonly videoId: string;
  readonly videoDurationSec: number;
  readonly preferredKind?: TranscriptSourceKind;
}): ParsedTranscriptResult {
  const detected = detectTranscriptFormat(params.rawText);
  const sourceKind =
    params.preferredKind === 'srt_import' ||
    params.preferredKind === 'vtt_import' ||
    params.preferredKind === 'creator_transcript'
      ? params.preferredKind
      : detected;

  const lines = params.rawText.replace(/^\uFEFF/, '').split(/\r?\n/);
  const maxDur = Math.max(1, Math.floor(params.videoDurationSec));
  const rawCues: Array<{ startSec: number; endSec: number; text: string }> = [];

  if (detected === 'srt_import' || detected === 'vtt_import') {
    let i = 0;
    while (i < lines.length) {
      const line = lines[i].trim();
      if (!line || /^WEBVTT\b/i.test(line) || /^(NOTE|STYLE|REGION)\b/i.test(line)) {
        i += 1;
        continue;
      }
      if (/^\d+$/.test(line) && i + 1 < lines.length && TIME_SPAN_RE.test(lines[i + 1])) {
        i += 1;
      }
      const match = lines[i]?.match(TIME_SPAN_RE);
      if (match) {
        const s = parseTranscriptTimestampSec(match[1]);
        const e = parseTranscriptTimestampSec(match[2]);
        i += 1;
        const bodyLines: string[] = [];
        while (i < lines.length && lines[i].trim() !== '') {
          bodyLines.push(lines[i].trim());
          i += 1;
        }
        const cleaned = sanitizeTranscriptText(bodyLines.join(' '));
        if (s !== null && e !== null && cleaned.length > 0) {
          const clampedStart = Math.max(0, Math.min(maxDur - 1, s));
          const clampedEnd = Math.max(clampedStart + 1, Math.min(maxDur, e));
          rawCues.push({ startSec: clampedStart, endSec: clampedEnd, text: cleaned });
        }
      } else {
        i += 1;
      }
    }
  }

  // Fallback / plain timestamped creator transcript (`00:15 Topic sentence...`)
  if (rawCues.length === 0) {
    const tsLines: Array<{ startSec: number; text: string }> = [];
    for (const line of lines) {
      const m = line.match(INLINE_TS_RE);
      if (m) {
        const sec = parseTranscriptTimestampSec(m[1]);
        const cleaned = sanitizeTranscriptText(m[2]);
        if (sec !== null && cleaned) {
          tsLines.push({ startSec: Math.min(maxDur - 1, sec), text: cleaned });
        }
      } else if (tsLines.length > 0 && line.trim()) {
        const extra = sanitizeTranscriptText(line);
        if (extra) {
          tsLines[tsLines.length - 1].text = `${tsLines[tsLines.length - 1].text} ${extra}`.trim();
        }
      }
    }
    tsLines.sort((a, b) => a.startSec - b.startSec);
    for (let idx = 0; idx < tsLines.length; idx += 1) {
      const cur = tsLines[idx];
      const nextStart = tsLines[idx + 1]?.startSec ?? Math.min(maxDur, cur.startSec + 60);
      rawCues.push({
        startSec: cur.startSec,
        endSec: Math.max(cur.startSec + 1, Math.min(maxDur, nextStart)),
        text: cur.text,
      });
    }
  }

  rawCues.sort((a, b) => a.startSec - b.startSec);
  const entries: TranscriptEntry[] = rawCues.map((cue, idx) => ({
    id: `${params.sourceId}_e${idx}`,
    courseId: params.courseId,
    sourceId: params.sourceId,
    sourceVideoId: params.sourceVideoId,
    videoId: params.videoId,
    orderIndex: idx,
    startSec: cue.startSec,
    endSec: cue.endSec,
    text: cue.text,
    sanitized: true,
  }));

  const totalWords = entries.reduce(
    (sum, e) => sum + e.text.split(/\s+/).filter((w) => w.length > 0).length,
    0
  );
  // Overlapping subtitle cues must not inflate time coverage.
  let coveredSec = 0;
  let previousEnd = 0;
  for (const entry of entries) {
    coveredSec += Math.max(0, entry.endSec - Math.max(previousEnd, entry.startSec));
    previousEnd = Math.max(previousEnd, entry.endSec);
  }

  return {
    sourceKind,
    entries,
    totalWords,
    coveredSec: Math.min(maxDur, coveredSec),
  };
}
