// ME symbolic tutor: authored concepts, lexical evidence and deterministic quizzes.
// No language model, model weights, remote inference or training dependency.
export type TeachingConcept={id:string;title:string;aliases:string[];group:string;simple:string;example:string;remember:string;source:string;formula?:string};
const search='https://cs50.harvard.edu/ai/notes/0/';
const python='https://docs.python.org/3/tutorial/datastructures.html';
const web='https://developer.mozilla.org/en-US/docs/Learn_web_development/Core';
const ml='https://cs50.harvard.edu/ai/notes/4/';
const neural='https://cs50.harvard.edu/ai/notes/5/';
const cyber='https://cs50.harvard.edu/cybersecurity/notes/0/';
const make=(id:string,title:string,aliases:string[],group:string,simple:string,example:string,remember:string,source:string,formula?:string):TeachingConcept=>({id,title,aliases,group,simple,example,remember,source,formula});
export const TEACHING_CONCEPTS:readonly TeachingConcept[]=[
make('agent','Agent',['agent'],'search','An agent is the thing making decisions to reach a goal.','Imagine a robot choosing where to move in a maze.','The agent chooses actions.',search),
make('state','State',['state','states'],'search','A state describes the current situation of a problem.','Your current square in a maze is a state.','A state is where you are, not how you got there.',search),
make('initial','Initial state',['initial state','starting state'],'search','The initial state is the situation before the agent makes its first move.','The maze entrance is your initial state.','Every search begins from a starting state.',search),
make('actions','Actions',['actions','possible actions'],'search','Actions are the moves allowed in a particular situation.','At a maze corner you might be able to move left or right.','Not every action is allowed in every state.',search,'Actions(s)'),
make('transition','Transition model',['transition model','result function','result of an action'],'search','This rule tells you what situation comes next after you make a move.','Move right from a square and you arrive at its right-hand neighbor.','It connects the current state and action to the next state.',search,'Result(s, a)'),
make('goal','Goal test',['goal test','goal state'],'search','A goal test checks whether you have reached the desired situation.','Check whether your maze square is the exit.','It tells the search when it has found a solution.',search),
make('path','Path cost',['path cost','cost of a path'],'search','Path cost measures the total cost of the moves in a route.','Three roads costing 2, 4 and 1 units give a total cost of 7.','The cheapest route need not have the fewest moves.',search),
make('frontier','Frontier',['frontier'],'search','The frontier contains discovered possibilities that still need to be explored.','Keep a list of maze squares you know about but have not checked yet.','The search strategy decides which possibility to check next.',search),
make('bfs','Breadth-first search',['breadth-first search','breadth first search','bfs'],'algorithm','Explore nearby possibilities before looking farther away.','Check all rooms one door away before checking rooms two doors away.','Finds a shortest path in number of moves when all moves have equal cost.',search),
make('dfs','Depth-first search',['depth-first search','depth first search','dfs'],'algorithm','Follow one route deeply, then go back if it does not work.','Walk down a maze corridor until you reach a dead end.','It does not guarantee the shortest route.',search),
make('greedy','Greedy best-first search',['greedy best-first search','greedy best first search'],'algorithm','Choose the possibility that appears closest to the goal according to an estimate.','Head toward the exit based on straight-line distance, even if a wall blocks you.','It can overlook cheaper routes.',search),
make('astar','A* search',['a* search','a-star search','a star search'],'algorithm','Compare the cost already paid plus the estimated cost still remaining.','Choose a route by adding distance traveled and estimated distance left.','A suitable heuristic is needed for optimality guarantees.',search,'f(n) = g(n) + h(n)'),
make('heuristic','Heuristic',['heuristic','heuristics'],'algorithm','A heuristic is an estimate that helps decide what to explore next.','Straight-line distance can estimate how far you are from a destination.','An estimate is not necessarily the true remaining cost.',search),
make('list','Python list',['python list','lists','list'],'python','A list is an ordered collection whose items can be changed.','A shopping list can gain or lose items.','Use square brackets; positions start at zero.',python,'items = [1, 2, 3]'),
make('tuple','Python tuple',['python tuple','tuples','tuple'],'python','A tuple is an ordered collection whose positions cannot be reassigned.','A coordinate pair can be kept together as a tuple.','A tuple may contain mutable objects, even though its positions are fixed.',python,'point = (2, 3)'),
make('dict','Python dictionary',['python dictionary','dictionary','dictionaries','dict'],'python','A dictionary connects unique keys to values.','Look up a phone number using a contact name.','Keys must be hashable.',python,'ages = {"Ali": 20}'),
make('set','Python set',['python set','sets'],'python','A set stores distinct elements, without a positional order.','Put repeated names into a set to keep only distinct names.','Use it for membership and removing duplicates.',python,'unique = {1, 2, 3}'),
make('html','HTML',['html','hypertext markup language'],'web','HTML gives a web page its structure and meaning.','It tells the browser which text is a heading and which is a paragraph.','HTML describes content structure.',web),
make('css','CSS',['css'],'web','CSS controls how web content looks and is laid out.','Make a heading blue or place cards next to each other.','CSS handles presentation.',web),
make('js','JavaScript',['javascript'],'web','JavaScript can make a web page respond to actions and update its content.','Click a button to open a menu.','JavaScript provides behavior.',web),
make('accessibility','Web accessibility',['web accessibility','accessibility'],'web','Accessibility means designing websites so people with different abilities can use them.','A meaningful label helps someone using a screen reader understand a button.','Do not rely only on color or a mouse.',web),
make('supervised','Supervised learning',['supervised learning'],'ml','Learn a rule from examples that already have correct answers.','Show a computer pictures labeled cat or dog, then ask it to label a new picture.','Training examples include target answers.',ml),
make('unsupervised','Unsupervised learning',['unsupervised learning'],'ml','Find patterns in examples without being given their correct labels.','Group similar books without being told their categories.','There are no supplied target labels.',ml),
make('classification','Classification',['classification'],'ml','Predict which category an item belongs to.','Decide whether an email is spam or not spam.','The output is a category rather than a continuous number.',ml),
make('regression','Regression',['regression'],'ml','Predict a numerical value from information about an item.','Estimate the price of a house from its size.','The prediction is a number.',ml),
make('reinforcement','Reinforcement learning',['reinforcement learning'],'ml','Learn which actions work well by observing rewards and consequences.','A game-playing agent improves by practicing moves and receiving scores.','The learner tries to maximize expected cumulative reward.',ml),
make('neural-network','Neural network',['neural network','neural networks'],'neural','A network of connected mathematical units transforms inputs into outputs.','A network can turn pixel values into a prediction about a picture.','Training adjusts the connections to improve predictions.',neural),
make('backprop','Backpropagation',['backpropagation'],'neural','Calculate how changes in network parameters affect the prediction error.','Trace the error backward through the layers to find which connections contributed.','It computes gradients; an optimizer uses them to update weights.',neural),
make('activation','Activation function',['activation function','activation functions'],'neural','Transform a unit’s combined input into its output.','A ReLU unit passes positive numbers through and changes negative numbers to zero.','Nonlinear activations allow networks to learn nonlinear relationships.',neural,'ReLU(x) = max(0, x)'),
make('convolution','Convolution',['convolutional neural network','convolution','convolutional networks'],'neural','Apply a small pattern detector at multiple locations in an input.','Slide a small window over an image to detect edges.','Shared filters can detect similar patterns in different positions.',neural),
make('mfa','Multi-factor authentication',['multi-factor authentication','multifactor authentication','two-factor authentication','mfa','2fa'],'accounts','Require proof from more than one kind of authentication factor.','Use a password and a security key to sign in.','Two passwords are not two different factor types.',cyber),
make('otp','One-time password',['one-time password','one time password','otp'],'accounts','A temporary authentication code intended for one use.','Enter a short-lived code from an authenticator app.','Do not share a sign-in code with someone who asks for it.',cyber),
make('manager','Password manager',['password manager','password managers'],'accounts','A tool that stores and helps create passwords securely.','Keep unique account passwords in an encrypted vault.','Protect the vault with a strong master credential.',cyber),
make('reuse','Password reuse',['password reuse','same password','reusing passwords'],'accounts','Using the same password for several services creates a shared risk.','If one website leaks your password, other accounts using it become vulnerable.','Use a different password for each account.',cyber),
make('passkey','Passkey',['passkey','passkeys'],'accounts','A sign-in credential based on public-key cryptography rather than a shared password.','Unlock your device to prove you hold the private credential.','The private key is not sent to the website.',cyber),
];
const normalize=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}*]+/gu,' ').trim();
const phrase=(s:string,t:string)=>(' '+normalize(s)+' ').includes(' '+normalize(t)+' ');
export type TeachingEvidence={text:string;startSec:number;endSec:number;sourceVideoId:string};
export type TaughtConcept=TeachingConcept&{evidence:TeachingEvidence};
export function identifySessionConcepts(evidence:readonly TeachingEvidence[],courseTitle:string):TaughtConcept[]{
 const isPython=/python|programming|computer science|cs50/i.test(courseTitle);
 return TEACHING_CONCEPTS.flatMap(c=>{
  if(c.group==='python'&&!isPython)return [];
  if((c.group==='search'||c.group==='algorithm')&&!/artificial intelligence|\bai\b|search|algorithms|cs50/i.test(courseTitle))return [];
  if((c.group==='ml'||c.group==='neural')&&!/artificial intelligence|\bai\b|machine learning|neural|cs50/i.test(courseTitle))return [];
  if(c.group==='accounts'&&!/security|hacking|accounts/i.test(courseTitle))return [];
  const hit=evidence.find(e=>c.aliases.some(a=>phrase(e.text,a)));
  return hit?[{...c,evidence:hit}]:[];
 }).sort((a,b)=>a.evidence.startSec-b.evidence.startSec);
}
export function findTeachingTopic(concepts:readonly TaughtConcept[],query:string):TaughtConcept|undefined{
 const q=normalize(query);
 return [...concepts].sort((a,b)=>Math.max(...b.aliases.map(x=>x.length))-Math.max(...a.aliases.map(x=>x.length))).find(c=>normalize(c.title)===q||c.aliases.some(a=>normalize(a)===q||phrase(q,a)));
}
export type TopicQuestion={id:string;prompt:string;options:string[];correctIndex:number;explanation:string;source:string};
export function makeTopicQuiz(concepts:readonly TeachingConcept[],topicId?:string,seed=1):TopicQuestion[]{
 let state=seed|0||1;
 const shuffle=<T>(values:readonly T[]):T[]=>{const a=[...values];for(let i=a.length-1;i>0;i--){state^=state<<13;state^=state>>>17;state^=state<<5;const j=(state>>>0)%(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;};
 const selected=topicId?concepts.filter(c=>c.id===topicId):concepts;
 return selected.flatMap(c=>{
 const peers=shuffle(TEACHING_CONCEPTS.filter(p=>p.group===c.group&&p.id!==c.id)).slice(0,3);
 if(peers.length!==3)return [];
 const variants=[{kind:'definition',prompt:'Which statement best describes '+c.title+'?',correct:c.simple,others:peers.map(p=>p.simple)}];
 if(topicId)variants.push({kind:'application',prompt:'Which example illustrates '+c.title+'?',correct:c.example,others:peers.map(p=>p.example)},{kind:'takeaway',prompt:'Which principle is important to remember about '+c.title+'?',correct:c.remember,others:peers.map(p=>p.remember)});
 return variants.map(v=>{const options=shuffle([v.correct,...v.others]);return {id:c.id+':'+v.kind,prompt:v.prompt,options,correctIndex:options.indexOf(v.correct),explanation:c.simple+' '+c.remember,source:c.source};});
 });
}
export function gradeTopicQuiz(questions:readonly TopicQuestion[],answers:Readonly<Record<string,number>>){
 const correct=questions.filter(q=>answers[q.id]===q.correctIndex).length;
 return {correct,total:questions.length,percent:questions.length?Math.round(correct/questions.length*100):0};
}

export function teachingReferenceId(source:string):string|undefined {
 return source===search?'cs50-search':source===python?'python-data':source===web?'mdn-core':source===ml?'cs50-learning':source===neural?'cs50-neural':source===cyber?'cs50-accounts':undefined;
}

/** A typed route command must resolve to exactly one course and a real session. */
export function resolveTutorSessionCommand<T extends {id:string;title:string;shortTitle?:string|null;sessions:readonly {id:string;sessionNumber:number}[]}>(courses:readonly T[],command:string):{courseId:string;sessionId:string}|undefined{
 const match=command.trim().match(/^(?:explain\s+)?(.+?)\s*\+?\s+session\s+(\d+)\s*[.!]?$/i);
 if(!match)return undefined;
 const wanted=normalize(match[1].replace(/\+\s*$/,''));
 if(!wanted)return undefined;
 const matches=courses.filter(c=>[c.title,c.shortTitle??''].some(t=>normalize(t)===wanted));
 const candidates=matches.length?matches:courses.filter(c=>[c.title,c.shortTitle??''].some(t=>phrase(t,wanted)));
 if(candidates.length!==1)return undefined;
 const session=candidates[0].sessions.find(s=>s.sessionNumber===Number(match[2]));
 return session?{courseId:candidates[0].id,sessionId:session.id}:undefined;
}

/** Direct questions need no course or fabricated lecture evidence. */
export function directTeachingQuery(query:string):string {
 let q=query.trim().replace(/[.!?]+$/,'').trim();
 q=q.replace(/^(?:please\s+)?(?:(?:can|could|would) you\s+)?(?:what (?:is|are)|explain(?: (?:to me|me))?|teach me(?: about)?|tell me about|define|test me on|quiz me on)\s+/i,'');
 q=q.replace(/^what does (.+?) stand for$/i,'$1');
 q=q.replace(/^what (?:is|are) (.+?) used for$/i,'$1');
 q=q.replace(/\s+(?:in (?:more )?detail|in simple english|in simple words|simply|like (?:a kid|a child)|with examples?|used for)\s*$/i,'');
 return q.trim();
}
export function findDirectTeachingConcept(query:string):TeachingConcept|undefined {
 const wanted=normalize(directTeachingQuery(query).replace(/^(?:a|an|the)\s+/i,''));
 const matches=TEACHING_CONCEPTS.filter(c=>[c.title,...c.aliases].some(a=>normalize(a)===wanted));
 return matches.length===1?matches[0]:undefined;
}
