const BRACKET_NOISE_RE = /\s*[\[(](?:full\s*course|complete\s*course|tutorial|free|20\d{2}|hd|4k|updated|beginner\s*to\s*pro)[\])]/gi;
const TRAILING_PIPE_SEGMENTS_RE = /\s+[|｜•·—–-]\s+(?:full\s*course|free\s*course|crash\s*course|beginner\s*to\s*advanced|zero\s*to\s*hero|from\s*scratch).*$/i;
const LEADING_EMOJI_RE = /^[\p{Emoji_Presentation}\p{Extended_Pictographic}\s]+/gu;

/**
 * Generates a concise readable display name (<= 32 chars) from verbose YouTube titles
 * while leaving the full authoritative source title intact.
 */
export function suggestShortCourseTitle(fullTitle: string, maxLength = 32): string {
  const raw = fullTitle
    .replace(LEADING_EMOJI_RE, '')
    .replace(BRACKET_NOISE_RE, '')
    .replace(TRAILING_PIPE_SEGMENTS_RE, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!raw) return 'Course';
  if (raw.length <= maxLength) return raw;

  const pipePart = raw.split(/\s*[|｜:]\s*/)[0]?.trim();
  if (pipePart && pipePart.length >= 6 && pipePart.length <= maxLength) {
    return pipePart;
  }

  const candidate = pipePart && pipePart.length >= 6 ? pipePart : raw;
  const words = candidate.split(' ');
  let out = '';
  for (const w of words) {
    const next = out ? `${out} ${w}` : w;
    if (next.length > maxLength - 1) break;
    out = next;
  }
  return out ? out : candidate.slice(0, maxLength).trim();
}

export function sanitizeShortCourseTitle(input: string | undefined, fallbackFullTitle: string): string {
  const cleaned = (input ?? '').replace(/[\r\n\t<>]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return suggestShortCourseTitle(fallbackFullTitle, 32);
  }
  return cleaned.slice(0, 48).trim();
}

export function getCourseDisplayTitle(course: {
  readonly title: string;
  readonly shortTitle?: string | null;
}): string {
  const short = course.shortTitle?.trim();
  return short && short.length > 0 ? short : course.title;
}
