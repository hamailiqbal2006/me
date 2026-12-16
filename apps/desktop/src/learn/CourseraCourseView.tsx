import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CourseraEmbeddedPlayer } from './CourseraEmbeddedPlayer';
import { CourseraStudyTimer } from './CourseraStudyTimer';
import { CourseraTodayPanel } from './CourseraTodayPanel';
import type {
  CourseraBrowserStateDto,
  CourseraCourseAggregateDto,
  CourseraLessonDto,
  CourseraLessonType,
  CourseraModuleDto,
  CourseraSchedulePlanSummary,
  WeekdayIndex,
} from '@me/contracts';
import {
  buildCourseraSchedulePlan,
  detectLocalTimezoneId,
  epochSecToLocalDate,
  doesCourseraAccessRequireAuth,
  findOverdueCourseraSessions,
  getCourseraAccessStateLabel,
  getCourseraCurriculumProviderInfo,
  getKnownCourseraCourseSnapshot,
  isCourseraAccessGranted,
  parseCourseraCurriculumImport,
  resolveCourseraLessonUrl,
  resolveCourseraTodayState,
  suggestCourseraRecoverySlots,
  summarizeCourseLessonUrls,
  validateCourseraLessonCandidateUrl,
  validateCourseraUrl,
} from '@me/learn';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { MeIcon } from '../icons/MeIcon';
import { addDays, dateKey, listPlanWindow, timeLabel } from '../plan/planApi';
import { toUserFriendlyError } from './learningApi';
import {
  captureCurrentCourseraLessonUrl,
  getCourseraCourse,
  confirmCourseraSchedule,
  importCourseraCurriculum,
  deleteCourseraCourse,
  deleteCourseraLesson,
  deleteCourseraModule,
  extendCourseraLessonEstimate,
  openExternalUrl,
  reorderCourseraLessons,
  reorderCourseraModules,
  rescheduleCourseraSession,
  setCourseraCourseAccess,
  switchCourseraAccount,
  updateCourseraCourse,
  updateCourseraLessonProgress,
  upsertCourseraLesson,
  upsertCourseraModule,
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

const DAY_MINUTE_PRESETS = [15, 30, 45, 60, 90, 120, 180, 240, 360] as const;
const COURSERA_LOGIN_URL = 'https://www.coursera.org/?authMode=login';
const COURSERA_MY_LEARNING_URL = 'https://www.coursera.org/my-learning';

type WeekdayMinuteMap = Record<WeekdayIndex, number>;

function loadCourseDayMinutes(
  courseId: string,
  fallback: number,
  persisted?: Partial<Record<WeekdayIndex, number>> | null
): WeekdayMinuteMap {
  const defaultMinutes = fallback === 45 ? 30 : fallback || 30;
  const base = Math.max(15, Math.min(360, Math.round(defaultMinutes)));
  const values: WeekdayMinuteMap = { 0: base, 1: base, 2: base, 3: base, 4: base, 5: base, 6: base };
  if (persisted) {
    for (const day of WEEKDAYS) {
      const val = persisted[day.index];
      if (typeof val === 'number' && Number.isFinite(val)) {
        values[day.index] = Math.max(15, Math.min(360, Math.round(val)));
      }
    }
    return values;
  }
  try {
    const raw = localStorage.getItem(`me.coursera.day-minutes.${courseId}`);
    if (!raw) return values;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const day of WEEKDAYS) {
      const value = parsed[String(day.index)];
      if (typeof value === 'number' && Number.isFinite(value)) {
        values[day.index] = Math.max(15, Math.min(360, Math.round(value)));
      }
    }
  } catch {
    // Keep sensible defaults when local preferences are unavailable or malformed.
  }
  return values;
}

const LESSON_TYPES: { id: CourseraLessonType; label: string }[] = [
  { id: 'video', label: 'Video' },
  { id: 'reading', label: 'Reading' },
  { id: 'quiz', label: 'Quiz' },
  { id: 'assignment', label: 'Assignment' },
  { id: 'lab', label: 'Lab' },
  { id: 'other', label: 'Other' },
];

export interface CourseraCourseViewProps {
  readonly course: CourseraCourseAggregateDto;
  readonly highlightedLessonId?: string | null;
  readonly onBack: () => void;
  readonly onCourseUpdated: (course: CourseraCourseAggregateDto) => void;
  readonly onCourseDeleted: (courseId: string) => void;
  readonly onNotify?: (
    tone: 'success' | 'learning' | 'warning' | 'neutral',
    title: string,
    detail?: string,
    options?: { dedupeKey?: string; durationMs?: number }
  ) => void;
}

export const CourseraCourseView: React.FC<CourseraCourseViewProps> = ({
  course,
  highlightedLessonId,
  onBack,
  onCourseUpdated,
  onCourseDeleted,
  onNotify,
}) => {
  const [section, setSection] = useState<'study' | 'curriculum' | 'schedule'>(() =>
    course.status === 'active' && course.sessions.length === 0
      && course.totalLessonsCount > course.completedLessonsCount + course.skippedLessonsCount
      ? 'schedule' : 'study'
  );
  const [focusOpen, setFocusOpen] = useState(false);
  const [focusedSessionId, setFocusedSessionId] = useState<string | null>(null);
  const [editingCurriculum, setEditingCurriculum] = useState(false);
  const [previewLimit, setPreviewLimit] = useState(5);
  const [savedLimit, setSavedLimit] = useState(7);
  const [customDayBudgets, setCustomDayBudgets] = useState(false);
  const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    const nextModule = course.modules.find((module) =>
      module.lessons.some((lesson) => lesson.id === course.nextLessonId)
    ) ?? course.modules[0];
    if (nextModule) init[nextModule.id] = true;
    return init;
  });

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const courseraAccessConfirmed = isCourseraAccessGranted(course.accessStatus);
  const courseraNeedsAuth = doesCourseraAccessRequireAuth(course.accessStatus);
  const [courseraPlayerPage, setCourseraPlayerPage] = useState<'login' | 'my-learning' | 'course'>(() =>
    isCourseraAccessGranted(course.accessStatus) ? 'course' : 'login'
  );
  const [showCourseraBrowser, setShowCourseraBrowser] = useState(false);
  const [navigationNonce, setNavigationNonce] = useState(0);
  const [browserState, setBrowserState] = useState<CourseraBrowserStateDto | null>(null);
  const [hasCheckedMyLearning, setHasCheckedMyLearning] = useState(false);
  const [capturePasteOpen, setCapturePasteOpen] = useState(false);
  const [capturePasteUrl, setCapturePasteUrl] = useState('');
  const studyTimerLocked = course.sessions.some((session) => session.status === 'running');

  // Course edit / delete state
  const [editingCourse, setEditingCourse] = useState(false);
  const [editTitle, setEditTitle] = useState(course.title);
  const [editInstructor, setEditInstructor] = useState(course.instructor ?? '');
  const [editDescription, setEditDescription] = useState(course.description ?? '');
  const [editEntryUrl, setEditEntryUrl] = useState(course.entryUrl ?? course.canonicalUrl);
  const [editEstHours, setEditEstHours] = useState(
    course.estimatedTotalMinutes ? String(Math.round((course.estimatedTotalMinutes / 60) * 10) / 10) : ''
  );
  const [confirmDeleteCourse, setConfirmDeleteCourse] = useState(false);

  // Module add / rename
  const [addingModule, setAddingModule] = useState(false);
  const [newModuleTitle, setNewModuleTitle] = useState('');
  const [renamingModuleId, setRenamingModuleId] = useState<string | null>(null);
  const [renameModuleTitle, setRenameModuleTitle] = useState('');

  // Lesson add / edit
  const [lessonForm, setLessonForm] = useState<{
    moduleId: string;
    lessonId?: string;
    title: string;
    lessonType: CourseraLessonType;
    estimatedMinutes: string;
    externalUrl: string;
  } | null>(null);

  // Explicit completion confirmation state
  const [completePrompt, setCompletePrompt] = useState<{
    lesson: CourseraLessonDto;
    actualMinutes: string;
  } | null>(null);

  // Schedule planning state
  const [dailyMinutesByWeekday, setDailyMinutesByWeekday] = useState<WeekdayMinuteMap>(
    () => loadCourseDayMinutes(course.id, course.dailyMinutes, course.weekdayMinutes)
  );
  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(highlightedLessonId ?? null);
  const [preferredTime, setPreferredTime] = useState(course.preferredTimeLocal);
  const [selectedWeekdays, setSelectedWeekdays] = useState<WeekdayIndex[]>([...course.selectedWeekdays]);
  const [startDateLocal, setStartDateLocal] = useState(course.startDateLocal || dateKey(new Date()));
  const [deadlineDateLocal, setDeadlineDateLocal] = useState(course.deadlineDateLocal ?? '');
  const [restDates, setRestDates] = useState<string[]>(() => [...(course.restDates ?? [])]);
  const [restDateDraft, setRestDateDraft] = useState('');
  const [allowLessonSplitting, setAllowLessonSplitting] = useState<boolean>(
    () => course.allowLessonSplitting ?? true
  );
  const [proposal, setProposal] = useState<CourseraSchedulePlanSummary | null>(null);
  const [sessionOverrides, setSessionOverrides] = useState<Record<number, { dateLocal?: string; timeLocal?: string }>>({});
  const [recoverySlots, setRecoverySlots] = useState<{
    sessionId: string;
    slots: { dateLocal: string; timeLocal: string; startSec: number; endSec: number }[];
  } | null>(null);

  const lessonRowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const curriculumFileRef = useRef<HTMLInputElement | null>(null);
  const autoSeededCourseIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setEditTitle(course.title);
    setEditInstructor(course.instructor ?? '');
    setEditDescription(course.description ?? '');
    setEditEntryUrl(course.entryUrl ?? course.canonicalUrl);
    setEditEstHours(
      course.estimatedTotalMinutes ? String(Math.round((course.estimatedTotalMinutes / 60) * 10) / 10) : ''
    );
    setDailyMinutesByWeekday(loadCourseDayMinutes(course.id, course.dailyMinutes, course.weekdayMinutes));
    setPreferredTime(course.preferredTimeLocal);
    setSelectedWeekdays([...course.selectedWeekdays]);
    setStartDateLocal(course.startDateLocal || dateKey(new Date()));
    setDeadlineDateLocal(course.deadlineDateLocal ?? '');
    setRestDates([...(course.restDates ?? [])]);
    setAllowLessonSplitting(course.allowLessonSplitting ?? true);
  }, [course]);

  // Populate the one verified course snapshot automatically when the learner
  // opens a saved course that still contains only empty placeholder modules.
  // This is local, versioned syllabus data; ME does not scrape Coursera pages.
  useEffect(() => {
    const snapshot = getKnownCourseraCourseSnapshot(course.normalizedCourseKey);
    if (!snapshot || course.totalLessonsCount > 0 || course.sessions.length > 0) return;
    if (!course.modules.every((module) => module.lessons.length === 0)) return;
    const placeholdersOnly = course.modules.every((module) =>
      !module.title.trim() || /^module\s*0*\d+$/i.test(module.title.trim())
    );
    if (!placeholdersOnly || autoSeededCourseIdsRef.current.has(course.id)) return;

    autoSeededCourseIdsRef.current.add(course.id);
    setBusy(true);
    setErrorMsg(null);

    void importCourseraCurriculum({
      courseId: course.id,
      replaceExisting: course.modules.length > 0,
      sourceType: snapshot.sourceType,
      snapshotVersion: snapshot.snapshotVersion,
      modules: snapshot.modules.map((module) => ({
        title: module.title,
        lessons: module.lessons.map((lesson) => ({
          title: lesson.title,
          lessonType: lesson.lessonType,
          estimatedMinutes: lesson.estimatedMinutes,
          externalUrl: lesson.externalUrl,
        })),
      })),
    })
      .then(async (imported) => {
        onCourseUpdated(imported);
        const enriched = await updateCourseraCourse({
          courseId: course.id,
          instructor: course.instructor ?? snapshot.instructor,
          description: course.description ?? snapshot.description,
          estimatedTotalMinutes: snapshot.estimatedTotalMinutes,
          entryUrl: course.entryUrl ?? course.originalUserUrl ?? snapshot.courseUrl,
        });
        onCourseUpdated(enriched);
        const firstLesson = enriched.modules
          .flatMap((module) => module.lessons)
          .find((lesson) => lesson.title.toLowerCase() === 'what is agentic ai?')
          ?? enriched.modules[0]?.lessons[0]
          ?? null;
        setSelectedLessonId(firstLesson?.id ?? null);
        setExpandedModules(Object.fromEntries(enriched.modules.map((module, index) => [module.id, index === 0])));
        setSection('study');
        onNotify?.(
          'success',
          'Course outline loaded.',
          `${snapshot.modules.length} modules · ${snapshot.lessonCount} learning items · ready to plan.`,
          { dedupeKey: `coursera:outline:${course.id}` }
        );
      })
      .catch((err) => {
        setErrorMsg(toUserFriendlyError(err));
      })
      .finally(() => setBusy(false));
  }, [
    course.id,
    course.normalizedCourseKey,
    course.totalLessonsCount,
    course.sessions.length,
    course.modules,
    course.instructor,
    course.description,
    course.canonicalUrl,
    onCourseUpdated,
    onNotify,
  ]);

  useEffect(() => {
    if (!highlightedLessonId) return;
    const mod = course.modules.find((module) =>
      module.lessons.some((lesson) => lesson.id === highlightedLessonId)
    );
    if (mod) {
      setExpandedModules((prev) => ({ ...prev, [mod.id]: true }));
      setSelectedLessonId(highlightedLessonId);
      setSection('study');
    }
  }, [highlightedLessonId, course.id]);

  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = window.setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 15000);
    return () => window.clearInterval(id);
  }, []);
  const overdueSessions = useMemo(() => findOverdueCourseraSessions(course, nowSec), [course, nowSec]);
  const remainingLessonsCount = Math.max(
    0,
    course.totalLessonsCount - course.completedLessonsCount - course.skippedLessonsCount
  );

  const courseLessons = useMemo(
    () => course.modules.flatMap((module) => module.lessons),
    [course.modules]
  );
  const timezoneId = course.timezoneId || detectLocalTimezoneId();
  const todayKey = epochSecToLocalDate(nowSec, timezoneId);
  const todayState = useMemo(
    () =>
      resolveCourseraTodayState({
        course,
        todayDateLocal: todayKey,
        nowEpochSec: nowSec,
      }),
    [course, todayKey, nowSec]
  );
  // Never silently start a future or missed session. Keep a focused session
  // pinned by its ID so finishing cannot switch the timer to a different block.
  const todayStudySession = ['ACTIVE_SESSION', 'RESUMABLE_SESSION', 'TODAY_READY'].includes(todayState.state)
    ? todayState.session : null;
  const currentStudySession = focusOpen
    ? course.sessions.find((session) => session.id === focusedSessionId) ?? null
    : todayStudySession;
  const currentSessionLesson = currentStudySession
    ? courseLessons.find((lesson) => lesson.id === currentStudySession.activeLessonId)
      ?? currentStudySession.lessonIds
        .map((lessonId) => courseLessons.find((lesson) => lesson.id === lessonId) ?? null)
        .find((lesson) => lesson && (lesson.progressStatus === 'not_started' || lesson.progressStatus === 'in_progress'))
      ?? null
    : null;
  const activeLesson = useMemo(
    () => (focusOpen && currentStudySession ? currentSessionLesson : null)
      ?? courseLessons.find((lesson) => lesson.id === selectedLessonId)
      ?? courseLessons.find((lesson) => lesson.id === highlightedLessonId)
      ?? currentSessionLesson
      ?? courseLessons.find((lesson) => lesson.progressStatus === 'not_started' || lesson.progressStatus === 'in_progress')
      ?? null,
    [courseLessons, selectedLessonId, highlightedLessonId, currentSessionLesson, focusOpen, currentStudySession]
  );
  const activeLessonIndex = activeLesson
    ? courseLessons.findIndex((lesson) => lesson.id === activeLesson.id)
    : -1;
  const nextLesson = activeLessonIndex >= 0
    ? courseLessons.slice(activeLessonIndex + 1).find((lesson) =>
        lesson.progressStatus === 'not_started' || lesson.progressStatus === 'in_progress'
      ) ?? null
    : courseLessons.find((lesson) => lesson.progressStatus === 'not_started' || lesson.progressStatus === 'in_progress') ?? null;
  const activeLessonModule = activeLesson
    ? course.modules.find((module) => module.id === activeLesson.moduleId) ?? null
    : null;
  const activeLessonResolution = useMemo(
    () =>
      activeLesson
        ? resolveCourseraLessonUrl({ course, lesson: activeLesson })
        : null,
    [course, activeLesson]
  );
  const urlStats = useMemo(() => summarizeCourseLessonUrls(course), [course]);
  const providerInfo = useMemo(
    () =>
      getCourseraCurriculumProviderInfo({
        sourceType: course.curriculumSourceType,
        snapshotVersion: course.curriculumSnapshotVersion,
        totalLessonsCount: course.totalLessonsCount,
      }),
    [course.curriculumSourceType, course.curriculumSnapshotVersion, course.totalLessonsCount]
  );
  const activeStudyUrl = activeLessonResolution?.targetUrl ?? course.canonicalUrl;
  const playerUrl = courseraPlayerPage === 'my-learning'
    ? COURSERA_MY_LEARNING_URL
    : courseraPlayerPage === 'login'
      ? COURSERA_LOGIN_URL
      : activeStudyUrl;
  const playerTitle = courseraPlayerPage === 'my-learning'
    ? 'My Learning'
    : courseraPlayerPage === 'login'
      ? 'Sign in to Coursera'
      : activeLesson?.title ?? course.title;
  const sessionDateLabel = currentStudySession
    ? currentStudySession.scheduledDateLocal === todayKey
      ? 'Today'
      : new Date(currentStudySession.scheduledDateLocal + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
    : undefined;
  const sessionLabel = currentStudySession?.isOverdue
    ? 'MISSED STUDY SESSION'
    : currentStudySession?.scheduledDateLocal === todayKey
      ? "TODAY'S STUDY SESSION"
      : 'NEXT STUDY SESSION';
  const selectedDayMinutes = selectedWeekdays.map((day) => dailyMinutesByWeekday[day] ?? course.dailyMinutes);
  const averageDailyMinutes = selectedDayMinutes.length > 0
    ? Math.round(selectedDayMinutes.reduce((sum, minutes) => sum + minutes, 0) / selectedDayMinutes.length)
    : course.dailyMinutes;
  const workloadEstimate = useMemo(() => {
    const weekly = selectedDayMinutes.reduce((sum, minutes) => sum + minutes, 0);
    const sessionsNeeded = Math.max(1, Math.ceil(
      Math.max(1, course.remainingEstimatedMinutes) / Math.max(15, averageDailyMinutes)
    ));
    return { weekly, sessionsNeeded };
  }, [selectedDayMinutes.join(','), averageDailyMinutes, course.remainingEstimatedMinutes]);

  useEffect(() => {
    try {
      localStorage.setItem(
        `me.coursera.day-minutes.${course.id}`,
        JSON.stringify(dailyMinutesByWeekday)
      );
    } catch {
      // Scheduling remains usable if local preferences cannot be persisted.
    }
  }, [course.id, dailyMinutesByWeekday]);

  const openLessonInStudy = (lesson: CourseraLessonDto) => {
    if (course.sessions.some((session) => session.status === 'running')) {
      setErrorMsg('Pause or finish the active session before opening a different activity.');
      return;
    }
    setFocusedSessionId(null);
    setFocusOpen(true);
    setSelectedLessonId(lesson.id);
    setSection('study');
    if (courseraNeedsAuth) openCourseraLogin();
    else openCourseraCourse(lesson.id);
  };

  const leaveFocus = () => {
    setShowCourseraBrowser(false);
    setCapturePasteOpen(false);
    setFocusOpen(false);
    setFocusedSessionId(null);
    setSection('study');
  };

  const handleOpenExternal = async (url?: string | null) => {
    const target = url?.trim() || course.canonicalUrl;
    const accountPage = target === COURSERA_LOGIN_URL || target === COURSERA_MY_LEARNING_URL;
    if (!accountPage) {
      const check = validateCourseraUrl(target, { requireCoursePath: false });
      if (!check.valid) {
        setErrorMsg(check.reason);
        return;
      }
    }
    try {
      await openExternalUrl(target);
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    }
  };

  const confirmCourseraAccess = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated = await setCourseraCourseAccess({
        courseId: course.id,
        accessStatus: 'user_confirmed',
        authMethod: course.accessStatus === 'external_browser_required' ? 'external_browser' : 'email_password',
      });
      onCourseUpdated(updated);
      setCourseraPlayerPage('course');
      setNavigationNonce((n) => n + 1);
      setHasCheckedMyLearning(false);
      onNotify?.('success', 'Coursera access confirmed.', `${course.title} is unlocked for study.`);
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const openCourseraLogin = () => {
    setErrorMsg(null);
    setHasCheckedMyLearning(false);
    setCourseraPlayerPage('login');
    setShowCourseraBrowser(true);
    setNavigationNonce((n) => n + 1);
    if (course.accessStatus === 'unknown' || course.accessStatus === 'expired' || course.accessStatus === 'sign_in_required') {
      void setCourseraCourseAccess({
        courseId: course.id,
        accessStatus: 'signing_in',
        authMethod: 'email_password',
      })
        .then(onCourseUpdated)
        .catch(() => undefined);
    }
  };

  const openCourseraMyLearning = () => {
    setErrorMsg(null);
    setHasCheckedMyLearning(true);
    setCourseraPlayerPage('my-learning');
    setShowCourseraBrowser(true);
    setNavigationNonce((n) => n + 1);
    if (!courseraAccessConfirmed) {
      void setCourseraCourseAccess({
        courseId: course.id,
        accessStatus: 'access_check_required',
        authMethod: 'email_password',
      })
        .then(onCourseUpdated)
        .catch(() => undefined);
    }
  };

  const openCourseraCourse = (explicitLessonId?: string | null) => {
    const targetLesson = explicitLessonId
      ? courseLessons.find((l) => l.id === explicitLessonId) ?? activeLesson
      : activeLesson;
    const resolution = targetLesson ? resolveCourseraLessonUrl({ course, lesson: targetLesson }) : null;
    const targetUrl = resolution?.targetUrl ?? course.canonicalUrl;

    if (targetLesson) setSelectedLessonId(targetLesson.id);
    setCourseraPlayerPage('course');
    if (course.accessStatus === 'external_browser_required') {
      setBrowserState(null);
      setShowCourseraBrowser(false);
      void handleOpenExternal(targetUrl);
      return;
    }
    setShowCourseraBrowser(true);
    setNavigationNonce((n) => n + 1);
  };

  const handleEnableExternalFallback = async (reason?: string | null) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated = await setCourseraCourseAccess({
        courseId: course.id,
        accessStatus: 'external_browser_required',
        authMethod: 'external_browser',
        lastError: reason ?? 'Opened in default system browser',
      });
      onCourseUpdated(updated);
      setShowCourseraBrowser(false);
      await handleOpenExternal(
        courseraPlayerPage === 'login'
          ? COURSERA_LOGIN_URL
          : courseraPlayerPage === 'my-learning'
            ? COURSERA_MY_LEARNING_URL
            : activeStudyUrl
      );
      onNotify?.(
        'learning',
        'External browser study active.',
        'Study in your browser while ME tracks your session time and lesson progress.',
        { dedupeKey: `coursera:external:${course.id}` }
      );
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCaptureLessonUrl = async (pastedOrNull: string | null) => {
    if (!activeLesson) return;
    if (pastedOrNull !== null) {
      const check = validateCourseraLessonCandidateUrl(course, pastedOrNull, { requireLessonPath: true });
      if (!check.valid) {
        setErrorMsg(check.reason);
        return;
      }
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated = await captureCurrentCourseraLessonUrl({
        courseId: course.id,
        lessonId: activeLesson.id,
        fallbackUrl: pastedOrNull,
      });
      onCourseUpdated(updated);
      setCapturePasteOpen(false);
      setCapturePasteUrl('');
      onNotify?.('success', 'Lesson link saved.', `${activeLesson.title} now opens directly.`, {
        dedupeKey: `coursera:urlcap:${activeLesson.id}`,
      });
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleStartDailyStudy = () => {
    if (!todayStudySession && !courseraNeedsAuth) {
      setSection('schedule');
      return;
    }
    setFocusedSessionId(todayStudySession?.id ?? null);
    setFocusOpen(true);
    setSection('study');
    const firstUnfinished = todayStudySession
      ? courseLessons.find((lesson) => lesson.id === todayStudySession.activeLessonId)
        ?? todayStudySession.lessonIds.map((id) => courseLessons.find((lesson) => lesson.id === id))
          .find((lesson) => lesson?.progressStatus === 'not_started' || lesson?.progressStatus === 'in_progress')
        ?? null
      : courseLessons.find((lesson) => lesson.progressStatus === 'not_started' || lesson.progressStatus === 'in_progress') ?? null;
    setSelectedLessonId(firstUnfinished?.id ?? null);
    if (courseraNeedsAuth) openCourseraLogin();
    else openCourseraCourse(firstUnfinished?.id ?? null);
  };

  const resetCourseraAccess = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await switchCourseraAccount({
        browserProfileId: course.accessBrowserProfileId ?? 'coursera_default',
        newAccountLabel: null,
      });
      const refreshed = await getCourseraCourse(course.id);
      onCourseUpdated(refreshed);
      setHasCheckedMyLearning(false);
      setCourseraPlayerPage('login');
      setShowCourseraBrowser(true);
      setNavigationNonce((n) => n + 1);
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCourseDetails = async () => {
    setErrorMsg(null);
    if (!editTitle.trim()) {
      setErrorMsg('Enter a course title.');
      return;
    }
    const hrs = Number.parseFloat(editEstHours);
    const estMinutes = Number.isFinite(hrs) && hrs > 0 ? Math.round(hrs * 60) : null;
    setBusy(true);
    try {
      const updated = await updateCourseraCourse({
        courseId: course.id,
        title: editTitle.trim(),
        instructor: editInstructor.trim() || null,
        description: editDescription.trim() || null,
        entryUrl: editEntryUrl.trim(),
        estimatedTotalMinutes: estMinutes,
      });
      onCourseUpdated(updated);
      setEditingCourse(false);
      onNotify?.('success', 'Course updated.', updated.title, { dedupeKey: `coursera:edit:${course.id}` });
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleStatusChange = async (nextStatus: 'active' | 'paused' | 'completed' | 'archived') => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const updated = await updateCourseraCourse({ courseId: course.id, status: nextStatus });
      onCourseUpdated(updated);
      onNotify?.('learning', 'Course status updated.', `${updated.title} · ${nextStatus}`, {
        dedupeKey: `coursera:status:${course.id}:${nextStatus}`,
      });
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCourse = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      await deleteCourseraCourse(course.id, true);
      onNotify?.('neutral', 'Course deleted.', course.title);
      onCourseDeleted(course.id);
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusy(false);
      setConfirmDeleteCourse(false);
    }
  };

  const handleAddModule = async () => {
    if (!newModuleTitle.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated = await upsertCourseraModule({ courseId: course.id, title: newModuleTitle.trim() });
      onCourseUpdated(updated);
      const newest = updated.modules[updated.modules.length - 1];
      if (newest) setExpandedModules((prev) => ({ ...prev, [newest.id]: true }));
      setNewModuleTitle('');
      setAddingModule(false);
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRenameModule = async (moduleId: string) => {
    if (!renameModuleTitle.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated = await upsertCourseraModule({
        courseId: course.id,
        moduleId,
        title: renameModuleTitle.trim(),
      });
      onCourseUpdated(updated);
      setRenamingModuleId(null);
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleMoveModule = async (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= course.modules.length) return;
    const ids = course.modules.map((m) => m.id);
    [ids[idx], ids[target]] = [ids[target], ids[idx]];
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated = await reorderCourseraModules(course.id, ids);
      onCourseUpdated(updated);
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteModule = async (mod: CourseraModuleDto) => {
    if (mod.lessons.length > 0 && !window.confirm(`Delete "${mod.title}" and its ${mod.lessons.length} lessons?`)) {
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated = await deleteCourseraModule(course.id, mod.id);
      onCourseUpdated(updated);
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCurriculumFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    setErrorMsg(null);
    try {
      if (file.size > 2_000_000) throw new Error('Curriculum files must be 2 MB or smaller.');
      const parsed = parseCourseraCurriculumImport(file.name, await file.text());
      const replaceExisting = course.totalLessonsCount === 0 && course.sessions.length === 0;

      if (!replaceExisting) {
        const accepted = window.confirm(
          'Add ' + parsed.modules.length + ' imported modules (' + parsed.lessonCount +
          ' lessons) after the existing curriculum? Existing progress will be preserved.'
        );
        if (!accepted) return;
      }

      setBusy(true);
      const updated = await importCourseraCurriculum({
        courseId: course.id,
        replaceExisting,
        sourceType: 'learner_import',
        modules: parsed.modules.map((module) => ({
          title: module.title,
          lessons: module.lessons.map((lesson) => ({
            title: lesson.title,
            lessonType: lesson.lessonType,
            estimatedMinutes: lesson.estimatedMinutes,
            externalUrl: lesson.externalUrl,
          })),
        })),
      });
      onCourseUpdated(updated);
      setExpandedModules(Object.fromEntries(updated.modules.map((module) => [module.id, true])));
      onNotify?.(
        'success',
        'Curriculum imported.',
        updated.modules.length + ' modules · ' + updated.totalLessonsCount + ' lessons added to ' + updated.title + '.',
        { dedupeKey: 'coursera:curriculum-import:' + updated.id }
      );
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusy(false);
      input.value = '';
    }
  };

  const handleSaveLesson = async () => {
    if (!lessonForm || !lessonForm.title.trim()) return;
    if (lessonForm.externalUrl.trim()) {
      const check = validateCourseraUrl(lessonForm.externalUrl, { requireCoursePath: false });
      if (!check.valid) {
        setErrorMsg(check.reason);
        return;
      }
    }
    const est = Number.parseInt(lessonForm.estimatedMinutes, 10);
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated = await upsertCourseraLesson({
        courseId: course.id,
        moduleId: lessonForm.moduleId,
        lessonId: lessonForm.lessonId ?? null,
        title: lessonForm.title.trim(),
        lessonType: lessonForm.lessonType,
        estimatedMinutes: Number.isFinite(est) && est > 0 ? est : null,
        externalUrl: lessonForm.externalUrl.trim() || null,
      });
      onCourseUpdated(updated);
      setLessonForm(null);
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleMoveLesson = async (mod: CourseraModuleDto, idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= mod.lessons.length) return;
    const ids = mod.lessons.map((l) => l.id);
    [ids[idx], ids[target]] = [ids[target], ids[idx]];
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated = await reorderCourseraLessons(course.id, mod.id, ids);
      onCourseUpdated(updated);
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLessonProgress = async (
    lesson: CourseraLessonDto,
    nextStatus: 'not_started' | 'in_progress' | 'completed' | 'skipped',
    confirmCompletion = false,
    actualMinutes?: number | null
  ) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const updated = await updateCourseraLessonProgress({
        courseId: course.id,
        lessonId: lesson.id,
        progressStatus: nextStatus,
        actualStudyMinutes: actualMinutes ?? undefined,
        confirmCompletion,
      });
      onCourseUpdated(updated);
      setCompletePrompt(null);
      if (nextStatus === 'completed') {
        onNotify?.(
          'success',
          'Lesson recorded.',
          `${lesson.title} marked complete (${updated.progressPercent}% course progress).`,
          { dedupeKey: `coursera:done:${lesson.id}` }
        );
      }
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewSchedule = async (overrides = sessionOverrides) => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const startDt = new Date(`${startDateLocal}T00:00:00`);
      const windowStart = Math.floor(startDt.getTime() / 1000);
      const windowEnd = Math.floor(addDays(startDt, 180).getTime() / 1000);
      const existingBlocks = await listPlanWindow(windowStart, windowEnd);
      const planSummary = buildCourseraSchedulePlan({
        courseId: course.id,
        modules: course.modules,
        dailyMinutes: averageDailyMinutes,
        dailyMinutesByWeekday,
        preferredTimeLocal: preferredTime,
        selectedWeekdays,
        startDateLocal,
        deadlineDateLocal: deadlineDateLocal.trim() || null,
        estimatedTotalMinutes: course.estimatedTotalMinutes,
        existingBlocks,
        existingSessions: course.sessions,
        timezoneId,
        restDates,
        allowLessonSplitting,
        overridesBySessionIndex: overrides,
        nowEpochSec: Math.floor(Date.now() / 1000),
      });
      setProposal(planSummary);
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmSchedule = async () => {
    if (!proposal) return;
    if (proposal.sessions.some((s) => s.conflicts.length > 0)) {
      setErrorMsg('Resolve highlighted conflicts before saving sessions to Plan.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      try {
        localStorage.setItem(`me.coursera.day-minutes.${course.id}`, JSON.stringify(dailyMinutesByWeekday));
      } catch {
        // Best-effort mirror; database holds the authoritative weekday budget.
      }
      const updated = await confirmCourseraSchedule({
        courseId: course.id,
        dailyMinutes: averageDailyMinutes,
        weekdayMinutes: dailyMinutesByWeekday,
        preferredTimeLocal: preferredTime,
        selectedWeekdays,
        restDates,
        timezoneId,
        allowLessonSplitting,
        startDateLocal,
        deadlineDateLocal: deadlineDateLocal.trim() || null,
        sessions: proposal.sessions.map((s) => ({
          sessionNumber: s.sessionNumber,
          lessonIds: [...s.lessonIds],
          lessonTitles: [...s.lessonTitles],
          allocations: s.allocations?.map((a) => ({
            lessonId: a.lessonId,
            allocatedMinutes: a.allocatedMinutes,
            partNumber: a.partNumber ?? null,
          })),
          startSec: s.startSec,
          endSec: s.endSec,
          scheduledDateLocal: s.scheduledDateLocal,
          durationMinutes: s.durationMinutes,
        })),
      });
      onCourseUpdated(updated);
      setProposal(null);
      setSection('study');
      onNotify?.(
        'learning',
        'Plan schedule saved.',
        `${updated.title} · future study blocks synced with ME. Plan.`,
        { dedupeKey: `coursera:sched:${course.id}` }
      );
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleFindRecoverySlots = async (sessionId: string, durationMinutes: number) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const todayKeyStr = dateKey(new Date());
      const startDt = new Date(`${todayKeyStr}T00:00:00`);
      const existingBlocks = await listPlanWindow(
        Math.floor(startDt.getTime() / 1000),
        Math.floor(addDays(startDt, 8).getTime() / 1000)
      );
      const slots = suggestCourseraRecoverySlots(
        durationMinutes,
        todayKeyStr,
        existingBlocks,
        course.id,
        Math.floor(Date.now() / 1000)
      );
      setRecoverySlots({ sessionId, slots });
    } catch (err) {
      setErrorMsg(toUserFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`me-coursera-course-view${focusOpen ? ' is-focused-study' : ''}`}>
      {/* Header Row */}
      {!focusOpen && <>
      <div className="me-coursera-course-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: '1 1 380px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={onBack}
              className="type-caption"
              style={{
                border: '1px solid var(--border-hairline)',
                background: 'var(--surface-elevated)',
                color: 'var(--ink-secondary)',
                borderRadius: '8px',
                padding: '5px 10px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              ← Learn
            </button>
            <span
              className="type-timer"
              style={{
                fontSize: '0.72rem',
                fontWeight: 700,
                letterSpacing: '0.07em',
                color: 'var(--accent-learn)',
                padding: '3px 8px',
                borderRadius: '6px',
                background: 'var(--notif-tint-cobalt)',
              }}
            >
              Coursera{course.status !== 'active' ? ` · ${course.status}` : ''}
            </span>
          </div>

          <h1
            style={{
              margin: 0,
              fontFamily: 'var(--font-display)',
              fontWeight: 900,
              fontSize: 'clamp(1.6rem, 3vw, 2.3rem)',
              letterSpacing: '-0.04em',
              color: 'var(--ink-primary)',
            }}
          >
            {course.title}
          </h1>

          {course.instructor && (
            <p className="type-caption" style={{ margin: 0, color: 'var(--ink-secondary)' }}>By {course.instructor}</p>
          )}
        </div>

        <div className="me-coursera-header-actions">
          <details className="me-coursera-more-actions">
            <summary aria-label="Course options">More</summary>
            <div>
              <MeButton variant="secondary" size="sm" disabled={busy || studyTimerLocked} onClick={() => {
                setFocusOpen(true);
                setFocusedSessionId(null);
                setSection('study');
                void resetCourseraAccess();
              }}>Reconnect account</MeButton>
              <MeButton variant="secondary" size="sm" onClick={() => setEditingCourse((v) => !v)}>
                {editingCourse ? 'Close edit' : 'Edit course'}
              </MeButton>
              {course.status === 'active' ? (
                <MeButton variant="secondary" size="sm" disabled={busy || studyTimerLocked} onClick={() => void handleStatusChange('paused')}>
                  Pause course
                </MeButton>
              ) : (
                <MeButton variant="secondary" size="sm" disabled={busy || studyTimerLocked} onClick={() => void handleStatusChange('active')}>
                  Resume course
                </MeButton>
              )}
              {course.status !== 'archived' && (
                <MeButton variant="secondary" size="sm" disabled={busy || studyTimerLocked} onClick={() => void handleStatusChange('archived')}>
                  Archive course
                </MeButton>
              )}
              <MeButton variant="primary" size="sm" disabled={busy || studyTimerLocked} onClick={() => setConfirmDeleteCourse(true)}>
                Delete course
              </MeButton>
            </div>
          </details>
        </div>
      </div>

      {/* Inline Delete Confirmation */}
      {confirmDeleteCourse && (
        <div
          role="alertdialog"
          style={{
            padding: '14px 16px',
            borderRadius: '12px',
            background: 'var(--surface-elevated)',
            border: '1px solid var(--me-vermilion)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '10px',
          }}
        >
          <span className="type-caption" style={{ fontWeight: 600 }}>
            Delete "{course.title}" and remove uncompleted Plan blocks? Completed Plan records remain untouched.
          </span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <MeButton variant="secondary" size="sm" onClick={() => setConfirmDeleteCourse(false)}>
              Cancel
            </MeButton>
            <MeButton variant="primary" size="sm" disabled={busy || studyTimerLocked} onClick={() => void handleDeleteCourse()}>
              Confirm Delete
            </MeButton>
          </div>
        </div>
      )}

      {/* Course Details Edit Form */}
      {editingCourse && (
        <div
          style={{
            padding: '16px',
            borderRadius: '14px',
            background: 'var(--surface-elevated)',
            border: '1px solid var(--border-hairline)',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '10px',
          }}
        >
          <label className="type-caption" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            Title
            <input
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border-hairline)', background: 'var(--surface-sunken)', color: 'var(--ink-primary)' }}
            />
          </label>
          <label className="type-caption" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            Instructor
            <input
              type="text"
              value={editInstructor}
              onChange={(e) => setEditInstructor(e.target.value)}
              style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border-hairline)', background: 'var(--surface-sunken)', color: 'var(--ink-primary)' }}
            />
          </label>
          <label className="type-caption" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            Est. Total Hours
            <input
              type="number"
              step="0.5"
              min="0.5"
              value={editEstHours}
              onChange={(e) => setEditEstHours(e.target.value)}
              style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border-hairline)', background: 'var(--surface-sunken)', color: 'var(--ink-primary)' }}
            />
          </label>
          <label className="type-caption" style={{ display: 'flex', flexDirection: 'column', gap: '4px', gridColumn: '1 / -1' }}>
            Description / Notes
            <input
              type="text"
              value={editDescription}
              onChange={(e) => setEditDescription(e.target.value)}
              style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border-hairline)', background: 'var(--surface-sunken)', color: 'var(--ink-primary)' }}
            />
          </label>
          <label className="type-caption" style={{ display: 'flex', flexDirection: 'column', gap: '4px', gridColumn: '1 / -1' }}>
            Starting lecture URL
            <input
              type="url"
              value={editEntryUrl}
              onChange={(e) => setEditEntryUrl(e.target.value)}
              placeholder="Paste a specific Coursera lecture link"
              style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--border-hairline)', background: 'var(--surface-sunken)', color: 'var(--ink-primary)' }}
            />
          </label>
          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <MeButton variant="secondary" size="sm" onClick={() => setEditingCourse(false)}>
              Cancel
            </MeButton>
            <MeButton variant="learn" size="sm" disabled={busy} onClick={() => void handleSaveCourseDetails()}>
              Save Details
            </MeButton>
          </div>
        </div>
      )}

      {/* Overdue Sessions Alert */}
      {section === 'schedule' && overdueSessions.length > 0 && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '12px',
            background: 'rgba(255, 89, 52, 0.1)',
            border: '1px solid var(--me-vermilion)',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <span className="type-caption" style={{ fontWeight: 700, color: 'var(--me-vermilion)' }}>
              {overdueSessions.length} overdue scheduled {overdueSessions.length === 1 ? 'session' : 'sessions'}
            </span>
            <MeButton
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() =>
                void handleFindRecoverySlots(overdueSessions[0].id, overdueSessions[0].durationMinutes)
              }
            >
              Find recovery slot
            </MeButton>
          </div>
          {recoverySlots && (
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
              <span className="type-caption">Available slots:</span>
              {recoverySlots.slots.map((slot) => (
                <button
                  key={`${slot.dateLocal}_${slot.timeLocal}`}
                  type="button"
                  disabled={busy || studyTimerLocked}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const updated = await rescheduleCourseraSession({
                        courseId: course.id,
                        sessionId: recoverySlots.sessionId,
                        newStartSec: slot.startSec,
                        newEndSec: slot.endSec,
                        newScheduledDateLocal: slot.dateLocal,
                      });
                      onCourseUpdated(updated);
                      setRecoverySlots(null);
                      onNotify?.('learning', 'Recovery session moved.', `${slot.dateLocal} at ${slot.timeLocal}`);
                    } catch (err) {
                      setErrorMsg(toUserFriendlyError(err));
                    } finally {
                      setBusy(false);
                    }
                  }}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '8px',
                    border: '1px solid var(--accent-learn)',
                    background: 'var(--surface-elevated)',
                    color: 'var(--accent-learn)',
                    fontWeight: 700,
                    fontSize: '0.78rem',
                    cursor: 'pointer',
                  }}
                >
                  {slot.dateLocal} · {slot.timeLocal}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      </>}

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

      {!focusOpen && (
        <>
          <div className="me-coursera-course-progress">
            <div><strong>{course.totalLessonsCount ? Math.round(course.completedLessonsCount / course.totalLessonsCount * 100) : 0}% complete</strong><span>{course.completedLessonsCount} / {course.totalLessonsCount} activities</span></div>
            <progress max={Math.max(1, course.totalLessonsCount)} value={course.completedLessonsCount} aria-label="Completed course activities" />
          </div>
          <nav className="me-coursera-tabs" aria-label="Course workspace">
            <button type="button" onClick={() => setSection('study')} aria-pressed={section === 'study'}>Today</button>
            <button type="button" onClick={() => setSection('curriculum')} aria-pressed={section === 'curriculum'}>Curriculum</button>
            <button type="button" onClick={() => setSection('schedule')} aria-pressed={section === 'schedule'}>Schedule</button>
          </nav>
        </>
      )}
      {section === 'study' && !focusOpen && <CourseraTodayPanel course={course} todayKey={todayKey} todayState={todayState}
        session={todayStudySession} needsAuth={courseraNeedsAuth} onStart={handleStartDailyStudy}
        onSchedule={() => setSection('schedule')} onCurriculum={() => setSection('curriculum')} />}

      {focusOpen && (
        <div className="me-coursera-focus">
          <div className="me-coursera-focus-heading">
            <button type="button" className="me-coursera-text-button" onClick={leaveFocus}>← {course.title}</button>
            {studyTimerLocked && <span>Timer continues until paused or finished</span>}
          </div>
          {(courseraNeedsAuth || courseraPlayerPage !== 'course' || browserState?.externalFallbackRecommended) && (
          <section className="me-coursera-access-card" aria-label="Coursera account access">
            <div className="me-coursera-access-copy">
              <span>COURSERA ACCESS · {getCourseraAccessStateLabel(course.accessStatus).toUpperCase()}</span>
              <strong>
                {course.accessStatus === 'external_browser_required'
                  ? 'Studying via your external browser'
                  : courseraAccessConfirmed
                    ? 'Course access confirmed'
                    : course.accessStatus === 'expired' || course.accessStatus === 'connection_error'
                      ? 'Reconnect your Coursera account'
                      : 'Connect your existing Coursera account'}
              </strong>
              <p>
                {course.accessLastError
                  ? course.accessLastError
                  : course.accessStatus === 'external_browser_required'
                    ? 'Google/social sign-in or playback opens in your system browser while ME runs your authoritative study timer.'
                    : courseraAccessConfirmed
                      ? 'Confirmed in My Learning on this browser profile. Switch accounts anytime to clear saved access confirmations.'
                      : 'Sign in inside ME with Coursera email/password, check My Learning, or use your external browser for Google sign-in.'}
              </p>
            </div>
            <div className="me-coursera-access-actions">
              {courseraNeedsAuth ? (
                <>
                  <MeButton variant="learn" size="sm" disabled={busy || studyTimerLocked} onClick={openCourseraLogin}>
                    {course.accessStatus === 'expired' || course.accessStatus === 'sign_in_required' || course.accessStatus === 'connection_error'
                      ? 'Reconnect account'
                      : 'Connect Coursera'}
                  </MeButton>
                  <MeButton variant="secondary" size="sm" disabled={busy} onClick={openCourseraMyLearning}>
                    Check My Learning
                  </MeButton>
                  {hasCheckedMyLearning && (
                    <MeButton variant="complete" size="sm" disabled={busy} onClick={() => void confirmCourseraAccess()}>
                      I can access this course
                    </MeButton>
                  )}
                  <MeButton variant="secondary" size="sm" disabled={busy} onClick={() => void handleEnableExternalFallback()}>
                    Open in Browser ↗
                  </MeButton>
                </>
              ) : (
                <>
                  <MeButton variant="secondary" size="sm" onClick={() => openCourseraCourse()}>
                    Open Lesson
                  </MeButton>
                  <MeButton variant="secondary" size="sm" onClick={openCourseraMyLearning}>
                    My Learning
                  </MeButton>
                  {course.accessStatus !== 'external_browser_required' && (
                    <button type="button" className="me-coursera-text-button" disabled={busy} onClick={() => void handleEnableExternalFallback()}>
                      Use external browser
                    </button>
                  )}
                  <button type="button" className="me-coursera-text-button" disabled={busy || studyTimerLocked} onClick={() => void resetCourseraAccess()}>
                    Switch account
                  </button>
                </>
              )}
            </div>
          </section>
          )}

          {currentStudySession ? (
            <CourseraStudyTimer
              key={currentStudySession.id}
              courseId={course.id}
              session={currentStudySession}
              initialLessonId={currentSessionLesson?.id}
              disabled={!courseraAccessConfirmed || courseraPlayerPage !== 'course' || (course.accessStatus !== 'external_browser_required' && (!showCourseraBrowser || !browserState?.exists || browserState.externalFallbackRecommended || Boolean(browserState.lastError) || !browserState.currentUrl || !validateCourseraLessonCandidateUrl(course, browserState.currentUrl, { requireLessonPath: false }).valid))}
              sessionLabel={sessionLabel}
              sessionDateLabel={sessionDateLabel}
              onLessonFocusChange={(lessonId) => {
                setSelectedLessonId(lessonId);
                if (showCourseraBrowser || course.accessStatus === 'external_browser_required') {
                  openCourseraCourse(lessonId);
                }
              }}
              onStart={() => {
                if (currentSessionLesson) setSelectedLessonId(currentSessionLesson.id);
              }}
              onCourseUpdated={onCourseUpdated}
              onSaved={async () => {
                const updated = await getCourseraCourse(course.id);
                onCourseUpdated(updated);
              }}
            />
          ) : (
            <p className="me-coursera-focus-note">Browsing an activity outside a scheduled session. Study time is not being recorded.</p>
          )}

          {activeLesson && (
            <section className="me-coursera-active-lesson">
              <div className="me-coursera-active-lesson-copy">
                <strong>{activeLesson.title}</strong>
                <small>
                  {activeLessonModule?.title ?? 'Course lesson'}
                  {activeLesson.estimatedMinutes ? ` · ${activeLesson.estimatedMinutes} min` : ''}
                  {activeLessonResolution?.resolutionKind === 'direct_confirmed'
                    ? ''
                    : activeLessonResolution?.resolutionKind === 'candidate_access_dependent'
                      ? ' · Link needs confirmation'
                      : ' · Open from course outline'}
                  {activeLesson.progressStatus === 'completed' ? ' · Completed' : ''}
                </small>
              </div>
              <div className="me-coursera-active-lesson-actions">
                {(course.accessStatus === 'external_browser_required' || !showCourseraBrowser) && <MeButton variant="secondary" size="sm" onClick={() => openCourseraCourse(activeLesson.id)}>
                  {course.accessStatus === 'external_browser_required' ? 'Open in browser ↗' : 'Open lesson'}
                </MeButton>}
                {activeLesson.progressStatus !== 'completed' && (
                  <MeButton variant="secondary" size="sm" disabled={busy || studyTimerLocked}
                    onClick={() => setCompletePrompt({
                      lesson: activeLesson,
                      actualMinutes: '',
                    })}>
                    Mark lesson complete
                  </MeButton>
                )}
                {activeLessonResolution?.resolutionKind !== 'direct_confirmed' && (
                  <MeButton
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      const detected = browserState?.currentUrl ?? null;
                      if (
                        showCourseraBrowser &&
                        detected &&
                        validateCourseraLessonCandidateUrl(course, detected, { requireLessonPath: true }).valid
                      ) {
                        setCapturePasteUrl(detected);
                        setCapturePasteOpen(true);
                      } else {
                        setCapturePasteOpen((prev) => !prev);
                      }
                    }}
                  >
                    Save Lesson Link
                  </MeButton>
                )}
                {activeLesson.progressStatus !== 'completed' &&
                  activeLesson.estimatedMinutes != null &&
                  activeLesson.loggedStudySeconds >= activeLesson.estimatedMinutes * 60 && (
                    <MeButton
                      variant="secondary"
                      size="sm"
                      disabled={busy || studyTimerLocked}
                      onClick={() => {
                        setBusy(true);
                        setErrorMsg(null);
                        void extendCourseraLessonEstimate(course.id, activeLesson.id, 15)
                          .then((updated) => {
                            onCourseUpdated(updated);
                            onNotify?.(
                              'learning',
                              'Lesson estimate extended.',
                              `Added 15 min to ${activeLesson.title} so remaining work can be scheduled.`,
                              { dedupeKey: `coursera:extend:${activeLesson.id}` }
                            );
                          })
                          .catch((err) => setErrorMsg(toUserFriendlyError(err)))
                          .finally(() => setBusy(false));
                      }}
                    >
                      +15m extra time
                    </MeButton>
                  )}
                {!currentStudySession && nextLesson && (
                  <MeButton variant="secondary" size="sm" onClick={() => openLessonInStudy(nextLesson)}>
                    Next lesson →
                  </MeButton>
                )}
              </div>
            </section>
          )}

          {capturePasteOpen && activeLesson && (
            <div
              style={{
                display: 'flex',
                gap: '8px',
                alignItems: 'center',
                flexWrap: 'wrap',
                padding: '10px 12px',
                borderRadius: '10px',
                border: '1px solid var(--border-hairline)',
                background: 'var(--surface-elevated)',
              }}
            >
              <input
                type="url"
                value={capturePasteUrl}
                onChange={(e) => setCapturePasteUrl(e.target.value)}
                placeholder={`Paste ${course.canonicalUrl}/lecture/... for ${activeLesson.title}`}
                style={{
                  flex: '1 1 320px',
                  padding: '7px 10px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-hairline)',
                  background: 'var(--surface-sunken)',
                  color: 'var(--ink-primary)',
                }}
              />
              <MeButton variant="learn" size="sm" disabled={busy || !capturePasteUrl.trim()} onClick={() => void handleCaptureLessonUrl(capturePasteUrl)}>
                Save link for this lesson
              </MeButton>
              <MeButton variant="secondary" size="sm" onClick={() => setCapturePasteOpen(false)}>
                Cancel
              </MeButton>
            </div>
          )}

          {showCourseraBrowser && (
            <>
            <CourseraEmbeddedPlayer
              url={playerUrl}
              navigationNonce={navigationNonce}
              lessonTitle={playerTitle}
              hidden={Boolean(completePrompt) || editingCourse || confirmDeleteCourse || capturePasteOpen}
              canSaveLessonLink={Boolean(activeLesson && courseraPlayerPage === 'course')}
              onCaptureLessonLink={(detected) => {
                setCapturePasteUrl(detected && validateCourseraLessonCandidateUrl(course, detected, { requireLessonPath: true }).valid ? detected : '');
                setCapturePasteOpen(true);
              }}
              onBrowserStateChange={(next) => {
                setBrowserState(next);
                if (next.externalFallbackRecommended && course.accessStatus !== 'external_browser_required') {
                  void setCourseraCourseAccess({
                    courseId: course.id,
                    accessStatus: 'external_browser_required',
                    authMethod: 'external_browser',
                    lastError: next.lastError,
                  })
                    .then(onCourseUpdated)
                    .catch(() => undefined);
                }
              }}
              onBackToCurriculum={() => { leaveFocus(); setSection('curriculum'); }}
              onOpenExternal={() => void handleEnableExternalFallback()}
            />

            <p className="me-coursera-player-guidance">
              {courseraPlayerPage === 'login'
                ? 'Sign in with Coursera email/password inside ME, or click Open in Browser if you use Google sign-in.'
                : courseraPlayerPage === 'my-learning'
                  ? 'Confirm that this course opens in My Learning, then click Confirm access above.'
                  : activeLessonResolution?.resolutionKind === 'direct_confirmed'
                    ? 'Start the timer only when you are ready to study.'
                    : 'Open the named activity in Coursera, then save its exact link. Start the timer when ready.'}
            </p>
            </>
          )}
        </div>
      )}

      {/* Completion Confirmation Prompt */}
      {completePrompt && (
        <div
          role="dialog"
          style={{
            padding: '14px 16px',
            borderRadius: '12px',
            background: 'var(--surface-elevated)',
            border: '1px solid var(--me-mineral)',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>
            Confirm completion: {completePrompt.lesson.title}
          </div>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            <label className="type-caption" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              Actual study minutes (optional):
              <input
                type="number"
                min="0"
                max="1000"
                value={completePrompt.actualMinutes}
                onChange={(e) =>
                  setCompletePrompt((prev) => (prev ? { ...prev, actualMinutes: e.target.value } : null))
                }
                placeholder={completePrompt.lesson.estimatedMinutes ? String(completePrompt.lesson.estimatedMinutes) : '30'}
                style={{
                  width: '84px',
                  padding: '6px 8px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-hairline)',
                  background: 'var(--surface-sunken)',
                  color: 'var(--ink-primary)',
                }}
              />
            </label>
            <div style={{ display: 'flex', gap: '8px', marginLeft: 'auto' }}>
              <MeButton variant="secondary" size="sm" onClick={() => setCompletePrompt(null)}>
                Cancel
              </MeButton>
              <MeButton
                variant="complete"
                size="sm"
                data-testid="coursera-confirm-lesson-complete-btn"
                disabled={busy || studyTimerLocked}
                onClick={() => {
                  const mins = Number.parseInt(completePrompt.actualMinutes, 10);
                  void handleLessonProgress(
                    completePrompt.lesson,
                    'completed',
                    true,
                    Number.isFinite(mins) && mins >= 0 ? mins : null
                  );
                }}
              >
                Confirm Completed
              </MeButton>
            </div>
          </div>
        </div>
      )}

      {/* CURRICULUM VIEW */}
      {section === 'curriculum' && !focusOpen && (
        <div className="me-coursera-curriculum-read">
          <div className="me-coursera-section-heading">
            <div><h2>Curriculum</h2><p>{course.modules.length} modules · {course.totalLessonsCount} activities</p></div>
            <MeButton variant="secondary" size="sm" onClick={() => {
              setEditingCurriculum((value) => !value);
              setLessonForm(null);
              setAddingModule(false);
              setRenamingModuleId(null);
            }}>{editingCurriculum ? 'Done editing' : 'Edit curriculum'}</MeButton>
          </div>
          {!editingCurriculum && course.modules.map((module, index) => {
            const expanded = Boolean(expandedModules[module.id]);
            const completed = module.lessons.filter((lesson) => lesson.progressStatus === 'completed').length;
            return <section className="me-coursera-module-read" key={module.id}>
              <button type="button" className="me-coursera-module-read-heading" aria-expanded={expanded}
                onClick={() => setExpandedModules((previous) => ({ ...previous, [module.id]: !expanded }))}>
                <span className="me-coursera-index">{String(index + 1).padStart(2, '0')}</span>
                <strong>{module.title}</strong><span>{completed}/{module.lessons.length}</span>
                <MeIcon name={expanded ? 'collapse' : 'expand'} size={16} />
              </button>
              {expanded && <div className="me-coursera-module-read-lessons">
                {module.lessons.map((lesson) => <button type="button" key={lesson.id}
                  className="me-coursera-lesson-read" data-current={lesson.id === course.nextLessonId}
                  onClick={() => openLessonInStudy(lesson)}>
                  <span className="me-coursera-lesson-status" data-status={lesson.progressStatus}>{lesson.progressStatus === 'completed' ? '✓' : lesson.progressStatus === 'skipped' ? '–' : '○'}</span>
                  <span>{lesson.title}</span><small>{lesson.estimatedMinutes != null ? `${lesson.estimatedMinutes}m` : '—'}</small>
                </button>)}
              </div>}
            </section>;
          })}
          {!editingCurriculum && course.totalLessonsCount === 0 && <p className="me-coursera-focus-note">No curriculum available. Use Edit curriculum to import or add activities.</p>}
          {!editingCurriculum && <p className="me-coursera-source-note">{providerInfo.label} · {urlStats.verifiedCount}/{urlStats.totalCount} lesson links confirmed</p>}
        </div>
      )}

      {section === 'curriculum' && !focusOpen && editingCurriculum && (
        <div className="me-coursera-edit-curriculum" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <input
            ref={curriculumFileRef}
            type="file"
            accept=".csv,.json,text/csv,application/json"
            onChange={(event) => void handleCurriculumFile(event)}
            style={{ display: 'none' }}
          />
          <div className="me-coursera-curriculum-toolbar">
            <div>
              <h2 className="type-section" style={{ margin: 0 }}>Your curriculum</h2>
              <p>{course.totalLessonsCount === 0
                ? 'Import your complete course outline or add modules and lessons below.'
                : `${providerInfo.label} · ${urlStats.verifiedCount}/${urlStats.totalCount} lesson links verified`}</p>
            </div>
            <div className="me-coursera-actions">
              <MeButton
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => curriculumFileRef.current?.click()}
              >
                Import outline
              </MeButton>
              <MeButton variant="learn" size="sm" icon="add" disabled={busy} onClick={() => setAddingModule((v) => !v)}>
                Add module
              </MeButton>
            </div>
          </div>

          {course.totalLessonsCount === 0 && (
            <div className="me-coursera-workspace-empty">
              <div className="me-coursera-empty-mark">＋</div>
              <div>
                <strong>Your course is in ME. — its curriculum is not.</strong>
                <p>Import a CSV or JSON outline to add every module and lesson at once. Your existing course link and settings will stay intact.</p>
              </div>
              <div className="me-coursera-actions">
                <MeButton variant="learn" size="sm" disabled={busy} onClick={() => curriculumFileRef.current?.click()}>
                  Choose curriculum file
                </MeButton>
                {course.modules.length > 0 && (
                  <button
                    type="button"
                    className="me-coursera-text-button"
                    onClick={() => setLessonForm({
                      moduleId: course.modules[0].id,
                      title: '',
                      lessonType: 'video',
                      estimatedMinutes: '',
                      externalUrl: '',
                    })}
                  >
                    Add first lesson manually
                  </button>
                )}
              </div>
            </div>
          )}

          {addingModule && (
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input
                type="text"
                value={newModuleTitle}
                onChange={(e) => setNewModuleTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleAddModule();
                }}
                placeholder={`Module ${String(course.modules.length + 1).padStart(2, '0')} · Title`}
                style={{
                  flex: 1,
                  padding: '9px 12px',
                  borderRadius: '10px',
                  border: '1px solid var(--border-strong)',
                  background: 'var(--surface-sunken)',
                  color: 'var(--ink-primary)',
                }}
              />
              <MeButton variant="learn" size="sm" disabled={busy || !newModuleTitle.trim()} onClick={() => void handleAddModule()}>
                Save Module
              </MeButton>
            </div>
          )}

          {course.modules.length === 0 ? null : (
            course.modules.map((mod, mIdx) => {
              const expanded = Boolean(expandedModules[mod.id]);
              const modDone = mod.lessons.filter((l) => l.progressStatus === 'completed').length;
              const modMinutes = mod.lessons.reduce((total, lesson) => total + (lesson.estimatedMinutes ?? 0), 0);
              return (
                <div
                  key={mod.id}
                  style={{
                    borderRadius: '14px',
                    background: 'var(--surface-elevated)',
                    border: '1px solid var(--border-hairline)',
                    position: 'relative',
                    overflow: 'visible',
                  }}
                >
                  {/* Module Header */}
                  <div
                    style={{
                      padding: '12px 14px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1 }}>
                      <button
                        type="button"
                        onClick={() => setExpandedModules((prev) => ({ ...prev, [mod.id]: !expanded }))}
                        className="type-caption"
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--ink-primary)',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          textAlign: 'left',
                        }}
                      >
                        <MeIcon name={expanded ? 'collapse' : 'expand'} size={14} />
                        <span className="type-timer" style={{ color: 'var(--ink-muted)' }}>
                          {String(mIdx + 1).padStart(2, '0')}
                        </span>
                        {renamingModuleId === mod.id ? null : <span style={{ fontSize: '0.96rem' }}>{mod.title}</span>}
                      </button>

                      {renamingModuleId === mod.id && (
                        <div style={{ display: 'flex', gap: '6px', flex: 1 }}>
                          <input
                            type="text"
                            value={renameModuleTitle}
                            onChange={(e) => setRenameModuleTitle(e.target.value)}
                            style={{ padding: '5px 8px', borderRadius: '6px', border: '1px solid var(--border-hairline)', background: 'var(--surface-sunken)', color: 'var(--ink-primary)', flex: 1 }}
                          />
                          <MeButton variant="learn" size="sm" onClick={() => void handleRenameModule(mod.id)}>Save</MeButton>
                          <MeButton variant="secondary" size="sm" onClick={() => setRenamingModuleId(null)}>Cancel</MeButton>
                        </div>
                      )}
                    </div>

                    <div className="me-coursera-module-header-actions">
                      <span className="type-timer">
                        {modDone}/{mod.lessons.length} done{modMinutes > 0 ? ` · ${modMinutes}m` : ''}
                      </span>
                      <details className="me-coursera-more-actions">
                        <summary>More</summary>
                        <div>
                          <MeButton variant="secondary" size="sm" disabled={busy || studyTimerLocked || mIdx === 0}
                            onClick={() => void handleMoveModule(mIdx, -1)}>Move up</MeButton>
                          <MeButton variant="secondary" size="sm" disabled={busy || studyTimerLocked || mIdx === course.modules.length - 1}
                            onClick={() => void handleMoveModule(mIdx, 1)}>Move down</MeButton>
                          <MeButton variant="secondary" size="sm" onClick={() => {
                            setRenamingModuleId(mod.id);
                            setRenameModuleTitle(mod.title);
                          }}>Rename</MeButton>
                          <MeButton variant="secondary" size="sm" disabled={studyTimerLocked} onClick={() =>
                            setLessonForm({
                              moduleId: mod.id,
                              title: '',
                              lessonType: 'video',
                              estimatedMinutes: '',
                              externalUrl: '',
                            })
                          }>Add lesson</MeButton>
                          <MeButton variant="primary" size="sm" disabled={busy || studyTimerLocked}
                            onClick={() => void handleDeleteModule(mod)}>Delete module</MeButton>
                        </div>
                      </details>
                    </div>
                  </div>

                  {/* Lesson Form Inside Module */}
                  {lessonForm && lessonForm.moduleId === mod.id && (
                    <div
                      style={{
                        padding: '12px 14px',
                        borderTop: '1px solid var(--border-hairline)',
                        background: 'var(--surface-sunken)',
                        display: 'grid',
                        gridTemplateColumns: '2fr 110px 80px 1.6fr auto',
                        gap: '8px',
                        alignItems: 'center',
                      }}
                    >
                      <input
                        type="text"
                        value={lessonForm.title}
                        onChange={(e) => setLessonForm((prev) => (prev ? { ...prev, title: e.target.value } : null))}
                        placeholder="Lesson title"
                        style={{ padding: '7px 10px', borderRadius: '8px', border: '1px solid var(--border-hairline)', background: 'var(--surface-elevated)', color: 'var(--ink-primary)' }}
                      />
                      <select
                        value={lessonForm.lessonType}
                        onChange={(e) =>
                          setLessonForm((prev) =>
                            prev ? { ...prev, lessonType: e.target.value as CourseraLessonType } : null
                          )
                        }
                        style={{ padding: '7px 8px', borderRadius: '8px', border: '1px solid var(--border-hairline)', background: 'var(--surface-elevated)', color: 'var(--ink-primary)' }}
                      >
                        {LESSON_TYPES.map((t) => (
                          <option key={t.id} value={t.id}>{t.label}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min="1"
                        max="600"
                        value={lessonForm.estimatedMinutes}
                        onChange={(e) => setLessonForm((prev) => (prev ? { ...prev, estimatedMinutes: e.target.value } : null))}
                        placeholder="Min"
                        style={{ padding: '7px 8px', borderRadius: '8px', border: '1px solid var(--border-hairline)', background: 'var(--surface-elevated)', color: 'var(--ink-primary)' }}
                      />
                      <input
                        type="url"
                        value={lessonForm.externalUrl}
                        onChange={(e) => setLessonForm((prev) => (prev ? { ...prev, externalUrl: e.target.value } : null))}
                        placeholder="Paste the direct Coursera lesson URL"
                        style={{ padding: '7px 10px', borderRadius: '8px', border: '1px solid var(--border-hairline)', background: 'var(--surface-elevated)', color: 'var(--ink-primary)' }}
                      />
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <MeButton variant="learn" size="sm" disabled={busy || !lessonForm.title.trim()} onClick={() => void handleSaveLesson()}>
                          Save
                        </MeButton>
                        <MeButton variant="secondary" size="sm" onClick={() => setLessonForm(null)}>
                          Cancel
                        </MeButton>
                      </div>
                    </div>
                  )}

                  {/* Expanded Lesson List */}
                  {expanded && (
                    <div style={{ borderTop: '1px solid var(--border-hairline)' }}>
                      {mod.lessons.length === 0 ? (
                        <div className="type-caption" style={{ padding: '12px 16px', color: 'var(--ink-muted)' }}>
                          No lessons in this module yet.
                        </div>
                      ) : (
                        mod.lessons.map((les, lIdx) => {
                          const isHighlighted = highlightedLessonId === les.id;
                          return (
                            <div
                              key={les.id}
                              ref={(el) => {
                                lessonRowRefs.current[les.id] = el;
                              }}
                              data-testid={`coursera-lesson-${les.id}`}
                              style={{
                                padding: '11px 16px',
                                borderBottom: lIdx < mod.lessons.length - 1 ? '1px solid var(--border-hairline)' : 'none',
                                background: isHighlighted ? 'var(--notif-tint-cobalt)' : 'transparent',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: '10px',
                                flexWrap: 'wrap',
                              }}
                            >
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', flex: '1 1 240px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                  <span className="type-timer" style={{ fontSize: '0.72rem', color: 'var(--ink-muted)' }}>
                                    {String(lIdx + 1).padStart(2, '0')}
                                  </span>
                                  <span
                                    style={{
                                      fontWeight: 600,
                                      textDecoration: les.progressStatus === 'completed' ? 'line-through' : 'none',
                                      color: les.progressStatus === 'completed' ? 'var(--ink-muted)' : 'var(--ink-primary)',
                                    }}
                                  >
                                    {les.title}
                                  </span>
                                  <span
                                    className="type-caption"
                                    style={{
                                      padding: '2px 7px',
                                      borderRadius: '6px',
                                      background: 'var(--surface-sunken)',
                                      color: 'var(--ink-secondary)',
                                      textTransform: 'uppercase',
                                      fontSize: '0.7rem',
                                      fontWeight: 700,
                                    }}
                                  >
                                    {les.lessonType}
                                  </span>
                                  {les.estimatedMinutes != null && (
                                    <span className="type-timer" style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
                                      {les.estimatedMinutes}m
                                    </span>
                                  )}
                                  <span
                                    className="type-caption"
                                    style={{
                                      fontWeight: 700,
                                      color:
                                        les.progressStatus === 'completed'
                                          ? 'var(--me-mineral)'
                                          : les.progressStatus === 'in_progress'
                                            ? 'var(--me-cobalt)'
                                            : 'var(--ink-muted)',
                                    }}
                                  >
                                    {les.progressStatus === 'not_started'
                                      ? 'Not started'
                                      : les.progressStatus === 'in_progress'
                                        ? 'In progress'
                                        : les.progressStatus === 'completed'
                                          ? 'Completed'
                                          : 'Skipped'}
                                  </span>
                                </div>
                                <div className="type-caption" style={{ color: 'var(--ink-muted)' }}>
                                  {les.scheduledDateLocal ? `Scheduled ${les.scheduledDateLocal}` : 'Unscheduled'}
                                  {les.actualStudyMinutes != null ? ` · ${les.actualStudyMinutes}m logged` : ''}
                                </div>
                              </div>

                              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                                <button
                                  type="button"
                                  onClick={() => openLessonInStudy(les)}
                                  className="type-caption"
                                  style={{
                                    padding: '4px 9px',
                                    borderRadius: '7px',
                                    border: '1px solid var(--border-hairline)',
                                    background: 'var(--surface-sunken)',
                                    color: 'var(--accent-learn)',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                  }}
                                >
                                  {les.externalUrl ? 'Open lesson in ME' : 'Open course in ME'}
                                </button>
                                {les.progressStatus !== 'in_progress' && les.progressStatus !== 'completed' && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleLessonProgress(les, 'in_progress')}
                                    className="type-caption"
                                    style={{
                                      padding: '4px 9px',
                                      borderRadius: '7px',
                                      border: '1px solid var(--border-hairline)',
                                      background: 'transparent',
                                      color: 'var(--ink-primary)',
                                      cursor: 'pointer',
                                    }}
                                  >
                                    In progress
                                  </button>
                                )}
                                {les.progressStatus !== 'completed' ? (
                                  <button
                                    type="button"
                                    disabled={busy || studyTimerLocked}
                                    onClick={() =>
                                      setCompletePrompt({
                                        lesson: les,
                                        actualMinutes: '',
                                      })
                                    }
                                    className="type-caption"
                                    style={{
                                      padding: '4px 9px',
                                      borderRadius: '7px',
                                      border: '1px solid var(--me-mineral)',
                                      background: 'transparent',
                                      color: 'var(--me-mineral)',
                                      fontWeight: 700,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    Complete
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleLessonProgress(les, 'not_started')}
                                    className="type-caption"
                                    style={{
                                      padding: '4px 9px',
                                      borderRadius: '7px',
                                      border: '1px solid var(--border-hairline)',
                                      background: 'transparent',
                                      color: 'var(--ink-secondary)',
                                      cursor: 'pointer',
                                    }}
                                  >
                                    Reopen
                                  </button>
                                )}
                                {les.progressStatus !== 'skipped' && les.progressStatus !== 'completed' && (
                                  <button
                                    type="button"
                                    disabled={busy || studyTimerLocked}
                                    onClick={() => void handleLessonProgress(les, 'skipped')}
                                    className="type-caption"
                                    style={{
                                      border: 'none',
                                      background: 'transparent',
                                      color: 'var(--ink-muted)',
                                      cursor: 'pointer',
                                    }}
                                  >
                                    Skip
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={busy || lIdx === 0}
                                  onClick={() => void handleMoveLesson(mod, lIdx, -1)}
                                  title="Move up"
                                  style={{ border: 'none', background: 'transparent', color: 'var(--ink-muted)', cursor: 'pointer' }}
                                >
                                  ↑
                                </button>
                                <button
                                  type="button"
                                  disabled={busy || lIdx === mod.lessons.length - 1}
                                  onClick={() => void handleMoveLesson(mod, lIdx, 1)}
                                  title="Move down"
                                  style={{ border: 'none', background: 'transparent', color: 'var(--ink-muted)', cursor: 'pointer' }}
                                >
                                  ↓
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLessonForm({
                                      moduleId: mod.id,
                                      lessonId: les.id,
                                      title: les.title,
                                      lessonType: les.lessonType,
                                      estimatedMinutes: les.estimatedMinutes ? String(les.estimatedMinutes) : '',
                                      externalUrl: les.externalUrl ?? '',
                                    })
                                  }
                                  className="type-caption"
                                  style={{ border: 'none', background: 'transparent', color: 'var(--ink-secondary)', cursor: 'pointer' }}
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  disabled={busy || studyTimerLocked}
                                  onClick={() => void deleteCourseraLesson(course.id, les.id).then(onCourseUpdated).catch((e) => setErrorMsg(toUserFriendlyError(e)))}
                                  className="type-caption"
                                  style={{ border: 'none', background: 'transparent', color: 'var(--ink-muted)', cursor: 'pointer' }}
                                >
                                  ×
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* SCHEDULE & PLAN INTEGRATION VIEW */}
      {section === 'schedule' && !focusOpen && (
        <div className="me-coursera-schedule-view">
          <div
            style={{
              padding: '16px',
              borderRadius: '14px',
              background: 'var(--surface-elevated)',
              border: '1px solid var(--border-hairline)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <div>
                <h2 className="type-section" style={{ margin: 0 }}>{course.sessions.length === 0 ? 'Study setup' : 'Study routine'}</h2>
                <p className="type-caption" style={{ margin: '2px 0 0', color: 'var(--ink-muted)' }}>
                  Choose your daily target and study days.
                </p>
              </div>
              <MeButton
                variant="learn"
                size="md"
                disabled={busy || studyTimerLocked || (course.totalLessonsCount === 0 && !course.estimatedTotalMinutes)}
                onClick={() => void handlePreviewSchedule()}
              >
                {proposal ? 'Refresh preview' : 'Preview study plan'}
              </MeButton>
            </div>

            <div className="me-coursera-budget-presets" aria-label="Daily study target">
              {[15, 30, 60].map((minutes) => <button key={minutes} type="button"
                aria-pressed={!customDayBudgets && selectedWeekdays.every((day) => dailyMinutesByWeekday[day] === minutes)}
                onClick={() => {
                  setDailyMinutesByWeekday({0: minutes, 1: minutes, 2: minutes, 3: minutes, 4: minutes, 5: minutes, 6: minutes});
                  setCustomDayBudgets(false);
                  setProposal(null);
                }}>{minutes === 60 ? '1 hour' : `${minutes} min`}</button>)}
              <button type="button" aria-pressed={customDayBudgets} onClick={() => setCustomDayBudgets((value) => !value)}>Custom</button>
            </div>
            <div className="me-coursera-day-budget-grid" aria-label="Choose study days and daily time">
              {WEEKDAYS.map((day) => {
                const active = selectedWeekdays.includes(day.index);
                return (
                  <div className={`me-coursera-day-budget${active ? ' is-active' : ''}`} key={day.index}>
                    <label>
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={(event) => {
                          setSelectedWeekdays((previous) => {
                            if (event.target.checked) return [...previous, day.index];
                            return previous.length > 1
                              ? previous.filter((value) => value !== day.index)
                              : previous;
                          });
                          setProposal(null);
                        }}
                      />
                      <span>{day.short}</span>
                    </label>
                    {customDayBudgets && <select
                      aria-label={`${day.short} study duration`}
                      value={dailyMinutesByWeekday[day.index]}
                      disabled={!active}
                      onChange={(event) => {
                        const minutes = Number(event.target.value);
                        setDailyMinutesByWeekday((previous) => ({ ...previous, [day.index]: minutes }));
                        setProposal(null);
                      }}
                    >
                      {DAY_MINUTE_PRESETS.map((minutes) => (
                        <option key={minutes} value={minutes}>
                          {minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes} min`}
                        </option>
                      ))}
                    </select>}
                  </div>
                );
              })}
            </div>

            <div className="me-coursera-schedule-options">
              <label className="type-caption">
                Study time
                <input
                  type="time"
                  value={preferredTime}
                  onChange={(event) => {
                    setPreferredTime(event.target.value);
                    setProposal(null);
                  }}
                />
              </label>
            </div>
            <details className="me-coursera-advanced">
              <summary>Advanced schedule settings</summary>
              <div className="me-coursera-schedule-options">
              <label className="type-caption">
                Start date
                <input
                  type="date"
                  value={startDateLocal}
                  onChange={(event) => {
                    setStartDateLocal(event.target.value);
                    setProposal(null);
                  }}
                />
              </label>
              <label className="type-caption">
                Deadline <span>Optional</span>
                <input
                  type="date"
                  value={deadlineDateLocal}
                  onChange={(event) => {
                    setDeadlineDateLocal(event.target.value);
                    setProposal(null);
                  }}
                />
              </label>
              <label className="type-caption">
                Rest days <span>Optional</span>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                  <input
                    type="date"
                    value={restDateDraft}
                    onChange={(event) => setRestDateDraft(event.target.value)}
                  />
                  <MeButton
                    variant="secondary"
                    size="sm"
                    disabled={!restDateDraft}
                    onClick={() => {
                      if (!restDateDraft || restDates.includes(restDateDraft)) return;
                      setRestDates((prev) => [...prev, restDateDraft].sort());
                      setRestDateDraft('');
                      setProposal(null);
                    }}
                  >
                    Add
                  </MeButton>
                </div>
              </label>
              <label className="type-caption" style={{ flexDirection: 'row', alignItems: 'center', gap: '8px', alignSelf: 'end', paddingBottom: '6px' }}>
                <input
                  type="checkbox"
                  checked={allowLessonSplitting}
                  onChange={(event) => {
                    setAllowLessonSplitting(event.target.checked);
                    setProposal(null);
                  }}
                />
                Split long lessons across days
              </label>
            </div>
            {restDates.length > 0 && (
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                <span className="type-caption" style={{ color: 'var(--ink-muted)' }}>Rest dates:</span>
                {restDates.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => {
                      setRestDates((prev) => prev.filter((item) => item !== d));
                      setProposal(null);
                    }}
                    className="type-caption"
                    style={{
                      padding: '2px 8px',
                      borderRadius: '999px',
                      border: '1px solid var(--border-hairline)',
                      background: 'var(--surface-sunken)',
                      color: 'var(--ink-primary)',
                      cursor: 'pointer',
                    }}
                  >
                    {d} ×
                  </button>
                ))}
              </div>
            )}

            </details>
            {course.totalLessonsCount === 0 && !course.estimatedTotalMinutes && (
              <p className="me-coursera-schedule-hint">
                Load the course curriculum before generating your daily study plan.
              </p>
            )}
            <div className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
              {averageDailyMinutes} min average/day · {workloadEstimate.weekly} min/week · ~{workloadEstimate.sessionsNeeded} sessions
              {course.totalLessonsCount > 0 ? ` · ${remainingLessonsCount} lessons left` : ''}
            </div>

            {proposal && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingTop: '8px', borderTop: '1px solid var(--border-hairline)' }}>
                <div className="type-caption" style={{ fontWeight: 700, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                  <span>
                    Proposed {proposal.requiredSessionsCount} sessions · Finish {proposal.estimatedCompletionDateLocal ?? 'TBD'}
                  </span>
                  {proposal.deadlineFit === 'exceeds_deadline' && (
                    <span style={{ color: 'var(--me-vermilion)' }}>Exceeds chosen deadline</span>
                  )}
                </div>
                {(proposal.constraintWarning || proposal.unscheduledMinutes > 0) && (
                  <div
                    className="type-caption"
                    style={{
                      padding: '8px 10px',
                      borderRadius: '8px',
                      background: 'color-mix(in srgb, var(--me-vermilion) 10%, transparent)',
                      color: 'var(--me-vermilion)',
                      fontWeight: 600,
                    }}
                  >
                    {proposal.constraintWarning ?? `${proposal.unscheduledMinutes} remaining minutes could not fit inside current schedule constraints.`}
                  </div>
                )}

                <details className="me-coursera-advanced me-coursera-preview-list" open={proposal.sessions.some((session) => session.conflicts.length > 0) || undefined}>
                  <summary>Review individual sessions ({proposal.sessions.length})</summary>
                {proposal.sessions.slice(0, previewLimit).map((s, idx) => (
                  <div
                    key={s.id}
                    style={{
                      padding: '10px 12px',
                      borderRadius: '10px',
                      background: 'var(--surface-sunken)',
                      border: s.conflicts.length > 0 ? '1px solid var(--me-vermilion)' : '1px solid var(--border-hairline)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                      <span className="type-caption" style={{ fontWeight: 700 }}>
                        Session {String(s.sessionNumber).padStart(2, '0')} · {s.lessonTitles.join(', ')} ({s.durationMinutes}m)
                      </span>
                      <div style={{ display: 'flex', gap: '6px' }}>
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
                          style={{ fontSize: '0.78rem', padding: '4px 6px', borderRadius: '6px', border: '1px solid var(--border-hairline)', background: 'var(--surface-elevated)', color: 'var(--ink-primary)' }}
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
                          style={{ fontSize: '0.78rem', padding: '4px 6px', borderRadius: '6px', border: '1px solid var(--border-hairline)', background: 'var(--surface-elevated)', color: 'var(--ink-primary)' }}
                        />
                      </div>
                    </div>

                    {s.lessonIds.length > 0 && (
                      <div className="me-coursera-session-lesson-links">
                        {s.lessonIds.map((lessonId, lessonIndex) => {
                          const lesson = courseLessons.find((item) => item.id === lessonId);
                          return (
                            <button
                              key={lessonId}
                              type="button"
                              onClick={() => lesson && openLessonInStudy(lesson)}
                              disabled={!lesson}
                            >
                              {s.lessonTitles[lessonIndex] ?? lesson?.title ?? 'Open lesson'} ↗
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {s.conflicts.length > 0 && (
                      <div className="type-caption" style={{ color: 'var(--me-vermilion)', display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                        <span>Conflicts with: {s.conflicts.map((c) => c.title).join(', ')}</span>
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
                              padding: '2px 8px',
                              borderRadius: '6px',
                              border: '1px solid var(--accent-learn)',
                              background: 'var(--surface-elevated)',
                              color: 'var(--accent-learn)',
                              cursor: 'pointer',
                              fontSize: '0.76rem',
                            }}
                          >
                            Use {t}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}

                {proposal.sessions.length > previewLimit && <button type="button" className="me-coursera-text-button" onClick={() => setPreviewLimit((n) => n + 5)}>
                  Show more sessions ({proposal.sessions.length - previewLimit} remaining)
                </button>}
                </details>
                {proposal.sessions.some((session) => session.conflicts.length > 0) && <p role="status" className="me-coursera-focus-note">Resolve all {proposal.sessions.filter((session) => session.conflicts.length > 0).length} conflicting sessions before saving.</p>}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap' }}>
                  <MeButton variant="secondary" size="sm" onClick={() => setProposal(null)}>
                    Discard Preview
                  </MeButton>
                  <MeButton
                    variant="complete"
                    size="md"
                    disabled={busy || studyTimerLocked || proposal.sessions.some((s) => s.conflicts.length > 0)}
                    onClick={() => void handleConfirmSchedule()}
                  >
                    {course.sessions.length === 0 ? 'Create study plan' : 'Save changes'}
                  </MeButton>
                </div>
              </div>
            )}
          </div>

          {/* Saved Scheduled Sessions List */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <h3 className="type-caption" style={{ margin: 0, fontWeight: 700, color: 'var(--ink-secondary)' }}>
              SAVED STUDY SESSIONS
            </h3>
            {course.sessions.length === 0 ? (
              <div className="type-caption" style={{ color: 'var(--ink-muted)' }}>
                No Plan study sessions scheduled yet.
              </div>
            ) : (
              [...course.sessions].sort((a, b) => {
                const rank = (status: string) => ['scheduled', 'running', 'paused', 'interrupted', 'missed'].includes(status) ? 0 : 1;
                return rank(a.status) - rank(b.status) || a.scheduledStartSec - b.scheduledStartSec;
              }).slice(0, savedLimit).map((s) => (
                <div
                  key={s.id}
                  style={{
                    padding: '10px 14px',
                    borderRadius: '10px',
                    background: 'var(--surface-elevated)',
                    border: s.isOverdue ? '1px solid var(--me-vermilion)' : '1px solid var(--border-hairline)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                      {s.lessonTitles[0] || 'General study'}{s.lessonTitles.length > 1 ? ` +${s.lessonTitles.length - 1}` : ''}
                    </div>
                    <div className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                      {s.scheduledDateLocal} · {timeLabel(s.scheduledStartSec)}–{timeLabel(s.scheduledEndSec)} ({s.durationMinutes}m)
                    </div>
                    {s.lessonIds.length > 0 && (
                      <div className="me-coursera-session-lesson-links">
                        {s.lessonIds.map((lessonId, lessonIndex) => {
                          const lesson = courseLessons.find((item) => item.id === lessonId);
                          return (
                            <button
                              key={lessonId}
                              type="button"
                              onClick={() => lesson && openLessonInStudy(lesson)}
                              disabled={!lesson}
                            >
                              {s.lessonTitles[lessonIndex] ?? lesson?.title ?? 'Open lesson'} ↗
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <span
                    className="type-caption"
                    style={{
                      fontWeight: 700,
                      color:
                        s.status === 'completed'
                          ? 'var(--me-mineral)'
                          : s.status === 'partial'
                            ? 'var(--me-champagne, #D9BD86)'
                            : s.status === 'missed' || s.isOverdue || s.status === 'interrupted'
                              ? 'var(--me-vermilion)'
                              : s.status === 'cancelled'
                                ? 'var(--ink-muted)'
                                : 'var(--accent-learn)',
                    }}
                  >
                    {s.status === 'completed'
                      ? 'Completed'
                      : s.status === 'partial'
                        ? 'Partial target'
                        : s.status === 'running'
                          ? 'In progress'
                          : s.status === 'paused'
                            ? 'Paused'
                            : s.status === 'interrupted'
                              ? 'Interrupted'
                              : s.status === 'cancelled'
                                ? 'Cancelled'
                                : s.status === 'missed'
                                  ? 'Missed'
                                  : s.isOverdue
                                    ? 'Overdue'
                                    : 'Scheduled'}
                  </span>
                </div>
              ))
            )}
            {course.sessions.length > savedLimit && <button type="button" className="me-coursera-text-button" onClick={() => setSavedLimit((n) => n + 7)}>Show more sessions ({course.sessions.length - savedLimit} remaining)</button>}
          </div>
        </div>
      )}
    </div>
  );
};
