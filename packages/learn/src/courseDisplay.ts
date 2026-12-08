const BRACKET_NOISE_RE = /\s*[\[(](?:full\s*course|complete\s*course|tutorial|free|20\d{2}|hd|4k|updated|beginner\s*to\s*pro)[\])]/gi;
const TRAILING_PIPE_SEGMENTS_RE = /\s+[|｜•·—–-]\s+(?:full|free|complete|crash).*$/i;
const LEADING_EMOJI_RE = /^[\p{Emoji_Presentation}\p{Extended_Pictographic}\s]+/gu;

/**
 * Generates a concise readable display name (<= 34 chars) from verbose YouTube titles
 * while leaving the full authoritative source title intact.
 */
export function suggestShortCourseTitle(fullTitle: string, maxLength = 34): string {
  const cleanedRaw = fullTitle
    .replace(LEADING_EMOJI_RE, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleanedRaw) return 'Course';

  // Canonical course patterns (never produce broken truncated fragments)
  const lower = cleanedRaw.toLowerCase();
  if (lower.includes('cs50')) {
    if (lower.includes('artificial intelligence') || lower.includes('with python')) {
      return 'CS50 — Artificial Intelligence';
    }
    if (lower.includes('web')) return 'CS50 — Web Programming';
    if (lower.includes('python')) return 'CS50 — Python';
    if (lower.includes('sql') || lower.includes('databases')) return 'CS50 — SQL';
    if (lower.includes('cybersecurity')) return 'CS50 — Cybersecurity';
    return 'CS50 — Computer Science';
  }
  if (
    lower.includes('learn ai from zero') ||
    (lower.includes('automations') && lower.includes('voice agents'))
  ) {
    return 'AI & Automation';
  }

  const raw = cleanedRaw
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
    return suggestShortCourseTitle(fallbackFullTitle, 34);
  }
  return cleaned.slice(0, 48).trim();
}

export function getCourseDisplayTitle(course: {
  readonly title: string;
  readonly shortTitle?: string | null;
}): string {
  const short = course.shortTitle?.trim();
  if (short && short.length > 0 && short.toLowerCase() !== course.title.trim().toLowerCase()) {
    return short;
  }
  // Automatically project clean short name even for pre-03.1.2 migrated courses with NULL short_title
  return suggestShortCourseTitle(course.title);
}
