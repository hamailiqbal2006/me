export function validateLinkUrlClient(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return 'Enter a website URL.';
  if (/\s/.test(trimmed)) return 'URL must not contain spaces.';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return 'Enter a valid URL starting with https:// or http://.';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return 'Only http:// and https:// URLs are supported.';
  }
  if (parsed.username || parsed.password) {
    return 'URLs with embedded credentials are not allowed.';
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    (!host.includes('.') && !host.includes(':'))
  ) {
    return 'Enter a valid public website domain.';
  }
  return null;
}

const KNOWN_DISPLAY_NAMES: Record<string, string> = {
  'youtube.com': 'YouTube',
  'github.com': 'GitHub',
  'linkedin.com': 'LinkedIn',
  'netflix.com': 'Netflix',
  'spotify.com': 'Spotify',
  'open.spotify.com': 'Spotify',
  'notion.so': 'Notion',
  'figma.com': 'Figma',
  'docs.python.org': 'Python Docs',
  'developer.mozilla.org': 'MDN Web Docs',
  'cs50.harvard.edu': 'CS50',
  'wikipedia.org': 'Wikipedia',
  'en.wikipedia.org': 'Wikipedia',
};

export function suggestWebsiteNameFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (KNOWN_DISPLAY_NAMES[host]) return KNOWN_DISPLAY_NAMES[host];
    const parts = host.split('.').filter(Boolean);
    if (parts.length === 0) return '';
    const root = parts.length >= 2 ? parts[parts.length - 2] : parts[0];
    return root.charAt(0).toUpperCase() + root.slice(1);
  } catch {
    return '';
  }
}

const FALLBACK_INK_PALETTE: ReadonlyArray<{ readonly bg: string; readonly ink: string }> = [
  { bg: '#EFECE4', ink: '#151515' },
  { bg: '#FCEBE7', ink: '#B53017' },
  { bg: '#E9EEF9', ink: '#2944AE' },
  { bg: '#EAF2EE', ink: '#2C5C44' },
  { bg: '#F4EFE4', ink: '#6E511D' },
];

export function getFallbackMonogramBadge(domain: string, name: string): {
  letter: string;
  bg: string;
  ink: string;
} {
  const cleanName = name.trim();
  const cleanDomain = domain.trim();
  const ch = (cleanName || cleanDomain || 'M').charAt(0).toUpperCase();
  let h = 0;
  for (let i = 0; i < cleanDomain.length; i += 1) {
    h = (h * 31 + cleanDomain.charCodeAt(i)) >>> 0;
  }
  const palette = FALLBACK_INK_PALETTE[h % FALLBACK_INK_PALETTE.length];
  return { letter: ch, ...palette };
}

/** Move an item to another item's original position without mutating the input. */
export function moveLinkToPosition<T extends { readonly id: string }>(
  items: readonly T[], sourceId: string, targetId: string
): T[] | null {
  const from = items.findIndex((item) => item.id === sourceId);
  const to = items.findIndex((item) => item.id === targetId);
  if (from < 0 || to < 0 || from === to) return null;
  const next = [...items];
  const moved = next.splice(from, 1)[0]!;
  next.splice(to, 0, moved);
  return next;
}
