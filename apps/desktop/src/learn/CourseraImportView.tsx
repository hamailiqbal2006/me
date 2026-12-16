import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  CourseraCourseAggregateDto,
  CourseraLessonType,
} from '@me/contracts';
import {
  deriveTitleFromCourseraSlug,
  getKnownCourseraCourseSnapshot,
  parseCourseraCurriculumImport,
  validateCourseraUrl,
  validateCourseraLessonCandidateUrl,
} from '@me/learn';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { toUserFriendlyError } from './learningApi';
import { createCourseraCourse, importCourseraCurriculum } from './courseraApi';

const LESSON_TYPES: { id: CourseraLessonType; label: string }[] = [
  { id: 'video', label: 'Video' },
  { id: 'reading', label: 'Reading' },
  { id: 'quiz', label: 'Quiz' },
  { id: 'assignment', label: 'Assignment' },
  { id: 'lab', label: 'Lab' },
  { id: 'other', label: 'Other' },
];

interface DraftLesson {
  id: string;
  title: string;
  lessonType: CourseraLessonType;
  estimatedMinutes: string;
  externalUrl: string;
}

interface DraftModule {
  id: string;
  title: string;
  lessons: DraftLesson[];
}

export interface CourseraImportViewProps {
  readonly existingCourses: readonly CourseraCourseAggregateDto[];
  readonly onCreated: (course: CourseraCourseAggregateDto) => void;
  readonly onCancel: () => void;
}

const makeId = (prefix: string) =>
  prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);

function downloadCurriculumTemplate(): void {
  const csv = [
    'module,lesson,type,minutes,url',
    '"Module 1 · Foundations","Introduction",video,12,',
    ',"Core reading",reading,15,',
    '"Module 2 · Practice","Knowledge check",quiz,10,',
  ].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = 'me-coursera-curriculum-template.csv';
  anchor.click();
  URL.revokeObjectURL(objectUrl);
}

export const CourseraImportView: React.FC<CourseraImportViewProps> = ({
  existingCourses,
  onCreated,
  onCancel,
}) => {
  const todayLocal = useMemo(() => {
    const now = new Date();
    return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
  }, []);
  const curriculumFileRef = useRef<HTMLInputElement | null>(null);

  const [urlInput, setUrlInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [titleWasEdited, setTitleWasEdited] = useState(false);
  const [instructorInput, setInstructorInput] = useState('');
  const [descriptionInput, setDescriptionInput] = useState('');
  const [estHoursInput, setEstHoursInput] = useState('');
  const [modules, setModules] = useState<DraftModule[]>([]);
  const [expandedDraftModules, setExpandedDraftModules] = useState<Record<string, boolean>>({});
  const [showCurriculumPreview, setShowCurriculumPreview] = useState(false);
  const [curriculumFileName, setCurriculumFileName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [readingFile, setReadingFile] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const urlCheck = useMemo(() => validateCourseraUrl(urlInput), [urlInput]);
  const knownSnapshot = useMemo(
    () => urlCheck.valid ? getKnownCourseraCourseSnapshot(urlCheck.normalizedCourseKey) : null,
    [urlCheck]
  );
  const autoLoadedCatalogKeyRef = useRef<string | null>(null);
  const duplicateCourse = useMemo(() => {
    if (!urlCheck.valid) return null;
    return existingCourses.find((course) => course.normalizedCourseKey === urlCheck.normalizedCourseKey) ?? null;
  }, [existingCourses, urlCheck]);

  const lessonCount = modules.reduce((total, module) => total + module.lessons.filter((lesson) => lesson.title.trim()).length, 0);

  useEffect(() => {
    if (!knownSnapshot) {
      if (autoLoadedCatalogKeyRef.current && curriculumFileName === 'Verified course outline') {
        setModules([]);
        setExpandedDraftModules({});
        setCurriculumFileName(null);
      }
      autoLoadedCatalogKeyRef.current = null;
      return;
    }
    if (autoLoadedCatalogKeyRef.current === knownSnapshot.courseKey) return;

    autoLoadedCatalogKeyRef.current = knownSnapshot.courseKey;
    if (modules.length === 0 || curriculumFileName === 'Verified course outline') {
      setModules(knownSnapshot.modules.map((module) => ({
        id: makeId('mod'),
        title: module.title,
        lessons: module.lessons.map((lesson) => ({
          id: makeId('les'),
          title: lesson.title,
          lessonType: lesson.lessonType,
          estimatedMinutes: lesson.estimatedMinutes == null ? '' : String(lesson.estimatedMinutes),
          externalUrl: lesson.externalUrl ?? '',
        })),
      })));
      setExpandedDraftModules({});
      setShowCurriculumPreview(false);
      setCurriculumFileName('Verified course outline');
    }
    if (!titleWasEdited) setTitleInput(knownSnapshot.title);
    setInstructorInput(knownSnapshot.instructor);
    setDescriptionInput(knownSnapshot.description);
    setEstHoursInput(String(Math.round(knownSnapshot.estimatedTotalMinutes / 60)));
  }, [knownSnapshot, curriculumFileName, modules.length, titleWasEdited]);
  const estimatedTotalMinutes = useMemo(() => {
    if (knownSnapshot && curriculumFileName === 'Verified course outline' && lessonCount === knownSnapshot.lessonCount) {
      return knownSnapshot.estimatedTotalMinutes;
    }
    const parsed = Number.parseFloat(estHoursInput);
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 60) : null;
  }, [estHoursInput, knownSnapshot, lessonCount, curriculumFileName]);

  const handleUrlChange = (nextUrl: string) => {
    setUrlInput(nextUrl);
    setErrorMsg(null);
    const checked = validateCourseraUrl(nextUrl);
    if (checked.valid && checked.slug && !titleWasEdited) {
      setTitleInput(deriveTitleFromCourseraSlug(checked.slug));
    }
  };

  const handleCurriculumFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setReadingFile(true);
    try {
      if (file.size > 2_000_000) throw new Error('Curriculum files must be 2 MB or smaller.');
      const parsed = parseCourseraCurriculumImport(file.name, await file.text());
      setModules(parsed.modules.map((module) => ({
        id: makeId('mod'),
        title: module.title,
        lessons: module.lessons.map((lesson) => ({
          id: makeId('les'),
          title: lesson.title,
          lessonType: lesson.lessonType,
          estimatedMinutes: lesson.estimatedMinutes == null ? '' : String(lesson.estimatedMinutes),
          externalUrl: lesson.externalUrl ?? '',
        })),
      })));
      setExpandedDraftModules({});
      setShowCurriculumPreview(false);
      setCurriculumFileName(file.name);
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setReadingFile(false);
      input.value = '';
    }
  };

  const addModule = () => {
    const moduleId = makeId('mod');
    setModules((previous) => [
      ...previous,
      {
        id: moduleId,
        title: 'Module ' + String(previous.length + 1).padStart(2, '0'),
        lessons: [],
      },
    ]);
    setExpandedDraftModules((previous) => ({ ...previous, [moduleId]: true }));
    setShowCurriculumPreview(true);
    setCurriculumFileName(null);
  };

  const updateModule = (moduleId: string, patch: Partial<DraftModule>) => {
    setModules((previous) => previous.map((module) => module.id === moduleId ? { ...module, ...patch } : module));
    setCurriculumFileName(null);
  };

  const addLesson = (moduleId: string) => {
    setModules((previous) => previous.map((module) => module.id === moduleId
      ? {
          ...module,
          lessons: [...module.lessons, {
            id: makeId('les'),
            title: '',
            lessonType: 'video',
            estimatedMinutes: '',
            externalUrl: '',
          }],
        }
      : module));
    setCurriculumFileName(null);
  };

  const updateLesson = (moduleId: string, lessonId: string, patch: Partial<DraftLesson>) => {
    setModules((previous) => previous.map((module) => module.id === moduleId
      ? { ...module, lessons: module.lessons.map((lesson) => lesson.id === lessonId ? { ...lesson, ...patch } : lesson) }
      : module));
    setCurriculumFileName(null);
  };

  const handleSave = async () => {
    setErrorMsg(null);
    if (!urlCheck.valid) {
      setErrorMsg(urlCheck.reason);
      return;
    }
    if (duplicateCourse) {
      setErrorMsg('This course is already in your ME library: ' + duplicateCourse.title + '.');
      return;
    }
    if (!titleInput.trim()) {
      setErrorMsg('Enter the course title.');
      return;
    }

    for (const module of modules) {
      for (const lesson of module.lessons) {
        if (lesson.title.trim() && lesson.externalUrl.trim()) {
          const checked = validateCourseraLessonCandidateUrl({ normalizedCourseKey: urlCheck.normalizedCourseKey }, lesson.externalUrl, { requireLessonPath: true });
          if (!checked.valid) {
            setErrorMsg('Lesson "' + lesson.title + '": ' + checked.reason);
            return;
          }
        }
      }
    }

    setSaving(true);
    try {
      const rawUrl = urlInput.trim();
      const preparedModules = modules
        .filter((module) => module.title.trim())
        .map((module) => ({
          title: module.title.trim(),
          lessons: module.lessons
            .filter((lesson) => lesson.title.trim())
            .map((lesson) => {
              const minutes = Number.parseInt(lesson.estimatedMinutes, 10);
              return {
                title: lesson.title.trim(),
                lessonType: lesson.lessonType,
                estimatedMinutes: Number.isFinite(minutes) && minutes > 0 ? minutes : null,
                externalUrl: lesson.externalUrl.trim() || null,
              };
            }),
        }));
      let created = await createCourseraCourse({
        url: knownSnapshot?.courseUrl ?? rawUrl,
        originalUrl: rawUrl,
        title: titleInput.trim(),
        instructor: instructorInput.trim() || null,
        description: descriptionInput.trim() || null,
        estimatedTotalMinutes,
        dailyMinutes: 30,
        preferredTimeLocal: '19:00',
        selectedWeekdays: [1, 2, 3, 4, 5],
        startDateLocal: todayLocal,
        timezoneId: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      });
      if (preparedModules.length > 0) {
        created = await importCourseraCurriculum({
          courseId: created.id,
          replaceExisting: false,
          sourceType: knownSnapshot && curriculumFileName === 'Verified course outline' ? knownSnapshot.sourceType : curriculumFileName ? 'learner_import' : 'manual',
          snapshotVersion: knownSnapshot && curriculumFileName === 'Verified course outline' ? knownSnapshot.snapshotVersion : null,
          modules: preparedModules,
        });
      }
      onCreated(created);
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    minWidth: 0,
    boxSizing: 'border-box',
    padding: '11px 13px',
    borderRadius: '10px',
    border: '1px solid var(--border-hairline)',
    background: 'var(--surface-sunken)',
    color: 'var(--ink-primary)',
    font: 'inherit',
    fontSize: '0.92rem',
  };

  return (
    <div className="me-coursera-import">
      <section className="me-coursera-panel me-coursera-link-panel">
        <label className="me-coursera-field">
          <span>Coursera URL <b>*</b></span>
          <input
            type="url"
            data-testid="coursera-url-input"
            value={urlInput}
            onChange={(event) => handleUrlChange(event.target.value)}
            placeholder="https://www.coursera.org/learn/course-name"
            style={inputStyle}
          />
          {urlInput.trim() && !urlCheck.valid && <small className="me-coursera-error">{urlCheck.reason}</small>}
          {urlCheck.valid && !duplicateCourse && <small className="me-coursera-hint">Course link recognized</small>}
          {duplicateCourse && <small className="me-coursera-error">Already in your library: {duplicateCourse.title}</small>}
        </label>

        {urlCheck.valid && knownSnapshot && (
          <div className="me-coursera-recognized">
            <h3>{titleInput || knownSnapshot.title}</h3>
            <p>{instructorInput || knownSnapshot.instructor} · Coursera</p>
            <div className="me-coursera-recognized-metrics">
              <span><strong>{modules.length}</strong> modules</span>
              <span><strong>{lessonCount}</strong> activities</span>
              <span><strong>{estimatedTotalMinutes != null ? `${Math.floor(estimatedTotalMinutes / 60)}h ${estimatedTotalMinutes % 60}m` : '—'}</strong> estimated</span>
            </div>
            <small>{curriculumFileName === 'Verified course outline' ? 'Saved course outline · not live synchronized' : 'Locally edited course outline'}</small>
            <details className="me-coursera-advanced">
              <summary>Preview curriculum</summary>
              <ol className="me-coursera-import-module-list">{modules.map((module) => <li key={module.id}>{module.title}<span>{module.lessons.length}</span></li>)}</ol>
            </details>
          </div>
        )}
        {urlCheck.valid && (
        <details className="me-coursera-advanced" open={!knownSnapshot || undefined}>
          <summary>{knownSnapshot ? 'Edit course details' : 'Course details'}</summary>
        <div className="me-coursera-form-grid">
          <label className="me-coursera-field">
            <span>Course title <b>*</b></span>
            <input
              type="text"
              data-testid="coursera-title-input"
              value={titleInput}
              onChange={(event) => {
                setTitleInput(event.target.value);
                setTitleWasEdited(true);
              }}
              placeholder="e.g. Machine Learning Specialization"
              style={inputStyle}
            />
          </label>
          <label className="me-coursera-field">
            <span>Instructor <em>Optional</em></span>
            <input
              type="text"
              value={instructorInput}
              onChange={(event) => setInstructorInput(event.target.value)}
              placeholder="e.g. Andrew Ng"
              style={inputStyle}
            />
          </label>
          <details className="me-coursera-optional-fields">
            <summary>Optional course details</summary>
            <div className="me-coursera-form-grid">
              <label className="me-coursera-field me-coursera-field-wide">
                <span>Notes</span>
                <input
                  type="text"
                  value={descriptionInput}
                  onChange={(event) => setDescriptionInput(event.target.value)}
                  placeholder="What do you want to achieve with this course?"
                  style={inputStyle}
                />
              </label>
              <label className="me-coursera-field">
                <span>Estimated course hours</span>
                <input
                  type="number"
                  min="0.5"
                  max="500"
                  step="0.5"
                  value={estHoursInput}
                  onChange={(event) => setEstHoursInput(event.target.value)}
                  placeholder="e.g. 24"
                  style={inputStyle}
                />
              </label>
            </div>
          </details>
        </div>
        </details>
        )}
      </section>

      {urlCheck.valid && (
      <details className="me-coursera-advanced me-coursera-advanced-import" open={!knownSnapshot || undefined}>
        <summary>{knownSnapshot ? 'Advanced curriculum options' : 'Add curriculum'}</summary>
      <section className="me-coursera-panel">
        <div className="me-coursera-panel-heading">
          <div>
            <span className="me-coursera-section-number">02</span>
            <div>
              <h4>Course curriculum</h4>
              <p>Review the outline. Expand a module only when you need to edit its lessons or links.</p>
            </div>
          </div>
          <div className="me-coursera-actions">
            <input
              ref={curriculumFileRef}
              type="file"
              accept=".csv,.json,text/csv,application/json"
              onChange={(event) => void handleCurriculumFile(event)}
              style={{ display: 'none' }}
            />
            <MeButton variant="secondary" size="sm" disabled={readingFile} onClick={() => curriculumFileRef.current?.click()}>
              {readingFile ? 'Reading file…' : 'Import outline'}
            </MeButton>
          </div>
        </div>

        <div className="me-coursera-import-summary">
          <div>
            <strong>{modules.length}</strong>
            <span>{modules.length === 1 ? 'module' : 'modules'}</span>
          </div>
          <div>
            <strong>{lessonCount}</strong>
            <span>learning items</span>
          </div>
          {estimatedTotalMinutes != null && (
            <div>
              <strong>{Math.round(estimatedTotalMinutes / 60)}h</strong>
              <span>estimated</span>
            </div>
          )}
          {curriculumFileName && <small>{curriculumFileName === 'Verified course outline' ? 'Course outline ready' : 'Imported: ' + curriculumFileName}</small>}
        </div>

        {modules.length === 0 ? (
          <div className="me-coursera-empty">
            <div className="me-coursera-empty-mark">＋</div>
            <strong>No curriculum added yet</strong>
            <p>Import a CSV/JSON outline to create all modules and lessons in one step. You can also add them individually.</p>
            <div className="me-coursera-actions">
              <MeButton variant="learn" size="sm" onClick={() => curriculumFileRef.current?.click()}>Choose curriculum file</MeButton>
              <MeButton variant="secondary" size="sm" onClick={addModule}>Add module</MeButton>
              <button type="button" className="me-coursera-text-button" onClick={downloadCurriculumTemplate}>Download CSV template</button>
            </div>
          </div>
        ) : (
          <>
            <button
              type="button"
              className="me-coursera-outline-toggle"
              data-testid="coursera-preview-outline"
              aria-expanded={showCurriculumPreview}
              onClick={() => setShowCurriculumPreview((open) => !open)}
            >
              <span>{showCurriculumPreview ? 'Hide curriculum' : 'Preview curriculum'}</span>
              <span>{modules.length} modules · {lessonCount} learning items</span>
              <span aria-hidden="true">{showCurriculumPreview ? '−' : '+'}</span>
            </button>
            {showCurriculumPreview && (
              <div className="me-coursera-draft-modules">
                <div className="me-coursera-outline-toolbar">
                  <span>Expand a module only when you need to edit its lessons or links.</span>
                  <MeButton variant="secondary" size="sm" onClick={addModule}>Add module</MeButton>
                </div>
                {modules.map((module, moduleIndex) => (
              <article className="me-coursera-draft-module" key={module.id}>
                <div className="me-coursera-draft-module-heading">
                  <button
                    type="button"
                    className="me-coursera-module-toggle"
                    aria-label={expandedDraftModules[module.id] ? 'Collapse module' : 'Expand module'}
                    aria-expanded={Boolean(expandedDraftModules[module.id])}
                    onClick={() => setExpandedDraftModules((previous) => ({ ...previous, [module.id]: !previous[module.id] }))}
                  >{expandedDraftModules[module.id] ? '−' : '+'}</button>
                  <span>{String(moduleIndex + 1).padStart(2, '0')}</span>
                  <input
                    aria-label={'Module ' + (moduleIndex + 1) + ' title'}
                    value={module.title}
                    onChange={(event) => updateModule(module.id, { title: event.target.value })}
                    placeholder="Module title"
                    style={inputStyle}
                  />
                  <small>{module.lessons.filter((lesson) => lesson.title.trim()).length} lessons</small>
                  <details className="me-coursera-module-actions">
                    <summary aria-label="Module actions">···</summary>
                    <div>
                      <button
                        type="button"
                        className="me-coursera-icon-button"
                        disabled={moduleIndex === 0}
                        onClick={() => setModules((previous) => {
                          const next = [...previous];
                          [next[moduleIndex - 1], next[moduleIndex]] = [next[moduleIndex], next[moduleIndex - 1]];
                          return next;
                        })}
                      >Move up</button>
                      <button
                        type="button"
                        className="me-coursera-icon-button"
                        disabled={moduleIndex === modules.length - 1}
                        onClick={() => setModules((previous) => {
                          const next = [...previous];
                          [next[moduleIndex + 1], next[moduleIndex]] = [next[moduleIndex], next[moduleIndex + 1]];
                          return next;
                        })}
                      >Move down</button>
                      <button
                        type="button"
                        className="me-coursera-remove-button"
                        onClick={() => {
                          setModules((previous) => previous.filter((item) => item.id !== module.id));
                          setExpandedDraftModules((previous) => {
                            const next = { ...previous };
                            delete next[module.id];
                            return next;
                          });
                        }}
                      >Remove module</button>
                    </div>
                  </details>
                </div>

                {expandedDraftModules[module.id] && (
                  <>
                    {module.lessons.map((lesson, lessonIndex) => (
                      <div className="me-coursera-draft-lesson" key={lesson.id}>
                        <span>{String(lessonIndex + 1).padStart(2, '0')}</span>
                        <input
                          aria-label="Lesson title"
                          value={lesson.title}
                          onChange={(event) => updateLesson(module.id, lesson.id, { title: event.target.value })}
                          placeholder="Lesson title"
                          style={inputStyle}
                        />
                        <select
                          aria-label="Lesson type"
                          value={lesson.lessonType}
                          onChange={(event) => updateLesson(module.id, lesson.id, { lessonType: event.target.value as CourseraLessonType })}
                          style={inputStyle}
                        >
                          {LESSON_TYPES.map((type) => <option key={type.id} value={type.id}>{type.label}</option>)}
                        </select>
                        <input
                          aria-label="Estimated lesson minutes"
                          type="number"
                          min="1"
                          max="600"
                          value={lesson.estimatedMinutes}
                          onChange={(event) => updateLesson(module.id, lesson.id, { estimatedMinutes: event.target.value })}
                          placeholder="Min"
                          style={inputStyle}
                        />
                        <details className="me-coursera-link-details">
                          <summary>{lesson.externalUrl.trim() ? 'Link saved' : 'Add link'}</summary>
                          <input
                            aria-label="Coursera lesson URL"
                            type="url"
                            value={lesson.externalUrl}
                            onChange={(event) => updateLesson(module.id, lesson.id, { externalUrl: event.target.value })}
                            placeholder="Paste direct Coursera lesson URL"
                            style={inputStyle}
                          />
                        </details>
                        <button
                          type="button"
                          className="me-coursera-icon-button"
                          aria-label="Remove lesson"
                          onClick={() => updateModule(module.id, { lessons: module.lessons.filter((item) => item.id !== lesson.id) })}
                        >×</button>
                      </div>
                    ))}

                    <button type="button" className="me-coursera-add-lesson" onClick={() => addLesson(module.id)}>
                      + Add lesson to this module
                    </button>
                  </>
                )}
              </article>
            ))}
                <div className="me-coursera-import-footer-note">
                  <button type="button" className="me-coursera-text-button" onClick={downloadCurriculumTemplate}>Download CSV template</button>
                  <span>Titles, durations and lesson links can be edited here.</span>
                </div>
              </div>
            )}
          </>
        )}
      </section>
      </details>
      )}

      {errorMsg && <div role="alert" className="me-coursera-error-box">{errorMsg}</div>}

      <div className="me-coursera-import-footer">
        <MeButton variant="secondary" size="md" onClick={onCancel}>Cancel</MeButton>
        <MeButton
          variant="learn"
          size="md"
          data-testid="coursera-save-course-btn"
          disabled={saving || readingFile || !urlCheck.valid || Boolean(duplicateCourse) || !titleInput.trim()}
          onClick={() => void handleSave()}
        >
          {saving ? 'Saving…' : 'Add course'}
        </MeButton>
      </div>
    </div>
  );
};
