import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { MeIcon } from '../icons/MeIcon';
import { isTauriRuntime, toUserFriendlyError } from '../learn/learningApi';
import { addDays,clockValue,dateKey,dayBounds,deletePlanBlock,intersects,listPlanWindow,localDate,savePlanBlocks,setPlanCompleted,startAt,suggestions,timeLabel,weekStart,type PlanBlock,type PlanItem } from './planApi';
import './planWorkspace.css';

type View='day'|'week'|'month';
type Form={id?:string;seriesId?:string|null;title:string;category:string;date:string;time:string;duration:number;repeat:'none'|'daily'|'weekly';count:number};
const defaults=(d:Date):Form=>({title:'',category:'Personal',date:dateKey(d),time:'09:00',duration:30,repeat:'none',count:4});
const fullDate=(d:Date)=>d.toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric'});
const rangeFor=(d:Date,view:View):[Date,Date]=>{
  if(view==='day')return [addDays(d,0),addDays(d,1)];
  if(view==='week'){const start=weekStart(d);return [start,addDays(start,7)];}
  const start=weekStart(new Date(d.getFullYear(),d.getMonth(),1));return [start,addDays(start,42)];
};
const statusOf=(item:PlanItem)=>item.completed?'Completed':item.endSec<Date.now()/1000?'Overdue':item.state==='exam_ready'||item.state==='exam_active'?'Exam ready':'Scheduled';
const categoryColor=(item:PlanItem)=>item.courseId?'var(--accent-learn)':item.category.toLowerCase()==='health'?'var(--accent-complete)':'var(--ink-secondary)';

export function PlanWorkspace({initialAdd,onOpenLearning,onChanged}:{initialAdd:boolean;onOpenLearning:(courseId:string,sessionId:string,state?:string|null)=>void;onChanged:()=>void}){
  const [date,setDate]=useState(()=>new Date());
  const [view,setView]=useState<View>(initialAdd?'day':'week');
  const [items,setItems]=useState<PlanItem[]>([]);
  const [form,setForm]=useState<Form|null>(()=>initialAdd?defaults(new Date()):null);
  const [error,setError]=useState('');
  const [formError,setFormError]=useState('');
  const [alternatives,setAlternatives]=useState<string[]>([]);
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(true);
  const [confirmDelete,setConfirmDelete]=useState<PlanItem|null>(null);
  const [now,setNow]=useState(Date.now());
  const editorRef=useRef<HTMLElement>(null);
  const editorOpen=Boolean(form);
  useEffect(()=>{if(editorOpen)editorRef.current?.scrollIntoView({block:'nearest'});},[editorOpen]);
  const requestRef=useRef(0);
  const [from,to]=useMemo(()=>rangeFor(date,view),[date,view]);
  const load=useCallback(async()=>{
    const request=++requestRef.current;
    setLoading(true);setError('');
    try{
      if(!isTauriRuntime()) throw new Error('Plan requires the ME desktop application.');
      const next=await listPlanWindow(Math.floor(from.getTime()/1000),Math.floor(to.getTime()/1000));
      if(request===requestRef.current)setItems(next);
    }catch(e){if(request===requestRef.current)setError(toUserFriendlyError(e));}
    finally{if(request===requestRef.current)setLoading(false);}
  },[from,to]);
  useEffect(()=>{void load();return()=>{requestRef.current++;};},[load]);
  useEffect(()=>{const timer=window.setInterval(()=>{setNow(Date.now());},60000);return()=>window.clearInterval(timer);},[]);
  const days=useMemo(()=>Array.from({length:view==='day'?1:view==='week'?7:42},(_,i)=>addDays(from,i)),[from,view]);
  const dayItems=(d:Date)=>{const [startSec,endSec]=dayBounds(d);return items.filter(item=>intersects(item,{startSec,endSec}));};
  const conflicts=useMemo(()=>{const ids=new Set<string>();const active=items.filter(i=>!(i.courseId&&i.completed));for(let i=0;i<active.length;i++)for(let j=i+1;j<active.length&&active[j].startSec<active[i].endSec;j++)if(intersects(active[i],active[j])){ids.add(active[i].id);ids.add(active[j].id);}return ids;},[items]);
  const move=(direction:number)=>setDate(d=>view==='month'?new Date(d.getFullYear(),d.getMonth()+direction,1):addDays(d,direction*(view==='week'?7:1)));
  const openDay=(d:Date)=>{setDate(d);setView('day');};
  const openForm=(d:Date)=>{setForm(defaults(d));setFormError('');setAlternatives([]);};
  const edit=(item:PlanItem)=>{setForm({id:item.id,seriesId:item.seriesId,title:item.title,category:item.category,date:dateKey(new Date(item.startSec*1000)),time:clockValue(item.startSec),duration:Math.round((item.endSec-item.startSec)/60),repeat:'none',count:1});setFormError('');setAlternatives([]);};
  const change=(patch:Partial<Form>)=>{setForm(f=>f?{...f,...patch}:f);setFormError('');setAlternatives([]);};
  const save=async(e:React.FormEvent)=>{
    e.preventDefault();if(!form||busy)return;
    setBusy(true);setFormError('');setAlternatives([]);
    try{
      if(!form.title.trim()||!form.category.trim()||!Number.isInteger(form.duration)||form.duration<1||form.duration>1440)throw new Error('Enter a title, category and duration from 1 to 1440 minutes.');
      const count=form.id||form.repeat==='none'?1:form.count;
      if(!Number.isInteger(count)||count<1||count>52)throw new Error('Choose 1–52 occurrences.');
      const seriesId=form.seriesId??(count>1?crypto.randomUUID():null);
      const blocks:PlanBlock[]=Array.from({length:count},(_,i)=>{
        const day=addDays(localDate(form.date),i*(form.repeat==='weekly'?7:1));
        const startSec=startAt(dateKey(day),form.time);
        return {id:form.id??crypto.randomUUID(),title:form.title.trim(),category:form.category.trim(),startSec,endSec:startSec+form.duration*60,seriesId};
      });
      const existing=await listPlanWindow(blocks[0].startSec-86400,blocks[blocks.length-1].endSec+86400);
      const collision=blocks.find(block=>existing.some(item=>item.id!==block.id&&!(item.courseId&&item.completed)&&intersects(item,block)));
      if(collision){
        const clash=existing.find(item=>item.id!==collision.id&&!(item.courseId&&item.completed)&&intersects(item,collision));
        setAlternatives(suggestions(form.date,form.duration,existing,form.id));
        throw new Error('Overlaps '+(clash?.title??'another activity')+' on '+fullDate(new Date(collision.startSec*1000))+'. Learning reservations include exam time.');
      }
      await savePlanBlocks(blocks);setForm(null);setDate(localDate(form.date));onChanged();await load();
    }catch(err){setFormError(toUserFriendlyError(err));}
    finally{setBusy(false);}
  };
  const toggle=async(item:PlanItem)=>{setBusy(true);setError('');try{await setPlanCompleted(item.id,!item.completed);onChanged();await load();}catch(e){setError(toUserFriendlyError(e));}finally{setBusy(false);}};
  const remove=async()=>{if(!confirmDelete)return;setBusy(true);try{await deletePlanBlock(confirmDelete.id);setConfirmDelete(null);onChanged();await load();}catch(e){setError(toUserFriendlyError(e));}finally{setBusy(false);}};
  const heading=view==='day'?fullDate(date):view==='month'?date.toLocaleDateString('en-US',{month:'long',year:'numeric'}):from.toLocaleDateString('en-US',{month:'short',day:'numeric'})+' – '+addDays(to,-1).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
  const card=(item:PlanItem,compact=false)=>(
    <article key={item.id} className="me-plan-item" data-completed={item.completed} data-conflict={conflicts.has(item.id)} style={{'--plan-item-ink':categoryColor(item)} as React.CSSProperties}>
      <div className="me-plan-item-time">{timeLabel(item.startSec)} – {timeLabel(item.endSec)}</div>
      <strong title={item.title}>{item.title}</strong>
      <div className="me-plan-item-meta">{item.category}{item.seriesId?' · Repeats':''}{item.lectureEndSec&&item.endSec>item.lectureEndSec?' · Exam reserved':''}</div>
      <div className="me-plan-status">{conflicts.has(item.id)?'Overlap · ':''}{statusOf(item)}</div>
      {!compact&&<div className="me-plan-item-actions">
        {item.courseId&&item.sessionId?<MeButton size="sm" variant="learn" onClick={()=>onOpenLearning(item.courseId!,item.sessionId!,item.state)}>Open</MeButton>:<>
          <MeButton size="sm" variant={item.completed?'complete':'secondary'} disabled={busy} onClick={()=>void toggle(item)}>{item.completed?'Undo':'Done'}</MeButton>
          <button type="button" disabled={busy} onClick={()=>edit(item)} title="Edit or reschedule">Edit</button>
          <button type="button" disabled={busy} onClick={()=>setConfirmDelete(item)}>Delete</button>
        </>}
      </div>}
    </article>
  );
  return <div className="me-plan-workspace">
    <header className="me-today-header">
      <div><p className="type-caption" style={{margin:'0 0 7px',color:'var(--ink-muted)'}}>Calendar &amp; scheduling</p><h1 className="type-hero" style={{margin:0}}>PLAN.</h1></div>
      <MeButton icon="add" onClick={()=>openForm(date)}>ADD ACTIVITY</MeButton>
    </header>
    <div className="me-plan-toolbar">
      <div className="me-plan-nav">
        <button type="button" aria-label="Previous period" onClick={()=>move(-1)}>‹</button>
        <button type="button" aria-label="Next period" onClick={()=>move(1)}>›</button>
        <h2 className="type-workspace">{heading}</h2>
        <button type="button" onClick={()=>setDate(new Date())}>Today</button>
      </div>
      <div className="me-plan-views" role="group" aria-label="Calendar view">{(['day','week','month'] as const).map(v=><button key={v} type="button" aria-pressed={view===v} onClick={()=>setView(v)}>{v}</button>)}</div>
    </div>
    <div className="me-plan-summary"><span>{items.length} {items.length===1?'commitment':'commitments'} · {items.filter(i=>i.completed).length} completed</span><span>{new Intl.DateTimeFormat('en-US',{timeZoneName:'short'}).formatToParts(new Date()).find(p=>p.type==='timeZoneName')?.value} · Local time</span></div>
    {conflicts.size>0&&!loading&&<div className="me-plan-warning" role="status">{conflicts.size} commitments overlap. Review their times; no existing activity has been moved.</div>}
    {error&&<div className="me-plan-warning" role="alert">{error} <MeButton size="sm" variant="secondary" onClick={()=>void load()}>Retry</MeButton></div>}
    {form&&<section ref={editorRef} className="me-plan-editor" aria-label={form.id?'Edit activity':'Add activity'}>
      <div className="me-plan-editor-heading"><h2 className="type-workspace">{form.id?'Edit activity':'New activity'}</h2><MeButton variant="ghost" size="sm" onClick={()=>setForm(null)} disabled={busy}>Close</MeButton></div>
      <form onSubmit={save}>
        <label>Activity<input autoFocus required maxLength={160} value={form.title} onChange={e=>change({title:e.target.value})} placeholder="What are you planning?"/></label>
        <label>Category<input required maxLength={64} list="me-plan-categories" value={form.category} onChange={e=>change({category:e.target.value})}/><datalist id="me-plan-categories">{['Personal','Work','Learning','Health','Faith','Routine','Entertainment'].map(c=><option key={c} value={c}/>)}</datalist></label>
        <div className="me-plan-fields"><label>Date<input type="date" required value={form.date} onChange={e=>change({date:e.target.value})}/></label><label>Start time<input type="time" required value={form.time} onChange={e=>change({time:e.target.value})}/></label><label>Minutes<input type="number" min={1} max={1440} required value={form.duration} onChange={e=>change({duration:Number(e.target.value)})}/></label></div>
        {!form.id&&<div className="me-plan-fields"><label>Repeat<select value={form.repeat} onChange={e=>change({repeat:e.target.value as Form['repeat']})}><option value="none">Never</option><option value="daily">Daily</option><option value="weekly">Weekly</option></select></label>{form.repeat!=='none'&&<label>Occurrences<input type="number" min={1} max={52} value={form.count} onChange={e=>change({count:Number(e.target.value)})}/></label>}</div>}
        {form.id&&form.seriesId&&<p className="me-plan-summary">Editing this occurrence only.</p>}
        <p className="me-plan-summary">Ends: {(() => {try {return timeLabel(startAt(form.date,form.time)+form.duration*60);} catch {return 'Choose a start time';}})()}</p>
        {formError&&<p role="alert" className="me-plan-warning">{formError}</p>}
        {alternatives.length>0&&<div className="me-plan-suggestions"><span>Available on the first date:</span>{alternatives.map(time=><button key={time} type="button" onClick={()=>change({time})}>{time}</button>)}</div>}
        <div className="me-plan-editor-actions"><MeButton type="button" variant="secondary" disabled={busy} onClick={()=>setForm(null)}>Cancel</MeButton><MeButton type="submit" disabled={busy}>{busy?'Saving…':'Save activity'}</MeButton></div>
      </form>
    </section>}
    {confirmDelete&&<section className="me-plan-editor" role="alertdialog" aria-label="Delete activity"><h2 className="type-section">Delete {confirmDelete.title}?</h2><p>This occurrence will be removed. Other activities remain unchanged.</p><div className="me-plan-editor-actions"><MeButton variant="secondary" onClick={()=>setConfirmDelete(null)} disabled={busy}>Cancel</MeButton><MeButton onClick={()=>void remove()} disabled={busy}>Delete activity</MeButton></div></section>}
    {loading?<p role="status" className="me-plan-summary">Loading your schedule…</p>:view==='month'?<div className="me-plan-month">
      {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=><div key={d} className="me-plan-month-label">{d}</div>)}
      {days.map(d=>{const entries=dayItems(d);return <button key={dateKey(d)} type="button" className="me-plan-month-day" data-outside={d.getMonth()!==date.getMonth()} data-today={dateKey(d)===dateKey(new Date(now))} onClick={()=>openDay(d)}><strong>{d.getDate()}</strong>{entries.slice(0,3).map(i=><span key={i.id} className="me-plan-month-entry" style={{color:categoryColor(i)}}>{i.title}</span>)}{entries.length>3&&<small>+{entries.length-3} more</small>}</button>;})}
    </div>:<div className={view==='week'?'me-plan-week':'me-plan-day'}>
      {days.map(d=><section className="me-plan-day-column" key={dateKey(d)}>
        <div className="me-plan-day-heading"><button type="button" onClick={()=>openDay(d)} data-today={dateKey(d)===dateKey(new Date(now))}><span>{d.toLocaleDateString('en-US',{weekday:'short'})}</span><strong>{d.getDate()}</strong></button><button type="button" aria-label={'Add activity on '+fullDate(d)} onClick={()=>openForm(d)}><MeIcon name="add" size={16}/></button></div>
        {dayItems(d).length?dayItems(d).map(item=>card(item,view==='week')):<p className="me-plan-empty">No activities</p>}
        {view==='week'&&dayItems(d).length>0&&<button className="me-plan-day-detail" type="button" onClick={()=>openDay(d)}>Open day →</button>}
      </section>)}
    </div>}
  </div>;
}
