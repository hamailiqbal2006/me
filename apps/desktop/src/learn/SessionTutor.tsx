import {useEffect,useMemo,useRef,useState} from 'react';
import {identifySessionConcepts,findTeachingTopic,makeTopicQuiz,buildKnowledgeGraph,findKnowledgeTopic,explainKnowledgeClaim,buildKnowledgeQuiz,applyKnowledgeRevision,revisionTopics,extractReferenceGraph,compareReferenceClaim,relevantKnowledgeReferences,KNOWLEDGE_REFERENCE_REGISTRY,type VideoStudyMaterial,type TaughtConcept,type KnowledgeTopic,type KnowledgeClaim,type KnowledgeGraph,type RevisionRecord} from '@me/learn';
import {fetchTeachingReference,getTutorRevision,saveTutorRevision,toUserFriendlyError} from './learningApi';
import {MeButton} from '../components/primitives/BrandAndButtons';

type Topic={id:string;title:string;authored?:TaughtConcept;derived?:KnowledgeTopic};
type Question={id:string;topicId:string;prompt:string;options:string[];correctIndex:number;explanation:string;source?:string;claim?:KnowledgeClaim};
type Reference={id:string;graph?:KnowledgeGraph;error?:string};
function sourceTime(sec:number){return Math.floor(sec/60)+':'+String(Math.floor(sec%60)).padStart(2,'0');}

export function SessionTutor({material,courseTitle,sessionNumber,sessionId}:{material:readonly VideoStudyMaterial[];courseTitle:string;sessionNumber:number;sessionId:string}){
 const evidence=useMemo(()=>material.flatMap(v=>v.evidence),[material]);
 const graph=useMemo(()=>buildKnowledgeGraph(evidence),[evidence]);
 const authored=useMemo(()=>identifySessionConcepts(evidence,courseTitle),[evidence,courseTitle]);
 const topics=useMemo<Topic[]>(()=>{
  const known=authored.map(c=>({id:'known:'+c.id,title:c.title,authored:c,derived:findKnowledgeTopic(graph,c.title)}));
  const used=new Set(known.map(c=>c.derived?.id));
  return [...known,...graph.topics.filter(t=>!used.has(t.id)).map(t=>({id:'source:'+t.id,title:t.title,derived:t}))];
 },[authored,graph]);
 const [query,setQuery]=useState('');
 const [selectedId,setSelectedId]=useState<string|null>(null);
 const [notice,setNotice]=useState('');
 const [quiz,setQuiz]=useState<Question[]>([]);
 const [answers,setAnswers]=useState<Record<string,number>>({});
 const [graded,setGraded]=useState(false);
 const [grading,setGrading]=useState(false);
 const [records,setRecords]=useState<RevisionRecord[]>([]);
 const [revisionReady,setRevisionReady]=useState(false);
 const [storageNotice,setStorageNotice]=useState('');
 const [references,setReferences]=useState<Reference[]>([]);
 const [researchConflicts,setResearchConflicts]=useState<string[]>([]);
 const [researching,setResearching]=useState(false);
 const referenceCache=useRef(new Map<string,Promise<KnowledgeGraph>>());
 const request=useRef(0);
 const active=useRef(true);
 const gradeLock=useRef(false);
 const selected=topics.find(t=>t.id===selectedId);
 useEffect(()=>{active.current=true;let cancelled=false;setRevisionReady(false);void getTutorRevision(sessionId).then(raw=>{
  const value:unknown=JSON.parse(raw);
  if(!Array.isArray(value))throw new Error('Invalid revision record.');
  if(!cancelled){setRecords(value as RevisionRecord[]);setRevisionReady(true);}
 }).catch(err=>{if(!cancelled){setStorageNotice('Revision history unavailable: '+toUserFriendlyError(err));setRevisionReady(true);}});
 return()=>{cancelled=true;active.current=false;request.current++;};},[sessionId]);
 async function research(t:Topic){
  const nonce=++request.current;setReferences([]);
  const ids=relevantKnowledgeReferences(courseTitle,t.title);
  if(!ids.length){setResearching(false);return;}
  setResearching(true);
  const results=await Promise.all(ids.map(async id=>{
   try{
    let pending=referenceCache.current.get(id);
    if(!pending){pending=fetchTeachingReference(id).then(html=>extractReferenceGraph(html,id));referenceCache.current.set(id,pending);}
    return {id,graph:await pending};
   }catch(err){referenceCache.current.delete(id);return {id,error:toUserFriendlyError(err)};}
  }));
  if(active.current&&nonce===request.current){
   setReferences(results);setResearching(false);
   const opposing=t.derived?.claims.some(c=>results.some(r=>r.graph&&compareReferenceClaim(c,r.graph)==='opposite-claim'));
   if(opposing)setResearchConflicts(prev=>prev.includes(t.id)?prev:[...prev,t.id]);
  }
 }
 function choose(t:Topic){setSelectedId(t.id);setQuiz([]);setGraded(false);setNotice('');void research(t);}
 function all(){request.current++;setResearching(false);setReferences([]);setSelectedId(null);setQuiz([]);setGraded(false);setNotice('');}
 function lookup(input:string):Topic|undefined{
  const known=findTeachingTopic(authored,input);
  const derived=findKnowledgeTopic(graph,input);
  const found=derived&&(!known||derived.title.length>known.title.length)?topics.find(t=>t.derived?.id===derived.id):known?topics.find(t=>t.authored?.id===known.id):undefined;
  return found;
 }
 function questionsFor(t:Topic,seed:number):Question[]{
  // A detected source contradiction disables the associated topic quiz.
  if(t.derived?.conflicts.length||researchConflicts.includes(t.id))return [];
  if(t.authored)return makeTopicQuiz(authored,t.authored.id,seed).map(q=>({...q,id:t.id+':'+q.id,topicId:t.id}));
  if(!t.derived)return [];
  return buildKnowledgeQuiz(graph,t.derived.id,seed).map(q=>({...q,id:t.id+':'+q.id,topicId:t.id}));
 }
 function startQuiz(t?:Topic,weak=false){
  if(grading||!revisionReady||researching)return;
  const seed=Math.floor(Math.random()*2147483647);
  const selectedTopics=t?[t]:weak?revisionTopics(records).flatMap(id=>topics.filter(x=>x.id===id)):topics;
  const questions=selectedTopics.flatMap((x,i)=>questionsFor(x,seed+i)).slice(0,30);
  setQuiz(questions);setAnswers({});setGraded(false);setNotice(questions.length?'':'Not enough comparable, supported facts for a reliable four-option quiz. No questions were invented.');
 }
 function ask(){
  if(grading)return;
  const input=query.trim();if(!input)return;
  setNotice('');
  if(/\b(?:quiz|test|exam|revise|revision)\b/i.test(input)){
   if(/\b(?:weak|mistakes|incorrect|revision|revise)\b/i.test(input)){startQuiz(undefined,true);return;}
   if(/\bthis session\b/i.test(input)){startQuiz();return;}
   if(/\bthis topic\b/i.test(input)){if(selected)startQuiz(selected);else setNotice('Select a topic first.');return;}
   const found=lookup(input);if(found){setSelectedId(found.id);startQuiz(found);return;}
   if(/^(?:now )?(?:take (?:an? |my )?(?:exam|test|quiz)|test me|quiz me)[.!]?$/i.test(input)){startQuiz(selected);return;}
   setNotice('Choose a recognized or source-derived topic for the quiz.');return;
  }
  if(/^(?:explain )?(?:this )?session(?: \d+)?[.!]?$/i.test(input)){all();return;}
  if(/^(?:explain|teach me) (?:it|this|this topic)(?: (?:simply|again|in simple english|like (?:a kid|a child)))?[.!]?$/i.test(input)){if(selected)choose(selected);else setNotice('Select a topic first.');return;}
  const found=lookup(input);if(found)choose(found);else setNotice('No supported evidence for this topic was found in this session. Import more authorized material or select a topic below.');
 }
 async function grade(){
  if(gradeLock.current||graded||!quiz.length||Object.keys(answers).length!==quiz.length)return;
  gradeLock.current=true;setGrading(true);
  // Only practice history is updated. No graded course exam, progress or XP.
  const next=applyKnowledgeRevision(records,quiz,answers,new Date().toISOString());
  setRecords(next);setGraded(true);
  try{await saveTutorRevision(sessionId,JSON.stringify(next));if(active.current)setStorageNotice('Practice history saved.');}
  catch(err){if(active.current)setStorageNotice('Practice graded, but history could not be saved: '+toUserFriendlyError(err));}
  finally{gradeLock.current=false;if(active.current)setGrading(false);}
 }
 const score=quiz.filter(q=>answers[q.id]===q.correctIndex).length;
 const show=selected?[selected]:topics;
 return <section style={{display:'grid',gap:14}} aria-label="ME teaching engine">
  <div className="type-kicker" style={{color:'var(--accent-learn)'}}>ME INTELLIGENCE · SESSION {sessionNumber}</div>
  <h2 className="type-wordmark" style={{margin:0}}>Understand it.</h2>
  <form onSubmit={e=>{e.preventDefault();ask();}} style={{display:'flex',gap:8,flexWrap:'wrap'}}>
   <input aria-label="Ask ME about this session" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Explain a topic, or test me…" style={{flex:'1 1 220px',minWidth:0,padding:12,borderRadius:10,background:'var(--surface-sunken)',color:'var(--ink-primary)',border:'1px solid var(--border-hairline)'}}/>
   <button type="submit" className="me-tutor-ask" disabled={grading}>Ask ME</button>
  </form>
  {notice&&<p role="status">{notice}</p>}
  {!topics.length?<p>No reliable concepts were extracted from available material. This does not mean the lecture has nothing important.</p>:<>
   <div className="type-caption" style={{color:'var(--ink-secondary)'}}>{topics.length} topics · {graph.totalSentences-graph.unparsedSentences} of {graph.totalSentences} source sentences parsed. Unparsed material is not considered covered.</div>
   <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
    <MeButton variant={!selected?'learn':'secondary'} size="sm" disabled={grading} onClick={all}>All topics</MeButton>
    {topics.map(t=><MeButton key={t.id} variant={selectedId===t.id?'learn':'secondary'} size="sm" disabled={grading} onClick={()=>choose(t)}>{t.title}</MeButton>)}
   </div>
   {!quiz.length&&<>
    {!selected&&<article><strong>Session overview</strong><p>Here are the main ideas ME could establish from this session. Select any topic to understand it in more detail.</p><ul style={{margin:0,paddingLeft:18,display:'grid',gap:6}}>{topics.filter(t=>!t.derived?.conflicts.length).slice(0,5).map(t=><li key={t.id}>{t.authored?.simple??(t.derived?.claims[0]?explainKnowledgeClaim(t.derived.claims[0]):t.title)}</li>)}</ul>{topics.length>5&&<small>More concepts are explained individually below.</small>}</article>}
    {show.map(t=><article key={t.id}>
     <h3 style={{margin:0}}>{t.title}</h3>
     {t.authored?<><p>{t.authored.simple}</p><p><strong>Example: </strong>{t.authored.example}</p><p><strong>Remember: </strong>{t.authored.remember}</p>{t.authored.formula&&<code>{t.authored.formula}</code>}<small>Authored teaching reference: {t.authored.source}</small></>:<small>Source-derived explanation · not independently verified</small>}
     {t.derived?.claims.map(c=><div key={c.id}><p>{explainKnowledgeClaim(c)}</p><details><summary className="type-caption">Lecture evidence · {sourceTime(c.evidence.startSec)}</summary><p>{c.evidence.text}</p></details></div>)}
     {t.derived?.conflicts.length? <div role="alert" style={{color:'var(--me-vermilion)'}}>The lecture material contains opposing claims. These are excluded from quizzes.<details><summary>Review evidence</summary>{t.derived.conflicts.map(c=><p key={c.id}>{c.evidence.text}</p>)}</details></div>:null}
     {t.derived?.relatedIds.length? <small>Related topics: {t.derived.relatedIds.join(', ')}</small>:null}
     {!selected&&<MeButton variant="ghost" size="sm" onClick={()=>choose(t)}>Explain topic</MeButton>}
    </article>)}
    {selected&&<article><strong>Trusted references</strong>{researching?<p role="status">Checking official sources…</p>:!references.length?<p>No matching source is registered for this subject.</p>:references.map(r=><div key={r.id}><small style={{overflowWrap:'anywhere'}}>{KNOWLEDGE_REFERENCE_REGISTRY[r.id]}</small>{r.error?<p>Reference unavailable.</p>:<><p>Official page retrieved. Exact claim comparison only; no general semantic verification.</p>{selected.derived?.claims.map(c=><small key={c.id} style={{display:'block'}}>{c.subject} · {c.relation}: {r.graph?compareReferenceClaim(c,r.graph):'not-established'}</small>)}{r.graph?.topics.filter(t=>t.id===selected.derived?.id||t.title.toLowerCase()===selected.title.toLowerCase()).flatMap(t=>t.claims).slice(0,3).map(c=><p key={c.id}>{explainKnowledgeClaim(c)}</p>)}</>}</div>)}{researchConflicts.includes(selected.id)&&<p role="alert" style={{color:'var(--me-vermilion)'}}>An opposing claim was found in a registered reference. Practice questions for this topic are blocked until the material is reviewed.</p>}<MeButton variant="secondary" size="sm" disabled={researching} onClick={()=>void research(selected)}>Check sources again</MeButton></article>}
    <MeButton variant="learn" disabled={!revisionReady||researching||Boolean(selected&&researchConflicts.includes(selected.id))} onClick={()=>startQuiz(selected)}>{selected?'Test me on this topic':'Test me on this session'}</MeButton>
    {revisionTopics(records).some(id=>topics.some(t=>t.id===id))&&<MeButton variant="secondary" onClick={()=>startQuiz(undefined,true)}>Revise weak topics</MeButton>}
   </>}
   {quiz.length>0&&<div style={{display:'grid',gap:12}}><strong>Practice quiz · {quiz.length} questions · no XP</strong>{quiz.map((q,i)=><article key={q.id}><strong>{i+1}. {q.prompt}</strong>{q.options.map((o,j)=><button type="button" key={j} disabled={graded||grading} aria-pressed={answers[q.id]===j} onClick={()=>setAnswers(a=>({...a,[q.id]:j}))} className="me-tutor-option" style={{borderColor:graded&&j===q.correctIndex?'var(--me-mineral)':answers[q.id]===j?'var(--accent-learn)':'var(--border-hairline)'}}>{String.fromCharCode(65+j)}. {o}</button>)}{graded&&<><p>{q.explanation}</p>{q.claim&&<small>Lecture evidence · {sourceTime(q.claim.evidence.startSec)}</small>}{q.source&&<small>{q.source}</small>}</>}</article>)}
    {graded?<><strong role="status">{score} / {quiz.length} correct · {Math.round(score/quiz.length*100)}%</strong><MeButton variant="secondary" disabled={grading} onClick={()=>setQuiz([])}>Back to explanations</MeButton>{revisionTopics(records).length>0&&<MeButton variant="learn" disabled={grading} onClick={()=>startQuiz(undefined,true)}>Revise weak topics</MeButton>}</>:<MeButton variant="learn" disabled={grading||!revisionReady||Object.keys(answers).length!==quiz.length} onClick={()=>void grade()}>Grade quiz</MeButton>}</div>}
  </>}
  {storageNotice&&<small role="status">{storageNotice}</small>}
 </section>;
}
