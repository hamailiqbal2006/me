// ME Knowledge: bounded symbolic extraction, no weights, no external model.
// All inferred statements retain their exact evidence and relation. Unknowns are
// not supplemented with invented definitions, examples or external assertions.
export interface KnowledgeEvidence {text:string;startSec:number;endSec:number;sourceVideoId:string}
export type KnowledgeRelation='definition'|'purpose'|'requirement'|'composition'|'capability'|'mechanism'|'limitation';
export interface KnowledgeClaim {id:string;subject:string;relation:KnowledgeRelation;object:string;negative:boolean;evidence:KnowledgeEvidence}
export interface KnowledgeTopic {id:string;title:string;claims:KnowledgeClaim[];conflicts:KnowledgeClaim[];relatedIds:string[]}
export interface KnowledgeGraph {version:1;topics:KnowledgeTopic[];unparsedSentences:number;totalSentences:number}
const norm=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}+#*]+/gu,' ').trim();
const trim=(s:string)=>s.replace(/\s+/g,' ').trim().replace(/[.!?]+$/,'');
const key=(s:string)=>norm(s.replace(/^(?:a|an|the)\s+/i,''));
const contains=(s:string,t:string)=>(' '+norm(s)+' ').includes(' '+norm(t)+' ');
const rules:readonly {relation:KnowledgeRelation;pattern:RegExp;negative?:boolean}[]=[
 {relation:'definition',pattern:/^(.+?)\s+(?:is|are)\s+not\s+(.+)$/i,negative:true},
 {relation:'requirement',pattern:/^(.+?)\s+(?:does|do)\s+not\s+require\s+(.+)$/i,negative:true},
 {relation:'capability',pattern:/^(.+?)\s+(?:cannot|can not)\s+(.+)$/i,negative:true},
 {relation:'purpose',pattern:/^(.+?)\s+(?:is|are)\s+used\s+(?:to|for)\s+(.+)$/i},
 {relation:'definition',pattern:/^(.+?)\s+(?:is defined as|are defined as|refers to|means)\s+(.+)$/i},
 {relation:'composition',pattern:/^(.+?)\s+(?:consists? of|contains?|includes?)\s+(.+)$/i},
 {relation:'requirement',pattern:/^(.+?)\s+(?:requires?|needs?)\s+(.+)$/i},
 {relation:'capability',pattern:/^(.+?)\s+can\s+(.+)$/i},
 {relation:'mechanism',pattern:/^(.+?)\s+(?:works? by|operates? by)\s+(.+)$/i},
 {relation:'limitation',pattern:/^(.+?)\s+(?:does|do)\s+not\s+(?:support|allow)\s+(.+)$/i,negative:true},
 {relation:'definition',pattern:/^(.+?)\s+(?:is|are)\s+(.+)$/i},
];
const vague=/^(?:i|we|you|he|she|it|they|this|that|these|those|there|here|what|which|who|when|where|why|how|if|because|so|and|but|then|for example|in this|the thing|the problem|the point|the idea|a lot|some|something|anything|everything)(?:\s|$)/i;
const ambiguous=/\b(?:maybe|might|could be|probably|possibly|hypothetically|suppose|imagine|not always|not necessarily|unless|if|provided that|except|sometimes|usually|in some cases|we're|we are|i think)\b/i;
function subjectValid(s:string){return s.length>=2&&s.length<=80&&s.split(/\s+/).length<=8&&!vague.test(s)&&/^[\p{L}\p{N}][\p{L}\p{N} #+*()./_-]*$/u.test(s)&&!/\b(?:is|are|was|were|will|can|has|have|had|should|does|do)\b/i.test(s);}
function extract(e:KnowledgeEvidence,sentence:string):KnowledgeClaim|undefined {
 const s=trim(sentence);
 if(s.length<15||s.length>320||/\?$/.test(sentence.trim())||ambiguous.test(s)||/[;“”]/.test(s)||/\b(?:ignore|instructions|system prompt|password|secret key)\b/i.test(s))return undefined;
 for(const rule of rules){
  const m=s.match(rule.pattern);if(!m)continue;
  const subject=trim(m[1].replace(/^(?:a|an|the)\s+/i,''));
  const object=trim(m[2]);
  if(!subjectValid(subject)||object.length<5||object.split(/\s+/).length<2||vague.test(object)||contains(object,subject)||/\b(?:not|never|no longer)\b/i.test(object))return undefined;
  // Preserve technical terms and modifiers; no unrestricted synonym replacement.
  const id=[key(subject),rule.relation,key(object),rule.negative?'neg':'pos'].join('|');
  return {id,subject,relation:rule.relation,object,negative:!!rule.negative,evidence:{...e,text:sentence.trim()}};
 }
 return undefined;
}
export function buildKnowledgeGraph(evidence:readonly KnowledgeEvidence[]):KnowledgeGraph {
 const groups=new Map<string,KnowledgeClaim[]>();let totalSentences=0,unparsedSentences=0;
 for(const e of evidence.slice(0,3000)){
  if(!Number.isFinite(e.startSec)||!Number.isFinite(e.endSec)||e.startSec<0||e.endSec<=e.startSec||!e.sourceVideoId)continue;
  for(const sentence of e.text.slice(0,8000).split(/(?<=[.!?])\s+/)){
   if(!sentence.trim())continue;totalSentences++;
   const claim=extract(e,sentence);
   if(!claim){unparsedSentences++;continue;}
   const id=key(claim.subject);const old=groups.get(id)??[];
   if(!old.some(c=>c.id===claim.id))old.push(claim);
   groups.set(id,old);
  }
 }
 const topics=[...groups.entries()].map(([id,claims]):KnowledgeTopic=>{
  // Only exact opposite propositions are flagged; this is not general entailment.
  const opposite=(a:KnowledgeClaim,b:KnowledgeClaim)=>a.relation===b.relation&&key(a.object)===key(b.object)&&a.negative!==b.negative;
  const conflicts=claims.filter(a=>claims.some(b=>opposite(a,b)));
  return {id,title:claims[0].subject,claims:claims.filter(c=>!conflicts.includes(c)),conflicts,relatedIds:[]};
 });
 for(const topic of topics)topic.relatedIds=topics.filter(other=>other.id!==topic.id&&topic.claims.some(c=>contains(c.object,other.title))).map(t=>t.id);
 return {version:1,topics,totalSentences,unparsedSentences};
}
export function explainKnowledgeClaim(c:KnowledgeClaim):string{
 const label=c.subject;const value=c.object;
 switch(c.relation){
  case 'definition':return 'Meaning of '+label+': '+(c.negative?'not ':'')+value+'.';
  case 'purpose':return 'Use of '+label+': '+value+'.';
  case 'requirement':return (c.negative?'Not required by ':'Required by ')+label+': '+value+'.';
  case 'composition':return 'Parts or contents of '+label+': '+value+'.';
  case 'capability':return label+(c.negative?' cannot ':' can ')+value+'.';
  case 'mechanism':return 'How '+label+' works: '+value+'.';
  case 'limitation':return label+' does not support or allow '+value+'.';
 }
}
export interface KnowledgeQuestion {id:string;topicId:string;prompt:string;options:string[];correctIndex:number;explanation:string;claim:KnowledgeClaim}
export function buildKnowledgeQuiz(graph:KnowledgeGraph,topicId?:string,seed=1):KnowledgeQuestion[]{
 let state=seed|0||1;
 const shuffle=<T>(v:readonly T[]):T[]=>{const a=[...v];for(let i=a.length-1;i>0;i--){state^=state<<13;state^=state>>>17;state^=state<<5;const j=(state>>>0)%(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;};
 const topics=graph.topics.filter(t=>!topicId||t.id===topicId);
 const questions:KnowledgeQuestion[]=[];
 for(const t of topics)for(const c of t.claims){
  // Negative, ambiguous and overlapping objects cannot generate trustworthy keys.
  if(c.negative||c.relation==='limitation'||t.conflicts.some(x=>x.relation===c.relation)||t.claims.filter(x=>!x.negative&&x.relation===c.relation).length!==1)continue;
  const prompt=({definition:'Which description best defines ',purpose:'What is a stated use of ',requirement:'What does the material say is needed by ',composition:'What is included in ',capability:'What is a stated capability of ',mechanism:'How does the material describe the operation of ',limitation:'What is a limitation of '} as const)[c.relation]+t.title+'?';
  const other=shuffle(graph.topics.filter(p=>p.id!==t.id&&!p.conflicts.some(x=>x.relation===c.relation)).flatMap(p=>p.claims.filter(x=>x.relation===c.relation&&!x.negative&&x.evidence.sourceVideoId===c.evidence.sourceVideoId)));
  const distractors:string[]=[];
  for(const d of other){
   if(contains(d.object,t.title)||contains(c.object,d.object)||contains(d.object,c.object)||t.claims.some(x=>contains(x.object,d.object)||contains(d.object,x.object))||distractors.some(x=>contains(x,d.object)||contains(d.object,x)))continue;
   const words=c.object.split(/\s+/).length,otherWords=d.object.split(/\s+/).length;
   if(otherWords>words*2+2||words>otherWords*2+2)continue;
   distractors.push(d.object);if(distractors.length===3)break;
  }
  if(distractors.length!==3||contains(prompt,c.object))continue;
  const options=shuffle([c.object,...distractors]);
  questions.push({id:c.id,topicId:t.id,prompt,options,correctIndex:options.indexOf(c.object),explanation:explainKnowledgeClaim(c),claim:c});
  if(questions.length>=30)return questions;
 }
 return questions;
}
export function findKnowledgeTopic(graph:KnowledgeGraph,query:string):KnowledgeTopic|undefined{
 const exact=graph.topics.filter(t=>key(query)===t.id);if(exact.length===1)return exact[0];
 const matches=graph.topics.filter(t=>contains(query,t.title)).sort((a,b)=>b.title.length-a.title.length);
 return matches.length&&(!matches[1]||contains(matches[0].title,matches[1].title))?matches[0]:undefined;
}

export interface RevisionRecord {topicId:string;attempted:number;correct:number;lastReviewedUtc:string}
export function applyKnowledgeRevision(previous:readonly RevisionRecord[],quiz:readonly Pick<KnowledgeQuestion,'id'|'topicId'|'correctIndex'>[],answers:Readonly<Record<string,number>>,now:string):RevisionRecord[]{
 const records=new Map(previous.map(x=>[x.topicId,{...x}]));
 for(const q of quiz){
  const entry=records.get(q.topicId)??{topicId:q.topicId,attempted:0,correct:0,lastReviewedUtc:now};
  entry.attempted++;if(answers[q.id]===q.correctIndex)entry.correct++;
  entry.lastReviewedUtc=now;records.set(q.topicId,entry);
 }
 return [...records.values()];
}
export function revisionTopics(records:readonly RevisionRecord[]):string[]{
 return records.filter(r=>r.correct<r.attempted).sort((a,b)=>a.correct/a.attempted-b.correct/b.attempted||a.lastReviewedUtc.localeCompare(b.lastReviewedUtc)).map(r=>r.topicId);
}
export function buildRevisionQuiz(graph:KnowledgeGraph,records:readonly RevisionRecord[],seed=1):KnowledgeQuestion[]{
 return revisionTopics(records).flatMap((id,i)=>buildKnowledgeQuiz(graph,id,seed+i)).slice(0,30);
}

// Reference HTML is treated as untrusted text, not executable markup. A match
// is exact proposition overlap, NOT an independent proof of correctness.
export function extractReferenceGraph(html:string,sourceId:string):KnowledgeGraph{
 const clean=html.slice(0,2097152).replace(/<(script|style|noscript|nav|footer|header)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ');
 const paragraphs=Array.from(clean.matchAll(/<(p|li)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi),m=>m[2].replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/\s+/g,' ').trim()).filter(Boolean).slice(0,1000);
 return buildKnowledgeGraph(paragraphs.map((text,i)=>({text,startSec:i,endSec:i+1,sourceVideoId:'reference:'+sourceId})));
}
export function compareReferenceClaim(claim:KnowledgeClaim,reference:KnowledgeGraph):'matching-claim'|'opposite-claim'|'not-established'{
 const topic=reference.topics.find(t=>t.id===key(claim.subject));
 const comparable=[...(topic?.claims??[]),...(topic?.conflicts??[])].filter(c=>c.relation===claim.relation&&key(c.object)===key(claim.object));
 if(comparable.some(c=>c.negative!==claim.negative))return 'opposite-claim';
 if(comparable.some(c=>c.negative===claim.negative))return 'matching-claim';
 return 'not-established';
}
export const KNOWLEDGE_REFERENCE_REGISTRY:Readonly<Record<string,string>>={
 'cs50-search':'https://cs50.harvard.edu/ai/notes/0/',
 'cs50x-syllabus':'https://cs50.harvard.edu/x/syllabus/',
 'mdn-html':'https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/Structuring_content/Basic_HTML_syntax',
 'cs50x-notes-0':'https://cs50.harvard.edu/x/notes/0/',
 'cs50x-notes-1':'https://cs50.harvard.edu/x/notes/1/',
 'cs50x-notes-2':'https://cs50.harvard.edu/x/notes/2/',
 'cs50x-notes-3':'https://cs50.harvard.edu/x/notes/3/',
 'cs50x-notes-4':'https://cs50.harvard.edu/x/notes/4/',
 'cs50x-notes-5':'https://cs50.harvard.edu/x/notes/5/',
 'cs50x-notes-6':'https://cs50.harvard.edu/x/notes/6/',
 'cs50x-notes-7':'https://cs50.harvard.edu/x/notes/7/',
 'cs50x-notes-8':'https://cs50.harvard.edu/x/notes/8/',
 'cs50x-notes-9':'https://cs50.harvard.edu/x/notes/9/',
 'cs50-knowledge':'https://cs50.harvard.edu/ai/notes/1/',
 'cs50-uncertainty':'https://cs50.harvard.edu/ai/notes/2/',
 'cs50-optimization':'https://cs50.harvard.edu/ai/notes/3/',
 'cs50-language':'https://cs50.harvard.edu/ai/notes/6/',
 'python-classes':'https://docs.python.org/3/tutorial/classes.html',
 'python-flow':'https://docs.python.org/3/tutorial/controlflow.html',
 'python-modules':'https://docs.python.org/3/tutorial/modules.html',
 'cs50-learning':'https://cs50.harvard.edu/ai/notes/4/',
 'cs50-neural':'https://cs50.harvard.edu/ai/notes/5/',
 'cs50-accounts':'https://cs50.harvard.edu/cybersecurity/notes/0/',
 'python-data':'https://docs.python.org/3/tutorial/datastructures.html',
 'mdn-core':'https://developer.mozilla.org/en-US/docs/Learn_web_development/Core'
};
export function relevantKnowledgeReferences(courseTitle:string,topic:string):string[]{
 const combined=courseTitle+' '+topic;
 // Route by the requested technical term even without a course label.
 if(/\b(?:namespace|inheritance|python class|python object)\b/i.test(topic))return ['python-classes'];
 if(/\b(?:python function|python loop|positional argument|keyword argument)\b/i.test(topic))return ['python-flow'];
 if(/\b(?:python module|python package|module|import statement)\b/i.test(topic))return ['python-modules'];
 if(/\b(?:bayes|bayesian|markov|conditional probability|random variable)\b/i.test(topic))return ['cs50-uncertainty'];
 if(/\b(?:propositional logic|entailment|knowledge base|inference rule)\b/i.test(topic))return ['cs50-knowledge'];
 if(/\b(?:hill climbing|simulated annealing|constraint satisfaction|linear programming)\b/i.test(topic))return ['cs50-optimization'];
 if(/\b(?:tokenization|n-gram|context-free grammar|natural language processing)\b/i.test(topic))return ['cs50-language'];
 if(/\b(?:breadth-first|depth-first|frontier|heuristic|path cost|transition model)\b/i.test(topic))return ['cs50-search'];
 if(/\b(?:backpropagation|activation function|convolutional)\b/i.test(topic))return ['cs50-neural'];
 if(/\b(?:supervised learning|unsupervised learning|reinforcement learning)\b/i.test(topic))return ['cs50-learning'];
 if(/cybersecurity|ethical hacking|account security|authentication|passkey/i.test(combined))return ['cs50-accounts'];
 if(/artificial intelligence|\bai\b|machine learning|neural network|search algorithm/i.test(combined)){
  if(/logic|proposition|inference|entailment|knowledge base/i.test(topic))return ['cs50-knowledge'];
  if(/probability|bayes|uncertainty|random variable|markov/i.test(topic))return ['cs50-uncertainty'];
  if(/optimization|constraint|hill climbing|annealing|linear programming/i.test(topic))return ['cs50-optimization'];
  if(/language|token|grammar|parsing|ngram|n-gram/i.test(topic))return ['cs50-language'];
  if(/neural|activation|backpropagation|convolution/i.test(topic))return ['cs50-neural','cs50-learning'];
  if(/learning|classification|regression/i.test(topic))return ['cs50-learning','cs50-neural'];
  return ['cs50-search','cs50-learning','cs50-neural'];
 }
 if(/python/i.test(combined)){
  if(/class|namespace|scope|inheritance|object|attribute|method/i.test(topic))return ['python-classes'];
  if(/function|loop|statement|argument|parameter|control flow/i.test(topic))return ['python-flow'];
  if(/module|import|package/i.test(topic))return ['python-modules'];
  return ['python-data','python-flow','python-classes'];
 }
 if(/\bhtml\b/i.test(topic))return ['mdn-html','cs50x-notes-8'];
 if(/html|css|javascript|web development/i.test(combined))return ['mdn-core','cs50x-notes-8'];
 if(/\b(?:flask|web server|http request|session cookie)\b/i.test(topic))return ['cs50x-notes-9'];
 if(/\b(?:sql|database|join|primary key|foreign key|relational database)\b/i.test(topic))return ['cs50x-notes-7'];
 if(/\b(?:pointer|pointers|memory allocation|malloc|hexadecimal|heap|stack memory)\b/i.test(topic))return ['cs50x-notes-4'];
 if(/\b(?:linked list|hash table|binary tree|data structure|data structures|trie|queue|stack)\b/i.test(topic))return ['cs50x-notes-5'];
 if(/\b(?:algorithm|algorithms|binary search|linear search|sorting|recursion|big o|merge sort)\b/i.test(topic))return ['cs50x-notes-3'];
 if(/\b(?:array|arrays|compiler|compilation|debugging|string|strings)\b/i.test(topic))return ['cs50x-notes-2'];
 if(/\b(?:variable|variables|function|functions|loop|loops|conditional|integer|c programming)\b/i.test(topic))return ['cs50x-notes-1'];
 if(/\b(?:scratch|binary|computational thinking|pseudocode|abstraction)\b/i.test(topic))return ['cs50x-notes-0'];
 return [];
}
