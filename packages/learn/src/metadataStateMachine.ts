import type {
  ImportVerificationState,
  LearningCourseAggregate,
  MetadataProviderKind,
  SourceVideoDescriptor,
  YouTubeMetadataResult,
} from '@me/contracts';

export interface ImportVerificationContext {
  readonly state: ImportVerificationState;
  readonly requestId: number;
  readonly urlInput: string;
  readonly canonicalUrl?: string;
  readonly metadata?: YouTubeMetadataResult;
  readonly verifiedVideos: readonly SourceVideoDescriptor[];
  readonly requiresGesture: boolean;
  readonly errorMessage?: string;
}

export type ImportVerificationEvent =
  | { readonly type: 'URL_CHANGED'; readonly urlInput: string; readonly nextRequestId: number }
  | { readonly type: 'BEGIN_VALIDATE'; readonly requestId: number }
  | { readonly type: 'BEGIN_FETCH'; readonly requestId: number; readonly canonicalUrl: string }
  | { readonly type: 'METADATA_RECEIVED'; readonly requestId: number; readonly metadata: YouTubeMetadataResult }
  | { readonly type: 'PLAYER_READY_WAIT'; readonly requestId: number }
  | { readonly type: 'PLAYER_NEEDS_GESTURE'; readonly requestId: number }
  | { readonly type: 'PLAYER_VERIFYING'; readonly requestId: number }
  | {
      readonly type: 'PLAYER_DURATION_RESOLVED';
      readonly requestId: number;
      readonly videoId: string;
      readonly durationSec: number;
      readonly isLive?: boolean;
      readonly isPlayable?: boolean;
    }
  | { readonly type: 'APPLY_PROVISIONAL_MANUAL'; readonly requestId: number; readonly videos: readonly SourceVideoDescriptor[] }
  | { readonly type: 'MARK_UNAVAILABLE'; readonly requestId: number; readonly reason: string }
  | { readonly type: 'MARK_FAILED'; readonly requestId: number; readonly reason: string }
  | { readonly type: 'CANCEL' }
  | { readonly type: 'RESET' };

export const ALLOWED_IMPORT_TRANSITIONS: Readonly<
  Record<ImportVerificationState, readonly ImportVerificationState[]>
> = {
  IDLE: ['VALIDATING_URL', 'CANCELLED'],
  VALIDATING_URL: ['FETCHING_METADATA', 'FAILED', 'CANCELLED', 'VALIDATING_URL', 'IDLE'],
  FETCHING_METADATA: [
    'VERIFIED',
    'WAITING_FOR_PLAYER',
    'UNAVAILABLE',
    'FAILED',
    'CANCELLED',
    'VALIDATING_URL',
    'IDLE',
  ],
  WAITING_FOR_PLAYER: [
    'VERIFYING_DURATION',
    'WAITING_FOR_USER_GESTURE',
    'VERIFIED',
    'UNAVAILABLE',
    'FAILED',
    'PROVISIONAL',
    'CANCELLED',
    'VALIDATING_URL',
    'IDLE',
  ],
  WAITING_FOR_USER_GESTURE: [
    'VERIFYING_DURATION',
    'VERIFIED',
    'UNAVAILABLE',
    'FAILED',
    'PROVISIONAL',
    'CANCELLED',
    'VALIDATING_URL',
    'IDLE',
  ],
  VERIFYING_DURATION: [
    'VERIFIED',
    'WAITING_FOR_USER_GESTURE',
    'UNAVAILABLE',
    'FAILED',
    'PROVISIONAL',
    'CANCELLED',
    'VALIDATING_URL',
    'IDLE',
  ],
  VERIFIED: ['VALIDATING_URL', 'CANCELLED', 'IDLE'],
  PROVISIONAL: ['VERIFYING_DURATION', 'VERIFIED', 'VALIDATING_URL', 'CANCELLED', 'IDLE'],
  UNAVAILABLE: ['PROVISIONAL', 'VALIDATING_URL', 'CANCELLED', 'IDLE'],
  FAILED: ['VALIDATING_URL', 'PROVISIONAL', 'CANCELLED', 'IDLE'],
  CANCELLED: ['VALIDATING_URL', 'IDLE'],
};

export function isAllowedImportTransition(
  from: ImportVerificationState,
  to: ImportVerificationState
): boolean {
  return ALLOWED_IMPORT_TRANSITIONS[from].includes(to);
}

export function createInitialImportContext(urlInput = ''): ImportVerificationContext {
  return {
    state: 'IDLE',
    requestId: 0,
    urlInput,
    verifiedVideos: [],
    requiresGesture: false,
  };
}

export function normalizePlayerDurationSeconds(rawDuration: number): number | null {
  if (typeof rawDuration !== 'number' || !Number.isFinite(rawDuration) || rawDuration <= 0) {
    return null;
  }
  const rounded = Math.round(rawDuration);
  return rounded > 0 ? rounded : null;
}

/**
 * Pure deterministic reducer guaranteeing request cancellation, stale-response rejection,
 * live-stream rejection, and strict separation between verified and provisional manual durations.
 */
export function transitionImportState(
  ctx: ImportVerificationContext,
  event: ImportVerificationEvent
): ImportVerificationContext {
  if (event.type === 'RESET') {
    return createInitialImportContext('');
  }
  if (event.type === 'CANCEL') {
    return {
      ...ctx,
      state: isAllowedImportTransition(ctx.state, 'CANCELLED') ? 'CANCELLED' : ctx.state,
      requestId: ctx.requestId + 1,
      requiresGesture: false,
    };
  }
  if (event.type === 'URL_CHANGED') {
    return {
      state: 'IDLE',
      requestId: event.nextRequestId,
      urlInput: event.urlInput,
      verifiedVideos: [],
      requiresGesture: false,
    };
  }

  // Reject any stale callback whose requestId does not match the active request
  if (event.requestId !== ctx.requestId) {
    return ctx;
  }

  switch (event.type) {
    case 'BEGIN_VALIDATE':
      return {
        ...ctx,
        state: 'VALIDATING_URL',
        errorMessage: undefined,
        metadata: undefined,
        verifiedVideos: [],
        requiresGesture: false,
      };

    case 'BEGIN_FETCH':
      if (!isAllowedImportTransition(ctx.state, 'FETCHING_METADATA')) return ctx;
      return {
        ...ctx,
        state: 'FETCHING_METADATA',
        canonicalUrl: event.canonicalUrl,
        errorMessage: undefined,
      };

    case 'METADATA_RECEIVED': {
      const m = event.metadata;
      const available = m.videos.filter((v) => v.availability === 'available');
      if (available.some((v) => v.isLiveOrUnbounded)) {
        return {
          ...ctx,
          state: 'UNAVAILABLE',
          metadata: m,
          errorMessage: 'Live streams without a finite duration cannot be scheduled as finite courses.',
        };
      }
      const allResolved =
        available.length > 0 &&
        available.every((v) => v.durationSec > 0) &&
        !m.requiresPlayerVerification &&
        !m.requiresManualFallback;
      if (allResolved) {
        return {
          ...ctx,
          state: 'VERIFIED',
          metadata: m,
          verifiedVideos: m.videos,
          requiresGesture: false,
          errorMessage: undefined,
        };
      }
      if (m.sourceKind === 'youtube_playlist' && available.length === 0) {
        return {
          ...ctx,
          state: 'UNAVAILABLE',
          metadata: m,
          verifiedVideos: m.videos,
          errorMessage: m.warningMessage ?? 'Playlist contains no verifiable videos yet.',
        };
      }
      return {
        ...ctx,
        state: 'WAITING_FOR_PLAYER',
        metadata: m,
        verifiedVideos: m.videos,
        errorMessage: undefined,
      };
    }

    case 'PLAYER_READY_WAIT':
      if (!isAllowedImportTransition(ctx.state, 'WAITING_FOR_PLAYER')) return ctx;
      return { ...ctx, state: 'WAITING_FOR_PLAYER' };

    case 'PLAYER_NEEDS_GESTURE':
      if (!isAllowedImportTransition(ctx.state, 'WAITING_FOR_USER_GESTURE')) return ctx;
      return { ...ctx, state: 'WAITING_FOR_USER_GESTURE', requiresGesture: true };

    case 'PLAYER_VERIFYING':
      if (!isAllowedImportTransition(ctx.state, 'VERIFYING_DURATION')) return ctx;
      return { ...ctx, state: 'VERIFYING_DURATION', errorMessage: undefined };

    case 'PLAYER_DURATION_RESOLVED': {
      if (event.isLive) {
        return {
          ...ctx,
          state: 'UNAVAILABLE',
          requiresGesture: false,
          errorMessage: 'Live streams without a finite duration cannot be imported as fixed courses.',
        };
      }
      if (event.isPlayable === false) {
        return {
          ...ctx,
          state: 'UNAVAILABLE',
          requiresGesture: false,
          errorMessage: 'This video is unavailable or playback-restricted.',
        };
      }
      const durSec = normalizePlayerDurationSeconds(event.durationSec);
      if (durSec === null) {
        return {
          ...ctx,
          state: 'WAITING_FOR_USER_GESTURE',
          requiresGesture: true,
        };
      }

      const nextVideos = ctx.verifiedVideos.map((v) =>
        v.videoId === event.videoId
          ? {
              ...v,
              durationSec: durSec,
              durationSource: 'youtube_player' as MetadataProviderKind,
              isLiveOrUnbounded: false,
            }
          : v
      );
      const stillMissing = nextVideos.some(
        (v) => v.availability === 'available' && v.durationSec <= 0
      );
      const totalDurationSec = nextVideos
        .filter((v) => v.availability === 'available')
        .reduce((acc, v) => acc + v.durationSec, 0);

      const updatedMeta = ctx.metadata
        ? {
            ...ctx.metadata,
            provider: 'youtube_player' as MetadataProviderKind,
            videos: nextVideos,
            totalDurationSec,
            missingDurationVideosCount: nextVideos.filter(
              (v) => v.availability === 'available' && v.durationSec <= 0
            ).length,
            requiresPlayerVerification: stillMissing,
            requiresManualFallback: false,
          }
        : undefined;

      return {
        ...ctx,
        state: stillMissing ? 'WAITING_FOR_PLAYER' : 'VERIFIED',
        metadata: updatedMeta,
        verifiedVideos: nextVideos,
        requiresGesture: false,
        errorMessage: undefined,
      };
    }

    case 'APPLY_PROVISIONAL_MANUAL': {
      const validManual = event.videos.every((v) => v.durationSec > 0);
      if (!validManual || event.videos.length === 0) {
        return {
          ...ctx,
          state: 'FAILED',
          errorMessage: 'Provide a positive validated duration (HH:MM:SS) for each included video.',
        };
      }
      return {
        ...ctx,
        state: 'PROVISIONAL',
        verifiedVideos: event.videos.map((v) => ({
          ...v,
          durationSource: 'manual',
        })),
        requiresGesture: false,
        errorMessage: undefined,
      };
    }

    case 'MARK_UNAVAILABLE':
      return {
        ...ctx,
        state: 'UNAVAILABLE',
        requiresGesture: false,
        errorMessage: event.reason,
      };

    case 'MARK_FAILED':
      return {
        ...ctx,
        state: 'FAILED',
        requiresGesture: false,
        errorMessage: event.reason,
      };

    default:
      return ctx;
  }
}

/**
 * Validates and parses HH:MM:SS or MM:SS fallback duration strings cleanly.
 */
export function parseManualHmsDuration(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(':').map((p) => p.trim());
  if (parts.length < 2 || parts.length > 3) return null;
  if (parts.some((p) => !/^\d{1,3}$/.test(p))) return null;
  const nums = parts.map((p) => Number.parseInt(p, 10));
  let total = 0;
  if (parts.length === 2) {
    const [m, s] = nums;
    if (s >= 60) return null;
    total = m * 60 + s;
  } else {
    const [h, m, s] = nums;
    if (m >= 60 || s >= 60) return null;
    total = h * 3600 + m * 60 + s;
  }
  return total > 0 && Number.isSafeInteger(total) ? total : null;
}

export interface AuditedCourseFinding {
  readonly code:
    | 'UNRESOLVED_DURATION'
    | 'PROVISIONAL_UNVERIFIED'
    | 'DURATION_MISMATCH'
    | 'ZERO_DURATION_SESSION'
    | 'SEGMENT_OUT_OF_BOUNDS'
    | 'TOTAL_DURATION_MISMATCH'
    | 'INVALID_COMPLETION_CLAIM';
  readonly message: string;
}

/**
 * Inspects a saved course plus optional live player duration cleanly, distinguishing legitimate
 * verified short videos from invalidly stored 1-second or unverified long courses.
 */
export function auditCourseIntegrity(
  course: LearningCourseAggregate,
  observedPlayerDurationsByVideoId?: Readonly<Record<string, number>>
): AuditedCourseFinding[] {
  const findings: AuditedCourseFinding[] = [];
  const available = course.videos.filter((v) => v.availability === 'available');

  if (available.length === 0 || course.totalDurationSec <= 0) {
    findings.push({
      code: 'UNRESOLVED_DURATION',
      message: 'Course source duration is missing or unresolved.',
    });
    return findings;
  }

  const videoDurationSum = available.reduce((acc, v) => acc + v.durationSec, 0);
  if (videoDurationSum !== course.totalDurationSec) {
    findings.push({
      code: 'TOTAL_DURATION_MISMATCH',
      message: `Course duration (${course.totalDurationSec}s) differs from source video sum (${videoDurationSum}s).`,
    });
  }

  for (const v of available) {
    const observed = observedPlayerDurationsByVideoId?.[v.videoId];
    if (typeof observed === 'number' && Number.isFinite(observed) && observed > 0) {
      const diff = Math.abs(Math.round(observed) - v.durationSec);
      if (diff > 2) {
        findings.push({
          code: 'DURATION_MISMATCH',
          message: `Stored duration (${v.durationSec}s) does not match verified YouTube duration (${Math.round(observed)}s).`,
        });
      }
    }
  }

  if (
    course.metadataVerificationState === 'provisional' ||
    course.metadataVerificationState === 'unverified'
  ) {
    findings.push({
      code: 'PROVISIONAL_UNVERIFIED',
      message: 'Course duration was entered manually and has not been verified against YouTube.',
    });
  }

  for (const s of course.sessions) {
    if (s.totalDurationSec <= 0 || s.segments.length === 0) {
      findings.push({
        code: 'ZERO_DURATION_SESSION',
        message: `Session ${s.sessionNumber} has invalid zero duration or missing segments.`,
      });
    }
    const videoById = new Map(available.map((v) => [v.id, v]));
    for (const seg of s.segments) {
      const src = videoById.get(seg.sourceVideoId);
      if (!src || seg.startSec < 0 || seg.endSec <= seg.startSec || seg.endSec > src.durationSec) {
        findings.push({
          code: 'SEGMENT_OUT_OF_BOUNDS',
          message: `Session ${s.sessionNumber} segment (${seg.startSec}s–${seg.endSec}s) lies outside verified source bounds.`,
        });
      }
    }
    if (s.state === 'completed') {
      const tolerance = Math.min(2, Math.floor(s.totalDurationSec * 0.01));
      if (s.totalDurationSec - s.verifiedCoverageSec > tolerance) {
        findings.push({
          code: 'INVALID_COMPLETION_CLAIM',
          message: `Session ${s.sessionNumber} is marked completed with insufficient verified coverage (${s.verifiedCoverageSec}s / ${s.totalDurationSec}s).`,
        });
      }
    }
  }

  return findings;
}
