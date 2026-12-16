import React, { useEffect, useState } from 'react';
import type { CourseraCourseAggregateDto, WeekdayIndex } from '@me/contracts';
import { epochSecToLocalDate } from '@me/learn';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { getCourseraDailyGoal, getCourseraGoalWindow, syncCourseraCompanion, openExternalUrl, updateCourseraCourse, type CourseraDailyGoal } from './courseraApi';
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
  const [connected, setConnected] = useState(false);
  const [history,setHistory] = useState<CourseraDailyGoal[]>([]);
  const [days,setDays] = useState<WeekdayIndex[]>([...course.selectedWeekdays]);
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
    getCourseraDailyGoal(course.id, date, course.timezoneId).then(g => {
      if (active) { setGoal(g); setReported(Math.floor(g.reportedSeconds/60)); }
    }).catch(e => { if(active) setError(toUserFriendlyError(e)); });
    return () => { active = false; };
  }, [course.id, date, course.dailyMinutes, course.timezoneId]);
  useEffect(() => {
    let active = true, running = false;
    const refresh = async () => {
      if (running) return;
      running = true;
      try {
        const status = await syncCourseraCompanion();
        const g = await getCourseraDailyGoal(course.id,date,course.timezoneId);
        const dates=Array.from({length:7},(_,i)=>{const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-6+i);return d.toISOString().slice(0,10);});
        const recent=await getCourseraGoalWindow(course.id,dates,course.timezoneId);
        if(active) {setConnected(status.connected);setGoal(g);setHistory(recent);}
      } catch {if(active) setConnected(false);}
      finally {running=false;}
    };
    void refresh();
    const id=window.setInterval(()=>void refresh(),30000);
    return ()=>{active=false;window.clearInterval(id);};
  },[course.id,date,course.timezoneId]);
  const save = async () => {
    if (!Number.isInteger(reported) || reported < 0 || reported > 1440) return;
    setBusy(true); setError('');
    try { const updated = await getCourseraDailyGoal(course.id,date,course.timezoneId,reported*60); setGoal(updated); }
    catch(e) { setError(toUserFriendlyError(e)); } finally { setBusy(false); }
  };
  const saveSettings = async () => {
    setBusy(true); setError('');
    try { onCourseUpdated(await updateCourseraCourse({courseId:course.id,dailyMinutes:minutes,preferredTimeLocal:time,selectedWeekdays:days})); }
    catch(e) { setError(toUserFriendlyError(e)); } finally { setBusy(false); }
  };
  const rest = !course.selectedWeekdays.some(d=>d===new Date(date+'T00:00:00Z').getUTCDay()) || course.restDates?.includes(date) || date<course.startDateLocal;
  const percent = goal ? Math.min(100, Math.floor(goal.studiedSeconds/goal.goalSeconds*100)) : 0;
  const open = async () => { try { await openExternalUrl(course.canonicalUrl); } catch(e) { setError(toUserFriendlyError(e)); } };
  return <div className="me-coursera-library-view me-daily-goal-view">
    <header className="me-cl-top"><button type="button" className="me-cl-text" onClick={onBack}>← Learn</button></header>
    <section className="me-daily-goal-intro">
      <span className="me-cl-provider">Coursera{course.instructor ? ' · '+course.instructor : ''}</span>
      <h1>{course.title}</h1>
      <MeButton variant="learn" size="lg" onClick={() => void open()}>Continue learning ↗</MeButton>
    </section>
    <section className="me-daily-goal-progress">
      <span className="me-cl-provider">{rest ? 'Rest day' : "Today's goal"} · {date}</span>
      <h2>{goal ? Math.floor(goal.studiedSeconds/60)+(rest ? ' min studied' : ' / '+goal.goalSeconds/60+' min') : 'Loading…'}</h2>
      {!rest && <progress aria-label="Daily learning goal" value={percent} max={100} />}
      {goal && !rest && <p>{percent === 100 ? 'Daily goal achieved' : Math.ceil((goal.goalSeconds-goal.studiedSeconds)/60)+' minutes remaining'}</p>}
      <small>{connected ? 'Browser companion connected' : 'Browser companion not connected'} · Estimated study time, not verified video playback.</small>
      {goal && <small>{Math.floor(goal.estimatedSeconds/60)} min estimated · {Math.floor(goal.reportedSeconds/60)} min manually reported. The higher total is used to avoid double counting.</small>}
      <details><summary>Update study time</summary>
        <label className="me-coursera-field">Total minutes studied today
          <input type="number" min={0} max={1440} value={reported} onChange={e=>setReported(Number(e.target.value))} />
        </label>
        <MeButton variant="secondary" size="md" disabled={busy || !goal || !Number.isInteger(reported) || reported < 0 || reported > 1440} onClick={()=>void save()}>Save study time</MeButton>
      </details>
    </section>
    {history.length>0 && <section className="me-daily-goal-history"><h2>Last 7 days</h2><div className="me-daily-goal-week">{history.map(day=><div key={day.dateLocal}><span>{new Date(day.dateLocal+'T00:00:00Z').toLocaleDateString('en-US',{weekday:'short',timeZone:'UTC'})}</span><strong>{day.estimatedSeconds>0 || day.hasManualReport ? Math.floor((day.dateLocal===date && goal ? goal.studiedSeconds : day.studiedSeconds)/60)+'m' : '—'}</strong></div>)}</div><small>— means no recorded activity; it is not proof you missed studying.</small></section>}
    {course.description && <section><h2>What you will learn</h2><p>{course.description}</p></section>}
    <details><summary>Course settings</summary>
      <div className="me-daily-goal-fields">
        <label className="me-coursera-field">Daily goal (minutes)<input type="number" min={15} max={360} value={minutes} onChange={e=>setMinutes(Number(e.target.value))}/></label>
        <label className="me-coursera-field">Reminder time<input type="time" value={time} onChange={e=>setTime(e.target.value)}/></label>
      </div>
      <fieldset className="me-daily-goal-days"><legend>Learning days</legend>{([1,2,3,4,5,6,0] as WeekdayIndex[]).map(day=><button type="button" key={day} aria-pressed={days.includes(day)} onClick={()=>setDays(prev=>prev.includes(day)?prev.filter(d=>d!==day):[...prev,day])}>{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][day]}</button>)}</fieldset>
      <small>Daily target changes apply to future days; recorded targets are preserved.</small>
      <MeButton variant="secondary" size="md" disabled={busy || !days.length || !Number.isInteger(minutes) || minutes<15 || minutes>360 || !time} onClick={()=>void saveSettings()}>Save settings</MeButton>
      <MeButton variant="secondary" size="md" disabled={busy} onClick={async()=>{setBusy(true);try{onCourseUpdated(await updateCourseraCourse({courseId:course.id,status:course.status==='active'?'paused':'active'}));}catch(e){setError(toUserFriendlyError(e));}finally{setBusy(false);}}}>{course.status==='active'?'Pause course':'Activate course'}</MeButton>
    </details>
    {error && <p role="alert">{error}</p>}
  </div>;
};
