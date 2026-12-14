import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGlobalObservances,
  buildHijriEventsForDay,
  hijriGregorianDateKey,
  mapHijriCalendarPayload,
  mapPakistanHolidayPayload,
} from '../src/plan/planEvents.ts';

test('converts AlAdhan Gregorian dates into stable local calendar keys', () => {
  assert.equal(hijriGregorianDateKey('14-12-2026'), '2026-12-14');
  assert.equal(hijriGregorianDateKey('bad-date'), null);
  assert.equal(hijriGregorianDateKey(undefined), null);
});

test('maps Hijri dates and identifies major Islamic observances as estimates or observances', () => {
  const mapped = mapHijriCalendarPayload({
    code: 200,
    data: [{
      gregorian: { date: '14-12-2026' },
      hijri: { day: '1', month: { number: 9, en: 'Ramadan' }, year: '1448', holidays: [] },
    }],
  });
  assert.equal(mapped.hijriDays[0].date, '2026-12-14');
  assert.equal(mapped.hijriDays[0].label, '1 Ramadan 1448 AH');
  assert.equal(mapped.events[0].title, 'Ramadan begins');
  assert.equal(mapped.events[0].confidence, 'estimated');

  const qadr = buildHijriEventsForDay('2027-03-06', { day: 27, month: 9, monthName: 'Ramadan', year: 1448 });
  assert.match(qadr[0].title, /27th night/);
  assert.match(qadr[0].detail, /not fixed/);
});

test('maps Pakistan holiday data without presenting third-party dates as government confirmation', () => {
  const events = mapPakistanHolidayPayload([{
    date: '2026-08-14',
    name: 'Independence Day',
    countryCode: 'PK',
    nationalHoliday: true,
    subdivisionCodes: null,
    holidayTypes: ['Public'],
  }]);
  assert.equal(events.length, 1);
  assert.equal(events[0].category, 'pakistan');
  assert.equal(events[0].confidence, 'community');
  assert.equal(events[0].nationwide, true);
  assert.match(events[0].detail, /community-maintained dataset/);
});

test('provides a small, source-attributed set of international observances', () => {
  const events = buildGlobalObservances(2026);
  assert.ok(events.some((event) => event.date === '2026-04-07' && event.title === 'World Health Day'));
  assert.ok(events.every((event) => event.category === 'global' && event.sourceName === 'United Nations'));
});
