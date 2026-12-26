import React, {useCallback,useEffect,useState} from 'react';
import {MeButton} from '../components/primitives/BrandAndButtons';
import {isTauriRuntime,toUserFriendlyError} from './learningApi';
import {addCourseraCourse,completeCourseraBlock,listCourseraPlan,openCourseraLink,removeCourseraBlock,saveCourseraBlock} from './courseraApi';
import {localDateTimeInput,localDateTimeToUnixSeconds,parseCourseraLink,type CourseraBlock,type CourseraPlan} from './courseraPlanner';

const field:React.CSSProperties={width:'100%',minWidth:0,padding:'10px 12px',background:'var(--surface-canvas)',border:'1px solid var(--border-strong)',borderRadius:'var(--radius-button)',color:'var(--ink-primary)',font:'inherit',boxSizing:'border-box'};
const label:React.CSSProperties={display:'flex',flexDirection:'column',gap:6,minWidth:0,fontSize:'.85rem',fontWeight:600};
const row:React.CSSProperties={display:'flex',gap:10,alignItems:'center',flexWrap:'wrap'};
const initialTime=()=>localDateTimeInput(Math.ceil((Date.now()/1000+600)/60)*60);
export function CourseraPlannerView({onBack}:{onBack:()=>void}) {
  const [plan,setPlan]=useState<CourseraPlan|null>(null);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const [courseTitle,setCourseTitle]=useState('');
  const [courseLink,setCourseLink]=useState('');
  const [slug,setSlug]=useState('');
  const [title,setTitle]=useState('');
  const [lesson,setLesson]=useState('');
  const [start,setStart]=useState(initialTime);
  const [minutes,setMinutes]=useState('30');
  const [editing,setEditing]=useState<number|undefined>();
  const [confirmRemove,setConfirmRemove]=useState<number|null>(null);
  const native=isTauriRuntime();
  const [clock,setClock]=useState(()=>Date.now()/1000);
  useEffect(()=>{const timer=window.setInterval(()=>setClock(Date.now()/1000),15000);return ()=>window.clearInterval(timer);},[]);
  const refresh=useCallback(async()=>{
    if(!native)return;
    try { const data=await listCourseraPlan();setPlan(data);setSlug(current=>data.courses.some(c=>c.slug===current)?current:data.courses[0]?.slug??'');setError(''); }
    catch(e){setError(toUserFriendlyError(e));}
  },[native]);
  useEffect(()=>{void refresh();},[refresh]);
  const run=async(action:()=>Promise<void>,success:string,reload=true)=>{
    setBusy(true);setError('');setNotice('');
    try{await action();if(reload)await refresh();setNotice(success);}
    catch(e){setError(toUserFriendlyError(e));}
    finally{setBusy(false);}
  };
  const resetBlock=()=>{setEditing(undefined);setTitle('');setLesson('');setStart(initialTime());setMinutes('30');};
  const edit=(b:CourseraBlock)=>{setSlug(b.courseSlug);setEditing(b.id);setTitle(b.title);setLesson(b.lessonUrl);setStart(localDateTimeInput(b.startSec));setMinutes(String(b.minutes));};
  const course=plan?.courses.find(c=>c.slug===slug);
  return <section aria-label="Coursera planner" style={{display:'flex',flexDirection:'column',gap:20,maxWidth:1080}}>
    <header style={{...row,justifyContent:'space-between'}}>
      <div><h1 className="type-workspace" style={{margin:0}}>Coursera.</h1><p className="type-caption" style={{color:'var(--ink-secondary)',margin:'8px 0 0'}}>Plan study here. Open lessons in your browser and mark your own progress in ME.</p></div>
      <MeButton variant="secondary" onClick={onBack}>Back to Learn</MeButton>
    </header>
    {!native?<p role="alert">Launch ME. Desktop to use your encrypted Coursera library.</p>:<>
      {error&&<div role="alert" style={{padding:12,background:'var(--notif-tint-vermilion)',borderRadius:'var(--radius-secondary)'}}>{error} <MeButton size="sm" variant="secondary" disabled={busy} onClick={()=>void refresh()}>Retry</MeButton></div>}
      {notice&&<p role="status" style={{margin:0,color:'var(--accent-complete)'}}>{notice}</p>}
      {!plan?<p role="status">{error?'Library unavailable.':'Loading your library…'}</p>:<>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,300px),1fr))',gap:16}}>
        <form onSubmit={e=>{e.preventDefault();void run(async()=>{const parsed=parseCourseraLink(courseLink);await addCourseraCourse(parsed.courseUrl,courseTitle.trim());if(editing===undefined)setSlug(parsed.slug);setCourseLink('');setCourseTitle('');},'Course added.');}} style={{display:'flex',flexDirection:'column',gap:12,padding:20,border:'1px solid var(--border-hairline)',borderRadius:'var(--radius-major)',background:'var(--surface-elevated)'}}>
          <h2 className="type-title" style={{margin:0}}>Add a course</h2>
          <label style={label}>Course name<input style={field} value={courseTitle} onChange={e=>setCourseTitle(e.target.value)} maxLength={160} required placeholder="e.g. Python for Everybody"/></label>
          <label style={label}>Coursera course or lesson URL<input style={field} value={courseLink} onChange={e=>setCourseLink(e.target.value)} type="url" required placeholder="https://www.coursera.org/learn/…"/></label>
          <button className="type-caption" type="submit" disabled={busy} style={{...field,background:'var(--me-cobalt)',color:'var(--me-on-cobalt)',fontWeight:700,cursor:'pointer'}}>Add course</button>
        </form>
        <form onSubmit={e=>{e.preventDefault();void run(async()=>{if(!course)throw new Error('Add a course first.');const parsed=parseCourseraLink(lesson.trim()||course.courseUrl);if(parsed.slug!==slug)throw new Error('Lesson must belong to this course.');const n=Number(minutes);if(!Number.isInteger(n)||n<30||n>240)throw new Error('Choose 30–240 minutes.');await saveCourseraBlock({id:editing,courseSlug:slug,title:title.trim(),lessonUrl:parsed.lessonUrl,startSec:localDateTimeToUnixSeconds(start),minutes:n});resetBlock();},editing!==undefined?'Study block updated.':'Study block scheduled.');}} style={{display:'flex',flexDirection:'column',gap:12,padding:20,border:'1px solid var(--border-hairline)',borderRadius:'var(--radius-major)',background:'var(--surface-elevated)'}}>
          <h2 className="type-title" style={{margin:0}}>{editing!==undefined?'Reschedule block':'Schedule study'}</h2>
          <label style={label}>Course<select style={field} value={slug} onChange={e=>setSlug(e.target.value)} disabled={editing!==undefined} required><option value="">Select course</option>{plan.courses.map(c=><option key={c.slug} value={c.slug}>{c.title}</option>)}</select></label>
          <label style={label}>Study block name<input style={field} value={title} onChange={e=>setTitle(e.target.value)} placeholder="Week 1 · Introduction" maxLength={160} required/></label>
          <label style={label}>Lesson URL (optional)<input style={field} type="url" value={lesson} onChange={e=>setLesson(e.target.value)} placeholder="Defaults to your course page"/></label>
          <label style={label}>Local date and time<input style={field} type="datetime-local" value={start} onChange={e=>setStart(e.target.value)} required/></label>
          <label style={label}>Planned minutes<input style={field} type="number" min={30} max={240} step={1} value={minutes} onChange={e=>setMinutes(e.target.value)} required/></label>
          <div style={row}><button type="submit" disabled={busy||!course} style={{...field,width:'auto',background:'var(--me-cobalt)',color:'var(--me-on-cobalt)',fontWeight:700,cursor:'pointer'}}>{editing!==undefined?'Save changes':'Schedule'}</button>{editing!==undefined&&<MeButton variant="secondary" size="sm" onClick={resetBlock}>Cancel</MeButton>}</div>
        </form>
      </div>
      <section aria-label="Coursera course library" style={{display:'flex',flexDirection:'column',gap:10}}>
        <h2 className="type-title" style={{margin:0}}>Your courses</h2>
        {plan.courses.length===0&&<p className="type-caption" style={{color:'var(--ink-secondary)'}}>Add an individual Coursera course to start planning.</p>}
        {plan.courses.map(c=>{const blocks=plan.blocks.filter(b=>b.courseSlug===c.slug);const done=blocks.filter(b=>b.completedAtSec!==null).length;return <article key={c.slug} style={{border:'1px solid var(--border-hairline)',borderRadius:'var(--radius-secondary)',padding:16,background:'var(--surface-elevated)',...row,justifyContent:'space-between'}}><div style={{minWidth:0}}><h3 className="type-section" style={{margin:0,overflowWrap:'anywhere'}}>{c.title}</h3><p className="type-caption" style={{margin:'5px 0',color:'var(--ink-secondary)'}}>{done}/{blocks.length} planned blocks self-reported complete</p></div><MeButton variant="secondary" size="sm" disabled={busy} onClick={()=>void run(()=>openCourseraLink(c.courseUrl),'Link sent to your default browser.',false)}>Open course</MeButton></article>;})}
      </section>
      <section aria-label="Coursera study schedule" style={{display:'flex',flexDirection:'column',gap:10}}>
        <h2 className="type-title" style={{margin:0}}>Study schedule</h2>
        {plan.blocks.length===0&&<p className="type-caption" style={{color:'var(--ink-secondary)'}}>No study blocks scheduled yet.</p>}
        {plan.blocks.map(b=><article key={b.id} style={{padding:16,borderBottom:'1px solid var(--border-hairline)',display:'flex',flexDirection:'column',gap:10}}>
          <div style={{...row,justifyContent:'space-between'}}><div style={{minWidth:0}}><div className="type-kicker" style={{color:'var(--ink-muted)'}}>{new Date(b.startSec*1000).toLocaleString()} · {b.minutes} min</div><h3 className="type-section" style={{margin:'6px 0 0',overflowWrap:'anywhere'}}>{b.title}</h3><p className="type-caption" style={{margin:'4px 0',color:'var(--ink-secondary)'}}>{b.courseTitle} · {b.completedAtSec!==null?'Self-reported complete':'Planned'}</p></div>
          <MeButton variant="learn" size="sm" disabled={busy} onClick={()=>void run(()=>openCourseraLink(b.lessonUrl),'Link sent to your default browser.',false)}>Open lesson</MeButton></div>
          <div style={row}>
            <MeButton variant="secondary" size="sm" disabled={busy||(b.completedAtSec===null&&b.startSec>clock)} onClick={()=>void run(()=>completeCourseraBlock(b.id,b.completedAtSec===null),b.completedAtSec===null?'Study marked complete (manual, no XP).':'Study marked unfinished.')}>{b.completedAtSec!==null?'Undo completion':'Mark studied'}</MeButton>
            {b.completedAtSec===null&&<><MeButton variant="ghost" size="sm" disabled={busy} onClick={()=>edit(b)}>Reschedule</MeButton>{confirmRemove===b.id?<><MeButton variant="secondary" size="sm" disabled={busy} onClick={()=>void run(async()=>{await removeCourseraBlock(b.id);setConfirmRemove(null);if(editing===b.id)resetBlock();},'Study block removed.')}>Confirm removal</MeButton><MeButton size="sm" variant="ghost" onClick={()=>setConfirmRemove(null)}>Cancel</MeButton></>:<MeButton variant="ghost" size="sm" disabled={busy} onClick={()=>setConfirmRemove(b.id)}>Remove</MeButton>}</>}
          </div>
        </article>)}
      </section>
      <p className="type-caption" style={{color:'var(--ink-secondary)'}}>No Coursera sign-in or content is imported. Completion is your own record, not synchronized Coursera progress or verified watch time; no XP is awarded.</p>
      </>}
    </>}
  </section>;
}
