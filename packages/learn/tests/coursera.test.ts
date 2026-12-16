import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CourseraLessonDto, CourseraModuleDto, CourseraStudySessionDto } from '@me/contracts';
import {
  advanceCourseraTimerClock,
  buildCourseraSchedulePlan,
  calculateCourseraDailyProgress,
  calculateCourseraProgress,
  deriveTitleFromCourseraSlug,
  epochSecToLocalDate,
  epochSecToLocalTime,
  findOverdueCourseraSessions,
  localDateTimeToEpochSec,
  resolveCourseraTodayState,
  suggestCourseraRecoverySlots,
  selectCourseraStudySession,
  validateCourseraUrl,
} from '../src/coursera.ts';

function makeLesson(overrides: Partial<CourseraLessonDto> & { id: string; title: string }): CourseraLessonDto {
  return {
    courseId: 'c1',
    moduleId: 'm1',
    orderIndex: 0,
    lessonType: 'video',
    estimatedMinutes: null,
    externalUrl: null,
    urlVerificationStatus: 'missing',
    progressStatus: 'not_started',
    completedAtUtc: null,
    actualStudyMinutes: null,
    loggedStudySeconds: 0,
    scheduledDateLocal: null,
    scheduledStartSec: null,
    ...overrides,
  };
}

describe('Coursera Companion domain engine', () => {
  it('accepts legitimate Coursera HTTPS links and strips tracking params', () => {
    const validLearn = validateCourseraUrl(
      'https://coursera.org/learn/machine-learning/?utm_source=email&utm_medium=social'
    );
    assert.equal(validLearn.valid, true);
    if (validLearn.valid) {
      assert.equal(validLearn.canonicalUrl, 'https://www.coursera.org/learn/machine-learning');
      assert.equal(validLearn.normalizedCourseKey, 'coursera:/learn/machine-learning');
      assert.equal(validLearn.slug, 'machine-learning');
      assert.equal(deriveTitleFromCourseraSlug(validLearn.slug), 'Machine Learning');
    }

    const providedLecture = validateCourseraUrl(
      'https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5l/what-is-agentic-ai'
    );
    assert.equal(providedLecture.valid, true);
    if (providedLecture.valid) {
      assert.equal(providedLecture.canonicalUrl, 'https://www.coursera.org/learn/dlai-agentic-ai');
    }
    const preservedLecture = validateCourseraUrl(
      'https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5l/what-is-agentic-ai',
      { requireCoursePath: false }
    );
    assert.equal(preservedLecture.valid, true);
    if (preservedLecture.valid) {
      assert.equal(
        preservedLecture.canonicalUrl,
        'https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5l/what-is-agentic-ai'
      );
    }

    const validSpec = validateCourseraUrl('https://www.coursera.org/specializations/deep-learning?ref=home');
    assert.equal(validSpec.valid, true);

    const validSubdomain = validateCourseraUrl('https://learn.coursera.org/projects/sql-basics');
    assert.equal(validSubdomain.valid, true);
  });

  it('normalizes lecture deep links to the course home and formats AI acronyms', () => {
    const deepLink = validateCourseraUrl(
      'https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5I/what-is-agentic-ai?utm_source=share'
    );
    assert.equal(deepLink.valid, true);
    if (deepLink.valid) {
      assert.equal(deepLink.canonicalUrl, 'https://www.coursera.org/learn/dlai-agentic-ai');
      assert.equal(deepLink.normalizedCourseKey, 'coursera:/learn/dlai-agentic-ai');
      assert.equal(deepLink.isCourseHome, false);
      assert.equal(deriveTitleFromCourseraSlug(deepLink.slug), 'DLAI Agentic AI');
    }

    const lessonLink = validateCourseraUrl(
      'https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5I/what-is-agentic-ai',
      { requireCoursePath: false }
    );
    assert.equal(lessonLink.valid, true);
    if (lessonLink.valid) {
      assert.equal(
        lessonLink.canonicalUrl,
        'https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5I/what-is-agentic-ai'
      );
    }
  });

  it('rejects http, lookalikes, credentials, punycode, and auth paths', () => {
    const rejectedInputs = [
      '',
      'http://www.coursera.org/learn/machine-learning',
      'https://coursera.org.evil.com/learn/machine-learning',
      'https://evilcoursera.org/learn/machine-learning',
      'https://xn--coursera-abc.org/learn/ml',
      'https://user:pass@www.coursera.org/learn/ml',
      'https://www.coursera.org:8443/learn/ml',
      'https://www.coursera.org/login',
      'https://www.coursera.org/account/profile',
      'https://www.coursera.org/',
      'javascript:alert(1)',
    ];

    for (const url of rejectedInputs) {
      const res = validateCourseraUrl(url);
      assert.equal(res.valid, false, `Expected rejection for: ${url}`);
    }
  });

  it('uses duration-weighted progress when all lessons have durations', () => {
    const modules: CourseraModuleDto[] = [
      {
        id: 'm1',
        courseId: 'c1',
        orderIndex: 0,
        title: 'Module 01',
        lessons: [
          makeLesson({ id: 'l1', title: 'Intro', estimatedMinutes: 60, progressStatus: 'completed', actualStudyMinutes: 55 }),
          makeLesson({ id: 'l2', title: 'Lab', estimatedMinutes: 20, progressStatus: 'not_started' }),
          makeLesson({ id: 'l3', title: 'Quiz', estimatedMinutes: 20, progressStatus: 'in_progress', actualStudyMinutes: 10 }),
        ],
      },
    ];
    const progress = calculateCourseraProgress(modules);
    assert.equal(progress.progressBasis, 'duration_weighted');
    assert.equal(progress.progressPercent, 60);
    assert.equal(progress.completedLessonsCount, 1);
    assert.equal(progress.inProgressLessonsCount, 1);
    assert.equal(progress.remainingLessonsCount, 2);
    assert.equal(progress.remainingEstimatedMinutes, 40);
    assert.equal(progress.actualStudyMinutesTotal, 65);
  });

  it('falls back to lesson-count percentage when any lesson lacks duration', () => {
    const modules: CourseraModuleDto[] = [
      {
        id: 'm1',
        courseId: 'c1',
        orderIndex: 0,
        title: 'Module 01',
        lessons: [
          makeLesson({ id: 'l1', title: 'Lesson 1', estimatedMinutes: 30, progressStatus: 'completed' }),
          makeLesson({ id: 'l2', title: 'Lesson 2', estimatedMinutes: null, progressStatus: 'not_started' }),
          makeLesson({ id: 'l3', title: 'Lesson 3', estimatedMinutes: 15, progressStatus: 'skipped' }),
          makeLesson({ id: 'l4', title: 'Lesson 4', estimatedMinutes: 15, progressStatus: 'not_started' }),
        ],
      },
    ];
    const progress = calculateCourseraProgress(modules, 120);
    assert.equal(progress.progressBasis, 'lesson_count');
    assert.equal(progress.progressPercent, 25);
    assert.equal(progress.completedLessonsCount, 1);
    assert.equal(progress.skippedLessonsCount, 1);
    assert.equal(progress.remainingLessonsCount, 2);
  });

  it('skips completed history, detects Plan conflicts, and checks deadline fit', () => {
    const modules: CourseraModuleDto[] = [
      {
        id: 'm1',
        courseId: 'c1',
        orderIndex: 0,
        title: 'Module 01',
        lessons: [
          makeLesson({ id: 'l1', title: 'Done Lesson', estimatedMinutes: 30, progressStatus: 'completed' }),
          makeLesson({ id: 'l2', title: 'Skipped Lesson', estimatedMinutes: 15, progressStatus: 'skipped' }),
          makeLesson({ id: 'l3', title: 'Regression', estimatedMinutes: 35, progressStatus: 'not_started' }),
          makeLesson({ id: 'l4', title: 'Gradient Descent', estimatedMinutes: 40, progressStatus: 'in_progress' }),
        ],
      },
    ];

    const conflictStart = localDateTimeToEpochSec('2026-12-21', '19:00');
    const plan = buildCourseraSchedulePlan({
      courseId: 'c1',
      modules,
      dailyMinutes: 45,
      preferredTimeLocal: '19:00',
      selectedWeekdays: [1, 3, 5],
      startDateLocal: '2026-12-21',
      deadlineDateLocal: '2026-12-22',
      allowLessonSplitting: false,
      existingBlocks: [
        {
          id: 'b1',
          title: 'Team Sync',
          startSec: conflictStart,
          endSec: conflictStart + 3600,
          category: 'Work',
        },
      ],
    });

    assert.equal(plan.remainingLessonsCount, 2);
    assert.equal(plan.requiredSessionsCount, 2);
    assert.deepEqual(plan.sessions[0].lessonIds, ['l3']);
    assert.deepEqual(plan.sessions[1].lessonIds, ['l4']);
    assert.equal(plan.sessions[0].conflicts.length, 1);
    assert.ok(plan.sessions[0].suggestedAlternativeTimes.length > 0);
    assert.equal(plan.deadlineFit, 'exceeds_deadline');
    assert.equal(plan.terminationReason, 'impossible_deadline');
  });

  it('packs lessons using a different study-minute budget for each weekday', () => {
    const modules: CourseraModuleDto[] = [{
      id: 'm1',
      courseId: 'c1',
      orderIndex: 0,
      title: 'Agentic AI',
      lessons: [
        makeLesson({ id: 'l1', title: 'Lesson 1', estimatedMinutes: 20 }),
        makeLesson({ id: 'l2', title: 'Lesson 2', estimatedMinutes: 15 }),
        makeLesson({ id: 'l3', title: 'Lesson 3', estimatedMinutes: 40 }),
        makeLesson({ id: 'l4', title: 'Lesson 4', estimatedMinutes: 30 }),
      ],
    }];

    // Non-splitting mode preserves whole lessons without exceeding weekday caps
    const wholePlan = buildCourseraSchedulePlan({
      courseId: 'c1',
      modules,
      dailyMinutes: 45,
      dailyMinutesByWeekday: { 1: 30, 2: 30, 3: 60 },
      preferredTimeLocal: '19:00',
      selectedWeekdays: [1, 2, 3],
      startDateLocal: '2026-12-15',
      allowLessonSplitting: false,
      existingBlocks: [],
    });

    assert.equal(wholePlan.requiredSessionsCount, 3);
    assert.equal(wholePlan.dailyMinutes, 40);
    assert.equal(wholePlan.weeklyMinutes, 120);
    assert.deepEqual(wholePlan.sessions.map((session) => session.scheduledDateLocal), [
      '2026-12-15',
      '2026-12-16',
      '2026-12-21',
    ]);
    assert.deepEqual(wholePlan.sessions.map((session) => session.lessonIds), [
      ['l1'],
      ['l2', 'l3'],
      ['l4'],
    ]);
    assert.deepEqual(wholePlan.sessions.map((session) => session.durationMinutes), [20, 55, 30]);

    // Section 6: exact budget packing (A=2, B=5, C=5, D=5, E=8, F=9 with 30m daily target)
    const packedModules: CourseraModuleDto[] = [{
      id: 'm2',
      courseId: 'c1',
      orderIndex: 0,
      title: 'Budget Packing',
      lessons: [
        makeLesson({ id: 'a', title: 'Lesson A', estimatedMinutes: 2 }),
        makeLesson({ id: 'b', title: 'Lesson B', estimatedMinutes: 5 }),
        makeLesson({ id: 'c', title: 'Lesson C', estimatedMinutes: 5 }),
        makeLesson({ id: 'd', title: 'Lesson D', estimatedMinutes: 5 }),
        makeLesson({ id: 'e', title: 'Lesson E', estimatedMinutes: 8 }),
        makeLesson({ id: 'f', title: 'Lesson F', estimatedMinutes: 9 }),
      ],
    }];
    const packedPlan = buildCourseraSchedulePlan({
      courseId: 'c1',
      modules: packedModules,
      dailyMinutes: 30,
      preferredTimeLocal: '19:00',
      selectedWeekdays: [1, 2, 3, 4, 5],
      startDateLocal: '2026-12-14',
      existingBlocks: [],
    });
    assert.equal(packedPlan.requiredSessionsCount, 2);
    assert.deepEqual(packedPlan.sessions[0].allocations, [
      { lessonId: 'a', allocatedMinutes: 2, partNumber: null },
      { lessonId: 'b', allocatedMinutes: 5, partNumber: null },
      { lessonId: 'c', allocatedMinutes: 5, partNumber: null },
      { lessonId: 'd', allocatedMinutes: 5, partNumber: null },
      { lessonId: 'e', allocatedMinutes: 8, partNumber: null },
      { lessonId: 'f', allocatedMinutes: 5, partNumber: 1 },
    ]);
    assert.equal(packedPlan.sessions[0].durationMinutes, 30);
    assert.deepEqual(packedPlan.sessions[1].allocations, [
      { lessonId: 'f', allocatedMinutes: 4, partNumber: 2 },
    ]);
    assert.equal(packedPlan.sessions[1].durationMinutes, 4);
  });

  it('splits a long lesson into daily time-boxed parts without duplicating lesson progress', () => {
    const plan = buildCourseraSchedulePlan({
      courseId: 'c1',
      modules: [{
        id: 'm1',
        courseId: 'c1',
        orderIndex: 0,
        title: 'Long lesson',
        lessons: [makeLesson({ id: 'long', title: 'Long lecture', estimatedMinutes: 75 })],
      }],
      dailyMinutes: 30,
      dailyMinutesByWeekday: { 2: 30 },
      preferredTimeLocal: '19:00',
      selectedWeekdays: [2],
      startDateLocal: '2026-12-15',
      existingBlocks: [],
    });

    assert.equal(plan.requiredSessionsCount, 3);
    assert.deepEqual(plan.sessions.map((session) => session.lessonIds), [['long'], ['long'], ['long']]);
    assert.deepEqual(plan.sessions.map((session) => session.lessonTitles), [
      ['Long lecture · Part 1'],
      ['Long lecture · Part 2'],
      ['Long lecture · Part 3'],
    ]);
    assert.deepEqual(plan.sessions.map((session) => session.durationMinutes), [30, 30, 15]);
    assert.deepEqual(plan.sessions.map((session) => session.scheduledDateLocal), [
      '2026-12-15',
      '2026-12-22',
      '2026-12-29',
    ]);
    assert.ok(plan.sessions.every((session) => session.durationMinutes <= 30));
  });

  it('splits a 3-hour programming assignment into three 1-hour sessions', () => {
    const plan = buildCourseraSchedulePlan({
      courseId: 'c1',
      modules: [{
        id: 'm1',
        courseId: 'c1',
        orderIndex: 0,
        title: 'Reflection Design Pattern',
        lessons: [makeLesson({ id: 'lab', title: 'M2 Graded Lab', lessonType: 'assignment', estimatedMinutes: 180 })],
      }],
      dailyMinutes: 60,
      dailyMinutesByWeekday: { 1: 60, 2: 60, 3: 60 },
      preferredTimeLocal: '19:00',
      selectedWeekdays: [1, 2, 3],
      startDateLocal: '2026-12-14',
      existingBlocks: [],
    });

    assert.equal(plan.requiredSessionsCount, 3);
    assert.deepEqual(plan.sessions.map((session) => session.durationMinutes), [60, 60, 60]);
    assert.deepEqual(plan.sessions.map((session) => session.lessonTitles), [
      ['M2 Graded Lab · Part 1'],
      ['M2 Graded Lab · Part 2'],
      ['M2 Graded Lab · Part 3'],
    ]);
    assert.deepEqual(
      plan.sessions.map((session) => session.allocations),
      [
        [{ lessonId: 'lab', allocatedMinutes: 60, partNumber: 1 }],
        [{ lessonId: 'lab', allocatedMinutes: 60, partNumber: 2 }],
        [{ lessonId: 'lab', allocatedMinutes: 60, partNumber: 3 }],
      ]
    );
    assert.ok(plan.sessions.every((session) => session.durationMinutes <= 60));
  });

  it('subtracts partially studied logged seconds when scheduling remaining curriculum time', () => {
    const plan = buildCourseraSchedulePlan({
      courseId: 'c1',
      modules: [{
        id: 'm1',
        courseId: 'c1',
        orderIndex: 0,
        title: 'Reflection Design Pattern',
        lessons: [
          makeLesson({
            id: 'lab',
            title: 'M2 Graded Lab',
            lessonType: 'assignment',
            estimatedMinutes: 120,
            loggedStudySeconds: 3600,
          }),
        ],
      }],
      dailyMinutes: 30,
      dailyMinutesByWeekday: { 1: 30, 2: 30, 3: 30 },
      preferredTimeLocal: '19:00',
      selectedWeekdays: [1, 2, 3],
      startDateLocal: '2026-12-14',
      existingBlocks: [],
    });

    assert.equal(plan.requiredSessionsCount, 2);
    assert.deepEqual(plan.sessions.map((s) => s.durationMinutes), [30, 30]);
  });



  it('accrues real elapsed time when timer intervals are delayed or throttled', () => {
    assert.deepEqual(advanceCourseraTimerClock(120, 1_000, 6_500), {
      elapsedSeconds: 125,
      lastTickAtMs: 6_000,
    });
    assert.deepEqual(advanceCourseraTimerClock(125, 6_000, 6_500), {
      elapsedSeconds: 125,
      lastTickAtMs: 6_000,
    });
    assert.deepEqual(advanceCourseraTimerClock(125, 6_000, 7_250), {
      elapsedSeconds: 126,
      lastTickAtMs: 7_000,
    });
    assert.deepEqual(advanceCourseraTimerClock(126, 7_000, 6_500), {
      elapsedSeconds: 126,
      lastTickAtMs: 7_000,
    });
  });

  it('selects the current calendar block rather than pinning Today to an old selected lesson', () => {
    const makeSession = (
      id: string,
      date: string,
      startSec: number,
      lessonIds: string[],
      status: CourseraStudySessionDto['status'] = 'scheduled'
    ): CourseraStudySessionDto => ({
      id,
      courseId: 'c1',
      planBlockId: `plan-${id}`,
      sessionNumber: startSec,
      lessonIds,
      lessonTitles: lessonIds,
      allocations: [],
      scheduledStartSec: startSec,
      scheduledEndSec: startSec + 1800,
      scheduledDateLocal: date as CourseraStudySessionDto['scheduledDateLocal'],
      timezoneId: 'UTC',
      durationMinutes: 30,
      plannedDurationMinutes: 30,
      actualElapsedSeconds: 0,
      status,
      targetAchieved: status === 'completed',
      isOverdue: false,
      startedAtUtc: null,
      lastCheckpointAtUtc: null,
      finishedAtUtc: status === 'completed' || status === 'partial' ? '2026-12-15T20:00:00Z' : null,
      version: 1,
    });

    const sessions = [
      makeSession('yesterday', '2026-12-14', 100, ['old-lesson'], 'missed'),
      makeSession('partial_done', '2026-12-15', 150, ['partial-lesson'], 'partial'),
      makeSession('tomorrow', '2026-12-16', 300, ['future-lesson']),
      makeSession('today', '2026-12-15', 200, ['today-lesson']),
      makeSession('completed', '2026-12-15', 50, ['done-lesson'], 'completed'),
    ];

    assert.equal(selectCourseraStudySession(sessions, '2026-12-15')?.id, 'today');
    assert.equal(selectCourseraStudySession(sessions, '2026-12-15', 'future-lesson')?.id, 'tomorrow');
    // Partial / completed / missed must never be automatically selected when no scheduled session fits
    assert.equal(selectCourseraStudySession([makeSession('p1', '2026-12-15', 100, ['l1'], 'partial')], '2026-12-15'), null);
    assert.equal(selectCourseraStudySession([], '2026-12-15'), null);
    // Interrupted session takes precedence so unfinished study can resume
    const withInterrupted = [...sessions, makeSession('int_1', '2026-12-15', 250, ['int-lesson'], 'interrupted')];
    assert.equal(selectCourseraStudySession(withInterrupted, '2026-12-15')?.id, 'int_1');
  });

  it('identifies overdue and missed sessions and suggests recovery slots cleanly', () => {
    const pastEnd = localDateTimeToEpochSec('2026-12-10', '20:00');
    const futureEnd = localDateTimeToEpochSec('2026-12-28', '20:00');
    const overdue = findOverdueCourseraSessions(
      {
        sessions: [
          {
            id: 's1',
            courseId: 'c1',
            planBlockId: 'p1',
            sessionNumber: 1,
            lessonIds: ['l3'],
            lessonTitles: ['Regression'],
            allocations: [],
            scheduledStartSec: pastEnd - 2700,
            scheduledEndSec: pastEnd,
            scheduledDateLocal: '2026-12-10',
            timezoneId: 'UTC',
            durationMinutes: 45,
            plannedDurationMinutes: 45,
            actualElapsedSeconds: 0,
            status: 'scheduled',
            targetAchieved: false,
            isOverdue: true,
            startedAtUtc: null,
            lastCheckpointAtUtc: null,
            finishedAtUtc: null,
            version: 1,
          },
          {
            id: 's2',
            courseId: 'c1',
            planBlockId: 'p2',
            sessionNumber: 2,
            lessonIds: ['l4'],
            lessonTitles: ['Gradient Descent'],
            allocations: [],
            scheduledStartSec: futureEnd - 2700,
            scheduledEndSec: futureEnd,
            scheduledDateLocal: '2026-12-28',
            timezoneId: 'UTC',
            durationMinutes: 45,
            plannedDurationMinutes: 45,
            actualElapsedSeconds: 0,
            status: 'scheduled',
            targetAchieved: false,
            isOverdue: false,
            startedAtUtc: null,
            lastCheckpointAtUtc: null,
            finishedAtUtc: null,
            version: 1,
          },
        ],
      },
      localDateTimeToEpochSec('2026-12-15', '12:00')
    );
    assert.equal(overdue.length, 1);
    assert.equal(overdue[0].id, 's1');

    const slots = suggestCourseraRecoverySlots(45, '2026-12-15', []);
    assert.equal(slots.length, 4);
  });

  it('handles rest days, active session reservation, missing/exhausted durations, and safe termination', () => {
    const activeSession: CourseraStudySessionDto = {
      id: 's_paused',
      courseId: 'c1',
      planBlockId: 'pb_paused',
      sessionNumber: 1,
      lessonIds: ['lab'],
      lessonTitles: ['Lab · Part 1'],
      allocations: [
        { id: 'a1', sessionId: 's_paused', courseId: 'c1', lessonId: 'lab', lessonTitle: 'Lab', sequenceIndex: 0, partNumber: 1, allocatedMinutes: 30, recordedStudySeconds: 600 },
      ],
      scheduledStartSec: 1000,
      scheduledEndSec: 2800,
      scheduledDateLocal: '2026-12-14',
      timezoneId: 'Asia/Karachi',
      durationMinutes: 30,
      plannedDurationMinutes: 30,
      actualElapsedSeconds: 600,
      status: 'paused',
      targetAchieved: false,
      targetOutcome: 'pending',
      isOverdue: false,
      startedAtUtc: null,
      lastCheckpointAtUtc: null,
      finishedAtUtc: null,
      version: 1,
    };

    // Lab has 90m estimate, 600s (10m) logged, and 20m remaining in s_paused -> only 60m left to schedule!
    // Plus Dec 15 is marked a rest day -> skips Dec 15 cleanly!
    const planWithRest = buildCourseraSchedulePlan({
      courseId: 'c1',
      modules: [{
        id: 'm1',
        courseId: 'c1',
        orderIndex: 0,
        title: 'M1',
        lessons: [
          makeLesson({ id: 'lab', title: 'Lab', lessonType: 'assignment', estimatedMinutes: 90, loggedStudySeconds: 600 }),
          makeLesson({ id: 'missing', title: 'No Estimate Reading', estimatedMinutes: null }),
          makeLesson({ id: 'exceeded', title: 'Already Over Estimate', estimatedMinutes: 10, loggedStudySeconds: 900 }),
        ],
      }],
      dailyMinutes: 30,
      preferredTimeLocal: '19:00',
      selectedWeekdays: [1, 2, 3, 4, 5],
      restDates: ['2026-12-15'],
      startDateLocal: '2026-12-14',
      timezoneId: 'Asia/Karachi',
      existingBlocks: [],
      existingSessions: [activeSession],
    });
    assert.equal(planWithRest.preservedActiveSessionsCount, 1);
    assert.equal(planWithRest.missingDurationLessonsCount, 1);
    assert.deepEqual(planWithRest.exhaustedEstimateLessonIds, ['exceeded']);
    // Must not schedule on 2026-12-14 (all 30m reserved by s_paused) or 2026-12-15 (rest day)
    assert.equal(planWithRest.sessions[0].scheduledDateLocal, '2026-12-16');
    // Unfinished exceeded lesson MUST remain scheduled cleanly rather than disappearing
    assert.ok(planWithRest.sessions.some((s) => s.lessonIds.includes('exceeded')));

    // Safe termination when no study days are selected
    const noDays = buildCourseraSchedulePlan({
      courseId: 'c1',
      modules: [{
        id: 'm1',
        courseId: 'c1',
        orderIndex: 0,
        title: 'M1',
        lessons: [makeLesson({ id: 'l1', title: 'L1', estimatedMinutes: 30 })],
      }],
      dailyMinutes: 30,
      preferredTimeLocal: '19:00',
      selectedWeekdays: [],
      startDateLocal: '2026-12-14',
      existingBlocks: [],
    });
    assert.equal(noDays.terminationReason, 'no_study_days');
    assert.equal(noDays.unscheduledMinutes, 30);
    assert.deepEqual(noDays.unscheduledLessonIds, ['l1']);

    // Unsplittable lesson exceeding daily budget stops honestly rather than silently exceeding target
    const unsplittable = buildCourseraSchedulePlan({
      courseId: 'c1',
      modules: [{
        id: 'm1',
        courseId: 'c1',
        orderIndex: 0,
        title: 'M1',
        lessons: [makeLesson({ id: 'big', title: 'Big Lab', estimatedMinutes: 90 })],
      }],
      dailyMinutes: 30,
      preferredTimeLocal: '19:00',
      selectedWeekdays: [1, 2, 3],
      startDateLocal: '2026-12-14',
      allowLessonSplitting: false,
      existingBlocks: [],
    });
    assert.equal(unsplittable.terminationReason, 'unsplittable_lesson_exceeds_budget');
    assert.equal(unsplittable.unscheduledMinutes, 90);
    assert.ok(Boolean(unsplittable.constraintWarning));
  });

  it('implements the 9-state Today selection machine, rest-day isolation, daily >100% progress, and Asia/Karachi + DST timezones', () => {
    const mk = (overrides: Partial<CourseraStudySessionDto> & { id: string; status: CourseraStudySessionDto['status']; scheduledDateLocal: string }): CourseraStudySessionDto => ({
      courseId: 'c1',
      planBlockId: null,
      sessionNumber: 1,
      lessonIds: ['l1'],
      lessonTitles: ['L1'],
      allocations: [],
      scheduledStartSec: localDateTimeToEpochSec(overrides.scheduledDateLocal, '19:00', 'Asia/Karachi'),
      scheduledEndSec: localDateTimeToEpochSec(overrides.scheduledDateLocal, '19:30', 'Asia/Karachi'),
      timezoneId: 'Asia/Karachi',
      durationMinutes: 30,
      plannedDurationMinutes: 30,
      actualElapsedSeconds: 0,
      targetAchieved: overrides.status === 'completed',
      targetOutcome: overrides.status === 'completed' ? 'achieved' : 'pending',
      isOverdue: false,
      startedAtUtc: null,
      lastCheckpointAtUtc: null,
      finishedAtUtc: null,
      version: 1,
      ...overrides,
    });

    const today = '2026-12-16'; // Wednesday
    const nowMidDay = localDateTimeToEpochSec(today, '12:00', 'Asia/Karachi');

    // Tomorrow session alone -> UPCOMING_SESSION (must NOT silently become today's session!)
    const upcomingOnly = resolveCourseraTodayState({
      course: {
        sessions: [mk({ id: 'tom', status: 'scheduled', scheduledDateLocal: '2026-12-17' })],
        dailyMinutes: 30,
        selectedWeekdays: [1, 2, 3, 4, 5],
        restDates: [],
        totalLessonsCount: 1,
        completedLessonsCount: 0,
        skippedLessonsCount: 0,
        timezoneId: 'Asia/Karachi',
      },
      todayDateLocal: today,
      nowEpochSec: nowMidDay,
    });
    assert.equal(upcomingOnly.state, 'UPCOMING_SESSION');

    // Yesterday missed session alone -> RECOVERY_AVAILABLE (never silently substituted for Today!)
    const missedOnly = resolveCourseraTodayState({
      course: {
        sessions: [mk({ id: 'yest', status: 'scheduled', scheduledDateLocal: '2026-12-15' })],
        dailyMinutes: 30,
        selectedWeekdays: [1, 2, 3, 4, 5],
        restDates: [],
        totalLessonsCount: 1,
        completedLessonsCount: 0,
        skippedLessonsCount: 0,
        timezoneId: 'Asia/Karachi',
      },
      todayDateLocal: today,
      nowEpochSec: nowMidDay,
    });
    assert.equal(missedOnly.state, 'RECOVERY_AVAILABLE');
    assert.equal(missedOnly.missedSessionsCount, 1);

    // Explicit rest day -> REST_DAY
    const restDay = resolveCourseraTodayState({
      course: {
        sessions: [mk({ id: 'tom', status: 'scheduled', scheduledDateLocal: '2026-12-17' })],
        dailyMinutes: 30,
        selectedWeekdays: [1, 2, 3, 4, 5],
        restDates: [today],
        totalLessonsCount: 1,
        completedLessonsCount: 0,
        skippedLessonsCount: 0,
        timezoneId: 'Asia/Karachi',
      },
      todayDateLocal: today,
      nowEpochSec: nowMidDay,
    });
    assert.equal(restDay.state, 'REST_DAY');

    // Exceeding daily target preserves >100% raw percent & extra seconds while capping visualPercent at 100%
    const dailyOver = calculateCourseraDailyProgress({
      sessions: [mk({ id: 'd1', status: 'completed', scheduledDateLocal: today, actualElapsedSeconds: 2700 })],
      todayDateLocal: today,
      dailyMinutes: 30,
      timezoneId: 'Asia/Karachi',
    });
    assert.equal(dailyOver.eligibleSecondsToday, 2700);
    assert.equal(dailyOver.visualPercent, 100);
    assert.equal(dailyOver.rawPercent, 150);
    assert.equal(dailyOver.exceededBySeconds, 900);
    assert.equal(dailyOver.targetAchieved, true);

    // Asia/Karachi local midnight boundary & America/New_York DST check
    const pktEpoch = localDateTimeToEpochSec('2026-12-16', '01:30', 'Asia/Karachi');
    assert.equal(epochSecToLocalDate(pktEpoch, 'Asia/Karachi'), '2026-12-16');
    assert.equal(epochSecToLocalDate(pktEpoch, 'UTC'), '2026-12-15');
    assert.equal(epochSecToLocalTime(pktEpoch, 'Asia/Karachi'), '01:30');

    // US DST spring-forward (2026-03-08): 19:00 before and after transition retains exact local 19:00!
    const preDst = localDateTimeToEpochSec('2026-03-07', '19:00', 'America/New_York');
    const postDst = localDateTimeToEpochSec('2026-03-09', '19:00', 'America/New_York');
    assert.equal(epochSecToLocalTime(preDst, 'America/New_York'), '19:00');
    assert.equal(epochSecToLocalTime(postDst, 'America/New_York'), '19:00');
    assert.equal(postDst - preDst, 47 * 3600);
  });

  it('resolves lesson URLs strictly without fabricating or cross-contaminating courses', async () => {
    const mod = await import('../src/coursera.ts');
    const course = {
      canonicalUrl: 'https://www.coursera.org/learn/dlai-agentic-ai',
      entryUrl: 'https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5l/what-is-agentic-ai',
      originalUserUrl: 'https://www.coursera.org/learn/dlai-agentic-ai/lecture/q9A5l/what-is-agentic-ai',
      normalizedCourseKey: 'coursera:/learn/dlai-agentic-ai',
    };

    // Original pasted lecture q9A5l associates strictly with slug-matched lesson only as access_dependent
    const matchedRes = mod.resolveCourseraLessonUrl({
      course,
      lesson: { id: 'l2', title: 'What is agentic AI?', externalUrl: null, urlVerificationStatus: 'missing' },
    });
    assert.equal(matchedRes.resolutionKind, 'candidate_access_dependent');
    assert.equal(matchedRes.verificationStatus, 'access_dependent');
    assert.equal(matchedRes.matchedFromOriginalUrl, true);
    assert.equal(matchedRes.targetUrl, course.originalUserUrl);

    // Unrelated lesson never steals q9A5l
    const otherRes = mod.resolveCourseraLessonUrl({
      course,
      lesson: { id: 'l1', title: 'Welcome!', externalUrl: null, urlVerificationStatus: 'missing' },
    });
    assert.equal(otherRes.resolutionKind, 'navigation_required');
    assert.equal(otherRes.matchedFromOriginalUrl, false);
    assert.equal(otherRes.targetUrl, course.canonicalUrl);

    // An unverified course-home link is not a direct activity link.
    const homeCandidate = mod.resolveCourseraLessonUrl({
      course,
      lesson: { id: 'l1', title: 'Welcome!', externalUrl: course.canonicalUrl, urlVerificationStatus: 'unverified' },
    });
    assert.equal(homeCandidate.resolutionKind, 'navigation_required');

    // User-confirmed lesson URL resolves directly
    const confirmedRes = mod.resolveCourseraLessonUrl({
      course,
      lesson: {
        id: 'l1',
        title: 'Welcome!',
        externalUrl: 'https://www.coursera.org/learn/dlai-agentic-ai/lecture/abc12/welcome',
        urlVerificationStatus: 'user_confirmed',
      },
    });
    assert.equal(confirmedRes.resolutionKind, 'direct_confirmed');
    assert.equal(confirmedRes.requiresLearnerConfirmation, false);

    // Cross-course, login, and generic course-home URLs are rejected for direct capture
    const crossCheck = mod.validateCourseraLessonCandidateUrl(
      course,
      'https://www.coursera.org/learn/machine-learning/lecture/xyz/intro'
    );
    assert.equal(crossCheck.valid, false);
    const rootCheck = mod.validateCourseraLessonCandidateUrl(
      course,
      'https://www.coursera.org/learn/dlai-agentic-ai',
      { requireLessonPath: true }
    );
    assert.equal(rootCheck.valid, false);

    // Capability matrix truthfully flags Google embedded auth & organization REST APIs
    const caps = mod.getCourseraCapabilityMatrix();
    const googleCap = caps.find((c) => c.id === 'google_oauth_embedded');
    const orgApiCap = caps.find((c) => c.id === 'organization_rest_api');
    assert.equal(googleCap?.level, 'unsupported');
    assert.equal(orgApiCap?.level, 'requires_authorization');

    // URL stats summary matches verified vs unresolved lessons
    const stats = mod.summarizeCourseLessonUrls({
      modules: [
        {
          id: 'm1',
          courseId: 'c1',
          orderIndex: 0,
          title: 'M1',
          lessons: [
            {
              id: 'l1', courseId: 'c1', moduleId: 'm1', orderIndex: 0, title: 'Welcome!', lessonType: 'video',
              estimatedMinutes: 2, externalUrl: 'https://www.coursera.org/learn/dlai-agentic-ai/lecture/abc12/welcome',
              urlVerificationStatus: 'user_confirmed', progressStatus: 'not_started', completedAtUtc: null,
              actualStudyMinutes: null, loggedStudySeconds: 0, scheduledDateLocal: null, scheduledStartSec: null,
            },
            {
              id: 'l2', courseId: 'c1', moduleId: 'm1', orderIndex: 1, title: 'What is agentic AI?', lessonType: 'video',
              estimatedMinutes: 5, externalUrl: course.originalUserUrl,
              urlVerificationStatus: 'access_dependent', progressStatus: 'not_started', completedAtUtc: null,
              actualStudyMinutes: null, loggedStudySeconds: 0, scheduledDateLocal: null, scheduledStartSec: null,
            },
            {
              id: 'l3', courseId: 'c1', moduleId: 'm1', orderIndex: 2, title: 'Next', lessonType: 'video',
              estimatedMinutes: 5, externalUrl: null,
              urlVerificationStatus: 'missing', progressStatus: 'not_started', completedAtUtc: null,
              actualStudyMinutes: null, loggedStudySeconds: 0, scheduledDateLocal: null, scheduledStartSec: null,
            },
          ],
        },
      ],
    });
    assert.equal(stats.verifiedCount, 1);
    assert.equal(stats.accessDependentCount, 1);
    assert.equal(stats.missingCount, 1);
    assert.equal(stats.unresolvedCount, 2);
  });

  it('aggregates multiple partial sessions toward one daily target and handles midnight-crossing study windows', () => {
    const today = '2026-12-16';
    const partialSessions: CourseraStudySessionDto[] = [
      {
        id: 'p1',
        courseId: 'c1',
        planBlockId: null,
        sessionNumber: 1,
        lessonIds: ['l1'],
        lessonTitles: ['Lesson 1'],
        allocations: [],
        scheduledStartSec: localDateTimeToEpochSec(today, '09:00', 'Asia/Karachi'),
        scheduledEndSec: localDateTimeToEpochSec(today, '09:30', 'Asia/Karachi'),
        scheduledDateLocal: today,
        timezoneId: 'Asia/Karachi',
        durationMinutes: 30,
        plannedDurationMinutes: 30,
        actualElapsedSeconds: 700,
        status: 'partial',
        targetAchieved: false,
        targetOutcome: 'partial',
        isOverdue: false,
        startedAtUtc: '2026-12-16T04:00:00Z',
        lastCheckpointAtUtc: '2026-12-16T04:11:40Z',
        finishedAtUtc: '2026-12-16T04:11:40Z',
        version: 2,
      },
      {
        id: 'p2',
        courseId: 'c1',
        planBlockId: null,
        sessionNumber: 2,
        lessonIds: ['l1'],
        lessonTitles: ['Lesson 1'],
        allocations: [],
        scheduledStartSec: localDateTimeToEpochSec(today, '23:45', 'Asia/Karachi'),
        scheduledEndSec: localDateTimeToEpochSec(today, '23:45', 'Asia/Karachi') + 1800,
        scheduledDateLocal: today,
        timezoneId: 'Asia/Karachi',
        durationMinutes: 30,
        plannedDurationMinutes: 30,
        actualElapsedSeconds: 1150,
        status: 'partial',
        targetAchieved: false,
        targetOutcome: 'partial',
        isOverdue: false,
        startedAtUtc: '2026-12-16T18:45:00Z',
        lastCheckpointAtUtc: '2026-12-16T19:04:10Z',
        finishedAtUtc: '2026-12-16T19:04:10Z',
        version: 2,
      },
    ];

    const summary = calculateCourseraDailyProgress({
      sessions: partialSessions,
      todayDateLocal: today,
      dailyMinutes: 30,
      timezoneId: 'Asia/Karachi',
    });
    // Both partial sessions together reach 1850s > 1800s daily target while remaining on scheduledDateLocal = today
    assert.equal(summary.eligibleSecondsToday, 1850);
    assert.equal(summary.targetAchieved, true);
    assert.equal(summary.exceededBySeconds, 50);

    // Midnight-crossing session attributes cleanly to its scheduled local date rather than spilling next day
    assert.equal(epochSecToLocalDate(partialSessions[1].scheduledStartSec, 'Asia/Karachi'), today);
    assert.equal(epochSecToLocalDate(partialSessions[1].scheduledEndSec, 'Asia/Karachi'), '2026-12-17');
  });
});
