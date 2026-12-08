import React, { useEffect, useRef, useState } from 'react';
import type { AssessmentDefinition, ExamAttemptRecord, ExamOptionKey, ExamResultRecord } from '@me/contracts';
import { EXAM_PRACTICE_LESSONS, buildExamPracticeFixture, createExamAttempt, evaluateExamClock, generateGroundedAssessment, gradeExamAttempt, saveAnswerInAttempt, type ExamPracticeLessonId, type IAssessmentModelAdapter } from '@me/learn';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { cancelLocalLlmGeneration, generateGroundedQuestionsLocalLlm, getLocalAiRuntimeReport, toUserFriendlyError } from './learningApi';

const OPTIONS: readonly ExamOptionKey[] = ['A','B','C','D'];

export const ExamPracticeLab: React.FC<{onClose: () => void}> = ({onClose}) => {
  const [lessonId, setLessonId] = useState<ExamPracticeLessonId>('search');
  const [useModel, setUseModel] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [assessment, setAssessment] = useState<AssessmentDefinition | null>(null);
  const [attempt, setAttempt] = useState<ExamAttemptRecord | null>(null);
  const [result, setResult] = useState<ExamResultRecord | null>(null);
  const [index, setIndex] = useState(0);
  const [remaining, setRemaining] = useState(900);
  const busy = useRef(false);
  const generation = useRef(0);
  const localRunning = useRef(false);
  useEffect(() => () => { generation.current++; if (localRunning.current) void cancelLocalLlmGeneration().catch(() => {}); }, []);
  useEffect(() => {
    if (!attempt || !assessment || result) return;
    const tick = () => {
      const clock = evaluateExamClock({attempt, timeLimitSec: assessment.timeLimitSec});
      setRemaining(clock.remainingSec);
      if (clock.expired) setResult(gradeExamAttempt({resultId: 'qa-result', assessment, attempt, expiredAutoSubmitted: true}));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [attempt, assessment, result]);

  async function conduct(id: ExamPracticeLessonId) {
    if (busy.current) return;
    busy.current = true;
    const requestId = ++generation.current;
    setLessonId(id); setLoading(true); setMessage('Generating from the original practice lesson material…');
    setAssessment(null); setAttempt(null); setResult(null); setIndex(0); setRemaining(900);
    const fixture = buildExamPracticeFixture(id);
    let adapter: IAssessmentModelAdapter | undefined;
    try {
      if (useModel) {
        const runtime = await getLocalAiRuntimeReport();
        if (requestId !== generation.current) return;
        if (!runtime.llamaCliDetected || !runtime.activeLlmModel) throw new Error('Local Qwen / llama-server was not detected. Turn off Qwen to test ME’s built-in generator.');
        const model = runtime.activeLlmModel;
        adapter = { kind: 'local_llm', modelIdentifier: model, generateQuestionsJson: async () => '{"questions":[]}',
          generateFromPassages: async ({courseTitle, passages, questionCount}) => {
            localRunning.current = true;
            setMessage('Running local Qwen; checking the returned questions against lesson evidence…');
            let timeout: number | undefined;
            try {
              const res = await Promise.race([
                generateGroundedQuestionsLocalLlm({courseTitle, passages: passages.map(p=>({sourceVideoId:p.sourceVideoId,videoId:p.videoId,startSec:p.startSec,endSec:p.endSec,text:p.text})), questionCount}),
                new Promise<never>((_, reject)=>{ timeout=window.setTimeout(()=>{ void cancelLocalLlmGeneration().catch(()=>{}); reject(new Error('Local model timed out.')); },Math.min(200000,70000+questionCount*4000)); })
              ]);
              return { usedLocalLlm: res.usedLocalLlm, modelIdentifier: res.modelIdentifier, errorReason: res.errorReason,
                questions: res.questions.map((q,i)=>({id:'q_'+(i+1),questionNumber:i+1,prompt:q.prompt,options:{A:q.optionsA,B:q.optionsB,C:q.optionsC,D:q.optionsD},correctOption:q.correctOption,explanation:q.explanation,sourceVideoId:q.sourceVideoId,videoId:q.videoId,sourceStartSec:q.sourceStartSec,sourceEndSec:q.sourceEndSec,sourceExcerpt:q.quote,groundingScore:0})) };
            } finally {window.clearTimeout(timeout); localRunning.current=false;}
          }};
      }
      const gen = await generateGroundedAssessment({...fixture, assessmentId:'qa-exam-'+crypto.randomUUID(),courseId:fixture.snapshot.courseId,sessionId:fixture.snapshot.sessionId,courseTitle:fixture.lesson.title,adapter,preferLocalModel:useModel});
      if (requestId !== generation.current) return;
      const d=gen.diagnostics;
      const report=d ? 'ME candidates: '+d.deterministicCount+' · Qwen returned: '+d.modelCount+' · Qwen accepted: '+d.modelAcceptedCount+(d.modelError?' · '+d.modelError.slice(0,350):'') : '';
      setMessage((gen.ok?'Exam generated. ':gen.insufficiencyMessage+' ')+report);
      if (gen.ok) {
        setAssessment(gen.assessment);
        setAttempt(createExamAttempt({attemptId:'qa-attempt-'+crypto.randomUUID(), assessment:gen.assessment,attemptNumber:1,mode:'practice'}));
      }
    } catch(err) { if(requestId===generation.current) setMessage(toUserFriendlyError(err)); }
    finally { if(requestId===generation.current){busy.current=false;setLoading(false);} }
  }
  const question=assessment?.questions[index];
  const selected=question && attempt?.answers[question.id]?.selectedOption;
  const answered=attempt ? Object.values(attempt.answers).filter(a=>a.selectedOption).length : 0;
  const clock=String(Math.floor(remaining/60)).padStart(2,'0')+':'+String(remaining%60).padStart(2,'0');
  const finish=()=>{if(assessment&&attempt)setResult(gradeExamAttempt({resultId:'qa-result',assessment,attempt,expiredAutoSubmitted:false}));};
  return <div style={{maxWidth:880,margin:'24px auto',display:'grid',gap:18}}>
    <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,flexWrap:'wrap'}}>
      <div><div className="type-kicker" style={{color:'var(--accent-learn)'}}>DEV ONLY · NO XP · NO REAL PROGRESS</div><h1 className="type-wordmark" style={{margin:'6px 0'}}>EXAM LAB.</h1></div>
      <MeButton variant="secondary" onClick={onClose}>Back to Learn</MeButton>
    </div>
    <p style={{margin:0,color:'var(--ink-secondary)'}}>Two simulated completed 30-minute lessons with original teaching material. No YouTube request, no playback requirement, no database changes. The production question generator creates each exam from scratch.</p>
    {(!attempt||result)&&<><label style={{display:'flex',alignItems:'center',gap:8}}><input type="checkbox" checked={useModel} disabled={loading} onChange={e=>setUseModel(e.target.checked)}/> Test local Qwen as well (optional)</label>
    {EXAM_PRACTICE_LESSONS.map(lesson=><div key={lesson.id} style={{padding:18,borderRadius:16,background:'var(--surface-elevated)',display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,flexWrap:'wrap'}}><div><div className="type-kicker" style={{color:'var(--accent-complete)'}}>SIMULATED WATCH COMPLETE · 30:00</div><strong>{lesson.title}</strong></div><MeButton variant="learn" disabled={loading} onClick={()=>void conduct(lesson.id)}>{loading&&lessonId===lesson.id?'Generating…':'Conduct Exam'}</MeButton></div>)}</>}
    {message&&<div role="status" style={{color:'var(--ink-secondary)',overflowWrap:'anywhere'}}>{message}</div>}
    {assessment&&attempt&&!result&&question&&<><div style={{display:'flex',justifyContent:'space-between',gap:12}}><strong>Question {index+1} of {assessment.questionCount}</strong><strong className="type-mono">{clock}</strong><MeButton variant="secondary" onClick={finish}>Submit ({answered}/{assessment.questionCount})</MeButton></div>
      <div style={{display:'flex',flexWrap:'wrap',gap:5}}>{assessment.questions.map((q,i)=><button type="button" key={q.id} onClick={()=>setIndex(i)} style={{padding:'7px 10px',borderRadius:8,border:'1px solid var(--border-hairline)',background:i===index?'var(--me-cobalt)':attempt.answers[q.id]?.selectedOption?'var(--notif-tint-mineral)':'var(--surface-elevated)',color:i===index?'white':'var(--ink-primary)'}}>{i+1}</button>)}</div>
      <div style={{padding:24,borderRadius:18,background:'var(--surface-elevated)',display:'grid',gap:12}}><h2 className="type-title" style={{margin:0}}>{question.prompt}</h2>
      {OPTIONS.map(key=><button key={key} type="button" onClick={()=>setAttempt(current=>current?saveAnswerInAttempt(current,question.id,key):current)} style={{padding:14,textAlign:'left',borderRadius:12,border:selected===key?'2px solid var(--me-cobalt)':'1px solid var(--border-hairline)',background:selected===key?'var(--notif-tint-cobalt)':'var(--surface-base)',color:'var(--ink-primary)'}}>{key}. {question.options[key]}</button>)}</div>
      <div style={{display:'flex',justifyContent:'space-between'}}><MeButton variant="secondary" disabled={index===0} onClick={()=>setIndex(i=>Math.max(0,i-1))}>Previous</MeButton><MeButton variant="learn" onClick={()=>index+1<assessment.questionCount?setIndex(i=>i+1):finish()}>{index+1<assessment.questionCount?'Next Question':'Finish & Grade'}</MeButton></div></>}
    {result&&<div style={{display:'grid',gap:12}}><h2>{result.scorePercent}% · {result.correctCount}/{result.totalQuestions} · Practice, 0 XP</h2>{result.breakdown.map(q=><div key={q.questionId} style={{padding:16,borderRadius:12,background:'var(--surface-elevated)'}}><strong>{q.questionNumber}. {q.prompt}</strong><p>Correct: {q.correctOption}. {q.options[q.correctOption]}</p><p>{q.explanation}</p></div>)}</div>}
  </div>;
};
