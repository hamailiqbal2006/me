import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getKnownCourseraCourseSnapshot } from '../src/courseraCatalog.ts';

describe('verified Coursera course snapshots', () => {
  it('returns the current Agentic AI outline with every publicly listed learning item', () => {
    const snapshot = getKnownCourseraCourseSnapshot('coursera:/learn/dlai-agentic-ai');
    assert.ok(snapshot);
    assert.equal(snapshot.title, 'Agentic AI');
    assert.equal(snapshot.instructor, 'Andrew Ng');
    assert.equal(snapshot.modules.length, 5);
    assert.equal(snapshot.lessonCount, 50);

    const lessons = snapshot.modules.flatMap((module) => module.lessons);
    assert.equal(lessons.length, snapshot.lessonCount);
    assert.equal(lessons.filter((lesson) => lesson.lessonType === 'video').length, 31);
    assert.equal(lessons.filter((lesson) => lesson.lessonType === 'reading').length, 3);
    assert.equal(lessons.filter((lesson) => lesson.lessonType === 'quiz').length, 5);
    assert.equal(lessons.filter((lesson) => lesson.lessonType === 'assignment').length, 3);
    assert.equal(lessons.filter((lesson) => lesson.lessonType === 'lab').length, 7);
    assert.equal(lessons.filter((lesson) => lesson.lessonType === 'other').length, 1);
    assert.equal(lessons.reduce((total, lesson) => total + (lesson.estimatedMinutes ?? 0), 0), 1385);
  });

  it('keeps the supplied broken lecture URL out of the curriculum snapshot', () => {
    const snapshot = getKnownCourseraCourseSnapshot('coursera:/learn/dlai-agentic-ai');
    assert.ok(snapshot);
    const target = snapshot.modules[0].lessons.find((lesson) => lesson.title === 'What is agentic AI?');
    assert.ok(target);
    assert.equal(target.externalUrl, null);
  });

  it('does not claim to know other Coursera course outlines', () => {
    assert.equal(getKnownCourseraCourseSnapshot('coursera:/learn/another-course'), null);
    assert.equal(getKnownCourseraCourseSnapshot(''), null);
  });
});
