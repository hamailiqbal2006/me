import type {LearningCourseAggregate,ScheduledLearningSession} from '@me/contracts';
import {buildKnowledgeGraph,explainKnowledgeClaim} from './knowledgeEngine.ts';
import {identifySessionConcepts} from './teachingEngine.ts';
import {followupDepth} from './tutorDialogue.ts';
import type {VideoStudyMaterial} from './studyMaterial.ts';
export type TutorIntent='overview'|'quiz'|'followup'|'greeting'|'topic';
export function classifyTutorIntent(raw:string):TutorIntent{
 const q=raw.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu,' ').replace(/\s+/g,' ').trim();
 if(followupDepth(raw))return 'followup';
 if(/^(?:hello|hi|hey|good morning|good evening)(?: me)?$/.test(q))return 'greeting';
 const lectureRef=/\b(?:this|that|the|my|current|selected|entire|whole|full|today s)\s+(?:video|lecture|course|session|lesson)\b/.test(q)||/\b(?:course|lecture|session|video)\s+(?:overview|summary|topics|content)\b/.test(q);
 if(lectureRef&&(/\b(?:what|overview|summari[sz]e|summary|cover|learn|about|teach|topics|explain|describe)\b/.test(q))&&!/\b(?:quiz|test|exam)\b/.test(q))return 'overview';
 if(/^(?:now )?(?:quiz me|test me|take (?:my |an? )?(?:exam|test|quiz))\b/.test(q))return 'quiz';
 if(/^(?:explain (?:it|this|more)|simpler|give me an example|i don t understand|i did not understand)\b/.test(q))return 'followup';
 return 'topic';
}
export type TutorScope='video'|'session'|'course';
export function overviewScope(question:string):TutorScope{
 return /\b(?:entire|whole|full)\s+course\b|\bthis course\b/i.test(question)?'course':/\b(?:video|full lecture|entire lecture)\b/i.test(question)?'video':'session';
}
export interface LectureOverview {title:string;text:string;points:string[];source:string;hasEvidence:boolean}
export function buildLectureOverview(course:LearningCourseAggregate,session:ScheduledLearningSession,material:readonly VideoStudyMaterial[],scope:TutorScope):LectureOverview{
 const videoIds=new Set(session.segments.map(s=>s.sourceVideoId));
 const videos=scope==='course'?course.videos:course.videos.filter(v=>videoIds.has(v.id));
 const known=identifySessionConcepts(material.flatMap(v=>v.evidence),course.title);
 const graph=buildKnowledgeGraph(material.flatMap(v=>v.evidence));
 const safe=graph.topics.filter(t=>t.claims.length&&!t.conflicts.length);
 const covered=known.filter(c=>!graph.topics.some(t=>t.title.toLowerCase()===c.title.toLowerCase()&&t.conflicts.length));
 const points:string[]=[];
 const verified=course.metadataVerificationState==='verified';
 const title=scope==='session'?course.shortTitle||course.title:scope==='video'&&videos.length===1?videos[0].title:course.title;
 const chapters=videos.flatMap(v=>(v.chapters??[]).filter(c=>scope!=='session'||session.segments.some(s=>s.sourceVideoId===v.id&&c.startSec<s.endSec&&c.endSec>s.startSec)).map(c=>c.title.trim())).filter(Boolean);
 if(chapters.length)points.push('Listed chapters: '+[...new Set(chapters)].slice(0,12).join(' · '));
 for(const c of covered.slice(0,6))points.push(c.title+' — '+c.simple);
 for(const t of safe.filter(t=>!covered.some(c=>c.title.toLowerCase()===t.title.toLowerCase())).slice(0,Math.max(0,8-points.length)))points.push(explainKnowledgeClaim(t.claims[0]));
 const hasClaims=covered.length+safe.length>0;
 // Preserve exact lecture-language excerpts when English-oriented extraction cannot
 // establish claims. These are evidence samples, not explanations or a full summary.
 const excerpts=hasClaims?[]:material.flatMap(v=>v.evidence).filter(e=>e.text.trim()&&Number.isFinite(e.startSec)&&Number.isFinite(e.endSec)&&e.endSec>e.startSec).slice(0,4);
 for(const e of excerpts)points.push('['+Math.floor(e.startSec/60)+':'+String(Math.floor(e.startSec%60)).padStart(2,'0')+'] '+e.text);
 const hasEvidence=hasClaims||excerpts.length>0;
 const prefix=scope==='session'?'Session '+session.sessionNumber+' is planned for '+Math.round(session.totalDurationSec/60)+' minutes. ':videos.length===1?'The listed video is “'+videos[0].title+'”'+(videos[0].durationSec>0?' ('+Math.round(videos[0].durationSec/60)+' minutes)':'')+'. ':videos.length+' videos are listed in this selection. ';
 const limitation=excerpts.length?'Lecture text is available, but I could not establish a reliable conceptual explanation. Here are timestamped excerpts from the available session material, not a full video or course summary.':hasEvidence?'These are the ideas I could establish from the available session material. '+(scope==='session'?'Coverage may be incomplete.':'This is not a summary of the entire video or course.') : chapters.length?'The chapter titles give an outline, but I do not have enough lecture text to explain what is taught in detail.':'The title tells us the general subject, but I cannot establish the actual topics covered without chapter information or authorized lecture text.';
 return {title,text:prefix+limitation,points,source:(verified?'Saved verified course metadata':'Saved course metadata · not fully verified')+(hasEvidence?' · partial session lecture evidence':chapters.length?' · listed chapters only':' · title and duration only'),hasEvidence};
}

/** Exact normalized topic matching prevents incidental short-word matches. */
export function normalizeTutorTopic(value:string):string{
 return value.normalize('NFKC').toLowerCase().trim().replace(/^(?:a|an|the)\s+/,'').replace(/\s+(?:from|in) (?:this|the|my) (?:video|lecture|course|session|lesson)$/,'').replace(/[^\p{L}\p{N}+#*]+/gu,' ').trim();
}
export function resolveExactTutorTopic(graph:ReturnType<typeof buildKnowledgeGraph>,query:string){
 const target=normalizeTutorTopic(query);
 const matches=graph.topics.filter(t=>normalizeTutorTopic(t.title)===target);
 return matches.length===1?matches[0]:undefined;
}

/** Public publisher chapter listing, keyed by exact YouTube identity. This is
 * course metadata, not a transcript or evidence of individual watched content.
 * Source: https://www.youtube.com/watch?v=gmuTjeQUbTM (checked 2026-12-09).
 * Curriculum: https://cs50.harvard.edu/x/syllabus/
 */
const cs50xChapters = [
 [0,'Scratch — learn the basics of programming with visual blocks'],
 [7060,'C — write programs using variables, functions and loops'],
 [16078,'Arrays — store and process collections of values'],
 [24812,'Algorithms — search, sort and compare efficiency'],
 [31987,'Memory — understand pointers and memory management'],
 [40382,'Data structures — organize information for efficient access'],
 [47955,'Python — solve problems in a higher-level language'],
 [56926,'SQL — store and query information in databases'],
 [65059,'Artificial intelligence — an introduction to AI'],
 [67927,'HTML, CSS and JavaScript — build interactive web pages'],
 [76459,'Flask — build server-backed web applications'],
 [85254,'Course conclusion']
] as const;
export function registeredCourseOutline(course:LearningCourseAggregate,session:ScheduledLearningSession,scope:TutorScope):LectureOverview|undefined{
 const videos=scope==='course'?course.videos:course.videos.filter(v=>session.segments.some(s=>s.sourceVideoId===v.id));
 if(videos.length!==1||videos[0].videoId!=='gmuTjeQUbTM'||videos[0].durationSec<85254)return undefined;
 const video=videos[0];
 const chapters=cs50xChapters.filter(([start],i)=>scope!=='session'||session.segments.some(s=>s.sourceVideoId===video.id&&start<s.endSec&&(cs50xChapters[i+1]?.[0]??video.durationSec)>s.startSec));
 if(!chapters.length)return undefined;
 return {title:scope==='session'?'CS50 · Session '+session.sessionNumber:'CS50 — Introduction to Computer Science',text:scope==='session'?'The publisher’s chapter schedule places this session in the following lecture(s). These are chapter-level learning objectives, not a transcript of this exact session.':'This course teaches you how to solve problems with code, from basic programming to databases and web applications. Here is the publisher’s chapter outline, with learning goals based on Harvard’s curriculum.',points:chapters.map(([start,label])=>{const h=Math.floor(start/3600);const m=Math.floor(start%3600/60);return h+':'+String(m).padStart(2,'0')+' — '+label;}),source:'Publisher chapter listing: https://www.youtube.com/watch?v=gmuTjeQUbTM · Curriculum: https://cs50.harvard.edu/x/syllabus/ · not transcript verified',hasEvidence:false};
}
