import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { COURSERA_REMINDER_KEY, readStudyReminders, saveStudyReminder, clearStudyReminder, dueStudyReminders } from '../src/learn/courseraReminders.ts';

function memoryStorage() {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
}

describe('Coursera study-start reminders', () => {
  it('persists one reminder per course and replaces it without touching others', () => {
    const store = memoryStorage();
    saveStudyReminder(store, 'a', 2000, 1000);
    saveStudyReminder(store, 'b', 3000, 1000);
    saveStudyReminder(store, 'a', 4000, 1000);
    assert.deepEqual(readStudyReminders(store), [{courseId:'b',dueAt:3000},{courseId:'a',dueAt:4000}]);
  });
  it('finds due and overdue reminders in order, not future reminders', () => {
    assert.deepEqual(dueStudyReminders([{courseId:'a',dueAt:3000},{courseId:'b',dueAt:1000},{courseId:'c',dueAt:2000}],2000).map(x=>x.courseId), ['b','c']);
  });
  it('claims a reminder only once and never clears an updated reminder', () => {
    const store = memoryStorage();
    saveStudyReminder(store,'a',2000,1000);
    saveStudyReminder(store,'a',3000,1000);
    assert.equal(clearStudyReminder(store,'a',2000),false);
    assert.equal(clearStudyReminder(store,'a',3000),true);
    assert.equal(clearStudyReminder(store,'a',3000),false);
  });
  it('rejects past and invalid times and tolerates corrupt storage', () => {
    const store = memoryStorage();
    assert.throws(()=>saveStudyReminder(store,'a',1000,1000));
    assert.throws(()=>saveStudyReminder(store,'a',NaN,1000));
    store.setItem(COURSERA_REMINDER_KEY,'invalid');
    assert.deepEqual(readStudyReminders(store),[]);
  });
});
