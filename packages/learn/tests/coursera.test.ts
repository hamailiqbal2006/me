import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CourseraLessonDto, CourseraModuleDto } from '@me/contracts';
import {
  buildCourseraSchedulePlan,
  calculateCourseraProgress,
  deriveTitleFromCourseraSlug,
  findOverdueCourseraSessions,
  localDateTimeToEpochSec,
  suggestCourseraRecoverySlots,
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
