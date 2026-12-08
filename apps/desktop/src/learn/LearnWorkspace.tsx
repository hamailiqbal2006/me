import { formatStudyTime12h, courseDashboardSlot, orderDashboardCourses } from '@me/learn';
import './learnStudio.css';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CourseStatus,
  ExamResultRecord,
  LearningCourseAggregate,
  ScheduledLearningSession,
  TodayLearningOverview,
} from '@me/contracts';
import {
  formatDisplayDate,
  formatHumanDuration,
  getCourseDisplayTitle,
  resolveLearningAction,
} from '@me/learn';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { MeIcon } from '../icons/MeIcon';
import { AddCourseModal } from './AddCourseModal';
import { CourseDetailView } from './CourseDetailView';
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
import { ExamPracticeLab } from './ExamPracticeLab';

export interface LearnNavigationRequest {
  readonly requestId: string;
  readonly courseId: string;
  readonly sessionId?: string;
  readonly preferView?: 'player' | 'exam' | 'course';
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
  onPlayingStateChange,
  onExamStateChange,
  onExamResultRecorded,
}) => {
  const [courses, setCourses] = useState<LearningCourseAggregate[]>([]);
  const [overview, setOverview] = useState<TodayLearningOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [deepLinkNotice, setDeepLinkNotice] = useState<string | null>(null);

  const [filterTab, setFilterTab] = useState<LearnFilterTab>('active');
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [examLabOpen, setExamLabOpen] = useState(false);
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
      setCourses(courseList);
      setOverview(todayOv);
      setLoadError(null);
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

    setExamLabOpen(false);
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
    navigationRequest,
    requestedCourseId,
    requestedSessionId,
    onConsumeNavigationRequest,
  ]);

  const prevResetNonceRef = useRef(resetHomeNonce);
  useEffect(() => {
    if (resetHomeNonce > 0 && prevResetNonceRef.current !== resetHomeNonce) {
      prevResetNonceRef.current = resetHomeNonce;
      setExamLabOpen(false);
      setHeroSelectionId(null);
      setActiveSessionId(null);
      setSelectedCourseId(null);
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
    const todayCompleted=slot.completedToday;
    const completedSession=todayCompleted?course.sessions.filter(s=>s.state==='completed'&&s.scheduledDateLocal===new Intl.DateTimeFormat('en-CA',{timeZone:course.timezoneId,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(clockNow))).at(-1):undefined;
    const session=completedSession??slot.session;
    return {course,slot,session,resolution:resolveLearningAction(course,session?.id),selected:Boolean(heroSelectionId)};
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

  if (import.meta.env.DEV && examLabOpen) return <ExamPracticeLab courses={courses} onClose={() => setExamLabOpen(false)} />;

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
    <div className="me-learn-dashboard" style={{ display: 'flex', flexDirection: 'column', gap: '26px', maxWidth: '1080px' }}>
      {/* Region 1: Clean Masthead */}
      <header
        style={{
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          gap: '16px',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <h1
            className="type-wordmark"
            style={{ margin: 0, fontSize: 'clamp(2.1rem, 3.4vw, 2.9rem)', color: 'var(--ink-primary)' }}
          >
            LEARN.
          </h1>
          <p className="type-caption" style={{ margin: '6px 0 0', color: 'var(--ink-secondary)' }}>
            Daily YouTube learning blocks and grounded recall exams.
          </p>
        </div>

        <div style={{display:'flex', gap:8, flexWrap:'wrap'}}>
        {import.meta.env.DEV && <MeButton variant="secondary" onClick={() => setExamLabOpen(true)}>Exam Lab (Dev)</MeButton>}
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
      ) : courses.length === 0 ? (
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
            Turn any YouTube lecture or playlist into a daily course.
          </h2>
          <p style={{ margin: 0, maxWidth: '560px', color: 'var(--ink-secondary)', fontSize: '0.94rem', lineHeight: 1.55 }}>
            Study 30+ minutes a day inside ME., take a grounded 15-minute recall exam, and pick up cleanly right where you stopped.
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
              style={{
                padding: 'clamp(22px, 2.5vw, 30px)',
                borderRadius: 'var(--radius-major)',
                background: 'var(--me-cobalt)',
                color: '#FFFFFF',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-end',
                gap: '20px',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', minWidth: '240px', flex: '1 1 360px' }}>
                <div className="type-kicker" style={{ color: 'rgba(255,255,255,0.84)' }}>
                  {heroTarget.selected?'SELECTED':heroTarget.slot.rank===0?'NOW':heroTarget.slot.rank===3?'OVERDUE':'UP NEXT'} · {heroTarget.session?new Intl.DateTimeFormat('en-US',{timeZone:heroTarget.course.timezoneId,hour:'numeric',minute:'2-digit',hour12:true}).format(new Date(heroTarget.session.scheduledStartUtc)):formatStudyTime12h(heroTarget.course.preferredStartTimeLocal)}
                </div>
                <h2 className="type-wordmark" style={{ margin: 0, fontSize: 'clamp(1.6rem, 2.6vw, 2.2rem)', color: '#FFFFFF' }}>
                  {heroTarget.resolution.displayTitle}
                </h2>
                <div style={{ fontSize: '0.94rem', color: 'rgba(255,255,255,0.9)' }}>
                  {heroTarget.resolution.secondaryLabel}
                </div>
              </div>

              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  data-testid="hero-start-session-btn"
                  onClick={() => openResolution(heroTarget.course,undefined,heroTarget.session?.id)}
                  style={{
                    padding: '11px 22px',
                    borderRadius: '12px',
                    border: 'none',
                    background: heroTarget.slot.completedToday?'#6F9D83':'#FFFFFF',
                    color: '#111111',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {heroTarget.slot.completedToday?'Completed':heroTarget.resolution.primaryLabel}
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
                  ALL CAUGHT UP
                </div>
                <div className="type-title" style={{ fontSize: '1.2rem', marginTop: '4px' }}>
                  All active course sessions are finished or paused.
                </div>
              </div>
              <MeButton variant="learn" size="sm" icon="add" onClick={() => setAddModalOpen(true)}>
                Add Course
              </MeButton>
            </div>
          )}

          {/* Region 3: Your courses. */}
          <section style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <h2 className="type-title" style={{ margin: 0, fontSize: '1.2rem' }}>
                Your courses.
              </h2>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {(
                  [
                    { id: 'active', label: 'Active', count: courses.filter((c) => !needsCourseRepair(c) && c.status === 'active').length },
                    ...(repairCourses.length > 0
                      ? [{ id: 'repair_required' as const, label: 'Needs Repair', count: repairCourses.length }]
                      : []),
                    { id: 'completed', label: 'Completed', count: courses.filter((c) => !needsCourseRepair(c) && c.status === 'completed').length },
                    { id: 'paused', label: 'Paused', count: courses.filter((c) => !needsCourseRepair(c) && c.status === 'paused').length },
                    { id: 'archived', label: 'Archived', count: courses.filter((c) => !needsCourseRepair(c) && c.status === 'archived').length },
                  ] as const
                ).map((tab) => {
                  const active = filterTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {setFilterTab(tab.id);setHeroSelectionId(null);}}
                      style={{
                        padding: '6px 13px',
                        borderRadius: '10px',
                        border: active
                          ? '1px solid var(--me-cobalt)'
                          : '1px solid var(--border-hairline)',
                        background: active ? 'var(--notif-tint-cobalt)' : 'var(--surface-elevated)',
                        color: active ? 'var(--accent-learn)' : 'var(--ink-secondary)',
                        fontWeight: 700,
                        fontSize: '0.82rem',
                        cursor: 'pointer',
                      }}
                    >
                      {tab.label} ({tab.count})
                    </button>
                  );
                })}
              </div>
            </div>

            {filteredCourses.length === 0 ? (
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
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))',
                  gap: '16px',
                }}
              >
                {filteredCourses.map((c) => {
                  const isRepair = needsCourseRepair(c);
                  const slot=courseDashboardSlot(c,clockNow);
                  const today=new Intl.DateTimeFormat('en-CA',{timeZone:c.timezoneId,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(clockNow));
                  const completed=slot.completedToday?c.sessions.filter(s=>s.state==='completed'&&s.scheduledDateLocal===today).at(-1):undefined;
                  const target=completed??slot.session;
                  const res = resolveLearningAction(c,target?.id);
                  const shortName = getCourseDisplayTitle(c);
                  return (
                    <div
                      key={c.id}
                      data-testid={`course-card-${c.id}`}
                      style={{
                        borderRadius: 'var(--radius-major)',
                        background: 'var(--surface-elevated)',
                        border: isRepair
                          ? '1px solid rgba(255, 89, 52, 0.45)'
                          : heroTarget?.course.id===c.id?'2px solid var(--accent-learn)':'1px solid var(--border-hairline)',
                        overflow: 'hidden',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                      }}
                    >
                      <button
                        type="button"
                        aria-pressed={heroTarget?.course.id===c.id}
                        onClick={() => (isRepair ? setRepairTarget(c) : setHeroSelectionId(c.id))}
                        style={{
                          padding: 0,
                          border: 'none',
                          background: 'transparent',
                          textAlign: 'left',
                          cursor: 'pointer',
                          color: 'inherit',
                          display: 'flex',
                          flexDirection: 'column',
                        }}
                      >
                        {c.thumbnailUrl && (
                          <div style={{ width: '100%', aspectRatio: '16 / 9', overflow: 'hidden', background: '#0E0E0E' }}>
                            <img
                              src={c.thumbnailUrl}
                              alt={shortName}
                              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                            />
                          </div>
                        )}
                        <div style={{ padding: '16px 18px 10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                          <div className="type-kicker" style={{ color: isRepair ? 'var(--me-vermilion)' : 'var(--ink-muted)' }}>
                            {target?new Intl.DateTimeFormat('en-US',{timeZone:c.timezoneId,hour:'numeric',minute:'2-digit',hour12:true}).format(new Date(target.scheduledStartUtc))+' · ':''}{c.channelName} · {c.dailyTargetMinutes}M + {c.examDurationMinutes ?? 15}M EXAM
                          </div>
                          <h3 className="type-title" style={{ margin: 0, fontSize: '1.12rem', lineHeight: 1.3 }}>
                            {shortName}
                          </h3>
                          <div className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                            {c.completedSessionsCount}/{c.totalSessionsCount} sessions · {formatHumanDuration(c.totalDurationSec)}
                          </div>
                          <div
                            style={{
                              height: '5px',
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
                        </div>
                      </button>

                      <div
                        style={{
                          padding: '10px 18px 16px',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '8px',
                        }}
                      >
                        <MeButton
                          variant={isRepair ? 'primary' : slot.completedToday||c.status==='completed'?'complete':'learn'}
                          size="sm"
                          onClick={() => openResolution(c,undefined,target?.id)}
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
                          Plan →
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Compact Secondary Weekly Study Cadence */}
          {overview && (
            <section
              aria-label="Weekly study cadence"
              style={{
                padding: '16px 20px',
                borderRadius: 'var(--radius-secondary)',
                background: 'var(--surface-elevated)',
                border: '1px solid var(--border-hairline)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '16px',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', gap: '20px', alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="type-kicker" style={{ color: 'var(--ink-muted)' }}>
                  WEEKLY CADENCE
                </span>
                <span className="type-caption">
                  <strong>{Math.round(overview.stats.totalVerifiedLearningSec / 60)}m</strong> verified ·{' '}
                  <strong>{overview.stats.completedSessionsCount}</strong> sessions completed
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: '6px', height: '32px', minWidth: '140px' }}>
                {overview.stats.weeklyActivityMinutes.map((pt) => {
                  const maxM = Math.max(15, ...overview.stats.weeklyActivityMinutes.map((x) => x.minutes));
                  const pct = Math.max(12, Math.round((pt.minutes / maxM) * 100));
                  return (
                    <div
                      key={pt.dateLocal}
                      title={`${formatDisplayDate(pt.dateLocal)}: ${pt.minutes} min`}
                      style={{
                        width: '14px',
                        height: `${pt.minutes > 0 ? pct : 15}%`,
                        borderRadius: '3px',
                        background: pt.minutes > 0 ? 'var(--me-cobalt)' : 'var(--border-hairline)',
                      }}
                    />
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}

      <AddCourseModal
        open={addModalOpen}
        existingCourses={courses}
        onClose={() => setAddModalOpen(false)}
        onOpenLearningSettings={onOpenLearningSettings}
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
