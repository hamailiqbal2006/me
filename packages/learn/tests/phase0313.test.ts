import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAuthoritativeLearningPlan,
  detectScheduleConflicts,
  formatStudyTime12h,
  courseDashboardSlot,
  orderDashboardCourses,
  buildSessionStudyMaterial,
  classifyTutorIntent,
  overviewScope,
  buildLectureOverview,
  registeredCourseOutline,
  normalizeTutorTopic,
  resolveExactTutorTopic,
  buildKnowledgeGraph,
  relevantKnowledgeReferences,
  identifySessionConcepts,
  findTeachingTopic,
  makeTopicQuiz,
  gradeTopicQuiz,
  teachingReferenceId,
  resolveTutorSessionCommand,
  suggestConflictFreeTimeSlots,
  resolveLocalDateTimeToUtcIso,
  resolveLearningAction,
  resolveOverviewLearningAction,
  formatSessionRelativeClock,
  findSessionUnresolvedGaps,
  alignWatchedCoverageWithTranscript,
} from '../src/index.ts';
import {
  MIN_ORDINARY_DAILY_MINUTES,
  type LearningCourseAggregate,
  type ScheduledLearningSession,
  type SourceVideoDescriptor,
  type TodayLearningOverview,
} from '@me/contracts';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCourseFixture(overrides?: Partial<LearningCourseAggregate>): LearningCourseAggregate {
  const video: SourceVideoDescriptor = {
    id: 'sv_1',
    orderIndex: 0,
    videoId: '5NgNicANyqM',
    title: 'CS50 AI Full Course',
    durationSec: 42682,
    availability: 'available',
    durationSource: 'youtube_player',
    isLiveOrUnbounded: false,
  };
  const sess: ScheduledLearningSession = {
    id: 'sess_1',
    sessionNumber: 1,
    title: 'Session 01: 00:00:00–00:30:00',
    totalDurationSec: 1800,
    segments: [
      {
        id: 'seg_1',
        orderIndex: 0,
        sourceVideoId: 'sv_1',
        videoId: '5NgNicANyqM',
        videoTitle: 'CS50 AI Full Course',
        startSec: 0,
        endSec: 1800,
        durationSec: 1800,
        sourcePosition: { kind: 'video_seconds', videoId: '5NgNicANyqM', positionSec: 0 },
      },
    ],
    courseId: 'c_1',
    planId: 'p_1',
    scheduledDateLocal: '2026-12-08',
    scheduledStartUtc: '2026-12-08T19:30:00Z',
    scheduledEndUtc: '2026-12-08T20:00:00Z',
    reservedEndUtc: '2026-12-08T20:15:00Z',
    examDurationSec: 900,
    timezoneId: 'UTC',
    state: 'ready',
    sessionMode: 'adaptive_daily',
    cursorStartSec: 0,
    cursorStartVideoIndex: 0,
    targetQuotaSec: 1800,
    uniqueCoveredSec: 0,
    skippedSec: 0,
    actualElapsedSec: 0,
    verifiedCoverageSec: 0,
    coveragePercent: 0,
    assessmentStatus: 'pending',
  };

  return {
    id: 'c_1',
    title: "CS50's Introduction to Artificial Intelligence with Python",
    shortTitle: undefined,
    sourceKind: 'youtube_video',
    normalizedSourceKey: 'yt:video:5NgNicANyqM',
    sourceUrl: 'https://www.youtube.com/watch?v=5NgNicANyqM',
    channelName: 'CS50',
    status: 'active',
    totalDurationSec: 42682,
    videos: [video],
    sessions: [sess],
    checkpoints: {},
    notes: [],
    metadataVerificationState: 'verified',
    metadataProvider: 'youtube_player',
    integrityStatus: 'ok',
    schedulingMode: 'fixed_duration',
    planVersion: 1,
    policyVersion: '2026.03.1.3',
    examDurationMinutes: 15,
    dailyTargetMinutes: 30,
    selectedWeekdays: [1, 2, 3, 4, 5],
    preferredStartTimeLocal: '19:30',
    timezoneId: 'UTC',
    startDateLocal: '2026-12-08',
    completionPercent: 0,
    completedSessionsCount: 0,
    totalSessionsCount: 24,
    verifiedCoveredSec: 0,
    createdAtUtc: '2026-12-08T10:00:00Z',
    updatedAtUtc: '2026-12-08T10:00:00Z',
    ...overrides,
  };
}

describe('Phase 03.1.3 — 30m policy, ActionResolver, boundary gaps, compilation mapping & fuzz', () => {
  it('enforces >=30m ordinary daily commitment while preserving internal QA fixture escape hatch', () => {
    assert.throws(
      () =>
        buildAuthoritativeLearningPlan({
          courseId: 'c_pol',
          planId: 'p_pol',
          sources: [{ sourceVideoId: 'sv1', videoId: 'e5ExoaAJtxc', videoTitle: 'AI', durationSec: 99112, orderIndex: 0 }],
          dailyMinutes: 2,
          nowLocalDate: '2026-12-08',
          config: {
            schedulingMode: 'fixed_duration',
            startDateLocal: '2026-12-08',
            selectedWeekdays: [1, 2, 3, 4, 5],
            preferredTimeLocal: '19:30',
            timezoneId: 'UTC',
          },
        }),
      /at least 30 minutes/
    );

    const minPlan = buildAuthoritativeLearningPlan({
      courseId: 'c_pol30',
      planId: 'p_pol30',
      sources: [{ sourceVideoId: 'sv1', videoId: 'e5ExoaAJtxc', videoTitle: 'AI', durationSec: 99112, orderIndex: 0 }],
      dailyMinutes: MIN_ORDINARY_DAILY_MINUTES,
      nowLocalDate: '2026-12-08',
      config: {
        schedulingMode: 'fixed_duration',
        startDateLocal: '2026-12-08',
        selectedWeekdays: [1, 2, 3, 4, 5],
        preferredTimeLocal: '19:30',
        timezoneId: 'UTC',
      },
    });
    assert.equal(minPlan.dailyMinutes, 30);
    assert.equal(minPlan.sessions[0].totalDurationSec, 1800);

    const legacyQa = buildAuthoritativeLearningPlan({
      courseId: 'c_leg',
      planId: 'p_leg',
      sources: [{ sourceVideoId: 'sv1', videoId: 'e5ExoaAJtxc', videoTitle: 'AI', durationSec: 120, orderIndex: 0 }],
      dailyMinutes: 2,
      nowLocalDate: '2026-12-08',
      config: {
        schedulingMode: 'fixed_duration',
        startDateLocal: '2026-12-08',
        selectedWeekdays: [1, 2, 3, 4, 5],
        preferredTimeLocal: '19:30',
        timezoneId: 'UTC',
        allowQaFixtureDuration: true,
      },
    });
    assert.equal(legacyQa.dailyMinutes, 2);
  });

  it('resolves unified CTAs and detects internal 115s/120s boundary gaps deterministically', () => {
    const c1 = makeCourseFixture({
      sessions: [
        {
          ...makeCourseFixture().sessions[0],
          state: 'content_complete',
          uniqueCoveredSec: 1800,
          assessmentStatus: 'insufficient_material',
        },
      ],
    });
    const rMat = resolveLearningAction(c1);
    assert.equal(rMat.action, 'ADD_LEARNING_MATERIAL');
    assert.equal(rMat.primaryLabel, 'Add Lecture Material');

    const c2 = makeCourseFixture({
      sessions: [
        {
          ...makeCourseFixture().sessions[0],
          state: 'exam_ready',
          uniqueCoveredSec: 1800,
          assessmentStatus: 'ready',
        },
      ],
    });
    const rExam = resolveLearningAction(c2);
    assert.equal(rExam.action, 'START_EXAM');
    assert.equal(rExam.primaryLabel, 'Start Exam');

    const overview: TodayLearningOverview = {
      hasActiveCourses: true,
      repairRequiredCount: 0,
      nextCourseId: c2.id,
      nextCourseTitle: c2.title,
      nextCourseShortTitle: 'CS50 — Artificial Intelligence',
      nextSessionId: 'sess_1',
      nextSessionTitle: c2.sessions[0].title,
      nextSessionNumber: 1,
      totalSessions: 24,
      scheduledTimeLabel: '19:30',
      scheduledDateLocal: '2026-12-08',
      remainingDurationSec: 0,
      courseProgressPercent: 4,
      nextAssessmentStatus: 'ready',
      todaySessions: [
        {
          courseId: c2.id,
          courseTitle: c2.title,
          courseShortTitle: 'CS50 — Artificial Intelligence',
          sessionId: 'sess_1',
          sessionNumber: 1,
          totalSessions: 24,
          sessionTitle: c2.sessions[0].title,
          scheduledStartUtc: '2026-12-08T19:30:00Z',
          scheduledEndUtc: '2026-12-08T20:00:00Z',
          reservedEndUtc: '2026-12-08T20:15:00Z',
          durationMinutes: 30,
          examDurationMinutes: 15,
          uniqueCoveredSec: 1800,
          targetQuotaSec: 1800,
          assessmentStatus: 'ready',
          state: 'exam_ready',
        },
      ],
      stats: {
        totalVerifiedLearningSec: 1800,
        completedSessionsCount: 0,
        activeCoursesCount: 1,
        completedCoursesCount: 0,
        weeklyActivityMinutes: [],
      },
    };
    const ovAction = resolveOverviewLearningAction(overview);
    assert.equal(ovAction.action, 'START_EXAM');
    assert.equal(ovAction.primaryLabel, 'Start Exam');

    // Relative session clock & boundary gap detection
    assert.equal(formatSessionRelativeClock(754, 1800), '12:34 / 30:00');
    const gaps = findSessionUnresolvedGaps({
      segments: [{ sourceVideoId: 'sv_1', videoId: 'v', startSec: 0, endSec: 120 }],
      watchedIntervalsBySourceVideo: { sv_1: [{ startSec: 0, endSec: 115 }] },
      skippedIntervalsBySourceVideo: {},
    });
    assert.equal(gaps.length, 1);
    assert.equal(gaps[0].startSec, 115);
    assert.equal(gaps[0].endSec, 120);
    assert.equal(gaps[0].durationSec, 5);
  });

  it('rejects unverified/mismatched compilation transcript ranges cleanly', () => {
    const aligned = alignWatchedCoverageWithTranscript({
      snapshotId: 'snap_c',
      courseId: 'c_1',
      sessionId: 's_1',
      civilDateLocal: '2026-12-08',
      videos: [{ sourceVideoId: 'sv_1', videoId: '5NgNicANyqM', videoTitle: 'CS50 AI', durationSec: 42682, orderIndex: 0 }],
      sessionStartLinearSec: 7100,
      watchedLinearIntervals: [{ startSec: 7100, endSec: 8900 }],
      skippedLinearIntervals: [],
      transcriptEntries: Array.from({ length: 20 }, (_, i) => ({
        id: `e_${i}`,
        courseId: 'c_1',
        sourceId: 'ts_w1',
        sourceVideoId: 'sv_1',
        videoId: '5NgNicANyqM',
        orderIndex: i,
        startSec: 7100 + i * 25,
        endSec: 7120 + i * 25,
        text: `Knowledge representation logical agents inference rule propositional semantics number ${i}.`,
        sanitized: true,
      })),
      compilationMappings: [
        {
          sourceVideoId: 'sv_1',
          compilationStartSec: 0,
          compilationEndSec: 7080,
          verifiedStatus: 'verified',
        },
        {
          sourceVideoId: 'sv_1',
          compilationStartSec: 7080,
          compilationEndSec: 13500,
          verifiedStatus: 'unverified_manual',
        },
      ],
    });
    assert.equal(aligned.excerpts.length, 0);
    assert.equal(aligned.snapshot.availabilityStatus, 'insufficient_grounded_material');
  });

  it('validates 10,000 randomized action-resolution and boundary-gap recovery invariants', () => {
    const rng = mulberry32(313001);
    const states = [
      'upcoming',
      'ready',
      'in_progress',
      'content_complete',
      'exam_ready',
      'exam_active',
      'completed',
    ] as const;

    for (let i = 0; i < 10000; i += 1) {
      const st = states[Math.floor(rng() * states.length)];
      const rA = rng();
      const aStat: ScheduledLearningSession['assessmentStatus'] =
        rA > 0.7 ? 'ready' : rA > 0.4 ? 'insufficient_material' : rA > 0.2 ? 'in_progress' : 'pending';
      const cov = st === 'content_complete' ? 1800 : Math.floor(rng() * 1790);
      const course = makeCourseFixture({
        sessions: [
          {
            ...makeCourseFixture().sessions[0],
            state: st,
            uniqueCoveredSec: cov,
            assessmentStatus: aStat,
          },
        ],
      });
      const resolved = resolveLearningAction(course);
      assert.ok(resolved.primaryLabel.length > 0);
      if (st !== 'completed' && (st === 'exam_active' || aStat === 'in_progress')) {
        assert.equal(resolved.action, 'RESUME_EXAM');
      } else if (st === 'content_complete' && aStat === 'insufficient_material') {
        assert.equal(resolved.action, 'ADD_LEARNING_MATERIAL');
      } else if (st === 'exam_ready' && aStat === 'ready') {
        assert.equal(resolved.action, 'START_EXAM');
      }

      // Randomized boundary gap check
      const segEnd = 120 + Math.floor(rng() * 1680);
      const cut = 1 + Math.floor(rng() * (segEnd - 1));
      const gaps = findSessionUnresolvedGaps({
        segments: [{ sourceVideoId: 'sv1', videoId: 'v1', startSec: 0, endSec: segEnd }],
        watchedIntervalsBySourceVideo: { sv1: [{ startSec: 0, endSec: cut }] },
        skippedIntervalsBySourceVideo: {},
      });
      assert.equal(gaps.length, 1);
      assert.equal(gaps[0].startSec, cut);
      assert.equal(gaps[0].endSec, segEnd);
      assert.equal(gaps[0].durationSec, segEnd - cut);
    }
  });
});

describe('strict learning reservations', () => {
  it('reserves lecture plus exam, allows touching boundaries, and checks all suggested dates', () => {
    const tz = 'Asia/Karachi';
    const date = '2026-12-08';
    const utc = (d: string, t: string) => resolveLocalDateTimeToUtcIso(d,t,tz);
    const slot = (d: string, t: string) => {
      const start = utc(d,t);
      const end = new Date(Date.parse(start)+1800000).toISOString();
      return {scheduledDateLocal:d,timezoneId:tz,scheduledStartUtc:start,scheduledEndUtc:end,reservedEndUtc:new Date(Date.parse(end)+900000).toISOString()};
    };
    const commitments = [{title:'Existing AI course',startUtc:utc(date,'19:30'),endUtc:utc(date,'20:15')}];
    assert.equal(detectScheduleConflicts([slot(date,'19:30')],commitments).length,1);
    assert.equal(detectScheduleConflicts([slot(date,'20:00')],commitments).length,1);
    assert.equal(detectScheduleConflicts([slot(date,'20:15')],commitments).length,0);
    assert.equal(detectScheduleConflicts([slot(date,'18:45')],commitments).length,0);
    const dates=Array.from({length:10},(_,i)=>new Date(Date.UTC(2026,11,8+i)).toISOString().slice(0,10));
    const later=[{title:'Later conflict',startUtc:utc(dates[9],'19:30'),endUtc:utc(dates[9],'20:15')}];
    const suggestions=suggestConflictFreeTimeSlots({sampleDatesLocal:dates,timezoneId:tz,blockDurationSec:2700,existingCommitments:later,preferredTimeLocal:'19:30'});
    assert.ok(suggestions.length>0);
    assert.ok(!suggestions.includes('19:30'));
    for(const time of suggestions) assert.equal(detectScheduleConflicts(dates.map(d=>slot(d,time)),later).length,0);
  });
});

describe('12-hour study clock display', () => {
  it('formats midnight, noon, morning and evening without changing stored 24-hour time', () => {
    assert.equal(formatStudyTime12h('00:00'),'12:00 AM');
    assert.equal(formatStudyTime12h('12:00'),'12:00 PM');
    assert.equal(formatStudyTime12h('07:30'),'7:30 AM');
    assert.equal(formatStudyTime12h('19:30'),'7:30 PM');
    assert.equal(formatStudyTime12h('23:59'),'11:59 PM');
    assert.equal(formatStudyTime12h('invalid'),'invalid');
  });
});

describe('Learn dashboard chronological selection and study material',()=>{
 it('rotates at the reservation end without dropping overdue courses',()=>{
  const a=makeCourseFixture();
  const b=makeCourseFixture({id:'b',sessions:[{...a.sessions[0],id:'b1',courseId:'b',scheduledStartUtc:'2026-12-08T20:15:00Z',scheduledEndUtc:'2026-12-08T20:45:00Z',reservedEndUtc:'2026-12-08T21:00:00Z'}]});
  assert.equal(orderDashboardCourses([b,a],Date.parse('2026-12-08T19:00:00Z'))[0].id,a.id);
  assert.equal(orderDashboardCourses([b,a],Date.parse('2026-12-08T20:14:59Z'))[0].id,a.id);
  assert.deepEqual(orderDashboardCourses([a,b],Date.parse('2026-12-08T20:15:00Z')).map(c=>c.id),['b',a.id]);
  assert.equal(courseDashboardSlot(a,Date.parse('2026-12-08T20:15:00Z')).rank,3);
  const done=makeCourseFixture({sessions:[{...a.sessions[0],state:'completed'}]});
  assert.equal(courseDashboardSlot(done,Date.parse('2026-12-08T20:00:00Z')).completedToday,true);
  assert.equal(courseDashboardSlot(done,Date.parse('2026-12-09T20:00:00Z')).completedToday,false);
 });
 it('extracts only matching in-range source material and distinguishes absence',()=>{
  const session=makeCourseFixture().sessions[0];
  const entry=(id:string,startSec:number,endSec:number,text:string,videoId='5NgNicANyqM')=>({id,courseId:'c_1',sourceId:'tr',sourceVideoId:'sv_1',videoId,startSec,endSec,text,orderIndex:startSec,sanitized:true});
  const cues=[entry('a',10,20,'Binary search requires a sorted sequence of values.'),entry('b',30,40,'The equation for the result is y = x.'),entry('c',50,60,'Press Ctrl + S to save your current document.'),entry('wrong',70,80,'A wrong video requires a special algorithm.','wrong'),entry('future',1900,1910,'Future topic requires a new method.')];
  const material=buildSessionStudyMaterial(session,cues)[0];
  assert.equal(material.sourceAvailable,true);
  assert.ok(material.topics.some(x=>x.text.includes('Binary search')));
  assert.ok(material.formulas.some(x=>x.text.includes('y = x')));
  assert.ok(material.shortcuts.some(x=>x.text.includes('Ctrl + S')));
  assert.ok(!JSON.stringify(material).includes('Future topic'));
  assert.ok(!JSON.stringify(material).includes('wrong video'));
  assert.equal(buildSessionStudyMaterial(session,[])[0].sourceAvailable,false);
  assert.equal(buildSessionStudyMaterial(session,cues,[{sourceVideoId:'sv_1',compilationStartSec:0,compilationEndSec:1800,verifiedStatus:'unverified_manual'}])[0].sourceAvailable,false);
 });
});

describe('ME original symbolic tutor',()=>{
 const evidence=[{text:'Breadth-first search explores a frontier in layers. The transition model returns the next state after actions.',startSec:0,endSec:20,sourceVideoId:'s1'}];
 it('recognizes supported concepts only, explains independently of the lecture wording and grades topic practice',()=>{
  const concepts=identifySessionConcepts(evidence,'CS50 Artificial Intelligence');
  assert.ok(concepts.some(c=>c.id==='bfs'));
  assert.ok(concepts.some(c=>c.id==='transition'));
  assert.equal(findTeachingTopic(concepts,'explain breadth-first search')?.id,'bfs');
  assert.equal(findTeachingTopic(concepts,'quantum tunneling'),undefined);
  assert.equal(identifySessionConcepts([],'CS50').length,0);
  const questions=makeTopicQuiz(concepts,'bfs',123);
  assert.equal(questions.length,3);
  assert.ok(questions.every(q=>q.options.length===4&&new Set(q.options).size===4&&q.correctIndex>=0));
  assert.equal(gradeTopicQuiz(questions,Object.fromEntries(questions.map(q=>[q.id,q.correctIndex]))).percent,100);
  assert.equal(gradeTopicQuiz(questions,{}).correct,0);
  assert.equal(makeTopicQuiz(concepts,'not-supported').length,0);
  assert.equal(teachingReferenceId('https://127.0.0.1/'),undefined);
  assert.equal(teachingReferenceId(concepts.find(c=>c.id==='bfs')!.source),'cs50-search');
 });
});

 describe('tutor command routing',()=>{it('requires a unique course and existing session',()=>{const courses=[{id:'ai',title:'CS50 Artificial Intelligence',sessions:[{id:'s1',sessionNumber:1}]},{id:'cyber',title:'CS50 Cybersecurity',sessions:[{id:'s2',sessionNumber:1}]}];assert.deepEqual(resolveTutorSessionCommand(courses,'Explain CS50 Artificial Intelligence + Session 1'),{courseId:'ai',sessionId:'s1'});assert.equal(resolveTutorSessionCommand(courses,'CS50 + Session 1'),undefined);assert.equal(resolveTutorSessionCommand(courses,'CS50 Cybersecurity + Session 99'),undefined);});});

describe('Context-aware Ask ME intent and lecture overview',()=>{
 it('recognizes the reported natural video question and common paraphrases',()=>{
  assert.equal(classifyTutorIntent('What we will learn in this video and what this video is about ?'),'overview');
  assert.equal(classifyTutorIntent('Explain this lecture'),'overview');
  assert.equal(classifyTutorIntent('Summarize this session'),'overview');
  assert.equal(classifyTutorIntent('Test me on this session'),'quiz');
  assert.equal(classifyTutorIntent('What is a Python list?'),'topic');
  assert.equal(classifyTutorIntent('Explain it simply'),'followup');
  assert.equal(classifyTutorIntent('Hi'),'greeting');
  assert.equal(overviewScope('What we will learn in this video?'),'video');
  assert.equal(overviewScope('Summarize the entire course'),'course');
 });
 it('gives an honest metadata-only outline when no lecture material is available',()=>{
  const c=makeCourseFixture();
  const overview=buildLectureOverview(c,c.sessions[0],[],'video');
  assert.equal(overview.hasEvidence,false);
  assert.ok(overview.text.includes(c.videos[0].title));
  assert.ok(overview.text.includes('cannot establish'));
  assert.equal(overview.points.length,0);
  assert.ok(overview.source.includes('title and duration only'));
 });
 it('restricts chapter outlines to selected session bounds and distinguishes evidence from metadata',()=>{
  const base=makeCourseFixture();
  const c=makeCourseFixture({videos:[{...base.videos[0],chapters:[{title:'Search',startSec:0,endSec:1800},{title:'Later topic',startSec:1800,endSec:3600}]}]});
  const session=c.sessions[0];
  const overview=buildLectureOverview(c,session,[],'session');
  assert.ok(overview.points.join(' ').includes('Search'));
  assert.ok(!overview.points.join(' ').includes('Later topic'));
  const e={text:'Breadth-first search is an algorithm that explores nodes in layers.',startSec:30,endSec:40,sourceVideoId:'sv_1'};
  const material=[{sourceVideoId:'sv_1',videoId:c.videos[0].videoId,title:c.videos[0].title,sourceAvailable:true,evidence:[e],summary:[],topics:[],formulas:[],shortcuts:[]}];
  const partial=buildLectureOverview(c,session,material,'video');
  assert.equal(partial.hasEvidence,true);
  assert.ok(partial.text.includes('not a summary of the entire'));
  assert.ok(partial.source.includes('partial session lecture evidence'));
 });
 it('matches complete normalized topic names and independently routes common terms to references',()=>{
  const graph=buildKnowledgeGraph([{text:'A namespace is a mapping from names to objects.',sourceVideoId:'x',startSec:0,endSec:10}]);
  assert.equal(normalizeTutorTopic('a namespace from this lecture'),'namespace');
  assert.equal(resolveExactTutorTopic(graph,'a namespace from this lecture')?.id,'namespace');
  assert.equal(resolveExactTutorTopic(graph,'the history of namespace'),undefined);
  assert.deepEqual(relevantKnowledgeReferences('','namespace'),['python-classes']);
  assert.deepEqual(relevantKnowledgeReferences('','Bayes theorem'),['cs50-uncertainty']);
 });
});

describe('Public chapter metadata for known video identity',()=>{
 it('uses publisher chapter data only for the matching compilation and never claims transcript verification',()=>{
  const base=makeCourseFixture();
  const c=makeCourseFixture({videos:[{...base.videos[0],videoId:'gmuTjeQUbTM',durationSec:88154}],totalDurationSec:88154});
  const session=c.sessions[0];
  const outline=registeredCourseOutline(c,session,'video');
  assert.equal(outline?.points.length,12);
  assert.equal(outline?.hasEvidence,false);
  assert.ok(outline?.points.some(p=>p.includes('SQL')));
  assert.ok(outline?.points.some(p=>p.includes('HTML')));
  assert.ok(outline?.source.includes('not transcript verified'));
  const daily=registeredCourseOutline(c,session,'session');
  assert.equal(daily?.points.length,1);
  assert.ok(daily?.points[0].includes('Scratch'));
  assert.equal(registeredCourseOutline(base,session,'video'),undefined);
 });
});


it('retains literal Hindi lecture evidence without pretending it is an explanation',()=>{
 const c=makeCourseFixture();const session=c.sessions[0];
 const cue={id:'hi',courseId:c.id,sourceId:'tr',sourceVideoId:session.segments[0].sourceVideoId,videoId:session.segments[0].videoId,orderIndex:0,startSec:session.segments[0].startSec+1,endSec:session.segments[0].startSec+5,text:'यह एक उदाहरण है।',sanitized:true};
 const material=buildSessionStudyMaterial(session,[cue]);
 const result=buildLectureOverview(c,session,material,'video');
 assert.equal(result.hasEvidence,true);
 assert.ok(result.points.some(p=>p.includes(cue.text)));
 assert.ok(result.text.includes('not a full video or course summary'));
});
