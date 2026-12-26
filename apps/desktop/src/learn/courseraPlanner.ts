export interface CourseraCourse {
  slug: string;
  title: string;
  courseUrl: string;
}
export interface CourseraBlock {
  id: number;
  courseSlug: string;
  courseTitle: string;
  title: string;
  lessonUrl: string;
  startSec: number;
  minutes: number;
  completedAtSec: number | null;
}
export interface CourseraPlan {
  courses: CourseraCourse[];
  blocks: CourseraBlock[];
}
export interface SaveCourseraBlockInput {
  id?: number;
  courseSlug: string;
  title: string;
  lessonUrl: string;
  startSec: number;
  minutes: number;
}
const PART = /^[A-Za-z0-9_-]{1,180}$/;
export function parseCourseraLink(raw: string): { slug: string; courseUrl: string; lessonUrl: string } {
  const value = raw.trim();
  // Reject raw dot/encoded/backslash path before URL can normalize it.
  if (!/^https:\/\/(?:www\.)?coursera\.org\/learn\//i.test(value) || /[%\\]/.test(value.split(/[?#]/)[0])) {
    throw new Error('Use an HTTPS individual course or lesson link from coursera.org/learn/.');
  }
  const rawPath = value.split(/[?#]/)[0].replace(/^https:\/\/(?:www\.)?coursera\.org\//i, '');
  const parts = rawPath.replace(/\/$/, '').split('/');
  if (parts[0] !== 'learn' || parts.length < 2 || !parts.slice(1).every(part => PART.test(part))) {
    throw new Error('This is not a valid individual Coursera course or lesson path.');
  }
  const url = new URL(value);
  if (url.protocol !== 'https:' || !['coursera.org','www.coursera.org'].includes(url.hostname) || url.username || url.password || url.port) {
    throw new Error('Only official Coursera links are accepted.');
  }
  const slug = parts[1];
  const courseUrl = 'https://www.coursera.org/learn/' + slug;
  const lessonUrl = 'https://www.coursera.org/' + parts.join('/');
  if (lessonUrl.slice('https://www.coursera.org/learn/'.length).length > 1024) throw new Error('Coursera link is too long.');
  return { slug, courseUrl, lessonUrl };
}
export function localDateTimeToUnixSeconds(value: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error('Choose a valid local date and time.');
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const date = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (!Number.isFinite(date.getTime()) || date.getFullYear() !== year || date.getMonth() !== month - 1 ||
      date.getDate() !== day || date.getHours() !== hour || date.getMinutes() !== minute) {
    throw new Error('That local date or time does not exist.');
  }
  return date.getTime() / 1000;
}
export function localDateTimeInput(startSec: number): string {
  const d = new Date(startSec * 1000);
  const n = (x: number) => String(x).padStart(2, '0');
  return d.getFullYear() + '-' + n(d.getMonth()+1) + '-' + n(d.getDate()) + 'T' + n(d.getHours()) + ':' + n(d.getMinutes());
}
export function isBlockToday(startSec: number, now = new Date()): boolean {
  const d = new Date(startSec * 1000);
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}
