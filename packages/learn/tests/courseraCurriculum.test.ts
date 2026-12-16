import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseCourseraCurriculumImport } from '../src/courseraCurriculum.ts';

describe('Coursera curriculum file importer', () => {
  it('imports every module and lesson from JSON', () => {
    const result = parseCourseraCurriculumImport('outline.json', JSON.stringify({
      modules: [
        {
          title: 'Module 1 · Foundations',
          lessons: [
            { title: 'Introduction', type: 'video', minutes: 12 },
            { title: 'Core reading', lessonType: 'reading', estimatedMinutes: 8 },
          ],
        },
        {
          title: 'Module 2 · Agents',
          lessons: [
            { title: 'Agent loops', type: 'video', minutes: 20, url: 'https://www.coursera.org/learn/example/lecture/agent-loops' },
          ],
        },
      ],
    }));

    assert.equal(result.modules.length, 2);
    assert.equal(result.lessonCount, 3);
    assert.equal(result.estimatedMinutes, 40);
    assert.equal(result.modules[1].lessons[0].externalUrl, 'https://www.coursera.org/learn/example/lecture/agent-loops');
  });

  it('groups CSV rows by module, supports quoted commas, and preserves empty modules', () => {
    const csv = [
      'module,lesson,type,minutes,url',
      '"Module 1, Foundations","Welcome, learner",video,5,',
      ',Core reading,reading,10,',
      'Module 2,,,',
      'Module 3,Final quiz,quiz,15,',
    ].join('\n');

    const result = parseCourseraCurriculumImport('outline.csv', csv);
    assert.equal(result.modules.length, 3);
    assert.equal(result.modules[0].title, 'Module 1, Foundations');
    assert.equal(result.modules[0].lessons.length, 2);
    assert.equal(result.modules[1].lessons.length, 0);
    assert.equal(result.modules[2].lessons[0].lessonType, 'quiz');
  });

  it('rejects malformed formats, missing headings, invalid types, and unsafe URLs', () => {
    assert.throws(() => parseCourseraCurriculumImport('outline.pdf', 'x'), /Choose a .csv or .json/);
    assert.throws(() => parseCourseraCurriculumImport('outline.csv', 'name,title\nx,y'), /headers must include module and lesson/);
    assert.throws(() => parseCourseraCurriculumImport('outline.json', '{bad'), /not valid JSON/);
    assert.throws(() => parseCourseraCurriculumImport('outline.json', JSON.stringify({
      modules: [{ title: 'Module 1', lessons: [{ title: 'Bad type', type: 'stream' }] }],
    })), /Unsupported lesson type/);
    assert.throws(() => parseCourseraCurriculumImport('outline.json', JSON.stringify({
      modules: [{ title: 'Module 1', lessons: [{ title: 'Bad URL', url: 'https://coursera.org.evil.com/learn/x' }] }],
    })), /Invalid lesson URL/);
  });
});
