export type PlanEventCategory = 'pakistan' | 'islamic' | 'global';
export type PlanEventConfidence = 'community' | 'estimated' | 'observance';

export interface PlanCalendarEvent {
  id: string;
  date: string;
  title: string;
  category: PlanEventCategory;
  detail: string;
  confidence: PlanEventConfidence;
  sourceName: string;
  sourceUrl: string;
  nationwide?: boolean;
}

export interface HijriDay {
  date: string;
  day: number;
  month: number;
  monthName: string;
  year: number;
  label: string;
}

export interface PlanEventSnapshot {
  events: PlanCalendarEvent[];
  hijriByDate: Record<string, HijriDay>;
  lastSyncedAt: number | null;
  stale: boolean;
  warnings: string[];
}

interface AlAdhanDay {
  gregorian?: { date?: string; day?: string; month?: { number?: number }; year?: string };
  hijri?: {
    day?: string;
    month?: { number?: number; en?: string };
    year?: string;
    holidays?: string[];
  };
}

interface AlAdhanResponse {
  code?: number;
  data?: AlAdhanDay[];
}

interface NagerHoliday {
  date?: string;
  name?: string;
  countryCode?: string;
  nationalHoliday?: boolean;
  subdivisionCodes?: string[] | null;
  holidayTypes?: string[];
}

interface CachedMonth {
  fetchedAt: number;
  hijriDays: HijriDay[];
  events: PlanCalendarEvent[];
}

interface CachedYear {
  fetchedAt: number;
  events: PlanCalendarEvent[];
}

interface EventCache {
  months: Record<string, CachedMonth>;
  years: Record<string, CachedYear>;
}

const CACHE_KEY = 'me.plan.calendar-events.v1';
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const ALADHAN_SOURCE = 'https://aladhan.com/islamic-calendar-api';
const NAGER_SOURCE = 'https://nagerholidays.com';
const CABINET_SOURCE = 'https://www.cabinet.gov.pk/Detail/OTE2ODBiYmItZmI0MS00NDAwLWE5NGUtYmE1MGVjYzllMzAz';
const MORA_SOURCE = 'https://www.mora.gov.pk/LatestNews';
const UN_SOURCE = 'https://www.un.org/en/observances/list-days-weeks';

const HIJRI_OBSERVANCES: Record<number, Array<{ day: number; title: string; detail: string; confidence: PlanEventConfidence }>> = {
  1: [
    { day: 1, title: 'Islamic New Year', detail: 'Start of Muharram. The Gregorian date is calculated and may differ from Pakistan moon-sighting announcements.', confidence: 'estimated' },
    { day: 10, title: 'Ashura', detail: '10 Muharram. The date is an estimate until the local Hijri month is confirmed.', confidence: 'estimated' },
  ],
  3: [
    { day: 12, title: '12 Rabi al-Awwal', detail: 'Mawlid / Eid Milad-un-Nabi observance. Practices and public-holiday status vary.', confidence: 'observance' },
  ],
  7: [
    { day: 27, title: 'Isra and Mi’raj', detail: 'A widely recognised Islamic observance; the date is calculated, not a local moon-sighting confirmation.', confidence: 'observance' },
  ],
  8: [
    { day: 15, title: 'Shab-e-Barat', detail: '15 Sha’ban, widely observed in Pakistan. This is a calculated date.', confidence: 'observance' },
  ],
  9: [
    { day: 1, title: 'Ramadan begins', detail: 'Expected first day of Ramadan. Pakistan’s official start depends on the Ruet-e-Hilal Committee announcement.', confidence: 'estimated' },
    { day: 21, title: 'Last ten nights of Ramadan begin', detail: 'The final ten nights begin; Laylat al-Qadr is sought on the odd nights.', confidence: 'observance' },
    { day: 27, title: '27th night of Ramadan', detail: 'Commonly observed as Laylat al-Qadr in Pakistan; the exact night is not fixed and should not be treated as certain.', confidence: 'observance' },
  ],
  10: [
    { day: 1, title: 'Eid al-Fitr', detail: 'Expected first day of Shawwal. The official date in Pakistan is announced after moon sighting.', confidence: 'estimated' },
  ],
  12: [
    { day: 9, title: 'Day of Arafah', detail: '9 Dhul-Hijjah. The date is calculated and may shift with local moon sighting.', confidence: 'estimated' },
    { day: 10, title: 'Eid al-Adha', detail: 'Expected 10 Dhul-Hijjah. Pakistan’s official date depends on the Ruet-e-Hilal Committee announcement.', confidence: 'estimated' },
  ],
};

const GLOBAL_OBSERVANCES: Array<{ month: number; day: number; title: string }> = [
  { month: 1, day: 1, title: 'New Year’s Day' },
  { month: 2, day: 21, title: 'International Mother Language Day' },
  { month: 3, day: 8, title: 'International Women’s Day' },
  { month: 3, day: 20, title: 'International Day of Happiness' },
  { month: 4, day: 7, title: 'World Health Day' },
  { month: 4, day: 22, title: 'Earth Day' },
  { month: 5, day: 1, title: 'International Workers’ Day' },
  { month: 6, day: 5, title: 'World Environment Day' },
  { month: 8, day: 12, title: 'International Youth Day' },
  { month: 9, day: 21, title: 'International Day of Peace' },
  { month: 10, day: 5, title: 'World Teachers’ Day' },
  { month: 10, day: 10, title: 'World Mental Health Day' },
  { month: 12, day: 10, title: 'Human Rights Day' },
];

const slug = (value: string) => value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const dateKey = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
const monthKey = (year: number, month: number) => String(year) + '-' + String(month).padStart(2, '0');

export function hijriGregorianDateKey(raw: string | undefined): string | null {
  if (!raw) return null;
  const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(raw);
  if (!match) return null;
  return match[3] + '-' + match[2] + '-' + match[1];
}

function createEvent(
  date: string,
  title: string,
  category: PlanEventCategory,
  detail: string,
  confidence: PlanEventConfidence,
  sourceName: string,
  sourceUrl: string,
  nationwide?: boolean,
): PlanCalendarEvent {
  return {
    id: category + '-' + date + '-' + slug(title),
    date,
    title,
    category,
    detail,
    confidence,
    sourceName,
    sourceUrl,
    ...(nationwide === undefined ? {} : { nationwide }),
  };
}

export function buildHijriEventsForDay(date: string, hijri: { day: number; month: number; monthName: string; year: number }, apiHolidays: string[] = []): PlanCalendarEvent[] {
  const known = HIJRI_OBSERVANCES[hijri.month]?.filter((event) => event.day === hijri.day) ?? [];
  const events = known.map((event) => createEvent(
    date,
    event.title,
    'islamic',
    event.detail,
    event.confidence,
    'AlAdhan calculated Hijri calendar',
    ALADHAN_SOURCE,
  ));
  const knownNames = new Set(events.map((event) => slug(event.title)));
  for (const holiday of apiHolidays) {
    const title = holiday.trim();
    if (!title) continue;
    const normalized = slug(title);
    if (knownNames.has(normalized) || events.some((event) => normalized.includes(slug(event.title).split('-')[0]))) continue;
    events.push(createEvent(
      date,
      title,
      'islamic',
      'Hijri-calendar observance calculated by AlAdhan. This is not an official Pakistan moon-sighting announcement.',
      'estimated',
      'AlAdhan calculated Hijri calendar',
      ALADHAN_SOURCE,
    ));
  }
  return events;
}

export function mapHijriCalendarPayload(payload: AlAdhanResponse): { hijriDays: HijriDay[]; events: PlanCalendarEvent[] } {
  if (!Array.isArray(payload.data)) throw new Error('The Hijri calendar service returned an unexpected response.');
  const hijriDays: HijriDay[] = [];
  const events: PlanCalendarEvent[] = [];
  for (const row of payload.data) {
    const date = hijriGregorianDateKey(row.gregorian?.date);
    const day = Number(row.hijri?.day);
    const month = Number(row.hijri?.month?.number);
    const year = Number(row.hijri?.year);
    const monthName = row.hijri?.month?.en?.trim() || 'Hijri month';
    if (!date || !Number.isInteger(day) || !Number.isInteger(month) || !Number.isInteger(year)) continue;
    hijriDays.push({ date, day, month, monthName, year, label: day + ' ' + monthName + ' ' + year + ' AH' });
    events.push(...buildHijriEventsForDay(date, { day, month, monthName, year }, row.hijri?.holidays ?? []));
  }
  return { hijriDays, events };
}

export function mapPakistanHolidayPayload(payload: NagerHoliday[]): PlanCalendarEvent[] {
  if (!Array.isArray(payload)) throw new Error('The Pakistan holiday service returned an unexpected response.');
  return payload.flatMap((holiday) => {
    if (!holiday.date || !/^\d{4}-\d{2}-\d{2}$/.test(holiday.date) || !holiday.name?.trim()) return [];
    const types = Array.isArray(holiday.holidayTypes) ? holiday.holidayTypes.filter(Boolean) : [];
    const regional = Array.isArray(holiday.subdivisionCodes) ? holiday.subdivisionCodes : [];
    const detailParts = types.length ? types : ['Holiday'];
    detailParts.push(holiday.nationalHoliday === false ? 'Regional date' : 'Nationwide date');
    if (regional.length) detailParts.push(regional.join(', '));
    return [createEvent(
      holiday.date,
      holiday.name.trim(),
      'pakistan',
      detailParts.join(' · ') + '. Dates are supplied by a community-maintained dataset; check the Cabinet Division for official notifications.',
      'community',
      'Nager.Date community dataset',
      NAGER_SOURCE,
      holiday.nationalHoliday !== false,
    )];
  });
}

export function buildGlobalObservances(year: number): PlanCalendarEvent[] {
  return GLOBAL_OBSERVANCES.map((item) => {
    const date = String(year) + '-' + String(item.month).padStart(2, '0') + '-' + String(item.day).padStart(2, '0');
    return createEvent(
      date,
      item.title,
      'global',
      'International observance. Dates are from the United Nations observances calendar.',
      'observance',
      'United Nations',
      UN_SOURCE,
    );
  });
}

function emptyCache(): EventCache {
  return { months: {}, years: {} };
}

function readCache(): EventCache {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return emptyCache();
    const parsed = JSON.parse(raw) as Partial<EventCache>;
    return {
      months: parsed.months && typeof parsed.months === 'object' ? parsed.months : {},
      years: parsed.years && typeof parsed.years === 'object' ? parsed.years : {},
    };
  } catch {
    return emptyCache();
  }
}

function writeCache(cache: EventCache): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Public calendar data is optional; storage quota/privacy mode must not break Plan.
  }
}

async function fetchJson<T>(url: string): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 9000);
  try {
    const response = await fetch(url, { method: 'GET', headers: { Accept: 'application/json' }, signal: controller.signal });
    if (!response.ok) throw new Error('Request failed (' + response.status + ').');
    return await response.json() as T;
  } finally {
    window.clearTimeout(timeout);
  }
}

function monthKeysForRange(start: Date, end: Date): string[] {
  const last = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1);
  const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
  const keys: string[] = [];
  while (cursor <= last) {
    keys.push(monthKey(cursor.getFullYear(), cursor.getMonth() + 1));
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return keys;
}

function yearKeysForRange(start: Date, end: Date): number[] {
  const last = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1);
  const years: number[] = [];
  for (let year = start.getFullYear(); year <= last.getFullYear(); year += 1) years.push(year);
  return years;
}

export async function loadPlanCalendarEvents(start: Date, end: Date, force = false): Promise<PlanEventSnapshot> {
  const cache = readCache();
  const monthKeys = monthKeysForRange(start, end);
  const years = yearKeysForRange(start, end);
  const pending: Array<Promise<void>> = [];
  const warnings: string[] = [];
  const now = Date.now();

  for (const key of monthKeys) {
    const cached = cache.months[key];
    if (!force && cached && now - cached.fetchedAt < CACHE_TTL_MS) continue;
    const [yearText, monthText] = key.split('-');
    const year = Number(yearText);
    const month = Number(monthText);
    pending.push(fetchJson<AlAdhanResponse>('https://api.aladhan.com/v1/gToHCalendar/' + month + '/' + year + '?calendarMethod=HJCoSA')
      .then((payload) => {
        const mapped = mapHijriCalendarPayload(payload);
        cache.months[key] = { fetchedAt: Date.now(), hijriDays: mapped.hijriDays, events: mapped.events };
      })
      .catch(() => { warnings.push('Hijri dates could not be refreshed for ' + key + '.'); }));
  }

  for (const year of years) {
    const key = String(year);
    const cached = cache.years[key];
    if (!force && cached && now - cached.fetchedAt < CACHE_TTL_MS) continue;
    pending.push(fetchJson<NagerHoliday[]>('https://nagerholidays.com/api/v4/Holidays/PK/' + year)
      .then((payload) => {
        cache.years[key] = { fetchedAt: Date.now(), events: mapPakistanHolidayPayload(payload) };
      })
      .catch(() => { warnings.push('Pakistan public holidays could not be refreshed for ' + year + '.'); }));
  }

  await Promise.all(pending);
  writeCache(cache);

  const hijriByDate: Record<string, HijriDay> = {};
  const eventMap = new Map<string, PlanCalendarEvent>();
  const usedFetchTimes: number[] = [];
  for (const key of monthKeys) {
    const cached = cache.months[key];
    if (!cached) continue;
    usedFetchTimes.push(cached.fetchedAt);
    for (const day of cached.hijriDays) hijriByDate[day.date] = day;
    for (const event of cached.events) eventMap.set(event.id, event);
  }
  for (const year of years) {
    const cached = cache.years[String(year)];
    if (!cached) continue;
    usedFetchTimes.push(cached.fetchedAt);
    for (const event of cached.events) eventMap.set(event.id, event);
  }
  for (const year of years) {
    for (const event of buildGlobalObservances(year)) eventMap.set(event.id, event);
  }

  const firstDate = dateKey(start);
  const lastDate = dateKey(new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1));
  const events = [...eventMap.values()]
    .filter((event) => event.date >= firstDate && event.date <= lastDate)
    .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
  const lastSyncedAt = usedFetchTimes.length ? Math.min(...usedFetchTimes) : null;
  const stale = warnings.length > 0 || lastSyncedAt === null || now - lastSyncedAt >= CACHE_TTL_MS;
  return { events, hijriByDate, lastSyncedAt, stale, warnings };
}

export const PLAN_EVENT_SOURCES = {
  cabinet: CABINET_SOURCE,
  mora: MORA_SOURCE,
  aladhan: ALADHAN_SOURCE,
  nager: NAGER_SOURCE,
  unitedNations: UN_SOURCE,
};
