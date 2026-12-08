import {useEffect,useState} from 'react';
import type {LearningCourseAggregate,LearningContentReference} from '@me/contracts';
import {buildSessionStudyMaterial,formatSecondsClock,parseTranscriptContent,type VideoStudyMaterial} from '@me/learn';
import {MeButton} from '../components/primitives/BrandAndButtons';
import {createLearningId,getSessionIntelligenceBundle,getCourseAggregate,saveCourseTranscriptBundle,upsertCourseContentRef,deleteCourseContentRef,toUserFriendlyError} from './learningApi';
import './learnStudio.css';
import {SessionTutor} from './SessionTutor';

export function StudyMaterialPanel({course,sessionId,onClose,onChanged}:{course:LearningCourseAggregate;sessionId?:string;onClose?:()=>void;onChanged?:()=>void|Promise<void>}) {
 const [chosen,setChosen]=useState(sessionId??course.sessions[0]?.id??'');
 const session=course.sessions.find(s=>s.id===chosen);
 const [material,setMaterial]=useState<VideoStudyMaterial[]>([]);
 const [notes,setNotes]=useState<LearningContentReference[]>([]);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [revision,setRevision]=useState(0);
 const [note,setNote]=useState('');
 const [editId,setEditId]=useState<string|undefined>();
 const [videoId,setVideoId]=useState('');
 const [attach,setAttach]=useState(false);
 const [raw,setRaw]=useState('');
 useEffect(()=>{
  setNote('');setEditId(undefined);setRaw('');setAttach(false);
  setVideoId(session?.segments[0]?.sourceVideoId??'');
 },[chosen,course.id]);
 useEffect(()=>{
  let cancelled=false;setLoading(true);setMaterial([]);setNotes([]);setError('');
  if(!session){setLoading(false);return;}
  void Promise.all([getSessionIntelligenceBundle(course.id,session.id),getCourseAggregate(course.id)]).then(([bundle,fresh])=>{
   if(cancelled)return;
   setMaterial(buildSessionStudyMaterial(session,bundle.entries,bundle.compilationMappings));
   setNotes(fresh.notes.filter(n=>n.sessionId===session.id&&n.sourceKind==='user_notes'));
  }).catch(e=>{if(!cancelled)setError(toUserFriendlyError(e));}).finally(()=>{if(!cancelled)setLoading(false);});
  return ()=>{cancelled=true;};
 },[course.id,session,revision]);
 async function saveNote(){if(!session||busy||!note.trim())return;setBusy(true);setError('');try{
  await upsertCourseContentRef({id:editId,courseId:course.id,sessionId:session.id,sourceKind:'user_notes',title:'Session '+session.sessionNumber+' note',contentText:note.trim()});
  setNote('');setEditId(undefined);setRevision(v=>v+1);await onChanged?.();
 }catch(e){setError(toUserFriendlyError(e));}finally{setBusy(false);}}
 async function remove(id:string){if(busy)return;setBusy(true);try{await deleteCourseContentRef(id);setRevision(v=>v+1);await onChanged?.();}catch(e){setError(toUserFriendlyError(e));}finally{setBusy(false);}}
 async function importText(text:string,label:string){if(busy||!session)return;setBusy(true);setError('');try{
  const video=course.videos.find(v=>v.id===videoId);if(!video)throw new Error('Choose a source video.');
  const id=createLearningId('trsrc');const parsed=parseTranscriptContent({rawText:text,courseId:course.id,sourceId:id,sourceVideoId:video.id,videoId:video.videoId,videoDurationSec:video.durationSec});
  if(!parsed.entries.length)throw new Error('No timestamped captions found. Use SRT, VTT or timestamped text.');
  await saveCourseTranscriptBundle({id,courseId:course.id,sourceKind:parsed.sourceKind,languageCode:'en',label,entryCount:parsed.entries.length,coveredSec:parsed.coveredSec,createdAtUtc:new Date().toISOString()},parsed.entries);
  setAttach(false);setRaw('');setRevision(v=>v+1);await onChanged?.();
 }catch(e){setError(toUserFriendlyError(e));}finally{setBusy(false);}}
 return <section className="me-study-material" data-testid="study-material-panel">
  <div className="me-schedule-row"><h2 className="type-title" style={{margin:0}}>Study material.</h2>{onClose&&<MeButton variant="ghost" size="sm" onClick={onClose}>Close</MeButton>}</div>
  <select aria-label="Study material session" disabled={busy} value={chosen} onChange={e=>setChosen(e.target.value)}>{course.sessions.map(s=><option key={s.id} value={s.id}>Session {s.sessionNumber} · {s.scheduledDateLocal}</option>)}</select>
  <div className="type-caption" style={{color:'var(--ink-secondary)'}}>Beginner-friendly explanations of recognized topics. Personal notes stay separate.</div>
  {loading?<span role="status">Reading saved material…</span>:<>
   <SessionTutor key={chosen+':'+revision} material={material} courseTitle={course.title} sessionNumber={session?.sessionNumber??1} sessionId={chosen}/>
   {material.map(v=><article key={v.sourceVideoId}><strong>{v.title}</strong>{!v.sourceAvailable?<p className="type-caption">Lecture material unavailable. Attach an authorized transcript.</p>:<details><summary>Source formulas and shortcuts</summary>{(['formulas','shortcuts'] as const).map(key=><div key={key}><div className="type-kicker" style={{color:'var(--accent-learn)',margin:'8px 0'}}>{key==='formulas'?'Formulas':'Shortcuts / commands'}</div>{v[key].length?<ul>{v[key].map((h,i)=><li key={i}>{h.text} <small>({formatSecondsClock(h.startSec)})</small></li>)}</ul>:<p className="type-caption">None identified in the available material.</p>}</div>)}</details>}</article>)}
  </>}
  <MeButton variant="secondary" size="sm" onClick={()=>setAttach(v=>!v)}>{attach?'Hide import':'Add lecture material'}</MeButton>
  {attach&&<div style={{display:'grid',gap:8}}><select aria-label="Transcript video" value={videoId} onChange={e=>setVideoId(e.target.value)}>{course.videos.filter(v=>session?.segments.some(s=>s.sourceVideoId===v.id)).map(v=><option key={v.id} value={v.id}>{v.title}</option>)}</select><input aria-label="Upload authorized transcript" type="file" accept=".srt,.vtt,.txt" disabled={busy} onChange={e=>{const f=e.target.files?.[0];if(f)void f.text().then(t=>importText(t,f.name)).catch(x=>setError(toUserFriendlyError(x)));}}/><textarea rows={3} placeholder="Or paste timestamped transcript text" value={raw} onChange={e=>setRaw(e.target.value)}/><MeButton variant="learn" size="sm" disabled={busy||!raw.trim()} onClick={()=>void importText(raw,'Pasted transcript')}>Save material</MeButton></div>}
  <article><strong>My notes</strong><textarea rows={3} placeholder="Add your own notes…" value={note} onChange={e=>setNote(e.target.value)}/><div className="me-schedule-row"><MeButton variant="learn" size="sm" disabled={busy||!note.trim()} onClick={()=>void saveNote()}>{editId?'Update note':'Save note'}</MeButton>{editId&&<MeButton variant="ghost" size="sm" onClick={()=>{setNote('');setEditId(undefined);}}>Cancel edit</MeButton>}</div>{notes.map(n=><div key={n.id} style={{borderTop:'1px solid var(--border-hairline)',paddingTop:8}}><p style={{whiteSpace:'pre-wrap'}}>{n.contentText}</p><div style={{display:'flex',gap:8}}><MeButton variant="ghost" size="sm" disabled={busy} onClick={()=>{setNote(n.contentText);setEditId(n.id);}}>Edit</MeButton><MeButton variant="ghost" size="sm" disabled={busy} onClick={()=>void remove(n.id)}>Remove</MeButton></div></div>)}</article>
  {error&&<div role="alert" style={{color:'var(--me-vermilion)'}}>{error}</div>}
 </section>;
}
