import {useEffect,useMemo,useRef,useState} from 'react';
import {identifySessionConcepts,findTeachingTopic,teachingReferenceId,makeTopicQuiz,gradeTopicQuiz,type VideoStudyMaterial,type TopicQuestion,type TaughtConcept} from '@me/learn';
import {fetchTeachingReference} from './learningApi';
import {MeButton} from '../components/primitives/BrandAndButtons';
export function SessionTutor({material,courseTitle,sessionNumber}:{material:readonly VideoStudyMaterial[];courseTitle:string;sessionNumber:number}){
 const concepts=useMemo(()=>identifySessionConcepts(material.flatMap(v=>v.evidence),courseTitle),[material,courseTitle]);
 const [query,setQuery]=useState('');
 const [topic,setTopic]=useState<TaughtConcept|null>(null);
 const [notice,setNotice]=useState('');
 const [quiz,setQuiz]=useState<TopicQuestion[]>([]);
 const [answers,setAnswers]=useState<Record<string,number>>({});
 const [graded,setGraded]=useState(false);
 const [references,setReferences]=useState<Record<string,{status:string;excerpt?:string}>>({});
 const referenceCache=useRef(new Map<string,Promise<string>>());
 const active=useRef(true);
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 async function loadReference(c:TaughtConcept){const id=teachingReferenceId(c.source);if(!id)return;setReferences(prev=>({...prev,[c.id]:{status:'Checking official reference…'}}));try{let pending=referenceCache.current.get(id);if(!pending){pending=fetchTeachingReference(id);referenceCache.current.set(id,pending);}const html=await pending;const norm=(value:string)=>value.toLowerCase().replace(/[^\p{L}\p{N}*]+/gu,' ').trim();const matches=(value:string)=>c.aliases.some(a=>(' '+norm(value)+' ').includes(' '+norm(a)+' '));const clean=html.replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ');const passages=Array.from(clean.matchAll(/<(p|li)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi),m=>m[2].replace(/<[^>]+>/g,' ').replace(/&(?:nbsp|amp|lt|gt|quot|#39);/g,' ').replace(/\s+/g,' ').trim());const match=passages.find(p=>p.length>=30&&matches(p));if(active.current)setReferences(prev=>({...prev,[c.id]:{status:match?'Official page retrieved · related passage found':'Official page retrieved · no matching passage located',excerpt:match?match.split(/\s+/).slice(0,20).join(' '):undefined}}));}catch{referenceCache.current.delete(id);if(active.current)setReferences(prev=>({...prev,[c.id]:{status:'Live reference unavailable; using authored knowledge only.'}}));}}
 function test(id?:string){const questions=makeTopicQuiz(concepts,id,Math.floor(Math.random()*2147483647));setQuiz(questions);setAnswers({});setGraded(false);setNotice(questions.length?'':'Not enough distinct supported concepts for a reliable four-option quiz.');}
 function ask(){
  const input=query.trim();if(!input)return;
  setQuiz([]);setGraded(false);setNotice('');
  if(/\b(?:quiz|test|exam)\b/i.test(input)){
   if(/\bthis session\b/i.test(input)){test();return;}
   if(/\bthis topic\b/i.test(input)){if(topic)test(topic.id);else setNotice('Select a topic first.');return;}
   const found=findTeachingTopic(concepts,input);
   if(found){setTopic(found);test(found.id);return;}
   if(/^(?:now )?(?:take (?:an? |my )?(?:exam|test|quiz)|test me|quiz me)[.!]?$/i.test(input)){test(topic?.id);return;}
   setNotice('Choose a recognized topic for the quiz.');return;
  }
  if(/^(?:explain|teach me) (?:it|this|this topic)(?: (?:simply|again|in simple english|like (?:a kid|a child)))?[.!]?$/i.test(input)){
   if(topic){void loadReference(topic);return;}
   setNotice('Choose a topic first, or ask to explain this session.');return;
  }
  if(/^(?:explain )?(?:this )?session(?: \d+)?[.!]?$/i.test(input)){
   setTopic(null);for(const c of concepts)void loadReference(c);return;
  }
  const found=findTeachingTopic(concepts,input);
  if(found){setTopic(found);void loadReference(found);}
  else {setNotice('ME does not yet have a reliable explanation for that topic in this session. Choose a recognized topic below.');}
 }
 const show=topic?[topic]:concepts;
 const result=gradeTopicQuiz(quiz,answers);
 return <section style={{display:'grid',gap:14}} aria-label="ME teaching engine">
 <div className="type-kicker" style={{color:'var(--accent-learn)'}}>ME INTELLIGENCE · SESSION {sessionNumber}</div>
 <h2 className="type-wordmark" style={{margin:0}}>Understand it.</h2>
 <p className="type-caption" style={{color:'var(--ink-secondary)'}}>Original rule-based tutor. Explanations are authored knowledge matched to available session evidence, not a transcript or a language model.</p>
 <form onSubmit={e=>{e.preventDefault();ask();}} style={{display:'flex',gap:8,flexWrap:'wrap'}}><input aria-label="Ask ME about this session" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Explain breadth-first search…" style={{flex:'1 1 220px',minWidth:0,padding:12,borderRadius:10,background:'var(--surface-sunken)',color:'var(--ink-primary)',border:'1px solid var(--border-hairline)'}}/><button type="submit" className="me-tutor-ask">Ask ME</button></form>
 {notice&&<p role="status">{notice}</p>}
 {!concepts.length?<p>No supported concepts were identified in the available session material. This does not mean the lecture has nothing important.</p>:<>
 <div className="type-kicker">TOPICS RECOGNIZED</div><div style={{display:'flex',gap:6,flexWrap:'wrap'}}><MeButton variant={topic?'secondary':'learn'} size="sm" onClick={()=>{setTopic(null);setQuiz([]);setNotice('');}}>All topics</MeButton>{concepts.map(c=><MeButton key={c.id} variant={topic?.id===c.id?'learn':'secondary'} size="sm" onClick={()=>{setTopic(c);setQuiz([]);setNotice('');void loadReference(c);}}>{c.title}</MeButton>)}</div>
 {!quiz.length&&<><article><strong>{topic?'Simple explanation':'Session summary'}</strong><p>{topic?topic.simple:'The available lecture material includes '+concepts.map(c=>c.title).join(', ')+'. Here is what each concept means.'}</p></article>
 {show.map(c=><article key={c.id}><h3 style={{margin:0}}>{c.title}</h3>{!topic&&<p>{c.simple}</p>}<p><strong>Example: </strong>{c.example}</p><p><strong>Remember: </strong>{c.remember}</p>{c.formula&&<code style={{whiteSpace:'pre-wrap'}}>{c.formula}</code>}<small style={{color:'var(--ink-secondary)'}}>{references[c.id]?.status??'Authored explanation · reference not yet checked'}</small>{references[c.id]?.excerpt&&<p className="type-caption">Related source excerpt: {references[c.id].excerpt}…</p>}<MeButton variant="ghost" size="sm" onClick={()=>void loadReference(c)}>Check official source</MeButton><small style={{color:'var(--ink-secondary)'}}>Reference: <span style={{overflowWrap:'anywhere'}}>{c.source}</span></small></article>)}
 <MeButton variant="learn" onClick={()=>test(topic?.id)}>{topic?'Test me on this topic':'Test me on this session'}</MeButton></>}
 {quiz.length>0&&<div style={{display:'grid',gap:12}}><strong>Practice quiz · {quiz.length} questions · no XP</strong>{quiz.map((q,i)=><article key={q.id}><strong>{i+1}. {q.prompt}</strong>{q.options.map((o,j)=><button type="button" key={j} disabled={graded} aria-pressed={answers[q.id]===j} onClick={()=>setAnswers(a=>({...a,[q.id]:j}))} className="me-tutor-option" style={{borderColor:graded&&j===q.correctIndex?'var(--me-mineral)':answers[q.id]===j?'var(--accent-learn)':'var(--border-hairline)'}}>{String.fromCharCode(65+j)}. {o}</button>)}{graded&&<p>{q.explanation}</p>}</article>)}{graded?<><strong role="status">{result.correct} / {result.total} correct · {result.percent}%</strong><MeButton variant="secondary" onClick={()=>setQuiz([])}>Back to explanations</MeButton></>:<MeButton variant="learn" disabled={Object.keys(answers).length!==quiz.length} onClick={()=>setGraded(true)}>Grade quiz</MeButton>}</div>}
 </>}
 </section>;
}
