import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CourseStatus,
  ExamResultRecord,
  LearningCourseAggregate,
  ScheduledLearningSession,
  TodayLearningOverview,
} from '@me/contracts';
import {
  computeAuthoritativeResumePoint,
  formatDisplayDate,
  formatHumanDuration,
  formatSecondsClock,
  getCourseDisplayTitle,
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

export interface LearnWorkspaceProps {
  readonly requestedCourseId?: string | null;
  readonly requestedSessionId?: string | null;
  readonly resetHomeNonce?: number;
  readonly onConsumeNavigationRequest?: () => void;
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
  requestedCourseId,
  requestedSessionId,
  resetHomeNonce = 0,
  onConsumeNavigationRequest,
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

  const [filterTab, setFilterTab] = useState<LearnFilterTab>('active');
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [repairTarget, setRepairTarget] = useState<LearningCourseAggregate | null>(null);

  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);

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
      onOverviewRefreshed?.(todayOv);
    } catch (err) {
      setLoadError(toUserFriendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [onOverviewRefreshed]);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  useEffect(() => {
    if (!requestedCourseId && !requestedSessionId) return;
    if (loading) return;
    if (requestedCourseId) {
      setSelectedCourseId(requestedCourseId);
    }
    if (requestedSessionId) {
      setActiveSessionId(requestedSessionId);
    }
    onConsumeNavigationRequest?.();
  }, [loading, onConsumeNavigationRequest, requestedCourseId, requestedSessionId]);

  const prevResetNonceRef = useRef(resetHomeNonce);
  useEffect(() => {
    if (resetHomeNonce > 0 && prevResetNonceRef.current !== resetHomeNonce) {
      prevResetNonceRef.current = resetHomeNonce;
      setActiveSessionId(null);
      setSelectedCourseId(null);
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

  const filteredCourses = useMemo(() => {
    if (filterTab === 'repair_required') {
      return repairCourses;
    }
    return courses.filter((c) => !needsCourseRepair(c) && c.status === filterTab);
  }, [courses, filterTab, repairCourses]);

  const continueTarget = useMemo(() => {
    if (!overview?.nextCourseId || !overview.nextSessionId) return null;
    const c = courses.find((x) => x.id === overview.nextCourseId && !needsCourseRepair(x));
    const s = c?.sessions.find((x) => x.id === overview.nextSessionId);
    if (!c || !s) return null;
    return { course: c, session: s };
  }, [courses, overview]);

  // Player Sub-view
  if (selectedCourse && activeSession) {
    return (
      <>
        <LearningPlayerView
          course={selectedCourse}
          session={activeSession}
          onBackToCourse={() => {
            setActiveSessionId(null);
            onPlayingStateChange?.(false);
            void refreshData();
          }}
          onPlayingStateChange={onPlayingStateChange}
          onExamStateChange={onExamStateChange}
          onExamResultRecorded={onExamResultRecorded}
          onRequestRepair={(c) => setRepairTarget(c)}
          onSessionUpdated={async () => {
            await refreshData();
          }}
          onSessionCompleted={(outcome) => {
            onCancelCourseNotifications?.(selectedCourse.id);
            onAwardLearningXp?.(outcome, selectedCourse.title);
            onNotify?.(
              'achievement',
              outcome.courseCompleted ? 'Course completed.' : 'Learning session completed.',
              `${selectedCourse.title} · ${outcome.sourceCoveragePercent}% verified (+${outcome.xpEligibleMinutes} XP).`,
              { dedupeKey: `learn_complete:${outcome.sessionId}`, durationMs: 4200 }
            );
          }}
          onOpenNextSession={(nextId) => {
            setActiveSessionId(nextId);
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
              `${repaired.title} rebuilt (${repaired.totalSessionsCount} sessions).`,
              { dedupeKey: `course:repaired:${repaired.id}`, durationMs: 4000 }
            );
            void refreshData();
          }}
        />
      </>
    );
  }

  // Course Detail Sub-view
  if (selectedCourse) {
    return (
      <>
        <CourseDetailView
          course={selectedCourse}
          onBack={() => {
            setSelectedCourseId(null);
            void refreshData();
          }}
          onOpenSession={(sess) => setActiveSessionId(sess.id)}
          onRequestRepair={(c) => setRepairTarget(c)}
          onCourseChanged={async (updated) => {
            const fresh = await getCourseAggregate(updated.id);
            if (fresh.status === 'paused' || fresh.status === 'archived') {
              onCancelCourseNotifications?.(fresh.id);
            }
            setCourses((prev) => prev.map((c) => (c.id === fresh.id ? fresh : c)));
            const ov = await getTodayLearningOverview();
            setOverview(ov);
            onOverviewRefreshed?.(ov);
          }}
          onCourseDeleted={async (id, title) => {
            onCancelCourseNotifications?.(id);
            setSelectedCourseId(null);
            setActiveSessionId(null);
            setCourses((prev) => prev.filter((c) => c.id !== id));
            const ov = await getTodayLearningOverview();
            setOverview(ov);
            onOverviewRefreshed?.(ov);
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
              `${repaired.title} rebuilt (${repaired.totalSessionsCount} sessions).`,
              { dedupeKey: `course:repaired:${repaired.id}`, durationMs: 4000 }
            );
            void refreshData();
          }}
        />
      </>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Decluttered Clean Masthead */}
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
            style={{ margin: 0, fontSize: 'clamp(2rem, 3.2vw, 2.8rem)', color: 'var(--ink-primary)' }}
          >
            LEARN.
          </h1>
          <p className="type-caption" style={{ margin: '6px 0 0', color: 'var(--ink-secondary)' }}>
            Structured YouTube study plans and verified daily progress.
          </p>
        </div>

        <MeButton
          variant="learn"
          icon="add"
          data-testid="learn-add-course-btn"
          onClick={() => setAddModalOpen(true)}
        >
          Add Course
        </MeButton>
      </header>

      {/* Repair Required Alert Strip */}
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
            {repairCourses.length}{' '}
            {repairCourses.length === 1 ? 'course needs' : 'courses need'} duration verification before study can resume.
          </span>
          <MeButton
            variant="secondary"
            size="sm"
            data-testid="learn-repair-first-btn"
            onClick={() => setRepairTarget(repairCourses[0])}
          >
            Repair {repairCourses[0].title.slice(0, 26)}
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
            border: '1px solid rgba(255, 89, 52, 0.35)',
            fontSize: '0.88rem',
          }}
        >
          {loadError}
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
          Loading your learning plans...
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
            Turn any YouTube video or playlist into a structured daily syllabus.
          </h2>
          <p style={{ margin: 0, maxWidth: '580px', color: 'var(--ink-secondary)', fontSize: '0.94rem', lineHeight: 1.55 }}>
            Paste a YouTube link, choose your daily study commitment or finish date, and resume right where you paused.
          </p>
          <MeButton variant="learn" icon="add" onClick={() => setAddModalOpen(true)}>
            Add Your First Course
          </MeButton>
        </div>
      ) : (
        <>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
              gap: '20px',
              alignItems: 'stretch',
            }}
          >
            {continueTarget ? (() => {
              const authResume = computeAuthoritativeResumePoint(continueTarget.course);
              const isExamReady =
                continueTarget.session.state === 'exam_ready' ||
                continueTarget.session.state === 'exam_active' ||
                continueTarget.session.assessmentStatus === 'ready';
              return (
                <div
                  style={{
                    padding: '24px',
                    borderRadius: 'var(--radius-major)',
                    background: 'var(--me-cobalt)',
                    color: '#FFFFFF',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '16px',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div className="type-kicker" style={{ color: 'rgba(255,255,255,0.82)' }}>
                      {isExamReady ? 'EXAM READY' : 'CONTINUE LEARNING'} · SESSION{' '}
                      {String(continueTarget.session.sessionNumber).padStart(2, '0')} OF{' '}
                      {String(continueTarget.course.totalSessionsCount).padStart(2, '0')}
                    </div>
                    <h2 className="type-title" style={{ margin: 0, fontSize: '1.42rem', color: '#FFFFFF' }}>
                      {getCourseDisplayTitle(continueTarget.course)}
                    </h2>
                    <div style={{ fontSize: '0.92rem', color: 'rgba(255,255,255,0.9)' }}>
                      {continueTarget.session.title}
                    </div>
                    <div className="type-mono" style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.8)' }}>
                      {formatDisplayDate(continueTarget.session.scheduledDateLocal)} · {continueTarget.course.preferredStartTimeLocal} ·{' '}
                      {isExamReady
                        ? '30Q Grounded Exam Ready (15m)'
                        : authResume.positionSec > (continueTarget.session.segments[0]?.startSec ?? 0)
                          ? `Resume at ${formatSecondsClock(authResume.positionSec)}`
                          : `${continueTarget.course.dailyTargetMinutes}m study + ${continueTarget.course.examDurationMinutes ?? 15}m exam`}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      data-testid="hero-start-session-btn"
                      onClick={() => {
                        setSelectedCourseId(continueTarget.course.id);
                        setActiveSessionId(continueTarget.session.id);
                      }}
                      style={{
                        padding: '10px 18px',
                        borderRadius: '12px',
                        border: 'none',
                        background: '#FFFFFF',
                        color: '#111111',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      {isExamReady
                        ? 'Start 15m Exam'
                        : authResume.positionSec > (continueTarget.session.segments[0]?.startSec ?? 0)
                          ? 'Resume Learning'
                          : 'Continue Learning'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedCourseId(continueTarget.course.id)}
                      style={{
                        padding: '10px 16px',
                        borderRadius: '12px',
                        border: '1px solid rgba(255,255,255,0.35)',
                        background: 'transparent',
                        color: '#FFFFFF',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Syllabus
                    </button>
                  </div>
                </div>
              );
            })() : (
              <div
                style={{
                  padding: '24px',
                  borderRadius: 'var(--radius-major)',
                  background: 'var(--surface-elevated)',
                  border: '1px solid var(--border-hairline)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '12px',
                }}
              >
                <div className="type-kicker" style={{ color: 'var(--accent-complete)' }}>
                  {repairCourses.length > 0 ? 'VERIFICATION NEEDED' : 'SYLLABUS CLEAR'}
                </div>
                <div className="type-title" style={{ fontSize: '1.25rem' }}>
                  {repairCourses.length > 0
                    ? 'Verify pending course durations to continue.'
                    : 'All active sessions are complete or paused.'}
                </div>
                <MeButton
                  variant="learn"
                  size="sm"
                  icon="add"
                  onClick={() => (repairCourses.length > 0 ? setRepairTarget(repairCourses[0]) : setAddModalOpen(true))}
                >
                  {repairCourses.length > 0 ? 'Verify & Repair Course' : 'Add Another Course'}
                </MeButton>
              </div>
            )}

            {overview && (
              <div
                style={{
                  padding: '22px',
                  borderRadius: 'var(--radius-major)',
                  background: 'var(--surface-elevated)',
                  border: '1px solid var(--border-hairline)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '16px',
                }}
              >
                <div className="type-kicker" style={{ color: 'var(--ink-muted)' }}>
                  WEEKLY STUDY CADENCE
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '10px' }}>
                  <div>
                    <div className="type-title" style={{ fontSize: '1.35rem' }}>
                      {Math.round(overview.stats.totalVerifiedLearningSec / 60)}m
                    </div>
                    <div className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                      Verified Study
                    </div>
                  </div>
                  <div>
                    <div className="type-title" style={{ fontSize: '1.35rem' }}>
                      {overview.stats.completedSessionsCount}
                    </div>
                    <div className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                      Sessions Done
                    </div>
                  </div>
                  <div>
                    <div className="type-title" style={{ fontSize: '1.35rem' }}>
                      {overview.stats.activeCoursesCount}
                    </div>
                    <div className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                      Active Courses
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'flex-end', gap: '6px', height: '48px' }}>
                  {overview.stats.weeklyActivityMinutes.map((pt) => {
                    const maxM = Math.max(
                      15,
                      ...overview.stats.weeklyActivityMinutes.map((x) => x.minutes)
                    );
                    const pct = Math.max(8, Math.round((pt.minutes / maxM) * 100));
                    return (
                      <div
                        key={pt.dateLocal}
                        title={`${formatDisplayDate(pt.dateLocal)}: ${pt.minutes} min`}
                        style={{
                          flex: 1,
                          height: '100%',
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'flex-end',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                      >
                        <div
                          style={{
                            width: '100%',
                            height: `${pt.minutes > 0 ? pct : 12}%`,
                            borderRadius: '4px',
                            background:
                              pt.minutes > 0 ? 'var(--me-cobalt)' : 'var(--border-hairline)',
                          }}
                        />
                        <span className="type-mono" style={{ fontSize: '0.62rem', color: 'var(--ink-muted)' }}>
                          {pt.dateLocal.slice(8)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Filter Tabs */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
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
                    onClick={() => setFilterTab(tab.id)}
                    style={{
                      padding: '7px 14px',
                      borderRadius: '10px',
                      border: active
                        ? '1px solid var(--me-cobalt)'
                        : '1px solid var(--border-hairline)',
                      background: active ? 'var(--notif-tint-cobalt)' : 'var(--surface-elevated)',
                      color: active ? 'var(--accent-learn)' : 'var(--ink-secondary)',
                      fontWeight: 700,
                      fontSize: '0.84rem',
                      cursor: 'pointer',
                    }}
                  >
                    {tab.label} ({tab.count})
                  </button>
                );
              })}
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
                No courses in this view.
              </div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                  gap: '16px',
                }}
              >
                {filteredCourses.map((c) => {
                  const isRepair = needsCourseRepair(c);
                  const auth = computeAuthoritativeResumePoint(c);
                  const nextSess = auth.session;
                  const shortName = getCourseDisplayTitle(c);
                  const isExamWaiting =
                    nextSess?.state === 'exam_ready' ||
                    nextSess?.state === 'exam_active' ||
                    nextSess?.assessmentStatus === 'ready';
                  return (
                    <button
                      key={c.id}
                      type="button"
                      data-testid={`course-card-${c.id}`}
                      onClick={() => {
                        if (isRepair) setRepairTarget(c);
                        else setSelectedCourseId(c.id);
                      }}
                      style={{
                        padding: '18px',
                        borderRadius: 'var(--radius-secondary)',
                        background: 'var(--surface-elevated)',
                        border: isRepair
                          ? '1px solid rgba(255, 89, 52, 0.45)'
                          : '1px solid var(--border-hairline)',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        gap: '12px',
                        textAlign: 'left',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%' }}>
                        <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                          {c.thumbnailUrl && (
                            <img
                              src={c.thumbnailUrl}
                              alt={shortName}
                              style={{
                                width: 68,
                                height: 38,
                                borderRadius: '8px',
                                objectFit: 'cover',
                                flexShrink: 0,
                              }}
                            />
                          )}
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="type-kicker" style={{ color: isRepair ? 'var(--me-vermilion)' : isExamWaiting ? 'var(--accent-complete)' : 'var(--ink-muted)' }}>
                              {c.channelName} · {isRepair ? 'NEEDS REPAIR' : isExamWaiting ? 'EXAM READY' : `${c.dailyTargetMinutes}M + ${c.examDurationMinutes ?? 15}M`}
                            </div>
                            <h3 className="type-title" style={{ margin: '2px 0 0', fontSize: '1.05rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {shortName}
                            </h3>
                          </div>
                        </div>

                        <div className="type-mono" style={{ fontSize: '0.75rem', color: 'var(--ink-secondary)' }}>
                          {c.completedSessionsCount}/{c.totalSessionsCount} sessions · {formatHumanDuration(c.totalDurationSec)}
                        </div>

                        <div
                          style={{
                            height: '5px',
                            borderRadius: '999px',
                            background: 'var(--surface-sunken)',
                            overflow: 'hidden',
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

                      <div className="type-caption" style={{ color: isRepair ? 'var(--me-vermilion)' : 'var(--accent-learn)', fontWeight: 700, fontSize: '0.8rem' }}>
                        {isRepair
                          ? 'Verify & Repair →'
                          : isExamWaiting
                            ? 'Open Course · Exam Ready →'
                            : nextSess
                              ? `Session ${String(nextSess.sessionNumber).padStart(2, '0')} · ${auth.positionSec > (nextSess.segments[0]?.startSec ?? 0) ? `Resume ${formatSecondsClock(auth.positionSec)}` : 'Open →'}`
                              : 'Completed · Open →'}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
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
