// One-time, local study-start reminders. No study sessions or elapsed-time tracking.
// Store only local course IDs and timestamps; course data stays in the encrypted vault.
export const COURSERA_REMINDER_KEY = 'me.coursera.study-reminders.v1';
export const COURSERA_REMINDER_EVENT = 'me:coursera-reminders-changed';
export interface StudyReminder { readonly courseId: string; readonly dueAt: number }
type ReminderStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function readStudyReminders(storage: ReminderStorage): StudyReminder[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(COURSERA_REMINDER_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    const unique = new Map<string, StudyReminder>();
    for (const item of parsed) {
      if (item && typeof item.courseId === 'string' && item.courseId.length > 0
        && Number.isFinite(item.dueAt) && item.dueAt > 0) {
        unique.set(item.courseId, { courseId: item.courseId, dueAt: item.dueAt });
      }
    }
    return [...unique.values()];
  } catch { return []; }
}

export function saveStudyReminder(storage: ReminderStorage, courseId: string, dueAt: number, now = Date.now()): void {
  if (!courseId || !Number.isFinite(dueAt) || dueAt <= now) throw new Error('Choose a future study start time.');
  storage.setItem(COURSERA_REMINDER_KEY, JSON.stringify([
    ...readStudyReminders(storage).filter((item) => item.courseId !== courseId), { courseId, dueAt },
  ]));
}

export function clearStudyReminder(storage: ReminderStorage, courseId: string, expectedDueAt?: number): boolean {
  const items = readStudyReminders(storage);
  const next = items.filter((item) => item.courseId !== courseId
    || (expectedDueAt !== undefined && item.dueAt !== expectedDueAt));
  if (next.length === items.length) return false;
  storage.setItem(COURSERA_REMINDER_KEY, JSON.stringify(next));
  return true;
}

export function dueStudyReminders(items: readonly StudyReminder[], now: number): StudyReminder[] {
  return items.filter((item) => item.dueAt <= now).sort((a, b) => a.dueAt - b.dueAt);
}

export function toLocalReminderInput(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
