import React, { useEffect, useRef, useState } from 'react';
import type { CourseraCourseAggregateDto, CourseraLessonDto, CourseraLessonType } from '@me/contracts';
import { getKnownCourseraCourseSnapshot, parseCourseraCurriculumImport, resolveCourseraLessonUrl, validateCourseraLessonCandidateUrl } from '@me/learn';
import { MeButton } from '../components/primitives/BrandAndButtons';
import {
  deleteCourseraCourse, importCourseraCurriculum, openExternalUrl, pauseCourseraSession,
  updateCourseraCourse, updateCourseraLessonProgress, updateCourseraLessonUrl,
  upsertCourseraModule, upsertCourseraLesson, deleteCourseraModule, deleteCourseraLesson,
  reorderCourseraModules, reorderCourseraLessons,
} from './courseraApi';
import { toUserFriendlyError } from './learningApi';
import {
  clearStudyReminder, COURSERA_REMINDER_EVENT, readStudyReminders,
  saveStudyReminder, toLocalReminderInput,
} from './courseraReminders';

export interface CourseraCourseViewProps {
  readonly course: CourseraCourseAggregateDto;
  readonly highlightedLessonId?: string | null;
  readonly onBack: () => void;
  readonly onCourseUpdated: (course: CourseraCourseAggregateDto) => void;
  readonly onCourseDeleted: (courseId: string) => void;
  readonly onNotify?: (tone: 'success' | 'learning' | 'warning' | 'neutral', title: string, detail?: string,
    options?: { dedupeKey?: string; durationMs?: number }) => void;
}

const LESSON_TYPES: CourseraLessonType[] = ['video','reading','quiz','assignment','lab','other'];
const durationLabel = (minutes: number) => minutes >= 60
  ? `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ''}` : `${minutes}m`;
const normalizedTitle = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');

export const CourseraCourseView: React.FC<CourseraCourseViewProps> = ({
  course, highlightedLessonId, onBack, onCourseUpdated, onCourseDeleted, onNotify,
}) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => Object.fromEntries(
    course.modules.map((module) => [module.id, true])
  ));
  const [filter, setFilter] = useState<'all' | 'remaining'>('all');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linkEditor, setLinkEditor] = useState<{lesson: CourseraLessonDto; url: string} | null>(null);
  const [editing, setEditing] = useState(false);
  const [courseEditor, setCourseEditor] = useState(false);
  const [title, setTitle] = useState(course.title);
  const [instructor, setInstructor] = useState(course.instructor ?? '');
  const [description, setDescription] = useState(course.description ?? '');
  const [moduleTitle, setModuleTitle] = useState('');
  const [lessonEditor, setLessonEditor] = useState<{moduleId:string; lessonId?:string; title:string; type:CourseraLessonType; minutes:string; url:string} | null>(null);
  const [reminder, setReminder] = useState(() => readStudyReminders(localStorage).find((item) => item.courseId === course.id) ?? null);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [reminderDate, setReminderDate] = useState(() => toLocalReminderInput(reminder?.dueAt ?? Date.now() + 3600000));
  const fileRef = useRef<HTMLInputElement>(null);
  const seededRef = useRef(new Set<string>());
  const lessons = course.modules.flatMap((module) => module.lessons);
  const completed = lessons.filter((lesson) => lesson.progressStatus === 'completed').length;
  const progress = lessons.length ? Math.round(completed / lessons.length * 100) : 0;
  const next = lessons.find((lesson) => lesson.progressStatus === 'in_progress') ??
    lessons.find((lesson) => lesson.progressStatus === 'not_started');
  const resolved = (lesson: CourseraLessonDto) => resolveCourseraLessonUrl({ course, lesson });
  const hasLink = (lesson: CourseraLessonDto) => resolved(lesson).resolutionKind !== 'navigation_required';
  const linkedCount = lessons.filter(hasLink).length;
  const running = course.sessions.find((session) => session.status === 'running');
  const totalMinutes = lessons.reduce((sum, lesson) => sum + (lesson.estimatedMinutes ?? 0), 0);

  const run = async (operation: () => Promise<CourseraCourseAggregateDto>) => {
    setBusy(true); setError(null);
    try { onCourseUpdated(await operation()); }
    catch (err) { setError(toUserFriendlyError(err)); }
    finally { setBusy(false); }
  };

  useEffect(() => {
    const sync = () => setReminder(readStudyReminders(localStorage).find((item) => item.courseId === course.id) ?? null);
    sync();
    window.addEventListener(COURSERA_REMINDER_EVENT, sync);
    return () => window.removeEventListener(COURSERA_REMINDER_EVENT, sync);
  }, [course.id]);

  useEffect(() => {
    const snapshot = getKnownCourseraCourseSnapshot(course.normalizedCourseKey);
    if (!snapshot || course.totalLessonsCount || course.sessions.length || seededRef.current.has(course.id)
      || !course.modules.every((module) => module.lessons.length === 0 && /^module\s*0*\d+$/i.test(module.title.trim()))) return;
    seededRef.current.add(course.id);
    void run(async () => {
      const updated = await importCourseraCurriculum({courseId:course.id,replaceExisting:course.modules.length>0,
        sourceType:snapshot.sourceType,snapshotVersion:snapshot.snapshotVersion,
        modules:snapshot.modules.map((module)=>({title:module.title,lessons:module.lessons.map((lesson)=>({...lesson}))}))});
      setExpanded(Object.fromEntries(updated.modules.map((module)=>[module.id,true])));
      return updated;
    });
  }, [course.id, course.totalLessonsCount]);

  const open = async (url: string) => {
    setError(null);
    try { await openExternalUrl(url); }
    catch (err) { setError(toUserFriendlyError(err)); }
  };

  const openLesson = (lesson: CourseraLessonDto) => {
    const link = resolved(lesson);
    if (link.resolutionKind === 'navigation_required') {
      setLinkEditor({lesson,url:lesson.externalUrl ?? ''});
      return;
    }
    void open(link.targetUrl);
  };

  const saveLink = async () => {
    if (!linkEditor) return;
    const checked = validateCourseraLessonCandidateUrl(course,linkEditor.url,{requireLessonPath:true});
    if (!checked.valid) { setError(checked.reason); return; }
    await run(async () => {
      const updated = await updateCourseraLessonUrl({courseId:course.id,lessonId:linkEditor.lesson.id,
        externalUrl:checked.normalizedUrl,urlVerificationStatus:'user_confirmed'});
      setLinkEditor(null);
      return updated;
    });
  };

  const saveReminder = () => {
    setError(null);
    try {
      const dueAt = new Date(reminderDate).getTime();
      saveStudyReminder(localStorage,course.id,dueAt);
      setReminder({courseId:course.id,dueAt});
      setReminderOpen(false);
      window.dispatchEvent(new Event(COURSERA_REMINDER_EVENT));
      onNotify?.('success','Study reminder set.',new Date(dueAt).toLocaleString(),{dedupeKey:`coursera:reminder-set:${course.id}`});
    } catch (err) { setError(toUserFriendlyError(err)); }
  };

  const cancelReminder = () => {
    try {
      clearStudyReminder(localStorage,course.id);
      setReminder(null); setReminderOpen(false);
      window.dispatchEvent(new Event(COURSERA_REMINDER_EVENT));
    } catch (err) { setError(toUserFriendlyError(err)); }
  };

  const setLessonDone = (lesson: CourseraLessonDto) => void run(() => updateCourseraLessonProgress({
    courseId:course.id,lessonId:lesson.id,
    progressStatus:lesson.progressStatus === 'completed' ? 'not_started' : 'completed',
    confirmCompletion:lesson.progressStatus !== 'completed',
  }));

  const importFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    input.value = '';
    await run(async () => {
      if (file.size > 2000000) throw new Error('Curriculum files must be 2 MB or smaller.');
      const parsed = parseCourseraCurriculumImport(file.name,await file.text());
      for (const module of parsed.modules) for (const item of module.lessons) {
        if (item.externalUrl) {
          const check = validateCourseraLessonCandidateUrl(course,item.externalUrl,{requireLessonPath:true});
          if (!check.valid) throw new Error(item.title + ': ' + check.reason);
        }
      }
      if (!lessons.length) {
        const updated = await importCourseraCurriculum({courseId:course.id,replaceExisting:course.sessions.length===0,
          sourceType:'learner_import',modules:parsed.modules.map((module)=>({title:module.title,lessons:module.lessons.map(item=>({...item}))}))});
        setExpanded(Object.fromEntries(updated.modules.map(module=>[module.id,true])));
        return updated;
      }
      // Existing courses: import links only by unique module + lesson title.
      // Do not append duplicate modules, replace curriculum, or erase progress.
      const matches = new Map<string,string>();
      for (const module of parsed.modules) {
        const candidates = course.modules.filter(m=>normalizedTitle(m.title)===normalizedTitle(module.title));
        if (candidates.length !== 1) continue;
        for (const item of module.lessons) {
          if (!item.externalUrl) continue;
          const found = candidates[0].lessons.filter(l=>normalizedTitle(l.title)===normalizedTitle(item.title));
          if (found.length !== 1 || found[0].externalUrl || matches.has(found[0].id)) continue;
          matches.set(found[0].id,item.externalUrl);
        }
      }
      if (!matches.size) throw new Error('No new links match your existing module and lesson titles. Existing curriculum was not changed.');
      if (!window.confirm(`Add ${matches.size} matching lesson links? Existing links and progress will be preserved.`)) return course;
      let updated = course;
      for (const [lessonId,url] of matches) {
        updated = await updateCourseraLessonUrl({courseId:course.id,lessonId,externalUrl:url,urlVerificationStatus:'unverified'});
        onCourseUpdated(updated);
      }
      return updated;
    });
  };

  const saveLesson = () => {
    if (!lessonEditor || !lessonEditor.title.trim()) return;
    if (lessonEditor.url.trim()) {
      const check=validateCourseraLessonCandidateUrl(course,lessonEditor.url,{requireLessonPath:true});
      if (!check.valid) {setError(check.reason);return;}
    }
    void run(async () => {
      const minutes = Number.parseInt(lessonEditor.minutes,10);
      const updated = await upsertCourseraLesson({courseId:course.id,moduleId:lessonEditor.moduleId,lessonId:lessonEditor.lessonId,
        title:lessonEditor.title.trim(),lessonType:lessonEditor.type,estimatedMinutes:Number.isFinite(minutes)&&minutes>0?minutes:null,
        externalUrl:lessonEditor.url.trim()||null});
      setLessonEditor(null);return updated;
    });
  };

  const move = (ids:string[], index:number, delta:number, moduleId?:string) => {
    const target=index+delta;
    if(target<0||target>=ids.length)return;
    [ids[index],ids[target]]=[ids[target],ids[index]];
    void run(()=>moduleId?reorderCourseraLessons(course.id,moduleId,ids):reorderCourseraModules(course.id,ids));
  };

  return (
    <div className="me-coursera-library-view">
      <header className="me-cl-top">
        <button type="button" className="me-cl-text" onClick={onBack}>← Learn</button>
        <details className="me-cl-menu">
          <summary aria-label="Course settings">Course settings</summary>
          <div>
            <button type="button" onClick={()=>{setTitle(course.title);setInstructor(course.instructor??'');setDescription(course.description??'');setCourseEditor(v=>!v);}}>Edit course details</button>
            <button type="button" onClick={()=>setEditing(v=>!v)}>{editing?'Close editor':'Edit curriculum'}</button>
            <button type="button" onClick={()=>fileRef.current?.click()}>Import curriculum / links</button>
            <button type="button" disabled={busy||Boolean(running)} onClick={()=>void run(()=>updateCourseraCourse({courseId:course.id,status:course.status==='active'?'paused':'active'}))}>{course.status==='active'?'Pause course':'Activate course'}</button>
            <button type="button" disabled={busy||Boolean(running)} onClick={()=>void run(()=>updateCourseraCourse({courseId:course.id,status:'archived'}))}>Archive course</button>
            <button type="button" disabled={busy||Boolean(running)} onClick={async()=>{
              if(!window.confirm(`Delete "${course.title}" from ME?`))return;
              setBusy(true);setError(null);
              try{await deleteCourseraCourse(course.id,true);cancelReminder();onCourseDeleted(course.id);}
              catch(err){setError(toUserFriendlyError(err));}finally{setBusy(false);}
            }}>Delete course</button>
          </div>
        </details>
      </header>
      <input ref={fileRef} type="file" accept=".csv,.json,text/csv,application/json" hidden onChange={(event)=>void importFile(event)} />
      <section className="me-cl-hero">
        <div className="me-cl-identity">
          <span className="me-cl-provider">Coursera {course.instructor ? ` / ${course.instructor}` : ''}</span>
          <h1>{course.title}</h1>
          {course.description && <p>{course.description}</p>}
          <div className="me-cl-summary"><span>{course.modules.length} modules</span><span>{lessons.length} activities</span><span>{totalMinutes ? durationLabel(totalMinutes)+' estimated' : 'Duration unavailable'}</span></div>
          <div className="me-cl-hero-actions">
            <MeButton variant="learn" size="lg" onClick={()=>void open(next && hasLink(next)?resolved(next).targetUrl:course.canonicalUrl)}>
              {next && hasLink(next)?'Continue learning ↗':'Open Coursera ↗'}
            </MeButton>
            <MeButton variant="secondary" size="md" onClick={()=>{setReminderDate(toLocalReminderInput(reminder?.dueAt??Date.now()+3600000));setReminderOpen(v=>!v);}}>{reminder?'Edit reminder':'Set study reminder'}</MeButton>
          </div>
        </div>
        <aside className="me-cl-progress">
          <span>Your progress in ME</span>
          <strong>{progress}%</strong>
          <progress aria-label="Local course completion" max={Math.max(1,lessons.length)} value={completed}/>
          <p>{completed} of {lessons.length} activities complete</p>
          {next && <div className="me-cl-next"><small>Up next</small><b>{next.title}</b></div>}
        </aside>
      </section>
      {error && <div className="me-cl-error" role="alert">{error}<button type="button" className="me-cl-text" onClick={()=>setError(null)}>Dismiss</button></div>}
      {running && <div className="me-cl-notice"><span>A study timer from the previous version is still running.</span><MeButton variant="secondary" size="sm" disabled={busy} onClick={()=>void run(()=>pauseCourseraSession({courseId:course.id,sessionId:running.id,cumulativeElapsedSeconds:0,checkpointId:`library_pause_${Date.now()}`}))}>Stop old timer</MeButton></div>}
      {reminderOpen ? <form className="me-cl-reminder" onSubmit={event=>{event.preventDefault();saveReminder();}}>
        <div><h2>When will you study?</h2><p>ME will remind you at the selected time. No study duration is required.</p></div>
        <label>Start date & time<input aria-label="Study start date and time" type="datetime-local" value={reminderDate} onChange={event=>setReminderDate(event.target.value)} required /></label>
        <div className="me-cl-inline-actions"><MeButton variant="secondary" size="sm" onClick={()=>setReminderOpen(false)}>Cancel</MeButton><MeButton variant="learn" size="md" type="submit">Save reminder</MeButton></div>
        <small>In-app reminder while ME is running. Overdue reminders appear when ME reopens.</small>
      </form> : reminder && <div className="me-cl-notice"><span>Study reminder · <b>{new Date(reminder.dueAt).toLocaleString(undefined,{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</b></span><button className="me-cl-text" type="button" onClick={cancelReminder}>Cancel reminder</button></div>}
      {courseEditor && <form className="me-cl-editor" onSubmit={event=>{event.preventDefault();void run(async()=>{const updated=await updateCourseraCourse({courseId:course.id,title:title.trim(),instructor:instructor.trim()||null,description:description.trim()||null});setCourseEditor(false);return updated;});}}>
        <label>Course title<input value={title} onChange={event=>setTitle(event.target.value)} required/></label>
        <label>Instructor<input value={instructor} onChange={event=>setInstructor(event.target.value)}/></label>
        <label>Description<textarea value={description} onChange={event=>setDescription(event.target.value)}/></label>
        <div className="me-cl-inline-actions"><MeButton variant="secondary" onClick={()=>setCourseEditor(false)}>Cancel</MeButton><MeButton variant="learn" type="submit" disabled={busy}>Save</MeButton></div>
      </form>}
      <div className="me-cl-curriculum-head">
        <div><h2>Curriculum</h2><p>{linkedCount} of {lessons.length} activity links available · progress is recorded locally</p></div>
        <div className="me-cl-inline-actions"><button type="button" className="me-cl-text" onClick={()=>setExpanded(Object.fromEntries(course.modules.map(module=>[module.id,!course.modules.every(m=>expanded[m.id]!==false)])))}>{course.modules.every(m=>expanded[m.id]!==false)?'Collapse all':'Expand all'}</button>
          <button type="button" className="me-cl-text" onClick={()=>fileRef.current?.click()}>Import links</button></div>
      </div>
      <div className="me-cl-filters">
        <div role="group" aria-label="Filter activities"><button type="button" aria-pressed={filter==='all'} onClick={()=>setFilter('all')}>All activities</button><button type="button" aria-pressed={filter==='remaining'} onClick={()=>setFilter('remaining')}>Remaining</button></div>
        <input aria-label="Search curriculum" placeholder="Search activities" value={query} onChange={event=>setQuery(event.target.value)}/>
      </div>
      {!lessons.length && <div className="me-cl-empty"><h3>No curriculum yet</h3><p>Import your course outline as CSV or JSON, including direct activity links where available.</p><MeButton variant="learn" onClick={()=>fileRef.current?.click()}>Import curriculum</MeButton></div>}
      {editing && <form className="me-cl-editor me-cl-inline-actions" onSubmit={event=>{event.preventDefault();if(!moduleTitle.trim())return;void run(async()=>{const updated=await upsertCourseraModule({courseId:course.id,title:moduleTitle.trim()});setModuleTitle('');return updated;});}}>
        <input aria-label="New module title" placeholder="New module title" value={moduleTitle} onChange={event=>setModuleTitle(event.target.value)}/><MeButton variant="secondary" type="submit" disabled={busy}>Add module</MeButton>
      </form>}
      <div className="me-cl-modules">
      {course.modules.map((module,index)=>{
        const visible=module.lessons.filter(lesson=>(filter==='all'||!['completed','skipped'].includes(lesson.progressStatus))&&(!query.trim()||normalizedTitle(lesson.title).includes(normalizedTitle(query))||normalizedTitle(module.title).includes(normalizedTitle(query))));
        if(!editing&&!visible.length&&(query.trim()||filter==='remaining'))return null;
        const done=module.lessons.filter(lesson=>lesson.progressStatus==='completed').length;
        const minutes=module.lessons.reduce((sum,lesson)=>sum+(lesson.estimatedMinutes??0),0);
        const isOpen=expanded[module.id]!==false||Boolean(query.trim());
        return <section className="me-cl-module" key={module.id}>
          <button type="button" className="me-cl-module-header" aria-expanded={isOpen} onClick={()=>setExpanded(prev=>({...prev,[module.id]:!isOpen}))}>
            <span className="me-cl-module-index">{String(index+1).padStart(2,'0')}</span>
            <span className="me-cl-module-heading"><strong>{module.title}</strong><small>{module.lessons.length} activities{minutes?` · ${durationLabel(minutes)}`:''}</small></span>
            <span className="me-cl-module-count">{done}/{module.lessons.length}</span><span aria-hidden="true">{isOpen?'−':'+'}</span>
          </button>
          {editing && <div className="me-cl-inline-actions me-cl-admin">
            <button type="button" className="me-cl-text" disabled={busy||index===0} onClick={()=>move(course.modules.map(m=>m.id),index,-1)}>Move up</button>
            <button type="button" className="me-cl-text" disabled={busy||index===course.modules.length-1} onClick={()=>move(course.modules.map(m=>m.id),index,1)}>Move down</button>
            <button type="button" className="me-cl-text" disabled={busy} onClick={()=>{const value=window.prompt('Module title',module.title);if(value?.trim())void run(()=>upsertCourseraModule({courseId:course.id,moduleId:module.id,title:value.trim()}));}}>Rename</button>
            <button type="button" className="me-cl-text" onClick={()=>setLessonEditor({moduleId:module.id,title:'',type:'video',minutes:'',url:''})}>Add activity</button>
            <button type="button" className="me-cl-text" disabled={busy||Boolean(running)} onClick={()=>{if(window.confirm('Delete this module and its activities?'))void run(()=>deleteCourseraModule(course.id,module.id));}}>Delete</button>
          </div>}
          {isOpen && <div className="me-cl-rows">{visible.map(lesson=>{
            const link=resolved(lesson);
            const available=link.resolutionKind!=='navigation_required';
            const isDone=lesson.progressStatus==='completed';
            const lessonIndex=module.lessons.findIndex(item=>item.id===lesson.id);
            return <div key={lesson.id} data-testid={`coursera-lesson-${lesson.id}`} className="me-cl-row" data-highlighted={lesson.id===(highlightedLessonId??next?.id)}>
              <button type="button" className="me-cl-check" aria-label={isDone?`Mark ${lesson.title} incomplete`:`Mark ${lesson.title} complete`} aria-pressed={isDone} disabled={busy||Boolean(running)} onClick={()=>setLessonDone(lesson)}>{isDone?'✓':''}</button>
              <button type="button" className="me-cl-lesson-title" onClick={()=>openLesson(lesson)}><strong>{lesson.title}</strong><small>{lesson.lessonType}{lesson.estimatedMinutes!=null?` · ${lesson.estimatedMinutes} min`:''}{lesson.progressStatus==='skipped'?' · Skipped':''}{link.resolutionKind==='candidate_access_dependent'?' · Link unverified':''}</small></button>
              <div className="me-cl-row-actions">
                {available?<button type="button" className="me-cl-open" onClick={()=>openLesson(lesson)} title={link.resolutionKind==='direct_confirmed'?'Open saved lesson link':'Open unverified lesson link'}>Open ↗</button>:<button type="button" className="me-cl-text" onClick={()=>setLinkEditor({lesson,url:lesson.externalUrl??''})}>Add link</button>}
                {editing&&<><button type="button" className="me-cl-text" onClick={()=>setLessonEditor({moduleId:module.id,lessonId:lesson.id,title:lesson.title,type:lesson.lessonType,minutes:String(lesson.estimatedMinutes??''),url:lesson.externalUrl??''})}>Edit</button><button type="button" className="me-cl-text" disabled={busy||lessonIndex===0} onClick={()=>move(module.lessons.map(l=>l.id),lessonIndex,-1,module.id)}>↑</button><button type="button" className="me-cl-text" disabled={busy||lessonIndex===module.lessons.length-1} onClick={()=>move(module.lessons.map(l=>l.id),lessonIndex,1,module.id)}>↓</button><button type="button" className="me-cl-text" disabled={busy||Boolean(running)} onClick={()=>{if(window.confirm('Delete this activity?'))void run(()=>deleteCourseraLesson(course.id,lesson.id));}}>Delete</button></>}
              </div>
            </div>;
          })}</div>}
        </section>;
      })}
      </div>
      {linkEditor && <div className="me-cl-dialog-scrim"><section role="dialog" aria-modal="true" aria-label="Save lesson link" className="me-cl-dialog">
        <h2>{linkEditor.lesson.title}</h2><p>Open the course in your browser, navigate to this exact activity and paste its URL. Only confirm a link if the title matches.</p>
        <MeButton variant="secondary" onClick={()=>void open(course.canonicalUrl)}>Open course ↗</MeButton>
        <label>Direct activity URL<input autoFocus type="url" value={linkEditor.url} onChange={event=>setLinkEditor({...linkEditor,url:event.target.value})} placeholder="https://www.coursera.org/learn/…/lecture/…"/></label>
        {error&&<p role="alert" className="me-cl-dialog-error">{error}</p>}
        <div className="me-cl-inline-actions"><MeButton variant="secondary" onClick={()=>{setLinkEditor(null);setError(null);}}>Cancel</MeButton><MeButton variant="learn" disabled={busy||!linkEditor.url.trim()} onClick={()=>void saveLink()}>Confirm & save link</MeButton></div>
      </section></div>}
      {lessonEditor && <div className="me-cl-dialog-scrim"><section className="me-cl-dialog" role="dialog" aria-modal="true" aria-label="Edit activity">
        <h2>{lessonEditor.lessonId?'Edit activity':'Add activity'}</h2>
        <label>Title<input value={lessonEditor.title} onChange={event=>setLessonEditor({...lessonEditor,title:event.target.value})}/></label>
        <label>Type<select value={lessonEditor.type} onChange={event=>setLessonEditor({...lessonEditor,type:event.target.value as CourseraLessonType})}>{LESSON_TYPES.map(type=><option key={type}>{type}</option>)}</select></label>
        <label>Estimated minutes<input type="number" min="1" value={lessonEditor.minutes} onChange={event=>setLessonEditor({...lessonEditor,minutes:event.target.value})}/></label>
        <label>Direct URL<input type="url" value={lessonEditor.url} onChange={event=>setLessonEditor({...lessonEditor,url:event.target.value})}/></label>
        {error&&<p role="alert" className="me-cl-dialog-error">{error}</p>}
        <div className="me-cl-inline-actions"><MeButton variant="secondary" onClick={()=>setLessonEditor(null)}>Cancel</MeButton><MeButton variant="learn" disabled={busy||!lessonEditor.title.trim()} onClick={saveLesson}>Save activity</MeButton></div>
      </section></div>}
      <footer className="me-cl-footnote">Coursera handles sign-in and playback in your browser. ME stores your curriculum and local completion status. Missing direct links must be supplied from your course; no private course data is collected.</footer>
    </div>
  );
};
