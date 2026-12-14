import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { MeIcon } from '../icons/MeIcon';
import { isTauriRuntime, toUserFriendlyError } from '../learn/learningApi';
import { addDays,clockValue,dateKey,dayBounds,deletePlanBlock,intersects,listPlanWindow,localDate,savePlanBlocks,setPlanCompleted,startAt,suggestions,timeLabel,weekStart,type PlanBlock,type PlanItem } from './planApi';
import './planWorkspace.css';

type View='day'|'week'|'month';
type Form={id?:string;seriesId?:string|null;title:string;category:string;date:string;time:string;duration:number;repeat:'none'|'daily'|'weekly';count:number};
type EventGroup={startSec:number;endSec:number;items:PlanItem[]};
const defaults=(d:Date):Form=>({title:'',category:'Personal',date:dateKey(d),time:'09:00',duration:30,repeat:'none',count:4});
const fullDate=(d:Date)=>d.toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric'});
const rangeFor=(d:Date,view:View):[Date,Date]=>{
  if(view==='day')return [addDays(d,0),addDays(d,1)];
  if(view==='week'){const start=weekStart(d);return [start,addDays(start,7)];}
  const start=weekStart(new Date(d.getFullYear(),d.getMonth(),1));return [start,addDays(start,42)];
};
function groupOverlaps(items:PlanItem[]):EventGroup[]{
  const sorted=[...items].sort((a,b)=>a.startSec-b.startSec||a.endSec-b.endSec);
  const groups:EventGroup[]=[];
  for(const item of sorted){
    const current=groups[groups.length-1];
    if(current&&item.startSec<current.endSec){
      current.items.push(item);
      current.endSec=Math.max(current.endSec,item.endSec);
    }else groups.push({startSec:item.startSec,endSec:item.endSec,items:[item]});
  }
  return groups;
}
const statusOf=(item:PlanItem,now:number)=>{
  if(item.completed||item.state==='completed')return 'Completed';
  if(item.state==='missed')return 'Missed';
  if(item.state==='in_progress')return 'In progress';
  if(item.state==='exam_ready'||item.state==='exam_active'||item.state==='content_complete')return 'Exam ready';
  return item.endSec*1000<now?'Overdue':'Scheduled';
};
const isExamReserved=(item:PlanItem)=>Boolean(item.lectureEndSec&&item.endSec>item.lectureEndSec);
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
  const [expandedDays,setExpandedDays]=useState<Set<string>>(()=>new Set([dateKey(new Date())]));
  const editorRef=useRef<HTMLElement>(null);
  const requestRef=useRef(0);
  const [from,to]=useMemo(()=>rangeFor(date,view),[date,view]);
  const load=useCallback(async()=>{
    const request=++requestRef.current;
    setLoading(true);setError('');
    try{
      if(!isTauriRuntime())throw new Error('Plan requires the ME desktop application.');
      const next=await listPlanWindow(Math.floor(from.getTime()/1000),Math.floor(to.getTime()/1000));
      if(request===requestRef.current)setItems(next);
    }catch(e){if(request===requestRef.current)setError(toUserFriendlyError(e));}
    finally{if(request===requestRef.current)setLoading(false);}
  },[from,to]);
  useEffect(()=>{void load();return()=>{requestRef.current++;};},[load]);
  useEffect(()=>{const timer=window.setInterval(()=>setNow(Date.now()),60000);return()=>window.clearInterval(timer);},[]);
  useEffect(()=>{
    if(form)editorRef.current?.focus();
  },[form]);
  const days=useMemo(()=>Array.from({length:view==='day'?1:view==='week'?7:42},(_,i)=>addDays(from,i)),[from,view]);
  const groupsByDay=useMemo(()=>{
    const result=new Map<string,EventGroup[]>();
    for(const day of days){
      const [startSec,endSec]=dayBounds(day);
      result.set(dateKey(day),groupOverlaps(items.filter(item=>intersects(item,{startSec,endSec}))));
    }
    return result;
  },[days,items]);
  const allGroups=useMemo(()=>Array.from(groupsByDay.values()).flat(),[groupsByDay]);
  const overlappingGroups=allGroups.filter(group=>group.items.length>1);
  const overlapIds=useMemo(()=>new Set(overlappingGroups.flatMap(group=>group.items.map(item=>item.id))),[overlappingGroups]);
  const overlapEventCount=new Set(overlappingGroups.flatMap(group=>group.items.map(item=>item.id))).size;
  const completedCount=items.filter(item=>item.completed||item.state==='completed').length;
  const learningCourseCount=new Set(items.map(item=>item.courseId).filter(Boolean)).size;
  useEffect(()=>{
    setExpandedDays(previous=>{
      if(days.some(day=>previous.has(dateKey(day))))return previous;
      const todayKey=dateKey(new Date());
      const preferred=days.find(day=>dateKey(day)===todayKey)??days[0];
      return new Set(preferred?[dateKey(preferred)]:[]);
    });
  },[days]);
  const move=(direction:number)=>setDate(d=>view==='month'?new Date(d.getFullYear(),d.getMonth()+direction,1):addDays(d,direction*(view==='week'?7:1)));
  const openDay=(d:Date)=>{setDate(d);setView('day');};
  const openForm=(d:Date)=>{setDate(d);setForm(defaults(d));setFormError('');setAlternatives([]);};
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
  const dayItems=(day:Date)=>groupsByDay.get(dateKey(day))??[];
  const toggleDay=(key:string)=>setExpandedDays(previous=>{const next=new Set(previous);if(next.has(key))next.delete(key);else next.add(key);return next;});
  const renderEvent=(item:PlanItem)=>(
    <div key={item.id} className="me-plan-event-row" data-completed={item.completed||item.state==='completed'} data-conflict={overlapIds.has(item.id)}>
      <div className="me-plan-event-time"><strong>{timeLabel(item.startSec)}</strong><span>to {timeLabel(item.endSec)}</span></div>
      <div className="me-plan-event-main">
        <div className="me-plan-event-titleline">
          <span className="me-plan-kind" data-kind={item.courseId?'learning':'personal'}>{item.courseId?'LEARN':item.category.toUpperCase()}</span>
          <strong>{item.title}</strong>
        </div>
        <div className="me-plan-event-subtitle">{item.courseId?(isExamReserved(item)?'Study session · exam time reserved':'Learning session'):(item.category+' activity')}</div>
      </div>
      <div className="me-plan-event-end">
        <span className="me-plan-event-status" data-status={statusOf(item,now).toLowerCase().replaceAll(' ','-')}>{statusOf(item,now)}</span>
        {item.courseId&&item.sessionId?
          <button type="button" className="me-plan-action-link" onClick={()=>onOpenLearning(item.courseId!,item.sessionId!,item.state)}>Open session <span aria-hidden="true">↗</span></button>:
          <div className="me-plan-event-actions">
            <button type="button" disabled={busy} onClick={()=>void toggle(item)}>{item.completed?'Undo':'Done'}</button>
            <button type="button" disabled={busy} onClick={()=>edit(item)}>Edit</button>
            <button type="button" disabled={busy} onClick={()=>setConfirmDelete(item)}>Delete</button>
          </div>}
      </div>
    </div>
  );
  const renderGroups=(day:Date)=>{
    const groups=dayItems(day);
    if(!groups.length)return <div className="me-plan-clear-day"><MeIcon name="complete" size={16}/> Nothing scheduled. Keep this space open.</div>;
    return <div className="me-plan-event-list">{groups.map(group=>group.items.length>1?
      <section className="me-plan-conflict-group" key={group.items.map(item=>item.id).join(':')}>
        <div className="me-plan-conflict-heading"><MeIcon name="alert" size={15}/><strong>{group.items.length} overlapping commitments</strong><span>{timeLabel(group.startSec)} – {timeLabel(group.endSec)}</span></div>
        {group.items.map(renderEvent)}
      </section>:
      <div className="me-plan-single-slot" key={group.items[0].id}>{renderEvent(group.items[0])}</div>
    )}</div>;
  };
  const renderWeekDay=(day:Date)=>{
    const key=dateKey(day),groups=dayItems(day),events=groups.flatMap(group=>group.items);
    const conflicts=groups.filter(group=>group.items.length>1).length;
    const completed=events.filter(item=>item.completed||item.state==='completed').length;
    const expanded=expandedDays.has(key);
    const isToday=key===dateKey(new Date(now));
    return <section className="me-plan-week-day" key={key} data-today={isToday} data-expanded={expanded}>
      <div className="me-plan-week-day-heading">
        <button type="button" className="me-plan-week-day-toggle" aria-expanded={expanded} onClick={()=>toggleDay(key)}>
          <span className="me-plan-week-day-date"><span>{day.toLocaleDateString('en-US',{weekday:'short'})}</span><strong>{day.getDate()}</strong></span>
          <span className="me-plan-week-day-copy"><strong>{day.toLocaleDateString('en-US',{month:'long',day:'numeric'})}{isToday?' · Today':''}</strong><span>{events.length} {events.length===1?'commitment':'commitments'} · {completed} completed{conflicts? ' · '+conflicts+' overlapping '+(conflicts===1?'slot':'slots'):''}</span></span>
          <span className="me-plan-week-day-chevron"><MeIcon name={expanded?'collapse':'expand'} size={17}/></span>
        </button>
        <button type="button" className="me-plan-add-day" aria-label={'Add activity on '+fullDate(day)} title="Add activity on this day" onClick={()=>openForm(day)}><MeIcon name="add" size={16}/></button>
      </div>
      {expanded&&<div className="me-plan-week-day-content">{renderGroups(day)}</div>}
    </section>;
  };
  const monthDays=days;
  const renderMonthDay=(day:Date)=>{
    const key=dateKey(day),groups=dayItems(day),events=groups.flatMap(group=>group.items);
    const conflicts=groups.filter(group=>group.items.length>1).length;
    const dots=[...new Set(events.map(item=>item.courseId?'learning':item.category.toLowerCase()))].slice(0,4);
    return <button key={key} type="button" className="me-plan-month-day" data-outside={day.getMonth()!==date.getMonth()} data-today={key===dateKey(new Date(now))} onClick={()=>openDay(day)} aria-label={fullDate(day)+', '+events.length+' commitments'+(conflicts?', '+conflicts+' overlapping slots':'')}>
      <span className="me-plan-month-date">{day.getDate()}</span>
      {events.length>0&&<span className="me-plan-month-count">{events.length} {events.length===1?'item':'items'}</span>}
      <span className="me-plan-month-dots">{dots.map(dot=><i key={dot} data-kind={dot} />)}</span>
      {conflicts>0&&<span className="me-plan-month-conflict">{conflicts} conflict{conflicts===1?'':'s'}</span>}
    </button>;
  };
  return <div className="me-plan-workspace">
    <header className="me-plan-page-header">
      <div><p className="me-plan-eyebrow">YOUR TIME, IN ONE PLACE</p><h1 className="me-plan-page-title">Plan<span>.</span></h1><p className="me-plan-page-subtitle">A clear view of your learning, routines and commitments.</p></div>
      <MeButton icon="add" onClick={()=>openForm(date)}>Add activity</MeButton>
    </header>
    <div className="me-plan-toolbar">
      <div className="me-plan-nav">
        <button type="button" aria-label="Previous period" onClick={()=>move(-1)}><MeIcon name="previous" size={15}/></button>
        <button type="button" aria-label="Next period" onClick={()=>move(1)}><MeIcon name="next" size={15}/></button>
        <h2 className="type-workspace">{heading}</h2>
        <button type="button" className="me-plan-today-button" onClick={()=>setDate(new Date())}>Today</button>
      </div>
      <div className="me-plan-views" role="group" aria-label="Calendar view">{(['day','week','month'] as const).map(v=><button key={v} type="button" aria-pressed={view===v} onClick={()=>setView(v)}>{v}</button>)}</div>
    </div>
    <div className="me-plan-summary">
      <span><strong>{items.length}</strong> scheduled · <strong>{learningCourseCount}</strong> learning courses · <strong>{completedCount}</strong> completed</span>
      <span>{new Intl.DateTimeFormat('en-US',{timeZoneName:'short'}).formatToParts(new Date()).find(p=>p.type==='timeZoneName')?.value} · Local time</span>
    </div>
    {overlappingGroups.length>0&&!loading&&<div className="me-plan-overlap-notice"><MeIcon name="alert" size={15}/><span><strong>{overlappingGroups.length} overlapping time slots</strong> · {overlapEventCount} commitments are involved. They are grouped below; nothing has been moved.</span></div>}
    {error&&<div className="me-plan-error" role="alert">{error}<MeButton size="sm" variant="secondary" onClick={()=>void load()}>Retry</MeButton></div>}
    <main className="me-plan-calendar" aria-label={view+' calendar'}>
      <div className="me-plan-calendar-heading"><div><span>{view==='week'?'WEEK OVERVIEW':view==='day'?'DAILY AGENDA':'MONTH OVERVIEW'}</span><strong>{view==='week'?'Select a day to see its time slots':view==='day'?'Your commitments, in time order':'Select a date to open its agenda'}</strong></div>{view==='week'&&<button type="button" onClick={()=>setExpandedDays(new Set(days.map(day=>dateKey(day))))}>Expand all days</button>}</div>
      {loading?<div className="me-plan-loading" role="status">Loading your schedule…</div>:view==='month'?
        <div className="me-plan-month">
          {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(day=><div key={day} className="me-plan-month-label">{day}</div>)}
          {monthDays.map(renderMonthDay)}
        </div>:view==='week'?
          <div className="me-plan-week-list">{days.map(renderWeekDay)}</div>:
          <div className="me-plan-day-agenda">
            <div className="me-plan-day-intro"><div><span>{date.toLocaleDateString('en-US',{weekday:'long'}).toUpperCase()}</span><strong>{date.toLocaleDateString('en-US',{month:'long',day:'numeric'})}</strong></div><span>{dayItems(date).flatMap(group=>group.items).length} scheduled</span></div>
            {renderGroups(date)}
          </div>}
    </main>
    {form&&<div className="me-plan-modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)setForm(null);}}>
      <section ref={editorRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="me-plan-form-title" className="me-plan-editor">
        <div className="me-plan-editor-heading"><div><p className="me-plan-eyebrow">MAKE TIME FOR WHAT MATTERS</p><h2 id="me-plan-form-title" className="type-workspace">{form.id?'Edit activity':'New activity'}</h2></div><MeButton variant="ghost" size="sm" onClick={()=>setForm(null)} disabled={busy}>Close</MeButton></div>
        <form onSubmit={save}>
          <label>Activity<input autoFocus required maxLength={160} value={form.title} onChange={e=>change({title:e.target.value})} placeholder="What are you planning?"/></label>
          <label>Category<input required maxLength={64} list="me-plan-categories" value={form.category} onChange={e=>change({category:e.target.value})}/><datalist id="me-plan-categories">{['Personal','Work','Learning','Health','Faith','Routine','Entertainment'].map(category=><option key={category} value={category}/>)}</datalist></label>
          <div className="me-plan-fields"><label>Date<input type="date" required value={form.date} onChange={e=>change({date:e.target.value})}/></label><label>Start time<input type="time" required value={form.time} onChange={e=>change({time:e.target.value})}/></label><label>Duration (minutes)<input type="number" min={1} max={1440} required value={form.duration} onChange={e=>change({duration:Number(e.target.value)})}/></label></div>
          {!form.id&&<div className="me-plan-fields"><label>Repeat<select value={form.repeat} onChange={e=>change({repeat:e.target.value as Form['repeat']})}><option value="none">Does not repeat</option><option value="daily">Every day</option><option value="weekly">Every week</option></select></label>{form.repeat!=='none'&&<label>Number of occurrences<input type="number" min={1} max={52} value={form.count} onChange={e=>change({count:Number(e.target.value)})}/></label>}</div>}
          {form.id&&form.seriesId&&<p className="me-plan-field-hint">This edits this occurrence only. Other dates in the series stay unchanged.</p>}
          <p className="me-plan-field-hint">Ends at {(()=>{try{return timeLabel(startAt(form.date,form.time)+form.duration*60);}catch{return '—';}})()}</p>
          {formError&&<p role="alert" className="me-plan-error">{formError}</p>}
          {alternatives.length>0&&<div className="me-plan-suggestions"><span>Available times:</span>{alternatives.map(time=><button key={time} type="button" onClick={()=>change({time})}>{time}</button>)}</div>}
          <div className="me-plan-editor-actions"><MeButton type="button" variant="secondary" disabled={busy} onClick={()=>setForm(null)}>Cancel</MeButton><MeButton type="submit" disabled={busy}>{busy?'Saving…':'Save activity'}</MeButton></div>
        </form>
      </section>
    </div>}
    {confirmDelete&&<div className="me-plan-modal-backdrop"><section className="me-plan-editor" role="alertdialog" aria-labelledby="me-plan-delete-title" aria-modal="true"><p className="me-plan-eyebrow">REMOVE COMMITMENT</p><h2 id="me-plan-delete-title" className="type-workspace">Delete {confirmDelete.title}?</h2><p className="me-plan-field-hint">Only this occurrence will be removed. Other activities remain unchanged.</p><div className="me-plan-editor-actions"><MeButton variant="secondary" onClick={()=>setConfirmDelete(null)} disabled={busy}>Cancel</MeButton><MeButton onClick={()=>void remove()} disabled={busy}>Delete activity</MeButton></div></section></div>}
  </div>;
}
