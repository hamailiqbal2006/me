import React, { useMemo, useState } from 'react';
import type {
  CourseraCourseAggregateDto,
  CourseraLessonType,
  CourseraModuleDto,
  CourseraSchedulePlanSummary,
  WeekdayIndex,
} from '@me/contracts';
import {
  buildCourseraSchedulePlan,
  deriveTitleFromCourseraSlug,
  validateCourseraUrl,
} from '@me/learn';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { listPlanWindow, addDays, dateKey } from '../plan/planApi';
import { toUserFriendlyError } from './learningApi';
import {
  confirmCourseraSchedule,
  createCourseraCourse,
} from './courseraApi';

const WEEKDAYS: { index: WeekdayIndex; short: string }[] = [
  { index: 1, short: 'Mon' },
  { index: 2, short: 'Tue' },
  { index: 3, short: 'Wed' },
  { index: 4, short: 'Thu' },
  { index: 5, short: 'Fri' },
  { index: 6, short: 'Sat' },
  { index: 0, short: 'Sun' },
];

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

export const CourseraImportView: React.FC<CourseraImportViewProps> = ({
  existingCourses,
  onCreated,
  onCancel,
}) => {
  const todayLocal = useMemo(() => dateKey(new Date()), []);
  const [urlInput, setUrlInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [instructorInput, setInstructorInput] = useState('');
  const [descriptionInput, setDescriptionInput] = useState('');
  const [estHoursInput, setEstHoursInput] = useState('');

  const [modules, setModules] = useState<DraftModule[]>([
    {
      id: 'mod_1',
      title: 'Module 01',
      lessons: [],
    },
  ]);

  const [dailyMinutes, setDailyMinutes] = useState(45);
  const [preferredTime, setPreferredTime] = useState('19:00');
  const [selectedWeekdays, setSelectedWeekdays] = useState<WeekdayIndex[]>([1, 2, 3, 4, 5]);
  const [startDateLocal, setStartDateLocal] = useState(todayLocal);
  const [deadlineDateLocal, setDeadlineDateLocal] = useState('');
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [proposal, setProposal] = useState<CourseraSchedulePlanSummary | null>(null);
  const [sessionOverrides, setSessionOverrides] = useState<Record<number, { dateLocal?: string; timeLocal?: string }>>({});

  const [saving, setSaving] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const urlCheck = useMemo(() => validateCourseraUrl(urlInput), [urlInput]);
  const duplicateCourse = useMemo(() => {
    if (!urlCheck.valid) return null;
    return existingCourses.find((c) => c.normalizedCourseKey === urlCheck.normalizedCourseKey) ?? null;
  }, [existingCourses, urlCheck]);

  const estimatedTotalMinutes = useMemo(() => {
    const parsed = Number.parseFloat(estHoursInput);
    if (!Number.isFinite(parsed) || parsed <= 0) return null;
    return Math.round(parsed * 60);
  }, [estHoursInput]);

  const asPreviewModules = (): CourseraModuleDto[] =>
    modules
      .filter((m) => m.title.trim())
      .map((m, mIdx) => ({
        id: m.id,
        courseId: 'draft',
        orderIndex: mIdx,
        title: m.title.trim(),
        lessons: m.lessons
          .filter((l) => l.title.trim())
          .map((l, lIdx) => {
            const est = Number.parseInt(l.estimatedMinutes, 10);
            return {
              id: l.id,
              courseId: 'draft',
              moduleId: m.id,
              orderIndex: lIdx,
              title: l.title.trim(),
              lessonType: l.lessonType,
              estimatedMinutes: Number.isFinite(est) && est > 0 ? est : null,
              externalUrl: l.externalUrl.trim() || null,
              progressStatus: 'not_started' as const,
              completedAtUtc: null,
              actualStudyMinutes: null,
              scheduledDateLocal: null,
              scheduledStartSec: null,
            };
          }),
      }));

  const handleUrlBlurOrChange = (nextUrl: string) => {
    setUrlInput(nextUrl);
    setErrorMsg(null);
    const res = validateCourseraUrl(nextUrl);
    if (res.valid && !titleInput.trim() && res.slug) {
      setTitleInput(deriveTitleFromCourseraSlug(res.slug));
    }
  };

  const handlePreviewSchedule = async (overrides = sessionOverrides) => {
    setErrorMsg(null);
    setPreviewLoading(true);
    try {
      const startDt = new Date(`${startDateLocal}T00:00:00`);
      const windowStart = Math.floor(startDt.getTime() / 1000);
      const windowEnd = Math.floor(addDays(startDt, 180).getTime() / 1000);
      const existingBlocks = await listPlanWindow(windowStart, windowEnd);
      const summary = buildCourseraSchedulePlan({
        modules: asPreviewModules(),
        dailyMinutes,
        preferredTimeLocal: preferredTime,
        selectedWeekdays,
        startDateLocal,
        deadlineDateLocal: deadlineDateLocal.trim() || null,
        estimatedTotalMinutes,
        existingBlocks,
        overridesBySessionIndex: overrides,
        nowEpochSec: Math.floor(Date.now() / 1000),
      });
      setProposal(summary);
      setScheduleEnabled(true);
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleSave = async () => {
    setErrorMsg(null);
    if (!urlCheck.valid) {
      setErrorMsg(urlCheck.reason);
      return;
    }
    if (duplicateCourse) {
      setErrorMsg(`This Coursera course is already in ME. (${duplicateCourse.title}).`);
      return;
    }
    if (!titleInput.trim()) {
      setErrorMsg('Enter the Coursera course title.');
      return;
    }

    // Validate optional lesson URLs before saving
    for (const m of modules) {
      for (const l of m.lessons) {
        if (l.title.trim() && l.externalUrl.trim()) {
          const check = validateCourseraUrl(l.externalUrl, { requireCoursePath: false });
          if (!check.valid) {
            setErrorMsg(`Lesson "${l.title}": ${check.reason}`);
            return;
          }
        }
      }
    }

    if (scheduleEnabled && proposal && proposal.sessions.some((s) => s.conflicts.length > 0)) {
      setErrorMsg('Resolve or adjust conflicting schedule slots before saving, or save without a schedule first.');
      return;
    }

    setSaving(true);
    try {
      const created = await createCourseraCourse({
        url: urlCheck.canonicalUrl,
        title: titleInput.trim(),
        instructor: instructorInput.trim() || null,
        description: descriptionInput.trim() || null,
        estimatedTotalMinutes,
        dailyMinutes,
        preferredTimeLocal: preferredTime,
        selectedWeekdays,
        startDateLocal,
        deadlineDateLocal: deadlineDateLocal.trim() || null,
        initialModules: modules
          .filter((m) => m.title.trim())
          .map((m) => ({
            title: m.title.trim(),
            lessons: m.lessons
              .filter((l) => l.title.trim())
              .map((l) => {
                const est = Number.parseInt(l.estimatedMinutes, 10);
                return {
                  title: l.title.trim(),
                  lessonType: l.lessonType,
                  estimatedMinutes: Number.isFinite(est) && est > 0 ? est : null,
                  externalUrl: l.externalUrl.trim() || null,
                };
              }),
          })),
      });

      if (scheduleEnabled && proposal && proposal.sessions.length > 0) {
        // Re-map draft lesson IDs to persisted lesson IDs in flat curriculum order
        const persistedLessons = created.modules.flatMap((m) => m.lessons);
        const draftLessons = modules.flatMap((m) => m.lessons.filter((l) => l.title.trim()));
        const draftToPersisted = new Map<string, string>();
        draftLessons.forEach((dl, idx) => {
          const pl = persistedLessons[idx];
          if (pl) draftToPersisted.set(dl.id, pl.id);
        });

        const scheduled = await confirmCourseraSchedule({
          courseId: created.id,
          dailyMinutes,
          preferredTimeLocal: preferredTime,
          selectedWeekdays,
          startDateLocal,
          deadlineDateLocal: deadlineDateLocal.trim() || null,
          sessions: proposal.sessions.map((s) => ({
            sessionNumber: s.sessionNumber,
            lessonIds: s.lessonIds.map((id) => draftToPersisted.get(id) ?? id),
            lessonTitles: [...s.lessonTitles],
            startSec: s.startSec,
            endSec: s.endSec,
            scheduledDateLocal: s.scheduledDateLocal,
            durationMinutes: s.durationMinutes,
          })),
        });
        onCreated(scheduled);
      } else {
        onCreated(created);
      }
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div
        className="type-caption"
        style={{
          padding: '10px 12px',
          borderRadius: '10px',
          background: 'var(--surface-sunken)',
          border: '1px solid var(--border-hairline)',
          color: 'var(--ink-secondary)',
          lineHeight: 1.45,
        }}
      >
        External companion — course details, modules, and progress are entered by you and stored locally.
        Clicking Open launches Coursera in your browser without automated sign-in or scraping.
      </div>

      {/* Course URL */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <label className="type-caption" style={{ fontWeight: 700, color: 'var(--ink-secondary)' }}>
          Coursera course URL *
        </label>
        <input
          type="url"
          data-testid="coursera-url-input"
          value={urlInput}
          onChange={(e) => handleUrlBlurOrChange(e.target.value)}
          placeholder="https://www.coursera.org/learn/machine-learning"
          style={{
            padding: '10px 12px',
            borderRadius: '10px',
            border: '1px solid var(--border-strong)',
            background: 'var(--surface-sunken)',
            color: 'var(--ink-primary)',
            fontSize: '0.9rem',
          }}
        />
        {urlInput.trim() && !urlCheck.valid && (
          <span className="type-caption" style={{ color: 'var(--accent-action)', fontWeight: 600 }}>
            {urlCheck.reason}
          </span>
        )}
        {duplicateCourse && (
          <span className="type-caption" style={{ color: 'var(--accent-action)', fontWeight: 600 }}>
            Already imported: {duplicateCourse.title}
          </span>
        )}
      </div>

      {/* Title + Instructor */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
          <label className="type-caption" style={{ fontWeight: 700, color: 'var(--ink-secondary)' }}>
            Course title *
          </label>
          <input
            type="text"
            data-testid="coursera-title-input"
            value={titleInput}
            onChange={(e) => setTitleInput(e.target.value)}
            placeholder="e.g. Machine Learning Specialization"
            style={{
              padding: '9px 12px',
              borderRadius: '10px',
              border: '1px solid var(--border-hairline)',
              background: 'var(--surface-sunken)',
              color: 'var(--ink-primary)',
              fontSize: '0.88rem',
            }}
          />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
          <label className="type-caption" style={{ fontWeight: 700, color: 'var(--ink-secondary)' }}>
            Instructor (optional)
          </label>
          <input
            type="text"
            value={instructorInput}
            onChange={(e) => setInstructorInput(e.target.value)}
            placeholder="e.g. Andrew Ng"
            style={{
              padding: '9px 12px',
              borderRadius: '10px',
              border: '1px solid var(--border-hairline)',
              background: 'var(--surface-sunken)',
              color: 'var(--ink-primary)',
              fontSize: '0.88rem',
            }}
          />
        </div>
      </div>

      {/* Description + Estimated hours */}
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '10px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
          <label className="type-caption" style={{ fontWeight: 700, color: 'var(--ink-secondary)' }}>
            Notes / description (optional)
          </label>
          <input
            type="text"
            value={descriptionInput}
            onChange={(e) => setDescriptionInput(e.target.value)}
            placeholder="Core goal or focus notes"
            style={{
              padding: '9px 12px',
              borderRadius: '10px',
              border: '1px solid var(--border-hairline)',
              background: 'var(--surface-sunken)',
              color: 'var(--ink-primary)',
              fontSize: '0.88rem',
            }}
          />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
          <label className="type-caption" style={{ fontWeight: 700, color: 'var(--ink-secondary)' }}>
            Est. total hours (optional)
          </label>
          <input
            type="number"
            min="0.5"
            max="500"
            step="0.5"
            value={estHoursInput}
            onChange={(e) => setEstHoursInput(e.target.value)}
            placeholder="e.g. 12"
            style={{
              padding: '9px 12px',
              borderRadius: '10px',
              border: '1px solid var(--border-hairline)',
              background: 'var(--surface-sunken)',
              color: 'var(--ink-primary)',
              fontSize: '0.88rem',
            }}
          />
        </div>
      </div>

      {/* Initial Curriculum (optional) */}
      <div
        style={{
          padding: '12px',
          borderRadius: '12px',
          background: 'var(--surface-sunken)',
          border: '1px solid var(--border-hairline)',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="type-caption" style={{ fontWeight: 700, color: 'var(--ink-primary)' }}>
            CURRICULUM STRUCTURE (optional — can be edited anytime)
          </span>
          <button
            type="button"
            onClick={() =>
              setModules((prev) => [
                ...prev,
                {
                  id: `mod_${Date.now()}_${prev.length + 1}`,
                  title: `Module ${String(prev.length + 1).padStart(2, '0')}`,
                  lessons: [],
                },
              ])
            }
            className="type-caption"
            style={{
              border: '1px solid var(--border-hairline)',
              background: 'var(--surface-elevated)',
              color: 'var(--accent-learn)',
              borderRadius: '8px',
              padding: '4px 10px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            + Add Module
          </button>
        </div>

        {modules.map((mod, mIdx) => (
          <div
            key={mod.id}
            style={{
              padding: '10px',
              borderRadius: '10px',
              background: 'var(--surface-elevated)',
              border: '1px solid var(--border-hairline)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input
                type="text"
                value={mod.title}
                onChange={(e) =>
                  setModules((prev) =>
                    prev.map((item) => (item.id === mod.id ? { ...item, title: e.target.value } : item))
                  )
                }
                placeholder={`Module ${String(mIdx + 1).padStart(2, '0')} title`}
                style={{
                  flex: 1,
                  padding: '6px 10px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-hairline)',
                  background: 'var(--surface-sunken)',
                  color: 'var(--ink-primary)',
                  fontSize: '0.84rem',
                  fontWeight: 600,
                }}
              />
              <button
                type="button"
                onClick={() =>
                  setModules((prev) =>
                    prev.map((item) =>
                      item.id === mod.id
                        ? {
                            ...item,
                            lessons: [
                              ...item.lessons,
                              {
                                id: `les_${Date.now()}_${item.lessons.length + 1}`,
                                title: '',
                                lessonType: 'video',
                                estimatedMinutes: '',
                                externalUrl: '',
                              },
                            ],
                          }
                        : item
                    )
                  )
                }
                className="type-caption"
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--accent-learn)',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                + Lesson
              </button>
              {modules.length > 1 && (
                <button
                  type="button"
                  onClick={() => setModules((prev) => prev.filter((item) => item.id !== mod.id))}
                  className="type-caption"
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--ink-muted)',
                    cursor: 'pointer',
                  }}
                >
                  Remove
                </button>
              )}
            </div>

            {mod.lessons.map((les) => (
              <div
                key={les.id}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '2fr 100px 68px auto',
                  gap: '6px',
                  alignItems: 'center',
                }}
              >
                <input
                  type="text"
                  value={les.title}
                  onChange={(e) =>
                    setModules((prev) =>
                      prev.map((m) =>
                        m.id === mod.id
                          ? {
                              ...m,
                              lessons: m.lessons.map((l) =>
                                l.id === les.id ? { ...l, title: e.target.value } : l
                              ),
                            }
                          : m
                      )
                    )
                  }
                  placeholder="Lesson title"
                  style={{
                    padding: '6px 9px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-hairline)',
                    background: 'var(--surface-sunken)',
                    color: 'var(--ink-primary)',
                    fontSize: '0.82rem',
                  }}
                />
                <select
                  value={les.lessonType}
                  onChange={(e) =>
                    setModules((prev) =>
                      prev.map((m) =>
                        m.id === mod.id
                          ? {
                              ...m,
                              lessons: m.lessons.map((l) =>
                                l.id === les.id
                                  ? { ...l, lessonType: e.target.value as CourseraLessonType }
                                  : l
                              ),
                            }
                          : m
                      )
                    )
                  }
                  style={{
                    padding: '6px 8px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-hairline)',
                    background: 'var(--surface-sunken)',
                    color: 'var(--ink-primary)',
                    fontSize: '0.8rem',
                  }}
                >
                  {LESSON_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min="1"
                  max="600"
                  value={les.estimatedMinutes}
                  onChange={(e) =>
                    setModules((prev) =>
                      prev.map((m) =>
                        m.id === mod.id
                          ? {
                              ...m,
                              lessons: m.lessons.map((l) =>
                                l.id === les.id ? { ...l, estimatedMinutes: e.target.value } : l
                              ),
                            }
                          : m
                      )
                    )
                  }
                  placeholder="Min"
                  style={{
                    padding: '6px 8px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-hairline)',
                    background: 'var(--surface-sunken)',
                    color: 'var(--ink-primary)',
                    fontSize: '0.8rem',
                  }}
                />
                <button
                  type="button"
                  aria-label="Remove lesson"
                  onClick={() =>
                    setModules((prev) =>
                      prev.map((m) =>
                        m.id === mod.id
                          ? { ...m, lessons: m.lessons.filter((l) => l.id !== les.id) }
                          : m
                      )
                    )
                  }
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--ink-muted)',
                    cursor: 'pointer',
                    fontSize: '0.85rem',
                  }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        ))}
      </div>

      {/* Study Plan Integration (optional preview + confirm before saving) */}
      <div
        style={{
          padding: '12px',
          borderRadius: '12px',
          background: 'var(--surface-sunken)',
          border: '1px solid var(--border-hairline)',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <span className="type-caption" style={{ fontWeight: 700, color: 'var(--ink-primary)' }}>
            PLAN SCHEDULE (connects with ME. Plan & Today)
          </span>
          <button
            type="button"
            disabled={previewLoading}
            onClick={() => void handlePreviewSchedule()}
            className="type-caption"
            style={{
              border: '1px solid var(--accent-learn)',
              background: 'transparent',
              color: 'var(--accent-learn)',
              borderRadius: '8px',
              padding: '4px 10px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {previewLoading ? 'Checking Plan…' : proposal ? 'Refresh Preview' : 'Preview Schedule'}
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '8px' }}>
          <label className="type-caption" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            Daily min
            <input
              type="number"
              min="15"
              max="360"
              value={dailyMinutes}
              onChange={(e) => {
                setDailyMinutes(Math.max(15, Math.min(360, Number(e.target.value) || 45)));
                setProposal(null);
              }}
              style={{ padding: '7px 9px', borderRadius: '8px', border: '1px solid var(--border-hairline)', background: 'var(--surface-elevated)', color: 'var(--ink-primary)' }}
            />
          </label>
          <label className="type-caption" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            Time
            <input
              type="time"
              value={preferredTime}
              onChange={(e) => {
                setPreferredTime(e.target.value);
                setProposal(null);
              }}
              style={{ padding: '7px 9px', borderRadius: '8px', border: '1px solid var(--border-hairline)', background: 'var(--surface-elevated)', color: 'var(--ink-primary)' }}
            />
          </label>
          <label className="type-caption" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            Start date
            <input
              type="date"
              value={startDateLocal}
              onChange={(e) => {
                setStartDateLocal(e.target.value);
                setProposal(null);
              }}
              style={{ padding: '7px 9px', borderRadius: '8px', border: '1px solid var(--border-hairline)', background: 'var(--surface-elevated)', color: 'var(--ink-primary)' }}
            />
          </label>
          <label className="type-caption" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            Deadline (opt.)
            <input
              type="date"
              value={deadlineDateLocal}
              onChange={(e) => {
                setDeadlineDateLocal(e.target.value);
                setProposal(null);
              }}
              style={{ padding: '7px 9px', borderRadius: '8px', border: '1px solid var(--border-hairline)', background: 'var(--surface-elevated)', color: 'var(--ink-primary)' }}
            />
          </label>
        </div>

        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {WEEKDAYS.map((wd) => {
            const active = selectedWeekdays.includes(wd.index);
            return (
              <button
                key={wd.index}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setSelectedWeekdays((prev) =>
                    prev.includes(wd.index)
                      ? prev.length > 1
                        ? prev.filter((x) => x !== wd.index)
                        : prev
                      : [...prev, wd.index]
                  );
                  setProposal(null);
                }}
                className="type-caption"
                style={{
                  padding: '5px 10px',
                  borderRadius: '8px',
                  border: active ? '1px solid var(--accent-learn)' : '1px solid var(--border-hairline)',
                  background: active ? 'var(--notif-tint-cobalt)' : 'var(--surface-elevated)',
                  color: active ? 'var(--accent-learn)' : 'var(--ink-secondary)',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {wd.short}
              </button>
            );
          })}
        </div>

        {proposal && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '6px', borderTop: '1px solid var(--border-hairline)' }}>
            <div className="type-caption" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', color: 'var(--ink-secondary)' }}>
              <span>
                {proposal.requiredSessionsCount} sessions · {proposal.totalEstimatedMinutes}m total · {proposal.weeklyMinutes}m/wk
              </span>
              {proposal.estimatedCompletionDateLocal && (
                <span>
                  Est. finish {proposal.estimatedCompletionDateLocal}
                  {proposal.deadlineFit === 'exceeds_deadline' ? ' (after target deadline)' : ''}
                </span>
              )}
            </div>

            {proposal.sessions.slice(0, 6).map((s, idx) => (
              <div
                key={s.id}
                style={{
                  padding: '8px 10px',
                  borderRadius: '8px',
                  background: 'var(--surface-elevated)',
                  border: s.conflicts.length > 0 ? '1px solid var(--me-vermilion)' : '1px solid var(--border-hairline)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className="type-caption" style={{ fontWeight: 700 }}>
                    Session {String(s.sessionNumber).padStart(2, '0')} · {s.lessonTitles.join(', ')} ({s.durationMinutes}m)
                  </span>
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                    <input
                      type="date"
                      value={s.scheduledDateLocal}
                      onChange={(e) => {
                        const nextOverrides = {
                          ...sessionOverrides,
                          [idx]: { ...sessionOverrides[idx], dateLocal: e.target.value },
                        };
                        setSessionOverrides(nextOverrides);
                        void handlePreviewSchedule(nextOverrides);
                      }}
                      style={{ fontSize: '0.76rem', padding: '3px 6px', borderRadius: '6px', border: '1px solid var(--border-hairline)', background: 'var(--surface-sunken)', color: 'var(--ink-primary)' }}
                    />
                    <input
                      type="time"
                      value={s.preferredTimeLocal}
                      onChange={(e) => {
                        const nextOverrides = {
                          ...sessionOverrides,
                          [idx]: { ...sessionOverrides[idx], timeLocal: e.target.value },
                        };
                        setSessionOverrides(nextOverrides);
                        void handlePreviewSchedule(nextOverrides);
                      }}
                      style={{ fontSize: '0.76rem', padding: '3px 6px', borderRadius: '6px', border: '1px solid var(--border-hairline)', background: 'var(--surface-sunken)', color: 'var(--ink-primary)' }}
                    />
                  </div>
                </div>
                {s.conflicts.length > 0 && (
                  <div className="type-caption" style={{ color: 'var(--me-vermilion)', display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <span>Overlaps: {s.conflicts.map((c) => c.title).join(', ')}</span>
                    {s.suggestedAlternativeTimes.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          const nextOverrides = {
                            ...sessionOverrides,
                            [idx]: { ...sessionOverrides[idx], timeLocal: t },
                          };
                          setSessionOverrides(nextOverrides);
                          void handlePreviewSchedule(nextOverrides);
                        }}
                        style={{
                          padding: '2px 7px',
                          borderRadius: '6px',
                          border: '1px solid var(--accent-learn)',
                          background: 'transparent',
                          color: 'var(--accent-learn)',
                          cursor: 'pointer',
                          fontSize: '0.74rem',
                        }}
                      >
                        Use {t}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {proposal.sessions.length > 6 && (
              <span className="type-caption" style={{ color: 'var(--ink-muted)' }}>
                +{proposal.sessions.length - 6} more sessions in sequence
              </span>
            )}
          </div>
        )}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="type-caption"
          style={{
            padding: '10px 12px',
            borderRadius: '10px',
            background: 'rgba(255, 89, 52, 0.12)',
            color: 'var(--me-vermilion)',
            fontWeight: 600,
          }}
        >
          {errorMsg}
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', paddingTop: '6px' }}>
        <MeButton variant="secondary" size="md" onClick={onCancel}>
          Cancel
        </MeButton>
        {scheduleEnabled && proposal && proposal.sessions.length > 0 && (
          <MeButton
            variant="secondary"
            size="md"
            disabled={saving}
            onClick={() => {
              setScheduleEnabled(false);
              setProposal(null);
            }}
          >
            Clear Schedule
          </MeButton>
        )}
        <MeButton
          variant="learn"
          size="md"
          data-testid="coursera-save-course-btn"
          disabled={saving || !urlCheck.valid || Boolean(duplicateCourse) || !titleInput.trim()}
          onClick={() => void handleSave()}
        >
          {saving
            ? 'Saving…'
            : scheduleEnabled && proposal && proposal.sessions.length > 0
              ? 'Confirm Schedule & Save Course'
              : 'Save Coursera Course'}
        </MeButton>
      </div>
    </div>
  );
};
