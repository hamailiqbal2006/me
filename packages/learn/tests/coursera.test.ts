import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CourseraLessonDto, CourseraModuleDto, CourseraStudySessionDto } from '@me/contracts';
import {
  advanceCourseraTimerClock,
  buildCourseraSchedulePlan,
  calculateCourseraProgress,
  deriveTitleFromCourseraSlug,
  findOverdueCourseraSessions,
  localDateTimeToEpochSec,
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
    progressStatus: 'not_started',
    completedAtUtc: null,
    actualStudyMinutes: null,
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

    const plan = buildCourseraSchedulePlan({
      courseId: 'c1',
      modules,
      dailyMinutes: 45,
      dailyMinutesByWeekday: { 1: 30, 2: 30, 3: 60 },
      preferredTimeLocal: '19:00',
      selectedWeekdays: [1, 2, 3],
      startDateLocal: '2026-12-15',
      existingBlocks: [],
    });

    assert.equal(plan.requiredSessionsCount, 3);
    assert.equal(plan.dailyMinutes, 40);
    assert.equal(plan.weeklyMinutes, 120);
    assert.deepEqual(plan.sessions.map((session) => session.scheduledDateLocal), [
      '2026-12-15',
      '2026-12-16',
      '2026-12-21',
    ]);
    assert.deepEqual(plan.sessions.map((session) => session.lessonIds), [
      ['l1'],
      ['l2', 'l3'],
      ['l4'],
    ]);
    assert.deepEqual(plan.sessions.map((session) => session.durationMinutes), [20, 55, 30]);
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
    assert.ok(plan.sessions.every((session) => session.durationMinutes <= 60));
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
      status: 'scheduled' | 'completed' = 'scheduled'
    ): CourseraStudySessionDto => ({
      id,
      courseId: 'c1',
      planBlockId: `plan-${id}`,
      sessionNumber: startSec,
      lessonIds,
      lessonTitles: lessonIds,
      scheduledStartSec: startSec,
      scheduledEndSec: startSec + 1800,
      scheduledDateLocal: date as CourseraStudySessionDto['scheduledDateLocal'],
      durationMinutes: 30,
      actualElapsedSeconds: 0,
      status,
      isOverdue: false,
    });

    const sessions = [
      makeSession('yesterday', '2026-12-14', 100, ['old-lesson']),
      makeSession('tomorrow', '2026-12-16', 300, ['future-lesson']),
      makeSession('today', '2026-12-15', 200, ['today-lesson']),
      makeSession('completed', '2026-12-15', 50, ['done-lesson'], 'completed'),
    ];

    assert.equal(selectCourseraStudySession(sessions, '2026-12-15')?.id, 'today');
    assert.equal(selectCourseraStudySession(sessions, '2026-12-15', 'future-lesson')?.id, 'tomorrow');
    assert.equal(selectCourseraStudySession(sessions, '2026-12-13')?.id, 'yesterday');
    assert.equal(selectCourseraStudySession([], '2026-12-15'), null);
  });

  it('identifies overdue sessions and suggests recovery slots cleanly', () => {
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
            scheduledStartSec: pastEnd - 2700,
            scheduledEndSec: pastEnd,
            scheduledDateLocal: '2026-12-10',
            durationMinutes: 45,
            actualElapsedSeconds: 0,
            status: 'scheduled',
            isOverdue: true,
          },
          {
            id: 's2',
            courseId: 'c1',
            planBlockId: 'p2',
            sessionNumber: 2,
            lessonIds: ['l4'],
            lessonTitles: ['Gradient Descent'],
            scheduledStartSec: futureEnd - 2700,
            scheduledEndSec: futureEnd,
            scheduledDateLocal: '2026-12-28',
            durationMinutes: 45,
            actualElapsedSeconds: 0,
            status: 'scheduled',
            isOverdue: false,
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
});
