import React, { useEffect, useState } from 'react';
import type { CourseraCourseAggregateDto } from '@me/contracts';
import { epochSecToLocalDate } from '@me/learn';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { getCourseraDailyGoal, openExternalUrl, updateCourseraCourse, type CourseraDailyGoal } from './courseraApi';
import { toUserFriendlyError } from './learningApi';

export interface CourseraCourseViewProps {
  readonly course: CourseraCourseAggregateDto;
  readonly highlightedLessonId?: string | null;
  readonly onBack: () => void;
  readonly onCourseUpdated: (course: CourseraCourseAggregateDto) => void;
  readonly onCourseDeleted: (courseId: string) => void;
  readonly onNotify?: (tone: 'success' | 'learning' | 'warning' | 'neutral', title: string, detail?: string,
    options?: { dedupeKey?: string; durationMs?: number }) => void;
}
export const CourseraCourseView: React.FC<CourseraCourseViewProps> = ({ course, onBack, onCourseUpdated }) => {
  const [date, setDate] = useState(() => epochSecToLocalDate(Date.now()/1000, course.timezoneId));
  const [goal, setGoal] = useState<CourseraDailyGoal | null>(null);
  const [reported, setReported] = useState(0);
  const [minutes, setMinutes] = useState(course.dailyMinutes);
  const [time, setTime] = useState(course.preferredTimeLocal);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const tick = () => setDate(epochSecToLocalDate(Date.now()/1000, course.timezoneId));
    tick();
    const id = window.setInterval(tick, 15000);
    return () => window.clearInterval(id);
  }, [course.timezoneId]);
  useEffect(() => {
    let active = true; setGoal(null); setError('');
    getCourseraDailyGoal(course.id, date).then(g => {
      if (active) { setGoal(g); setReported(Math.floor(g.reportedSeconds/60)); }
    }).catch(e => { if(active) setError(toUserFriendlyError(e)); });
    return () => { active = false; };
  }, [course.id, date, course.dailyMinutes]);
  const save = async () => {
    if (!Number.isInteger(reported) || reported < 0 || reported > 1440) return;
    setBusy(true); setError('');
    try { const updated = await getCourseraDailyGoal(course.id,date,reported*60); setGoal(updated); }
    catch(e) { setError(toUserFriendlyError(e)); } finally { setBusy(false); }
  };
  const saveSettings = async () => {
    setBusy(true); setError('');
    try { onCourseUpdated(await updateCourseraCourse({courseId:course.id,dailyMinutes:minutes,preferredTimeLocal:time})); }
    catch(e) { setError(toUserFriendlyError(e)); } finally { setBusy(false); }
  };
  const percent = goal ? Math.min(100, Math.floor(goal.reportedSeconds/goal.goalSeconds*100)) : 0;
  const open = async () => { try { await openExternalUrl(course.canonicalUrl); } catch(e) { setError(toUserFriendlyError(e)); } };
  return <div className="me-coursera-library-view me-daily-goal-view">
    <header className="me-cl-top"><button type="button" className="me-cl-text" onClick={onBack}>← Learn</button></header>
    <section className="me-daily-goal-intro">
      <span className="me-cl-provider">Coursera{course.instructor ? ' · '+course.instructor : ''}</span>
      <h1>{course.title}</h1>
      <MeButton variant="learn" size="lg" onClick={() => void open()}>Continue learning ↗</MeButton>
    </section>
    <section className="me-daily-goal-progress">
      <span className="me-cl-provider">Today's goal · {date}</span>
      <h2>{goal ? Math.floor(goal.reportedSeconds/60)+' / '+goal.goalSeconds/60+' min' : 'Loading…'}</h2>
      <progress aria-label="Daily learning goal" value={percent} max={100} />
      {goal && <p>{percent === 100 ? 'Daily goal achieved' : Math.ceil((goal.goalSeconds-goal.reportedSeconds)/60)+' minutes remaining'}</p>}
      <small>Self-reported study time · Automatic browser tracking not connected.</small>
      <details><summary>Update study time</summary>
        <label className="me-coursera-field">Total minutes studied today
          <input type="number" min={0} max={1440} value={reported} onChange={e=>setReported(Number(e.target.value))} />
        </label>
        <MeButton variant="secondary" size="md" disabled={busy || !goal || !Number.isInteger(reported) || reported < 0 || reported > 1440} onClick={()=>void save()}>Save study time</MeButton>
      </details>
    </section>
    {course.description && <section><h2>What you will learn</h2><p>{course.description}</p></section>}
    <details><summary>Course settings</summary>
      <div className="me-daily-goal-fields">
        <label className="me-coursera-field">Daily goal (minutes)<input type="number" min={15} max={360} value={minutes} onChange={e=>setMinutes(Number(e.target.value))}/></label>
        <label className="me-coursera-field">Reminder time<input type="time" value={time} onChange={e=>setTime(e.target.value)}/></label>
      </div>
      <MeButton variant="secondary" size="md" disabled={busy || !Number.isInteger(minutes) || minutes<15 || minutes>360 || !time} onClick={()=>void saveSettings()}>Save settings</MeButton>
      <MeButton variant="secondary" size="md" disabled={busy} onClick={async()=>{setBusy(true);try{onCourseUpdated(await updateCourseraCourse({courseId:course.id,status:course.status==='active'?'paused':'active'}));}catch(e){setError(toUserFriendlyError(e));}finally{setBusy(false);}}}>{course.status==='active'?'Pause course':'Activate course'}</MeButton>
    </details>
    {error && <p role="alert">{error}</p>}
  </div>;
};
