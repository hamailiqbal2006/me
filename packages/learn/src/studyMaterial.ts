import type { TranscriptEntry, ScheduledLearningSession, WatchedTranscriptExcerpt } from '@me/contracts';
import type { CompilationMappingWindow } from './coverageAlignment.ts';
import { buildCoherentLecturePassages } from './assessmentGenerator.ts';
export interface StudyHighlight { text:string; startSec:number; endSec:number; sourceVideoId:string; }
export interface VideoStudyMaterial { sourceVideoId:string; videoId:string; title:string; sourceAvailable:boolean; evidence:StudyHighlight[]; summary:StudyHighlight[]; topics:StudyHighlight[]; formulas:StudyHighlight[]; shortcuts:StudyHighlight[]; }

export function buildSessionStudyMaterial(session: ScheduledLearningSession, entries: readonly TranscriptEntry[], mappings: readonly CompilationMappingWindow[]=[]): VideoStudyMaterial[] {
 const ids=[...new Set(session.segments.map(s=>s.sourceVideoId))];
 return ids.map(sourceVideoId=>{
  const segments=session.segments.filter(s=>s.sourceVideoId===sourceVideoId);
  const first=segments[0]; const windows=mappings.filter(m=>m.sourceVideoId===sourceVideoId);
  const seen=new Set<string>();
  const excerpts:WatchedTranscriptExcerpt[]=entries.filter(e=>e.sourceVideoId===sourceVideoId&&e.videoId===first.videoId&&Number.isFinite(e.startSec)&&Number.isFinite(e.endSec)&&e.endSec>e.startSec&&segments.some(s=>e.startSec>=s.startSec&&e.endSec<=s.endSec)&&(!windows.length||windows.some(w=>w.verifiedStatus==='verified'&&e.startSec>=w.compilationStartSec&&e.endSec<=w.compilationEndSec))).sort((a,b)=>a.startSec-b.startSec).flatMap(e=>{
   const key=e.startSec+':'+e.endSec+':'+e.text.trim(); if(seen.has(key)||!e.text.trim())return []; seen.add(key);
   return [{entryId:e.id,sourceVideoId:e.sourceVideoId,videoId:e.videoId,startSec:e.startSec,endSec:e.endSec,text:e.text}];
  });
  const highlights=buildCoherentLecturePassages(excerpts).flatMap(p=>p.text.split(/(?<=[.!?])\s+/).map(text=>({text:text.trim(),startSec:p.startSec,endSec:p.endSec,sourceVideoId}))).filter(p=>p.text.split(/\s+/).length>=5);
  const distinct=(items:StudyHighlight[],limit:number)=>{const used=new Set<string>();return items.filter(x=>{const key=x.text.toLowerCase().replace(/\W+/g,' ');if(used.has(key))return false;used.add(key);return true;}).slice(0,limit)};
  const formula=/\b(?:formula|equation|equals|divided by|multiplied by|square root|proportional to)\b|[a-z0-9)]\s*=\s*[a-z0-9(]/i;
  const shortcut=/\b(?:keyboard shortcut|shortcut key|hotkey|press (?:ctrl|control|alt|shift|cmd|command)|ctrl\s*\+|alt\s*\+|cmd\s*\+|cheat sheet|command syntax)\b/i;
  const topic=/\b(?:is defined as|refers to|is used (?:for|to)|are used (?:for|to)|requires|allows|enables|means|consists of|algorithm|principle|concept|definition|important|remember|difference between|advantage|limitation|function|method|process)\b/i;
  const filler=/^(?:hello|welcome|hey guys|thank you|subscribe|like this video|let's get started)\b/i;
  const useful=highlights.filter(p=>!filler.test(p.text));
  const topics=distinct(useful.filter(p=>topic.test(p.text)),8);
  const summary=distinct([...topics,...useful.filter(p=>p.text.split(/\s+/).length>=12)],4).sort((a,b)=>a.startSec-b.startSec);
  return {sourceVideoId,videoId:first.videoId,title:first.videoTitle,sourceAvailable:excerpts.length>0,evidence:highlights.length ? highlights : excerpts.map(e=>({text:e.text,startSec:e.startSec,endSec:e.endSec,sourceVideoId:e.sourceVideoId})),summary,topics,formulas:distinct(useful.filter(p=>formula.test(p.text)),6),shortcuts:distinct(useful.filter(p=>shortcut.test(p.text)),6)};
 });
}
