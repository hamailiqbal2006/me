import {useEffect,useRef,useState} from 'react';
import type {LearningCourseAggregate} from '@me/contracts';
import {followupDepth,authoredLesson,referencePassages,rankReferencePassages,registeredCourseOutline,type ExplanationDepth,type ReferencePassage,classifyTutorIntent,overviewScope,buildLectureOverview,resolveExactTutorTopic,findDirectTeachingConcept,directTeachingQuery,makeTopicQuiz,buildKnowledgeGraph,buildKnowledgeQuiz,extractReferenceGraph,explainKnowledgeClaim,relevantKnowledgeReferences,teachingReferenceId,KNOWLEDGE_REFERENCE_REGISTRY,resolveTutorSessionCommand,buildSessionStudyMaterial,getCourseDisplayTitle,type KnowledgeGraph,type TeachingConcept,type KnowledgeTopic} from '@me/learn';
import {fetchTeachingReference,getSessionIntelligenceBundle,toUserFriendlyError} from './learningApi';
import {MeButton} from '../components/primitives/BrandAndButtons';
import './learnStudio.css';

type Question={id:string;prompt:string;options:string[];correctIndex:number;explanation:string};
type Topic={title:string;known?:TeachingConcept;derived?:KnowledgeTopic;graph?:KnowledgeGraph;origin:string;reference?:ReferencePassage[]};
type Message={id:number;role:'user'|'assistant';title?:string;text:string;points?:string[];source?:string;steps?:string[];code?:string};
type ThinkingMode='quick'|'think';
type Context={courseId:string;sessionId:string};

export function AskMeWorkspace({courses,onClose,showThoughts=true,initialContext}:{courses:readonly LearningCourseAggregate[];onClose:()=>void;showThoughts?:boolean;initialContext?:Context}){
 const [messages,setMessages]=useState<Message[]>([]);
 const [input,setInput]=useState('');
 const [busy,setBusy]=useState(false);
 const [mode,setMode]=useState<ThinkingMode>('think');
 const [processing,setProcessing]=useState<string[]>([]);
 const stepsRef=useRef<string[]>([]);
 function step(value:string){stepsRef.current=[...stepsRef.current,value];if(alive.current)setProcessing(stepsRef.current);}
 const [contextOpen,setContextOpen]=useState(false);
 const [context,setContext]=useState<Context|null>(initialContext??null);
 const [topic,setTopic]=useState<Topic|null>(null);
 const [overviewGraph,setOverviewGraph]=useState<KnowledgeGraph|null>(null);
 const [lastOverview,setLastOverview]=useState<ReturnType<typeof buildLectureOverview>|null>(null);
 const [quiz,setQuiz]=useState<Question[]>([]);
 const [answers,setAnswers]=useState<Record<string,number>>({});
 const [graded,setGraded]=useState(false);
 const serial=useRef(0);const running=useRef(false);const alive=useRef(true);
 const cache=useRef(new Map<string,Promise<KnowledgeGraph>>());
 const passages=useRef(new Map<string,ReferencePassage[]>());
 const end=useRef<HTMLDivElement>(null);
 const field=useRef<HTMLTextAreaElement>(null);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 useEffect(()=>{end.current?.scrollIntoView({block:'end',behavior:'auto'});},[messages,quiz.length,graded,busy]);
 const activeCourse=courses.find(c=>c.id===context?.courseId);
 const activeSession=activeCourse?.sessions.find(s=>s.id===context?.sessionId);
 function add(text:string,title?:string,points?:string[],source?:string,code?:string){
  const steps=[...stepsRef.current];
  if(alive.current)setMessages(prev=>[...prev,{id:++serial.current,role:'assistant',title,text,points,source,steps,code}]);
 }
 async function loadReference(id:string){
  const special:Record<string,string>={'mdn-html':'https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/Structuring_content/Basic_HTML_syntax','cs50x-syllabus':'https://cs50.harvard.edu/x/syllabus/'};
  step('Checking '+(special[id]??KNOWLEDGE_REFERENCE_REGISTRY[id]??id));
  let result=cache.current.get(id);
  if(!result){result=fetchTeachingReference(id).then(html=>{passages.current.set(id,referencePassages(html,id));return extractReferenceGraph(html,id);});cache.current.set(id,result);}
  try{const graph=await result;step('Reference read · '+graph.topics.length+' extracted topics');return graph;}catch(err){cache.current.delete(id);step('Reference unavailable');throw err;}
 }
 async function loadSession(ctx:Context){
  const course=courses.find(c=>c.id===ctx.courseId);const session=course?.sessions.find(s=>s.id===ctx.sessionId);
  if(!course||!session)throw new Error('Course or session no longer exists.');
  step('Reading saved lecture material');
  const bundle=await getSessionIntelligenceBundle(course.id,session.id);
  const material=buildSessionStudyMaterial(session,bundle.entries,bundle.compilationMappings);
  return {course,session,material,graph:buildKnowledgeGraph(material.flatMap(v=>v.evidence)),label:getCourseDisplayTitle(course)+' · Session '+session.sessionNumber};
 }
 function showTopic(t:Topic,depth:ExplanationDepth='normal'){
  setTopic(t);
  if(t.known){
   const lesson=authoredLesson(t.known,depth);
   const extra=depth==='detailed'?(t.reference??[]).slice(0,2).map(p=>'Reference excerpt: '+p.text.split(/\s+/).slice(0,20).join(' ')+'…'):[];
   add(lesson.text,t.title,[...lesson.points,...extra],t.origin,lesson.code);return;
  }
  const d=t.derived;if(!d)return;
  if(d.conflicts.length){add('The available material contains opposing claims. I cannot establish a reliable explanation or quiz for this topic.',d.title,undefined,t.origin);return;}
  if(!d.claims.length){add('There is not enough supported information to explain this topic.',d.title);return;}
  const points=d.claims.slice(1,depth==='detailed'?10:5).map(explainKnowledgeClaim);
  if(depth==='detailed')for(const p of (t.reference??[]).slice(0,2))points.push('Reference excerpt: '+p.text.split(/\s+/).slice(0,20).join(' ')+'…');
  add(explainKnowledgeClaim(d.claims[0]),d.title,points,t.origin);
 }
 async function showOverview(c:LearningCourseAggregate,session:LearningCourseAggregate['sessions'][number],material:Parameters<typeof buildLectureOverview>[2],scope:Parameters<typeof buildLectureOverview>[3]){
  const base=buildLectureOverview(c,session,material,scope);
  const registered=registeredCourseOutline(c,session,scope);
  const overview=registered?{...registered,points:[...registered.points,...(base.hasEvidence?['Available session evidence:',...base.points]:[])],source:registered.source+(base.hasEvidence?' · partial session evidence':''),hasEvidence:base.hasEvidence}:base;
  if(registered&&mode==='think'){try{await loadReference('cs50x-syllabus');step('Official curriculum page retrieved; chapter schedule comes from the registered publisher listing');}catch{step('Using saved curriculum outline');}}
  setLastOverview(overview);add(overview.text,overview.title,overview.points,overview.source);
 }
 function startQuiz(t:Topic){
  step('Building practice questions from available knowledge');
  const seed=Math.floor(Math.random()*2147483647);
  const questions=t.known?makeTopicQuiz([t.known],t.known.id,seed):t.graph&&t.derived&&!t.derived.conflicts.length?buildKnowledgeQuiz(t.graph,t.derived.id,seed):[];
  step(questions.length+' practice questions generated');
  if(!questions.length){add('I need more reliable, comparable facts before I can make a quiz on '+t.title+'.');return;}
  setTopic(t);setQuiz(questions);setAnswers({});setGraded(false);add('Choose one answer for each question. I will explain the answers when you finish.',t.title+' · Practice');
 }
 async function submit(raw:string){
  const question=raw.trim();if(!question||running.current)return;
  running.current=true;setBusy(true);setInput('');setQuiz([]);setGraded(false);
  stepsRef.current=[];setProcessing([]);step('Identifying the requested topic or action');
  setMessages(prev=>[...prev,{id:++serial.current,role:'user',text:question}]);
  try{
   const intent=classifyTutorIntent(question);
   step('Request type: '+intent);
   const route=resolveTutorSessionCommand(courses,question);
   if(route){
    setContext(route);setTopic(null);setLastOverview(null);setOverviewGraph(null);
    const loaded=await loadSession(route);
    setOverviewGraph(loaded.graph);
    await showOverview(loaded.course,loaded.session,loaded.material,'session');return;
   }
   if(intent==='greeting'){add('Hello. Ask me about a topic or the lecture selected below.');return;}
   if(intent==='overview'){
    if(!context){setContextOpen(true);add('Which video or course do you mean? Choose it below, then ask me again.');return;}
    setTopic(null);setLastOverview(null);setOverviewGraph(null);
    const c=courses.find(c=>c.id===context.courseId);const session=c?.sessions.find(s=>s.id===context.sessionId);
    if(!c||!session){setContextOpen(true);add('The selected lecture is no longer available. Choose another course or session.');return;}
    step('Resolved lecture: '+getCourseDisplayTitle(c)+' · Session '+session.sessionNumber);
    const loaded=await loadSession(context).catch(()=>null);
    setOverviewGraph(loaded?.graph??null);
    const overview=buildLectureOverview(c,session,loaded?.material??[],overviewScope(question));
    step(overview.hasEvidence?'Extracted supported lecture concepts':'Using saved metadata only; detailed lecture evidence unavailable');
    await showOverview(c,session,loaded?.material??[],overviewScope(question));return;
   }
   if(intent==='quiz'&&/\b(?:this|the|my) (?:session|lecture|video|course)\b/i.test(question)){
    if(!context){setContextOpen(true);add('Choose the lecture you want to practice.');return;}
    const loaded=await loadSession(context);
    const questions=buildKnowledgeQuiz(loaded.graph,undefined,Math.floor(Math.random()*2147483647));
    if(!questions.length){add('There is not enough supported lecture material to make a reliable session quiz. You can ask me about a specific topic instead.');return;}
    setQuiz(questions);setAnswers({});setGraded(false);step(questions.length+' lecture practice questions generated');add('Answer these questions from your saved session material.',loaded.label+' · Practice');return;
   }
   if(/\bsession\s+\d+\b/i.test(question)){add('I could not identify a unique course and session. Use the optional context selector, or ask a topic directly.');return;}
   if(/^(?:now\s+)?(?:test me|quiz me|take (?:an? |my )?(?:exam|test|quiz))(?: on (?:this topic|it))?[.!?]*$/i.test(question)){
    if(topic)startQuiz(topic);else if(overviewGraph){const questions=buildKnowledgeQuiz(overviewGraph,undefined,Math.floor(Math.random()*2147483647));if(questions.length){setQuiz(questions);setAnswers({});setGraded(false);step(questions.length+' lecture practice questions generated');add('Answer these questions from the previous overview.','Session practice');}else add('The previous overview does not contain enough reliable facts for a quiz. Choose a specific topic.');}else add('Tell me what topic you would like to practice.');return;
   }
   const depth=followupDepth(question);
   if(depth){
    if(topic){step('Continuing the previous topic: '+topic.title);showTopic(topic,depth);}
    else if(lastOverview){step('Continuing the previous course overview');add(lastOverview.text,lastOverview.title,lastOverview.points,lastOverview.source);}
    else add('Which topic would you like me to explain?');
    return;
   }
   const target=directTeachingQuery(question);
   setTopic(null);setOverviewGraph(null);setLastOverview(null);
   const wantsQuiz=/^(?:test|quiz) me on\s+/i.test(question);
   if(context && (!findDirectTeachingConcept(question)||/\b(?:this|lecture|session|video|covered)\b/i.test(question))){
    try{
     const loaded=await loadSession(context);
     const found=resolveExactTutorTopic(loaded.graph,target);
     if(found){const t={title:found.title,derived:found,graph:loaded.graph,origin:loaded.label+' · saved lecture evidence'};wantsQuiz?startQuiz(t):showTopic(t);return;}
    }catch(err){add('The selected lecture could not be read: '+toUserFriendlyError(err));}
   }
   step('Searching ME’s local concept catalogue');
   const known=findDirectTeachingConcept(question);
   if(known){
    const t:Topic={title:known.title,known,origin:'ME authored knowledge · '+known.source};
    const id=known.id==='html'?'mdn-html':teachingReferenceId(known.source);
    step('Found an authored explanation for '+known.title);
    if(id&&mode==='think'){try{await loadReference(id);t.reference=rankReferencePassages(known.title,passages.current.get(id)??[]);step(t.reference.length+' relevant reference passages selected');t.origin='ME authored knowledge · official reference retrieved (not a semantic verification) · '+(id==='mdn-html'?'https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/Structuring_content/Basic_HTML_syntax':known.source);}catch{t.origin='ME authored knowledge · live reference unavailable · '+known.source;}}
    if(wantsQuiz)startQuiz(t);else showTopic(t,/\b(?:detail|detailed|thoroughly)\b/i.test(question)?'detailed':'normal');return;
   }
   if(mode==='quick'){add('I could not find this topic in my local knowledge. Switch to Think to check available official references.');return;}
   const ids=relevantKnowledgeReferences('',target);
   step(ids.length?'Searching registered educational references':'No registered reference matches this topic');
   const fetched=await Promise.all(ids.slice(0,3).map(async id=>{try{return {id,graph:await loadReference(id)};}catch{return null;}}));
   for(const ref of fetched){
    if(!ref)continue;
    const found=resolveExactTutorTopic(ref.graph,target);
    if(!found||!found.claims.length)continue;
    const t={title:found.title,derived:found,graph:ref.graph,origin:KNOWLEDGE_REFERENCE_REGISTRY[ref.id]+' · extracted source claims',reference:rankReferencePassages(found.title,passages.current.get(ref.id)??[])};
    wantsQuiz?startQuiz(t):showTopic(t);return;
   }
   const excerpts=rankReferencePassages(target,fetched.flatMap(r=>r?passages.current.get(r.id)??[]:[]),2);
   if(excerpts.length&&!wantsQuiz){
    step('Relevant passages found, but no reliable structured definition');
    add('I found related material in official documentation, but could not establish a complete explanation. Here are short source excerpts you can use to investigate.',target,excerpts.map(p=>p.text.split(/\s+/).slice(0,20).join(' ')+'…'),[...new Set(excerpts.map(p=>KNOWLEDGE_REFERENCE_REGISTRY[p.sourceId]??p.sourceId))].join(' · '));return;
   }
   add('I could not establish a reliable answer from my local knowledge or registered references. Try a more specific technical term or attach authorized lecture material.');
  }catch(err){add(toUserFriendlyError(err));}
  finally{running.current=false;if(alive.current){setBusy(false);setProcessing([]);field.current?.focus();}}
 }
 const score=quiz.filter(q=>answers[q.id]===q.correctIndex).length;
 function newChat(){if(busy)return;setMessages([]);setTopic(null);setOverviewGraph(null);setLastOverview(null);setQuiz([]);setAnswers({});setGraded(false);setInput('');setContext(null);setContextOpen(false);stepsRef.current=[];setProcessing([]);field.current?.focus();}
 return <section className="me-ask-workspace" aria-label="Ask ME" data-testid="ask-me-workspace">
  <header className="me-ask-header"><div><MeButton variant="ghost" size="sm" onClick={onClose}>← Learn</MeButton><span className="me-ask-brand">ASK ME.</span></div><MeButton variant="secondary" size="sm" disabled={busy} onClick={newChat}>New chat</MeButton></header>
  <div className={'me-ask-thread'+(!messages.length?' me-ask-empty':'')} role="log" aria-live="polite">
   {!messages.length&&<div className="me-chat-empty-mark" aria-hidden="true">ME.</div>}
   {messages.map(m=><article key={m.id} className={'me-ask-message '+m.role}>
    {m.role==='assistant'&&<span className="me-ask-avatar" aria-hidden="true">ME.</span>}
    <div className="me-ask-message-body">{m.role==='assistant'&&showThoughts&&Boolean(m.steps?.length)&&<details className="me-chat-thoughts"><summary>Thoughts <span>{m.steps?.length} steps</span></summary><ol>{m.steps?.map((value,i)=><li key={i}>{value}</li>)}</ol></details>}{m.title&&<h2>{m.title}</h2>}<p>{m.text}</p>{m.points?.length?<ul>{m.points.map((p,i)=><li key={i}>{p}</li>)}</ul>:null}{m.code&&<pre className="me-tutor-code"><code>{m.code}</code></pre>}{m.source&&<details><summary>Source</summary><small>{m.source}</small></details>}</div>
   </article>)}
   {busy&&<div className="me-ask-thinking" role="status"><span className="me-ask-avatar">ME.</span><div>{showThoughts?<details open className="me-chat-thoughts"><summary><span className="me-chat-pulse"/> Working…</summary><ol>{processing.map((value,i)=><li key={i}>{value}</li>)}</ol></details>:'Working…'}</div></div>}
   {quiz.length>0&&<div className="me-ask-quiz"><strong>Practice · {quiz.length} questions · No XP</strong>{quiz.map((q,i)=><article key={q.id}><h3>{i+1}. {q.prompt}</h3>{q.options.map((o,j)=><button className="me-tutor-option" key={j} type="button" aria-pressed={answers[q.id]===j} disabled={graded} style={{borderColor:graded&&j===q.correctIndex?'var(--me-mineral)':undefined}} onClick={()=>setAnswers(prev=>({...prev,[q.id]:j}))}>{String.fromCharCode(65+j)}. {o}</button>)}{graded&&<p>{q.explanation}</p>}</article>)}{graded?<strong role="status">{score}/{quiz.length} correct</strong>:<MeButton variant="learn" disabled={Object.keys(answers).length!==quiz.length} onClick={()=>setGraded(true)}>Check answers</MeButton>}</div>}
   {topic&&!busy&&!quiz.length&&<div className="me-ask-followups"><MeButton variant="secondary" size="sm" onClick={()=>void submit('Explain it simply')}>Explain simply</MeButton><MeButton variant="secondary" size="sm" onClick={()=>void submit('Explain in more detail')}>More detail</MeButton><MeButton variant="secondary" size="sm" onClick={()=>void submit('Test me')}>Test me</MeButton></div>}
   <div ref={end}/>
  </div>
  <footer className="me-ask-footer">
   {contextOpen&&<div className="me-ask-context"><strong>Lecture context · optional</strong><select aria-label="Optional course context" disabled={busy} value={context?.courseId??''} onChange={e=>{const c=courses.find(c=>c.id===e.target.value);setContext(c?{courseId:c.id,sessionId:c.sessions[0]?.id??''}:null);setTopic(null);setOverviewGraph(null);setLastOverview(null);}}><option value="">No course — general question</option>{courses.filter(c=>c.sessions.length).map(c=><option key={c.id} value={c.id}>{getCourseDisplayTitle(c)}</option>)}</select>{activeCourse&&<select aria-label="Optional session context" disabled={busy} value={context?.sessionId??''} onChange={e=>{setContext({courseId:activeCourse.id,sessionId:e.target.value});setTopic(null);setOverviewGraph(null);setLastOverview(null);}}>{activeCourse.sessions.map(s=><option key={s.id} value={s.id}>Session {s.sessionNumber}</option>)}</select>}<MeButton variant="secondary" size="sm" onClick={()=>setContextOpen(false)}>Done</MeButton></div>}
   <form className="me-ask-composer" onSubmit={e=>{e.preventDefault();void submit(input);}}>
    <textarea ref={field} rows={2} maxLength={2000} aria-label="Ask a question" value={input} placeholder="Ask a question…" onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void submit(input);}}}/>
    <div className="me-ask-composer-actions"><div className="me-chat-tools"><button className="me-ask-context-toggle" type="button" aria-expanded={contextOpen} onClick={()=>setContextOpen(v=>!v)} disabled={busy} title={activeCourse?getCourseDisplayTitle(activeCourse):'Optional lecture context'}>+ {activeCourse&&activeSession?getCourseDisplayTitle(activeCourse)+' · Session '+activeSession.sessionNumber:'Context'}</button><select className="me-chat-mode" aria-label="Thinking mode" value={mode} disabled={busy} onChange={e=>setMode(e.target.value as ThinkingMode)} title="Quick uses local knowledge. Think also retrieves relevant official references."><option value="quick">Quick</option><option value="think">Think</option></select></div><button type="submit" className="me-ask-send" aria-label="Send question" disabled={busy||!input.trim()}>↑</button></div>
   </form>

  </footer>
 </section>;
}
