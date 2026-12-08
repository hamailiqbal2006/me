import type { ParsedYouTubeUrl } from '@me/contracts';

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID_REGEX = /^[A-Za-z0-9_-]{10,64}$/;

/**
 * Parses YouTube timestamp query values (`90`, `90s`, `2m30s`, `1h5m10s`) into integer seconds.
 */
export function parseYouTubeTimestampParam(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) {
    const val = Number.parseInt(trimmed, 10);
    return Number.isFinite(val) && val >= 0 ? val : undefined;
  }
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i.exec(trimmed);
  if (!match || (!match[1] && !match[2] && !match[3])) {
    return undefined;
  }
  const hours = Number.parseInt(match[1] ?? '0', 10);
  const mins = Number.parseInt(match[2] ?? '0', 10);
  const secs = Number.parseInt(match[3] ?? '0', 10);
  const total = hours * 3600 + mins * 60 + secs;
  return Number.isFinite(total) && total >= 0 ? total : undefined;
}

export function isValidYouTubeVideoId(id: string | undefined | null): id is string {
  return typeof id === 'string' && VIDEO_ID_REGEX.test(id);
}

export function isValidYouTubePlaylistId(id: string | undefined | null): id is string {
  return typeof id === 'string' && PLAYLIST_ID_REGEX.test(id);
}

/**
 * Strictly parses and normalizes trusted YouTube HTTPS URLs without executing remote scripts
 * or accepting arbitrary non-YouTube domains/schemes.
 */
export function parseAndNormalizeYouTubeUrl(input: string): ParsedYouTubeUrl {
  const raw = input.trim();
  if (!raw) {
    return { valid: false, rejectionReason: 'Paste a YouTube video or playlist URL to continue.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { valid: false, rejectionReason: 'Invalid URL format. Include https://www.youtube.com/... or https://youtu.be/...' };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      rejectionReason: 'Only HTTPS YouTube links are permitted for security.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (host.includes('xn--') || /[^\x20-\x7e]/.test(raw.slice(0, 64))) {
    return {
      valid: false,
      rejectionReason: 'Encoded or lookalike internationalized domains are rejected for security.',
    };
  }
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return {
      valid: false,
      rejectionReason: `Unsupported host "${host}". Only official YouTube domains are accepted.`,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      rejectionReason: 'Embedded credentials inside URLs are rejected.',
    };
  }

  let videoId: string | undefined;
  let playlistId: string | undefined;

  const listParam = parsed.searchParams.get('list');
  if (listParam && isValidYouTubePlaylistId(listParam)) {
    playlistId = listParam;
  } else if (listParam) {
    return {
      valid: false,
      rejectionReason: 'Malformed playlist identifier in list= query parameter.',
    };
  }

  const pathParts = parsed.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be' || host === 'www.youtu.be') {
    const candidate = pathParts[0];
    if (!isValidYouTubeVideoId(candidate)) {
      return {
        valid: false,
        rejectionReason: 'Short youtu.be link does not contain a valid 11-character video ID.',
      };
    }
    videoId = candidate;
  } else {
    const first = pathParts[0] ?? '';
    if (first === 'watch') {
      const v = parsed.searchParams.get('v');
      if (v) {
        if (!isValidYouTubeVideoId(v)) {
          return {
            valid: false,
            rejectionReason: 'Invalid 11-character YouTube video ID in v= parameter.',
          };
        }
        videoId = v;
      }
    } else if (first === 'playlist') {
      if (!playlistId) {
        return {
          valid: false,
          rejectionReason: 'Playlist URL must include a valid list= parameter.',
        };
      }
    } else if (first === 'embed' || first === 'shorts' || first === 'live') {
      const candidate = pathParts[1];
      if (!isValidYouTubeVideoId(candidate)) {
        return {
          valid: false,
          rejectionReason: `YouTube /${first}/ URL must specify a valid 11-character video ID.`,
        };
      }
      videoId = candidate;
    }
  }

  const tRaw = parsed.searchParams.get('t') ?? parsed.searchParams.get('start');
  const startTimestampSec = parseYouTubeTimestampParam(tRaw);

  if (videoId && playlistId) {
    return {
      valid: true,
      detectedKind: 'video_with_playlist',
      videoId,
      playlistId,
      startTimestampSec,
      canonicalUrl: `https://www.youtube.com/watch?v=${videoId}&list=${playlistId}`,
      normalizedSourceKey: `yt:playlist:${playlistId}`,
    };
  }

  if (playlistId) {
    return {
      valid: true,
      detectedKind: 'playlist',
      playlistId,
      startTimestampSec,
      canonicalUrl: `https://www.youtube.com/playlist?list=${playlistId}`,
      normalizedSourceKey: `yt:playlist:${playlistId}`,
    };
  }

  if (videoId) {
    return {
      valid: true,
      detectedKind: 'video',
      videoId,
      startTimestampSec,
      canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
      normalizedSourceKey: `yt:video:${videoId}`,
    };
  }

  return {
    valid: false,
    rejectionReason: 'Could not extract a valid YouTube video ID or playlist ID from URL.',
  };
}
