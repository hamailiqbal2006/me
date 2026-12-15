import { formatStudyTime12h, courseDashboardSlot, orderDashboardCourses } from '@me/learn';
import './learnStudio.css';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CourseraCourseAggregateDto,
  CourseStatus,
  ExamResultRecord,
  LearningCourseAggregate,
  ScheduledLearningSession,
  TodayLearningOverview,
} from '@me/contracts';
import {

  formatHumanDuration,
  getCourseDisplayTitle,
  resolveLearningAction,
} from '@me/learn';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { MeIcon } from '../icons/MeIcon';
import { AddCourseModal } from './AddCourseModal';
import { CourseDetailView } from './CourseDetailView';
import { CourseraCourseView } from './CourseraCourseView';
import { listCourseraCourses, openExternalUrl } from './courseraApi';
import { AskMeWorkspace } from './AskMeWorkspace';
import { CourseRepairModal } from './CourseRepairModal';
import {
  type CompleteSessionOutcome,
  getCourseAggregate,
  getTodayLearningOverview,
  isTauriRuntime,
  listCourses,
  toUserFriendlyError,
} from './learningApi';
import { LearningPlayerView } from './LearningPlayerView';


export interface LearnNavigationRequest {
  readonly requestId: string;
  readonly courseId: string;
  readonly sessionId?: string;
  readonly preferView?: 'player' | 'exam' | 'course' | 'coursera';
}

export interface LearnWorkspaceProps {
  readonly navigationRequest?: LearnNavigationRequest | null;
  readonly requestedCourseId?: string | null;
  readonly requestedSessionId?: string | null;
  readonly resetHomeNonce?: number;
  readonly onConsumeNavigationRequest?: (requestId?: string) => void;
  readonly onFinishForToday?: () => void;
  readonly onNotify?: (
    variant: 'general' | 'learning' | 'achievement' | 'warning' | 'success',
    title: string,
    detail: string,
    options?: {
      dedupeKey?: string;
      durationMs?: number;
      recordInCentre?: boolean;
      actionLabel?: string;
      onAction?: () => void;
    }
  ) => void;
  readonly onCancelCourseNotifications?: (courseId: string) => void;
  readonly onAwardLearningXp?: (outcome: CompleteSessionOutcome, courseTitle: string) => void;
  readonly onOverviewRefreshed?: (overview: TodayLearningOverview) => void;
  readonly onOpenLearningSettings?: () => void;
  readonly showTutorThoughts?: boolean;
  readonly onPlayingStateChange?: (playing: boolean) => void;
  readonly onExamStateChange?: (examRunning: boolean) => void;
  readonly onExamResultRecorded?: (result: ExamResultRecord) => Promise<void> | void;
}

type LearnFilterTab = Extract<CourseStatus, 'active' | 'completed' | 'paused' | 'archived'> | 'repair_required';

function needsCourseRepair(course: LearningCourseAggregate): boolean {
  return course.integrityStatus !== 'ok' || course.metadataVerificationState !== 'verified';
}

export const LearnWorkspace: React.FC<LearnWorkspaceProps> = ({
  navigationRequest,
  requestedCourseId,
  requestedSessionId,
  resetHomeNonce = 0,
  onConsumeNavigationRequest,
  onFinishForToday,
  onNotify,
  onCancelCourseNotifications,
  onAwardLearningXp,
  onOverviewRefreshed,
  onOpenLearningSettings,
  showTutorThoughts=true,
  onPlayingStateChange,
  onExamStateChange,
  onExamResultRecorded,
}) => {
  const [courses, setCourses] = useState<LearningCourseAggregate[]>([]);
  const [courseraCourses, setCourseraCourses] = useState<CourseraCourseAggregateDto[]>([]);
  const [, setOverview] = useState<TodayLearningOverview | null>(null);
  const [selectedCourseraCourseId, setSelectedCourseraCourseId] = useState<string | null>(null);
  const [highlightedCourseraLessonId, setHighlightedCourseraLessonId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [deepLinkNotice, setDeepLinkNotice] = useState<string | null>(null);

  const [filterTab, setFilterTab] = useState<LearnFilterTab>('active');
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [tutorOpen,setTutorOpen]=useState(false);

  const [repairTarget, setRepairTarget] = useState<LearningCourseAggregate | null>(null);

  const [heroSelectionId, setHeroSelectionId] = useState<string | null>(null);
  const [clockNow,setClockNow]=useState(()=>Date.now());
  useEffect(()=>{const tick=()=>setClockNow(Date.now());const timer=window.setInterval(tick,1000);window.addEventListener('focus',tick);return()=>{window.clearInterval(timer);window.removeEventListener('focus',tick);};},[]);
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [activeViewPhase, setActiveViewPhase] = useState<'watch' | 'exam' | undefined>(undefined);

  const consumedRequestIdRef = useRef<string | null>(null);
  const onOverviewRefreshedRef = useRef(onOverviewRefreshed);
  onOverviewRefreshedRef.current = onOverviewRefreshed;

  const refreshData = useCallback(async () => {
    if (!isTauriRuntime()) {
      setLoading(false);
      setLoadError('Course storage requires launching inside ME. Desktop.');
      return;
    }
    try {
      const [courseList, todayOv] = await Promise.all([
        listCourses(),
        getTodayLearningOverview(),
      ]);
      let extList: CourseraCourseAggregateDto[] | null = null;
      let courseraLoadError: string | null = null;
      try {
        extList = await listCourseraCourses();
      } catch (err) {
        courseraLoadError = 'Coursera library could not be refreshed: ' + toUserFriendlyError(err);
      }
      setCourses(courseList);
      // Keep the last known Coursera list if the external-course query fails;
      // silently replacing it with [] made saved courses appear to disappear.
      if (extList) setCourseraCourses(extList);
      setOverview(todayOv);
      setLoadError(courseraLoadError);
      onOverviewRefreshedRef.current?.(todayOv);
    } catch (err) {
      setLoadError(toUserFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  // One-shot deterministic navigation resolver for Today -> Learn deep links
  useEffect(() => {
    if (loading) return;
    const reqId = navigationRequest?.requestId ?? (requestedCourseId ? `legacy:${requestedCourseId}:${requestedSessionId ?? ''}` : null);
    const targetCourseId = navigationRequest?.courseId ?? requestedCourseId ?? null;
    const targetSessionId = navigationRequest?.sessionId ?? requestedSessionId ?? undefined;
    const preferView = navigationRequest?.preferView;

    if (!reqId || !targetCourseId) return;
    if (consumedRequestIdRef.current === reqId) return;

    const courseraTarget = courseraCourses.find((c) => c.id === targetCourseId);
    if (courseraTarget) {
      consumedRequestIdRef.current = reqId;
      setDeepLinkNotice(null);
      setTutorOpen(false);
      setSelectedCourseId(null);
      setActiveSessionId(null);
      setActiveViewPhase(undefined);
      setSelectedCourseraCourseId(courseraTarget.id);
      const linkedSess = targetSessionId
        ? courseraTarget.sessions.find((s) => s.id === targetSessionId)
        : undefined;
      setHighlightedCourseraLessonId(linkedSess?.lessonIds[0] ?? courseraTarget.nextLessonId ?? null);
      onConsumeNavigationRequest?.(reqId);
      return;
    }

    const targetCourse = courses.find((c) => c.id === targetCourseId);
    if (!targetCourse) {
      consumedRequestIdRef.current = reqId;
      setDeepLinkNotice('That learning session could not be located. Choose an active course below.');
      onConsumeNavigationRequest?.(reqId);
      return;
    }

    const res = resolveLearningAction(targetCourse, targetSessionId);
    consumedRequestIdRef.current = reqId;
    setDeepLinkNotice(null);

    if (res.action === 'REPAIR_COURSE') {
      setRepairTarget(targetCourse);
      setSelectedCourseId(targetCourse.id);
      setActiveSessionId(null);
      onConsumeNavigationRequest?.(reqId);
      return;
    }

    setTutorOpen(false);
    setSelectedCourseId(targetCourse.id);
    if (preferView === 'course' || !res.sessionId) {
      setActiveSessionId(null);
      setActiveViewPhase(undefined);
    } else {
      setActiveSessionId(res.sessionId);
      const isExamRoute =
        res.action === 'START_EXAM' ||
        res.action === 'RESUME_EXAM' ||
        res.action === 'PREPARE_EXAM' ||
        res.action === 'ADD_LEARNING_MATERIAL' ||
        res.action === 'VIEW_RESULT';
      setActiveViewPhase(isExamRoute ? 'exam' : 'watch');
    }
    onConsumeNavigationRequest?.(reqId);
  }, [
    loading,
    courses,
    courseraCourses,
    navigationRequest,
    requestedCourseId,
    requestedSessionId,
    onConsumeNavigationRequest,
  ]);

  const prevResetNonceRef = useRef(resetHomeNonce);
  useEffect(() => {
    if (resetHomeNonce > 0 && prevResetNonceRef.current !== resetHomeNonce) {
      prevResetNonceRef.current = resetHomeNonce;

      setHeroSelectionId(null);
      setTutorOpen(false);
      setActiveSessionId(null);
      setSelectedCourseId(null);
      setSelectedCourseraCourseId(null);
      setHighlightedCourseraLessonId(null);
      setActiveViewPhase(undefined);
      setDeepLinkNotice(null);
      onPlayingStateChange?.(false);
      onExamStateChange?.(false);
      void refreshData();
    }
  }, [resetHomeNonce, onPlayingStateChange, onExamStateChange, refreshData]);

  const selectedCourse = useMemo(
    () => courses.find((c) => c.id === selectedCourseId) ?? null,
    [courses, selectedCourseId]
  );

  const selectedCourseraCourse = useMemo(
    () => courseraCourses.find((c) => c.id === selectedCourseraCourseId) ?? null,
    [courseraCourses, selectedCourseraCourseId]
  );

  const filteredCourseraCourses = useMemo(() => {
    if (filterTab === 'repair_required') return [];
    return courseraCourses.filter((c) => c.status === filterTab);
  }, [courseraCourses, filterTab]);

  const firstActiveCourseraCourse = useMemo(
    () => courseraCourses.find((course) => course.status === 'active') ?? null,
    [courseraCourses]
  );

  const activeSession = useMemo<ScheduledLearningSession | null>(() => {
    if (!selectedCourse || !activeSessionId) return null;
    return selectedCourse.sessions.find((s) => s.id === activeSessionId) ?? null;
  }, [activeSessionId, selectedCourse]);

  const repairCourses = useMemo(() => courses.filter(needsCourseRepair), [courses]);
  const orderedActive=useMemo(()=>orderDashboardCourses(courses.filter(c=>!needsCourseRepair(c)&&c.status==='active'),clockNow),[courses,clockNow]);
  const filteredCourses = useMemo(() => {
    if (filterTab === 'repair_required') return repairCourses;
    if (filterTab === 'active') return orderedActive;
    return courses.filter(c=>!needsCourseRepair(c)&&c.status===filterTab);
  }, [courses, filterTab, repairCourses,orderedActive]);
  const nextCourse=orderedActive[0];
  const nextSlot=nextCourse?courseDashboardSlot(nextCourse,clockNow):undefined;
  // A manual selection lasts until the next scheduled reservation becomes first.
  const automaticKey=nextCourse?.id+':'+(nextSlot?.session?.id??'');
  useEffect(()=>setHeroSelectionId(null),[automaticKey]);
  const heroTarget=useMemo(()=>{
    const course=courses.find(c=>c.id===heroSelectionId&&!needsCourseRepair(c))??nextCourse;
    if(!course)return null;
    const slot=courseDashboardSlot(course,clockNow);
    const session=slot.completedSession??slot.session;
    // Display chronology without bypassing an existing unfinished learning/exam action.
    return {course,slot,session,resolution:resolveLearningAction(course,slot.completedSession?.id),selected:Boolean(heroSelectionId)};
  },[courses,heroSelectionId,nextCourse,clockNow]);

  const openResolution = (
    course: LearningCourseAggregate,
    preferPhase?: 'watch' | 'exam', sessionId?: string
  ) => {
    const res = resolveLearningAction(course,sessionId);
    if (res.action === 'REPAIR_COURSE') {
      setRepairTarget(course);
      return;
    }
    setSelectedCourseId(course.id);
    if (res.sessionId) {
      setActiveSessionId(res.sessionId);
      const isExam =
        preferPhase === 'exam' ||
        res.action === 'START_EXAM' ||
        res.action === 'RESUME_EXAM' ||
        res.action === 'PREPARE_EXAM' ||
        res.action === 'ADD_LEARNING_MATERIAL' ||
        res.action === 'VIEW_RESULT';
      setActiveViewPhase(isExam ? 'exam' : 'watch');
    } else {
      setActiveSessionId(null);
      setActiveViewPhase(undefined);
    }
  };


  if(tutorOpen) return <AskMeWorkspace courses={courses} showThoughts={showTutorThoughts} initialContext={heroTarget?.session?{courseId:heroTarget.course.id,sessionId:heroTarget.session.id}:undefined} onClose={()=>setTutorOpen(false)}/>;

  if (selectedCourse && activeSession) {
    return (
      <>
        <LearningPlayerView
          key={`${selectedCourse.id}:${activeSession.id}`}
          course={selectedCourse}
          session={activeSession}
          initialViewPhase={activeViewPhase}
          onBackToCourse={() => {
            setActiveSessionId(null);
            setActiveViewPhase(undefined);
            onPlayingStateChange?.(false);
            void refreshData();
          }}
          onFinishForToday={onFinishForToday}
          onPlayingStateChange={onPlayingStateChange}
          onExamStateChange={onExamStateChange}
          onExamResultRecorded={onExamResultRecorded}
          onRequestRepair={(c) => setRepairTarget(c)}
          onSessionUpdated={async () => {
            await refreshData();
          }}
          onSessionCompleted={(outcome) => {
            onCancelCourseNotifications?.(selectedCourse.id);
            onAwardLearningXp?.(outcome, getCourseDisplayTitle(selectedCourse));
            onNotify?.(
              'achievement',
              outcome.courseCompleted ? 'Course completed.' : 'Learning session completed.',
              `${getCourseDisplayTitle(selectedCourse)} · ${outcome.sourceCoveragePercent}% verified (+${outcome.xpEligibleMinutes} XP).`,
              { dedupeKey: `learn_complete:${outcome.sessionId}`, durationMs: 4200 }
            );
          }}
          onOpenNextSession={(nextId) => {
            setActiveSessionId(nextId);
            setActiveViewPhase('watch');
            void refreshData();
          }}
        />
        <CourseRepairModal
          open={Boolean(repairTarget)}
          course={repairTarget}
          onClose={() => setRepairTarget(null)}
          onRepaired={(repaired) => {
            setCourses((prev) => prev.map((c) => (c.id === repaired.id ? repaired : c)));
            setActiveSessionId(null);
            onNotify?.(
              'success',
              'Course repaired.',
              `${getCourseDisplayTitle(repaired)} rebuilt (${repaired.totalSessionsCount} sessions).`,
              { dedupeKey: `course:repaired:${repaired.id}`, durationMs: 4000 }
            );
            void refreshData();
          }}
        />
      </>
    );
  }

  if (selectedCourseraCourse) {
    return (
      <div className="me-learn-dashboard">
        <CourseraCourseView
          course={selectedCourseraCourse}
          highlightedLessonId={highlightedCourseraLessonId}
          onBack={() => {
            setSelectedCourseraCourseId(null);
            setHighlightedCourseraLessonId(null);
            void refreshData();
          }}
          onCourseUpdated={(updated) => {
            setCourseraCourses((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
          }}
          onCourseDeleted={(id) => {
            setSelectedCourseraCourseId(null);
            setHighlightedCourseraLessonId(null);
            setCourseraCourses((prev) => prev.filter((c) => c.id !== id));
            void refreshData();
          }}
          onNotify={(tone, title, detail, opts) =>
            onNotify?.(tone === 'neutral' ? 'general' : tone, title, detail ?? '', opts)
          }
        />
      </div>
    );
  }

  if (selectedCourse) {
    return (
      <>
        <CourseDetailView
          course={selectedCourse}
          onBack={() => {
            setSelectedCourseId(null);
            void refreshData();
          }}
          onOpenSession={(sess, preferPhase) => {
            setActiveSessionId(sess.id);
            setActiveViewPhase(preferPhase);
          }}
          onRequestRepair={(c) => setRepairTarget(c)}
          onCourseChanged={async (updated) => {
            const fresh = await getCourseAggregate(updated.id);
            if (fresh.status === 'paused' || fresh.status === 'archived') {
              onCancelCourseNotifications?.(fresh.id);
            }
            setCourses((prev) => prev.map((c) => (c.id === fresh.id ? fresh : c)));
            const ov = await getTodayLearningOverview();
            setOverview(ov);
            onOverviewRefreshedRef.current?.(ov);
          }}
          onCourseDeleted={async (id, title) => {
            onCancelCourseNotifications?.(id);
            setSelectedCourseId(null);
            setActiveSessionId(null);
            setCourses((prev) => prev.filter((c) => c.id !== id));
            const ov = await getTodayLearningOverview();
            setOverview(ov);
            onOverviewRefreshedRef.current?.(ov);
            onNotify?.('general', 'Course removed.', `"${title}" removed from your library.`, {
              dedupeKey: `course:deleted:${id}`,
              durationMs: 4000,
            });
          }}
        />
        <CourseRepairModal
          open={Boolean(repairTarget)}
          course={repairTarget}
          onClose={() => setRepairTarget(null)}
          onRepaired={(repaired) => {
            setCourses((prev) => prev.map((c) => (c.id === repaired.id ? repaired : c)));
            onNotify?.(
              'success',
              'Course verified & repaired.',
              `${getCourseDisplayTitle(repaired)} rebuilt (${repaired.totalSessionsCount} sessions).`,
              { dedupeKey: `course:repaired:${repaired.id}`, durationMs: 4000 }
            );
            void refreshData();
          }}
        />
      </>
    );
  }

  return (
    <div className="me-learn-dashboard">
      {/* Region 1: Clean Masthead */}
      <header className="me-learn-masthead">
        <div>
          <p className="me-learn-eyebrow">Personal learning library</p>
          <h1 className="type-hero" style={{ margin: 0 }}>LEARN.</h1>
          <p className="me-learn-subtitle">Daily study sessions and recall exams.</p>
        </div>

        <div className="me-learn-header-actions">
        <MeButton variant="secondary" onClick={()=>setTutorOpen(true)}>Ask ME</MeButton>
        <MeButton
          variant="learn"
          icon="add"
          data-testid="learn-add-course-btn"
          onClick={() => setAddModalOpen(true)}
        >
          Add Course
        </MeButton>
        </div>
      </header>

      {deepLinkNotice && (
        <div
          role="status"
          style={{
            padding: '12px 16px',
            borderRadius: '12px',
            background: 'var(--notif-tint-champagne)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <span className="type-caption">{deepLinkNotice}</span>
          <MeButton variant="ghost" size="sm" onClick={() => setDeepLinkNotice(null)}>
            Dismiss
          </MeButton>
        </div>
      )}

      {repairCourses.length > 0 && (
        <div
          role="alert"
          data-testid="learn-repair-alert"
          style={{
            padding: '14px 18px',
            borderRadius: '14px',
            background: 'rgba(255, 89, 52, 0.14)',
            border: '1px solid rgba(255, 89, 52, 0.35)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <span className="type-caption" style={{ color: 'var(--me-vermilion)', fontWeight: 700 }}>
            {repairCourses.length} {repairCourses.length === 1 ? 'course needs' : 'courses need'} verification before resuming.
          </span>
          <MeButton
            variant="secondary"
            size="sm"
            data-testid="learn-repair-first-btn"
            onClick={() => setRepairTarget(repairCourses[0])}
          >
            Repair {getCourseDisplayTitle(repairCourses[0])}
          </MeButton>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          style={{
            padding: '14px 16px',
            borderRadius: '14px',
            background: 'var(--notif-tint-vermilion)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <span style={{ fontSize: '0.88rem' }}>{loadError}</span>
          <MeButton variant="secondary" size="sm" onClick={() => void refreshData()}>
            Retry
          </MeButton>
        </div>
      )}

      {loading ? (
        <div
          style={{
            padding: '28px',
            borderRadius: 'var(--radius-major)',
            background: 'var(--surface-elevated)',
            color: 'var(--ink-secondary)',
          }}
        >
          Loading courses…
        </div>
      ) : courses.length === 0 && courseraCourses.length === 0 ? (
        <div
          style={{
            padding: '36px 28px',
            borderRadius: 'var(--radius-major)',
            background: 'var(--surface-elevated)',
            border: '1px solid var(--border-hairline)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: '14px',
          }}
        >
          <div
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '12px',
              background: 'var(--me-cobalt)',
              color: '#FFFFFF',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <MeIcon name="learn" size={22} color="#FFFFFF" />
          </div>
          <h2 className="type-title" style={{ margin: 0, fontSize: '1.45rem' }}>
            Turn YouTube lectures into daily courses or add a Coursera companion.
          </h2>
          <p style={{ margin: 0, maxWidth: '560px', color: 'var(--ink-secondary)', fontSize: '0.94rem', lineHeight: 1.55 }}>
            Schedule YouTube study sessions and recall exams, or organize your Coursera curriculum and track progress alongside ME. Plan.
          </p>
          <MeButton variant="learn" icon="add" onClick={() => setAddModalOpen(true)}>
            Add Your First Course
          </MeButton>
        </div>
      ) : (
        <>
          {/* Region 2: Dominant Next Action Hero (Synchronized 1:1 with ActionResolver & Today!) */}
          {heroTarget ? (
            <section
              aria-label="Up next in Learn"
              className="me-learn-featured"
            >
              <div className="me-learn-featured-copy">
                <div className="type-kicker" style={{ color: 'rgba(255,255,255,0.84)' }}>
                  {heroTarget.selected?'SELECTED':heroTarget.slot.rank===0?'NOW':heroTarget.slot.rank===3?'OVERDUE':'UP NEXT'} · {heroTarget.session?new Intl.DateTimeFormat('en-US',{timeZone:heroTarget.course.timezoneId,hour:'numeric',minute:'2-digit',hour12:true}).format(new Date(heroTarget.session.scheduledStartUtc)):formatStudyTime12h(heroTarget.course.preferredStartTimeLocal)}
                </div>
                <h2 className="me-learn-featured-title">
                  {heroTarget.resolution.displayTitle}
                </h2>
                <div style={{ fontSize: '0.94rem', color: 'rgba(255,255,255,0.9)' }}>
                  {heroTarget.resolution.secondaryLabel}
                </div>
              </div>

              <div className="me-learn-featured-side">
                <div className="me-learn-hero-progress">
                  <span>Course progress</span>
                  <strong>{Math.round(Math.max(0, Math.min(100, heroTarget.course.completionPercent)))}%</strong>
                  <div className="me-learn-hero-track" role="progressbar" aria-label="Course progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.max(0, Math.min(100, heroTarget.course.completionPercent)))}>
                    <div style={{ width: `${Math.max(0, Math.min(100, heroTarget.course.completionPercent))}%` }} />
                  </div>
                </div>
                <div className="me-learn-featured-actions">
                <button
                  type="button"
                  data-testid="hero-start-session-btn"
                  onClick={() => openResolution(heroTarget.course,undefined,heroTarget.resolution.sessionId)}
                  style={{
                    padding: '11px 22px',
                    borderRadius: '12px',
                    border: 'none',
                    background: heroTarget.slot.completedToday||heroTarget.course.status==='completed'?'#6F9D83':'#FFFFFF',
                    color: '#111111',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {heroTarget.slot.completedToday||heroTarget.course.status==='completed'?'Completed':heroTarget.resolution.primaryLabel}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCourseId(heroTarget.course.id)}
                  style={{
                    padding: '11px 16px',
                    borderRadius: '12px',
                    border: '1px solid rgba(255,255,255,0.35)',
                    background: 'transparent',
                    color: '#FFFFFF',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Course Overview
                </button>
                </div>
              </div>
            </section>
          ) : (
            <div
              style={{
                padding: '22px',
                borderRadius: 'var(--radius-major)',
                background: 'var(--surface-elevated)',
                border: '1px solid var(--border-hairline)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '14px',
                flexWrap: 'wrap',
              }}
            >
              <div>
                <div className="type-kicker" style={{ color: 'var(--accent-complete)' }}>
                  {firstActiveCourseraCourse ? 'COURSES READY' : 'ALL CAUGHT UP'}
                </div>
                <div className="type-title" style={{ fontSize: '1.2rem', marginTop: '4px' }}>
                  {firstActiveCourseraCourse
                    ? 'Continue ' + firstActiveCourseraCourse.title + ' in your Coursera library.'
                    : 'All active course sessions are finished or paused.'}
                </div>
              </div>
              {firstActiveCourseraCourse ? (
                <MeButton
                  variant="learn"
                  size="sm"
                  onClick={() => setSelectedCourseraCourseId(firstActiveCourseraCourse.id)}
                >
                  Open Coursera course
                </MeButton>
              ) : (
                <MeButton variant="learn" size="sm" icon="add" onClick={() => setAddModalOpen(true)}>
                  Add Course
                </MeButton>
              )}
            </div>
          )}

          {/* Region 3: Your courses. */}
          <section className="me-learn-library">
            <div className="me-learn-library-heading">
              <div>
                <h2 className="type-workspace" style={{ margin: 0 }}>Your courses.</h2>
                <p className="me-learn-subtitle">{filteredCourses.length + filteredCourseraCourses.length} {filteredCourses.length + filteredCourseraCourses.length === 1 ? 'course' : 'courses'} in this view</p>
              </div>

              <div className="me-learn-filters" role="group" aria-label="Filter courses">
                {(
                  [
                    { id: 'active', label: 'Active', count: courses.filter((c) => !needsCourseRepair(c) && c.status === 'active').length + courseraCourses.filter((c) => c.status === 'active').length },
                    ...(repairCourses.length > 0
                      ? [{ id: 'repair_required' as const, label: 'Needs Repair', count: repairCourses.length }]
                      : []),
                    { id: 'completed', label: 'Completed', count: courses.filter((c) => !needsCourseRepair(c) && c.status === 'completed').length + courseraCourses.filter((c) => c.status === 'completed').length },
                    { id: 'paused', label: 'Paused', count: courses.filter((c) => !needsCourseRepair(c) && c.status === 'paused').length + courseraCourses.filter((c) => c.status === 'paused').length },
                    { id: 'archived', label: 'Archived', count: courses.filter((c) => !needsCourseRepair(c) && c.status === 'archived').length + courseraCourses.filter((c) => c.status === 'archived').length },
                  ] as const
                ).map((tab) => {
                  const active = filterTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {setFilterTab(tab.id);setHeroSelectionId(null);}}
                      aria-pressed={active}
                      className="me-learn-filter"
                    >
                      {tab.label} ({tab.count})
                    </button>
                  );
                })}


              </div>
            </div>

            {filteredCourses.length === 0 && filteredCourseraCourses.length === 0 ? (
              <div
                style={{
                  padding: '22px',
                  borderRadius: 'var(--radius-secondary)',
                  background: 'var(--surface-elevated)',
                  color: 'var(--ink-muted)',
                  fontSize: '0.9rem',
                }}
              >
                No courses in this tab.
              </div>
            ) : (
              <div className="me-learn-course-grid">
                {filteredCourseraCourses.map((cc) => (
                  <div
                    key={cc.id}
                    data-testid={`coursera-card-${cc.id}`}
                    className="me-learn-course-card"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCourseraCourseId(cc.id);
                        setHighlightedCourseraLessonId(cc.nextLessonId ?? null);
                      }}
                      className="me-learn-course-select"
                    >
                      <div className="me-learn-course-image">
                        <MeIcon name="learn" size={32} color="var(--accent-learn)" />
                      </div>
                      <div className="me-learn-course-body">
                        <div className="me-learn-course-meta">
                          <span style={{ color: 'var(--accent-learn)', fontWeight: 700 }}>
                            COURSERA{cc.instructor ? ` · ${cc.instructor}` : ''}
                          </span>
                          {cc.nextScheduledDateLocal && <span>{cc.nextScheduledDateLocal}</span>}
                        </div>
                        <h3 className="me-learn-course-title" title={cc.title}>{cc.title}</h3>
                        <div className="me-learn-course-pace">
                          {cc.totalLessonsCount === 0
                            ? 'Curriculum not added yet'
                            : cc.modules.length + ' ' + (cc.modules.length === 1 ? 'module' : 'modules') + ' · ' + cc.totalLessonsCount + ' ' + (cc.totalLessonsCount === 1 ? 'lesson' : 'lessons')}
                        </div>
                        <div className="me-learn-course-progress-label">
                          <span>{cc.totalLessonsCount === 0 ? 'Ready for curriculum' : cc.completedLessonsCount + '/' + cc.totalLessonsCount + ' completed'}</span>
                          <strong>{cc.totalLessonsCount === 0 ? '—' : cc.progressPercent + '%'}</strong>
                        </div>
                        <div
                          style={{
                            height: '6px',
                            borderRadius: '999px',
                            background: 'var(--surface-sunken)',
                            overflow: 'hidden',
                            marginTop: '2px',
                          }}
                        >
                          <div
                            style={{
                              height: '100%',
                              width: `${Math.min(100, cc.progressPercent)}%`,
                              background: cc.progressPercent >= 100 ? 'var(--me-mineral)' : 'var(--me-cobalt)',
                            }}
                          />
                        </div>
                        <div className="me-learn-course-duration">
                          {cc.totalLessonsCount === 0
                            ? 'Import an outline to begin'
                            : cc.remainingEstimatedMinutes > 0
                              ? `${cc.remainingEstimatedMinutes}m remaining`
                              : 'Self-reported progress'}
                        </div>
                      </div>
                    </button>

                    <div className="me-learn-course-actions">
                      <MeButton
                        variant="learn"
                        size="sm"
                        onClick={() => {
                          setSelectedCourseraCourseId(cc.id);
                          setHighlightedCourseraLessonId(cc.nextLessonId ?? null);
                        }}
                      >
                        Open Course
                      </MeButton>
                      <button
                        type="button"
                        onClick={() => void openExternalUrl(cc.canonicalUrl)}
                        className="type-caption"
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--ink-secondary)',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Coursera ↗
                      </button>
                    </div>
                  </div>
                ))}
                {filteredCourses.map((c) => {
                  const isRepair = needsCourseRepair(c);
                  const slot=courseDashboardSlot(c,clockNow);
                  const target=slot.completedSession??slot.session;
                  const res = resolveLearningAction(c,slot.completedSession?.id);
                  const shortName = getCourseDisplayTitle(c);
                  return (
                    <div
                      key={c.id}
                      data-testid={`course-card-${c.id}`}
                      className="me-learn-course-card"
                      data-selected={heroTarget?.course.id===c.id}
                      data-repair={isRepair}
                    >
                      <button
                        type="button"
                        aria-pressed={heroTarget?.course.id===c.id}
                        onClick={() => (isRepair ? setRepairTarget(c) : setHeroSelectionId(c.id))}
                        className="me-learn-course-select"
                      >
                        <div className="me-learn-course-image">
                          <MeIcon name="learn" size={32} color="var(--ink-muted)" />
                          {c.thumbnailUrl && (
                            <img
                              src={c.thumbnailUrl}
                              alt=""
                              loading="lazy"
                              onError={(event) => { event.currentTarget.style.display = 'none'; }}
                            />
                          )}
                        </div>
                        <div className="me-learn-course-body">
                          <div className="me-learn-course-meta" style={{ color: isRepair ? 'var(--accent-action)' : undefined }}>
                            <span>{c.channelName}</span>
                            {target && <span>{new Intl.DateTimeFormat('en-US',{timeZone:c.timezoneId,hour:'numeric',minute:'2-digit',hour12:true}).format(new Date(target.scheduledStartUtc))}</span>}
                          </div>
                          <h3 className="me-learn-course-title" title={shortName}>{shortName}</h3>
                          <div className="me-learn-course-pace">
                            {c.dailyTargetMinutes}m study · {c.examDurationMinutes ?? 15}m exam
                          </div>
                          <div className="me-learn-course-progress-label">
                            <span>{c.completedSessionsCount}/{c.totalSessionsCount} sessions</span>
                            <strong>{Math.round(Math.max(0, Math.min(100, c.completionPercent)))}%</strong>
                          </div>
                          <div
                            style={{
                              height: '6px',
                              borderRadius: '999px',
                              background: 'var(--surface-sunken)',
                              overflow: 'hidden',
                              marginTop: '2px',
                            }}
                          >
                            <div
                              style={{
                                height: '100%',
                                width: `${Math.min(100, c.completionPercent)}%`,
                                background: isRepair
                                  ? 'var(--me-vermilion)'
                                  : c.status === 'completed'
                                    ? 'var(--me-mineral)'
                                    : 'var(--me-cobalt)',
                              }}
                            />
                          </div>
                          <div className="me-learn-course-duration">{formatHumanDuration(c.totalDurationSec)} total</div>
                        </div>
                      </button>

                      <div className="me-learn-course-actions">
                        <MeButton
                          variant={isRepair ? 'primary' : slot.completedToday||c.status==='completed'?'complete':'learn'}
                          size="sm"
                          onClick={() => openResolution(c,undefined,res.sessionId)}
                        >
                          {slot.completedToday||c.status==='completed'?'Completed':res.primaryLabel}
                        </MeButton>
                        <button
                          type="button"
                          onClick={() => (isRepair ? setRepairTarget(c) : setSelectedCourseId(c.id))}
                          className="type-caption"
                          style={{
                            border: 'none',
                            background: 'transparent',
                            color: 'var(--ink-secondary)',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          Course plan →
                        </button>
                      </div>
                    </div>
                  );
                })}

                {filteredCourseraCourses.map((cc) => (
                  <div
                    key={cc.id}
                    data-testid={`coursera-card-${cc.id}`}
                    className="me-learn-course-card"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCourseraCourseId(cc.id);
                        setHighlightedCourseraLessonId(cc.nextLessonId ?? null);
                      }}
                      className="me-learn-course-select"
                    >
                      <div className="me-learn-course-image">
                        <MeIcon name="learn" size={32} color="var(--accent-learn)" />
                      </div>
                      <div className="me-learn-course-body">
                        <div className="me-learn-course-meta">
                          <span style={{ color: 'var(--accent-learn)', fontWeight: 700 }}>
                            COURSERA{cc.instructor ? ` · ${cc.instructor}` : ''}
                          </span>
                          {cc.nextScheduledDateLocal && <span>{cc.nextScheduledDateLocal}</span>}
                        </div>
                        <h3 className="me-learn-course-title" title={cc.title}>{cc.title}</h3>
                        <div className="me-learn-course-pace">
                          {cc.modules.length} {cc.modules.length === 1 ? 'module' : 'modules'} · {cc.totalLessonsCount} {cc.totalLessonsCount === 1 ? 'lesson' : 'lessons'}
                        </div>
                        <div className="me-learn-course-progress-label">
                          <span>{cc.completedLessonsCount}/{cc.totalLessonsCount} completed</span>
                          <strong>{cc.progressPercent}%</strong>
                        </div>
                        <div
                          style={{
                            height: '6px',
                            borderRadius: '999px',
                            background: 'var(--surface-sunken)',
                            overflow: 'hidden',
                            marginTop: '2px',
                          }}
                        >
                          <div
                            style={{
                              height: '100%',
                              width: `${Math.min(100, cc.progressPercent)}%`,
                              background: cc.progressPercent >= 100 ? 'var(--me-mineral)' : 'var(--me-cobalt)',
                            }}
                          />
                        </div>
                        <div className="me-learn-course-duration">
                          {cc.remainingEstimatedMinutes > 0
                            ? `${cc.remainingEstimatedMinutes}m remaining`
                            : 'Self-reported progress'}
                        </div>
                      </div>
                    </button>

                    <div className="me-learn-course-actions">
                      <MeButton
                        variant="learn"
                        size="sm"
                        onClick={() => {
                          setSelectedCourseraCourseId(cc.id);
                          setHighlightedCourseraLessonId(cc.nextLessonId ?? null);
                        }}
                      >
                        Open Course
                      </MeButton>
                      <button
                        type="button"
                        onClick={() => void openExternalUrl(cc.canonicalUrl)}
                        className="type-caption"
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--ink-secondary)',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Coursera ↗
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>


        </>
      )}

      <AddCourseModal
        open={addModalOpen}
        existingCourses={courses}
        existingCourseraCourses={courseraCourses}
        onClose={() => setAddModalOpen(false)}
        onOpenLearningSettings={onOpenLearningSettings}
        onCourseraCreated={(created) => {
          setAddModalOpen(false);
          setCourseraCourses((prev) => [created, ...prev]);
          setSelectedCourseraCourseId(created.id);
          onNotify?.(
            'learning',
            'Coursera course added.',
            `${created.title} · ${created.modules.length} modules saved locally.`,
            { dedupeKey: `coursera:created:${created.id}`, durationMs: 4200 }
          );
          void refreshData();
        }}
        onCreated={(created) => {
          setAddModalOpen(false);
          setCourses((prev) => [created, ...prev]);
          setSelectedCourseId(created.id);
          onNotify?.(
            'learning',
            'Course scheduled.',
            `${getCourseDisplayTitle(created)} · ${created.totalSessionsCount} sessions ready.`,
            { dedupeKey: `course:created:${created.id}`, durationMs: 4200 }
          );
          void refreshData();
        }}
      />

      <CourseRepairModal
        open={Boolean(repairTarget)}
        course={repairTarget}
        onClose={() => setRepairTarget(null)}
        onRepaired={(repaired) => {
          setCourses((prev) => prev.map((c) => (c.id === repaired.id ? repaired : c)));
          onNotify?.(
            'success',
            'Course verified & repaired.',
            `${getCourseDisplayTitle(repaired)} rebuilt (${repaired.totalSessionsCount} sessions).`,
            { dedupeKey: `course:repaired:${repaired.id}`, durationMs: 4000 }
          );
          void refreshData();
        }}
      />
    </div>
  );
};
