import type { CourseraLessonType } from '@me/contracts';
import { validateCourseraUrl } from './coursera.ts';

export interface CourseraCurriculumImportLesson {
  readonly title: string;
  readonly lessonType: CourseraLessonType;
  readonly estimatedMinutes: number | null;
  readonly externalUrl: string | null;
}

export interface CourseraCurriculumImportModule {
  readonly title: string;
  readonly lessons: readonly CourseraCurriculumImportLesson[];
}

export interface CourseraCurriculumImportResult {
  readonly modules: readonly CourseraCurriculumImportModule[];
  readonly lessonCount: number;
  readonly estimatedMinutes: number;
}

const MAX_FILE_CHARS = 2_000_000;
const MAX_MODULES = 250;
const MAX_LESSONS = 5_000;
const VALID_TYPES = new Set<CourseraLessonType>([
  'video', 'reading', 'quiz', 'assignment', 'lab', 'other',
]);

function cleanTitle(value: unknown, label: string): string {
  const title = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!title) throw new Error(label + ' cannot be empty.');
  if (title.length > 200) throw new Error(label + ' must be 200 characters or fewer.');
  return title;
}

function parseLessonType(value: unknown): CourseraLessonType {
  const raw = String(value ?? 'video').trim().toLowerCase();
  const aliases: Record<string, CourseraLessonType> = {
    lecture: 'video',
    video: 'video',
    reading: 'reading',
    article: 'reading',
    quiz: 'quiz',
    test: 'quiz',
    assignment: 'assignment',
    project: 'assignment',
    lab: 'lab',
    exercise: 'lab',
    other: 'other',
  };
  const result = aliases[raw] ?? (VALID_TYPES.has(raw as CourseraLessonType) ? raw as CourseraLessonType : null);
  if (!result) throw new Error('Unsupported lesson type "' + raw + '". Use video, reading, quiz, assignment, lab, or other.');
  return result;
}

function parseMinutes(value: unknown): number | null {
  if (value == null || String(value).trim() === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || !Number.isInteger(number) || number < 1 || number > 600) {
    throw new Error('Lesson durations must be whole minutes between 1 and 600.');
  }
  return number;
}

function parseLessonUrl(value: unknown): string | null {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const checked = validateCourseraUrl(raw, { requireCoursePath: false });
  if (!checked.valid) throw new Error('Invalid lesson URL: ' + checked.reason);
  return checked.canonicalUrl;
}

function parseCsvRows(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"' && field.length === 0) {
      quoted = true;
    } else if (char === ',') {
      row.push(field.trim());
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n') i += 1;
      row.push(field.trim());
      field = '';
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
    } else {
      field += char;
    }
  }

  if (quoted) throw new Error('The CSV file contains an unfinished quoted field.');
  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) rows.push(row);
  return rows;
}

function headerIndex(headers: readonly string[], aliases: readonly string[]): number {
  return headers.findIndex((header) => aliases.includes(header.toLowerCase().replace(/[\s-]+/g, '_')));
}

function parseCsv(input: string): CourseraCurriculumImportModule[] {
  const rows = parseCsvRows(input.replace(/^\uFEFF/, ''));
  if (rows.length < 2) throw new Error('The CSV needs a header row and at least one module row.');

  const headers = rows[0].map((value) => value.toLowerCase().replace(/[\s-]+/g, '_'));
  const moduleCol = headerIndex(headers, ['module', 'module_title', 'section', 'section_title', 'unit']);
  const lessonCol = headerIndex(headers, ['lesson', 'lesson_title', 'item', 'item_title']);
  const typeCol = headerIndex(headers, ['type', 'lesson_type', 'kind']);
  const minutesCol = headerIndex(headers, ['minutes', 'estimated_minutes', 'duration_minutes']);
  const urlCol = headerIndex(headers, ['url', 'lesson_url', 'external_url']);

  if (moduleCol < 0 || lessonCol < 0) {
    throw new Error('CSV headers must include module and lesson. Optional columns: type, minutes, url.');
  }

  const modules: { title: string; lessons: CourseraCurriculumImportLesson[] }[] = [];
  let currentModule: { title: string; lessons: CourseraCurriculumImportLesson[] } | null = null;
  const moduleByKey = new Map<string, { title: string; lessons: CourseraCurriculumImportLesson[] }>();

  for (const row of rows.slice(1)) {
    const valueAt = (index: number) => index < 0 ? '' : row[index] ?? '';
    const moduleName = valueAt(moduleCol).trim();
    if (moduleName) {
      const key = moduleName.toLocaleLowerCase();
      currentModule = moduleByKey.get(key) ?? null;
      if (!currentModule) {
        currentModule = { title: cleanTitle(moduleName, 'Module title'), lessons: [] };
        moduleByKey.set(key, currentModule);
        modules.push(currentModule);
      }
    }
    if (!currentModule) throw new Error('Every CSV lesson row must belong to a module.');

    const lessonName = valueAt(lessonCol).trim();
    if (!lessonName) continue;

    currentModule.lessons.push({
      title: cleanTitle(lessonName, 'Lesson title'),
      lessonType: parseLessonType(valueAt(typeCol)),
      estimatedMinutes: parseMinutes(valueAt(minutesCol)),
      externalUrl: parseLessonUrl(valueAt(urlCol)),
    });
  }

  return modules;
}

function parseJson(input: string): CourseraCurriculumImportModule[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch {
    throw new Error('The JSON file is not valid JSON.');
  }

  const rawModules = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { modules?: unknown }).modules)
      ? (parsed as { modules: unknown[] }).modules
      : null;
  if (!rawModules) throw new Error('JSON must be an array of modules or an object with a modules array.');

  return rawModules.map((rawModule, moduleIndex) => {
    if (!rawModule || typeof rawModule !== 'object') {
      throw new Error('Module ' + (moduleIndex + 1) + ' must be an object.');
    }
    const record = rawModule as Record<string, unknown>;
    const title = cleanTitle(record.title ?? record.name, 'Module title');
    const rawLessons = Array.isArray(record.lessons) ? record.lessons : [];
    const lessons = rawLessons.map((rawLesson, lessonIndex) => {
      if (!rawLesson || typeof rawLesson !== 'object') {
        throw new Error('Lesson ' + (lessonIndex + 1) + ' in "' + title + '" must be an object.');
      }
      const lesson = rawLesson as Record<string, unknown>;
      return {
        title: cleanTitle(lesson.title ?? lesson.name, 'Lesson title'),
        lessonType: parseLessonType(lesson.lessonType ?? lesson.type),
        estimatedMinutes: parseMinutes(lesson.estimatedMinutes ?? lesson.minutes ?? lesson.durationMinutes),
        externalUrl: parseLessonUrl(lesson.externalUrl ?? lesson.url),
      };
    });
    return { title, lessons };
  });
}

export function parseCourseraCurriculumImport(
  filename: string,
  rawText: string
): CourseraCurriculumImportResult {
  if (rawText.length > MAX_FILE_CHARS) throw new Error('Curriculum files must be 2 MB or smaller.');
  const extension = filename.toLowerCase().split('.').pop();
  let modules: CourseraCurriculumImportModule[];
  if (extension === 'json') modules = parseJson(rawText);
  else if (extension === 'csv') modules = parseCsv(rawText);
  else throw new Error('Choose a .csv or .json curriculum file.');

  if (modules.length === 0 || modules.length > MAX_MODULES) {
    throw new Error('A curriculum must contain between 1 and ' + MAX_MODULES + ' modules.');
  }

  let lessonCount = 0;
  let estimatedMinutes = 0;
  for (const module of modules) {
    lessonCount += module.lessons.length;
    for (const lesson of module.lessons) estimatedMinutes += lesson.estimatedMinutes ?? 0;
  }
  if (lessonCount > MAX_LESSONS) {
    throw new Error('A curriculum can contain at most ' + MAX_LESSONS + ' lessons.');
  }

  return { modules, lessonCount, estimatedMinutes };
}
