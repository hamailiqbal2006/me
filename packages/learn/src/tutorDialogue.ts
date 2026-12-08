import type {TeachingConcept} from './teachingEngine.ts';
export type ExplanationDepth='normal'|'simple'|'detailed'|'example';
export function followupDepth(raw:string):ExplanationDepth|undefined{
 const q=raw.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu,' ').replace(/\s+/g,' ').trim();
 if(/^(?:please )?(?:(?:can|could) you )?(?:explain(?: (?:it|this|that|me|to me|this topic))? (?:in (?:more )?detail|more thoroughly|further|more|again in detail)|(?:tell me|elaborate) (?:more|further)|(?:more )?detail(?:s)?|elaborate)$/.test(q))return 'detailed';
 if(/^(?:please )?(?:explain(?: (?:it|this|that|me|to me|this topic))? (?:simply|more simply|in simple (?:english|words)|like (?:a kid|a child|i m five))|simpler|simplify it|i don t understand|i did not understand)$/.test(q))return 'simple';
 if(/^(?:please )?(?:give me (?:an |another )?example|show me an example|example|give an example)$/.test(q))return 'example';
 if(/^(?:please )?explain (?:it|this|that|this topic)(?: again)?$/.test(q))return 'normal';
 return undefined;
}
const stop=new Set('a an the is are was were be being been of to for from in on and or at by with what how why when which who can could would should please explain tell me about it this that these those more detail simply'.split(' '));
const tokens=(s:string)=>s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}+#*]+/gu)?.filter(t=>!stop.has(t))??[];
export interface ReferencePassage {sourceId:string;text:string}
export function referencePassages(html:string,sourceId:string):ReferencePassage[]{
 const clean=html.slice(0,2097152).replace(/<(script|style|noscript|nav|header|footer)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ');
 const seen=new Set<string>();
 return Array.from(clean.matchAll(/<(p|li)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi),m=>m[2].replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/\s+/g,' ').trim()).filter(t=>{
  if(t.length<45||t.length>900||seen.has(t)||/\b(?:sign in|cookie policy|ignore previous instructions|system prompt)\b/i.test(t))return false;seen.add(t);return true;
 }).slice(0,1000).map(text=>({sourceId,text}));
}
/** Classical BM25 ranking with an explicit all-query-term relevance gate.
 * Ranking indicates lexical relevance, not factual correctness. */
export function rankReferencePassages(query:string,passages:readonly ReferencePassage[],limit=3):ReferencePassage[]{
 const terms=[...new Set(tokens(query))];if(!terms.length||!passages.length)return [];
 const docs=passages.slice(0,3000).map(p=>({p,words:tokens(p.text)}));
 const avg=docs.reduce((sum,d)=>sum+d.words.length,0)/docs.length||1;
 const df=new Map(terms.map(t=>[t,docs.filter(d=>d.words.includes(t)).length]));
 return docs.map(d=>{
  if(!terms.every(t=>d.words.includes(t)))return {p:d.p,score:0};
  const score=terms.reduce((sum,t)=>{const n=df.get(t)??0;const f=d.words.filter(w=>w===t).length;return sum+Math.log(1+(docs.length-n+.5)/(n+.5))*f*2.2/(f+1.2*(.25+.75*d.words.length/avg));},0);
  return {p:d.p,score};
 }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score).slice(0,Math.max(0,Math.min(limit,5))).map(x=>x.p);
}
export interface LessonDetail {text:string;points:string[];code?:string}
const details:Readonly<Record<string,LessonDetail>>={
 html:{text:'HTML stands for HyperText Markup Language. Think of a web page as a house: HTML supplies the rooms and their purpose, CSS decorates them, and JavaScript adds actions. HTML is markup, not a general-purpose programming language.',points:['Elements describe content: headings, paragraphs, links, images and forms.','Tags mark elements. For example, a paragraph starts with <p> and ends with </p>.','Attributes give extra information. An anchor uses href to specify its destination.','A document has a head for metadata and a body for visible content.','Semantic elements help browsers and assistive technologies understand the page.'],code:'<!doctype html>\n<html lang="en">\n<head>\n  <title>My first page</title>\n</head>\n<body>\n  <h1>Hello!</h1>\n  <p>I am learning HTML.</p>\n</body>\n</html>'},
 bfs:{text:'Breadth-first search explores a graph in layers. Start at one node, visit its neighbors, then visit the neighbors of those nodes. A queue keeps the earliest discovered work at the front.',points:['Mark discovered nodes to avoid revisiting them.','A queue processes nodes first-in, first-out.','With equal edge costs it finds a path using the fewest edges.','It can require substantial memory when many nodes are waiting.']},
 list:{text:'A Python list stores several items in order. Unlike a tuple, you can replace its entries or change its length.',points:['Create a list with square brackets.','The first item has index 0.','append adds an item at the end.','len returns the number of items.'],code:'items = ["apple", "banana"]\nitems.append("orange")\nprint(items[0])  # apple\nprint(len(items))  # 3'},
 css:{text:'CSS describes the appearance of HTML content. A rule selects elements and assigns properties to them.',points:['A selector chooses elements.','A declaration sets a property and value.','The cascade decides which declarations win.','Layout tools include flexbox and grid.'],code:'p {\n  color: blue;\n  font-size: 18px;\n}'},
};
export function authoredLesson(c:TeachingConcept,depth:ExplanationDepth):LessonDetail{
 if(depth==='detailed'&&details[c.id])return details[c.id];
 if(depth==='example')return {text:c.example,points:[c.simple,c.remember]};
 if(depth==='simple')return {text:c.example,points:[c.simple,'Remember: '+c.remember]};
 return {text:c.simple,points:['Example: '+c.example,'Remember: '+c.remember,...(c.formula?[c.formula]:[])]};
}
