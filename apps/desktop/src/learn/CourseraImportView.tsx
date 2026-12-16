import React, { useState } from 'react';
import type { CourseraCourseAggregateDto, WeekdayIndex } from '@me/contracts';
import { deriveTitleFromCourseraSlug, getKnownCourseraCourseSnapshot, validateCourseraUrl } from '@me/learn';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { createCourseraCourse } from './courseraApi';
import { getLocalIanaTimezone, getLocalTodayDateString, toUserFriendlyError } from './learningApi';

export interface CourseraImportViewProps {
  readonly existingCourses: readonly CourseraCourseAggregateDto[];
  readonly onCreated: (course: CourseraCourseAggregateDto) => void;
  readonly onCancel: () => void;
}

export const CourseraImportView: React.FC<CourseraImportViewProps> = ({ existingCourses, onCreated, onCancel }) => {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [minutes, setMinutes] = useState(60);
  const [time, setTime] = useState('19:00');
  const [days, setDays] = useState<WeekdayIndex[]>([0,1,2,3,4,5,6]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const checked = validateCourseraUrl(url);
  const metadata = checked.valid ? getKnownCourseraCourseSnapshot(checked.normalizedCourseKey) : null;
  const duplicate = checked.valid && existingCourses.some(c => c.normalizedCourseKey === checked.normalizedCourseKey);
  const displayTitle = title || metadata?.title || (checked.valid ? deriveTitleFromCourseraSlug(checked.slug) : '');
  const save = async () => {
    if (!checked.valid || duplicate || !displayTitle.trim() || !days.length || !Number.isInteger(minutes) || minutes < 15 || minutes > 360 || !time) return;
    setBusy(true); setError('');
    try {
      onCreated(await createCourseraCourse({
        url: checked.canonicalUrl, originalUrl: checked.canonicalUrl, title: displayTitle.trim(),
        instructor: metadata?.instructor ?? null, description: metadata?.description ?? null,
        dailyMinutes: minutes, preferredTimeLocal: time, selectedWeekdays: days,
        timezoneId: getLocalIanaTimezone(), startDateLocal: getLocalTodayDateString(),
      }));
    } catch (e) { setError(toUserFriendlyError(e)); }
    finally { setBusy(false); }
  };
  return <div className="me-coursera-import me-daily-goal-form">
    <label className="me-coursera-field">Course link
      <input value={url} disabled={busy} onChange={e => { setUrl(e.target.value); setTitle(''); setError(''); }} placeholder="https://www.coursera.org/learn/..." />
    </label>
    {url && !checked.valid && <small role="alert">{checked.reason}</small>}
    {duplicate && <small role="alert">This course is already in your library.</small>}
    {checked.valid && <>
      <label className="me-coursera-field">Course name
        <input value={displayTitle} disabled={busy} onChange={e => setTitle(e.target.value)} />
      </label>
      {metadata ? <p>{metadata.description}</p> : <p>Confirm the course name. A course summary is not available yet.</p>}
    </>}
    <div className="me-daily-goal-fields">
      <label className="me-coursera-field">Daily goal (minutes)
        <input type="number" min={15} max={360} value={minutes} onChange={e => setMinutes(Number(e.target.value))} disabled={busy} />
      </label>
      <label className="me-coursera-field">Study reminder
        <input type="time" value={time} onChange={e => setTime(e.target.value)} disabled={busy} />
      </label>
    </div>
    <fieldset className="me-daily-goal-days"><legend>Learning days</legend>
      {([1,2,3,4,5,6,0] as WeekdayIndex[]).map(day => <button type="button" key={day}
        aria-pressed={days.includes(day)} disabled={busy} onClick={() => setDays(prev => prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day])}>
        {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][day]}</button>)}
    </fieldset>
    {error && <p role="alert">{error}</p>}
    <div className="me-cl-inline-actions">
      <MeButton variant="secondary" size="md" onClick={onCancel} disabled={busy}>Cancel</MeButton>
      <MeButton variant="learn" size="md" onClick={() => void save()} disabled={busy || !checked.valid || duplicate || !displayTitle.trim() || !days.length || !Number.isInteger(minutes) || minutes < 15 || minutes > 360 || !time}>{busy ? 'Adding…' : 'Add course'}</MeButton>
    </div>
  </div>;
};
