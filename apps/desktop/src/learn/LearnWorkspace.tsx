import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  CourseStatus,
  LearningCourseAggregate,
  ScheduledLearningSession,
  TodayLearningOverview,
} from '@me/contracts';
import { formatSecondsClock } from '@me/learn';
import { MeButton } from '../components/primitives/BrandAndButtons';
import { MeIcon } from '../icons/MeIcon';
import { AddCourseModal } from './AddCourseModal';
import { CourseDetailView } from './CourseDetailView';
import {
  clearYouTubeApiKey,
  type CompleteSessionOutcome,
  getCourseAggregate,
  getLearningStorageStatus,
  getTodayLearningOverview,
  isTauriRuntime,
  type LearningStorageStatus,
  listCourses,
  setYouTubeApiKey,
} from './learningApi';
import { LearningPlayerView } from './LearningPlayerView';

export interface LearnWorkspaceProps {
  readonly requestedCourseId?: string | null;
  readonly requestedSessionId?: string | null;
  readonly onConsumeNavigationRequest?: () => void;
  readonly onNotify?: (
    variant: 'general' | 'learning' | 'achievement',
    title: string,
    detail: string,
    options?: { dedupeKey?: string; persistent?: boolean }
  ) => void;
  readonly onAwardLearningXp?: (outcome: CompleteSessionOutcome, courseTitle: string) => void;
  readonly onOverviewRefreshed?: (overview: TodayLearningOverview) => void;
}

export const LearnWorkspace: React.FC<LearnWorkspaceProps> = ({
  requestedCourseId,
  requestedSessionId,
  onConsumeNavigationRequest,
  onNotify,
  onAwardLearningXp,
  onOverviewRefreshed,
}) => {
  const [courses, setCourses] = useState<LearningCourseAggregate[]>([]);
  const [overview, setOverview] = useState<TodayLearningOverview | null>(null);
  const [storageStatus, setStorageStatus] = useState<LearningStorageStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [filterTab, setFilterTab] = useState<CourseStatus>('active');
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [showKeyConfig, setShowKeyConfig] = useState(false);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [keyBusy, setKeyBusy] = useState(false);

  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);

  const refreshData = useCallback(async () => {
    if (!isTauriRuntime()) {
      setLoading(false);
      setLoadError(
        'Encrypted SQLCipher persistence requires launching inside ME. Desktop (me-desktop).'
      );
      return;
    }
    try {
      const [status, courseList, todayOv] = await Promise.all([
        getLearningStorageStatus(),
        listCourses(),
        getTodayLearningOverview(),
      ]);
      setStorageStatus(status);
      setCourses(courseList);
      setOverview(todayOv);
      setLoadError(null);
      onOverviewRefreshed?.(todayOv);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [onOverviewRefreshed]);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  // Deep-link navigation from Today workspace directly into a course/session player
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

  const selectedCourse = useMemo(
    () => courses.find((c) => c.id === selectedCourseId) ?? null,
    [courses, selectedCourseId]
  );

  const activeSession = useMemo<ScheduledLearningSession | null>(() => {
    if (!selectedCourse || !activeSessionId) return null;
    return selectedCourse.sessions.find((s) => s.id === activeSessionId) ?? null;
  }, [activeSessionId, selectedCourse]);

  const filteredCourses = useMemo(
    () => courses.filter((c) => c.status === filterTab),
    [courses, filterTab]
  );

  const continueTarget = useMemo(() => {
    if (!overview?.nextCourseId || !overview.nextSessionId) return null;
    const c = courses.find((x) => x.id === overview.nextCourseId);
    const s = c?.sessions.find((x) => x.id === overview.nextSessionId);
    if (!c || !s) return null;
    return { course: c, session: s };
  }, [courses, overview]);

  const handleSaveApiKey = async () => {
    if (!apiKeyDraft.trim()) return;
    setKeyBusy(true);
    try {
      const st = await setYouTubeApiKey(apiKeyDraft.trim());
      setStorageStatus(st);
      setApiKeyDraft('');
      setShowKeyConfig(false);
      onNotify?.(
        'learning',
        'YouTube API key sealed.',
        'Stored encrypted via Windows DPAPI for playlist expansion.',
        { persistent: true }
      );
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setKeyBusy(false);
    }
  };

  const handleClearApiKey = async () => {
    setKeyBusy(true);
    try {
      const st = await clearYouTubeApiKey();
      setStorageStatus(st);
      setShowKeyConfig(false);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setKeyBusy(false);
    }
  };

  // Player Sub-view
  if (selectedCourse && activeSession) {
    return (
      <LearningPlayerView
        course={selectedCourse}
        session={activeSession}
        onBackToCourse={() => {
          setActiveSessionId(null);
          void refreshData();
        }}
        onSessionUpdated={async () => {
          await refreshData();
        }}
        onSessionCompleted={(outcome) => {
          onAwardLearningXp?.(outcome, selectedCourse.title);
          onNotify?.(
            'achievement',
            outcome.courseCompleted ? 'Course completed.' : 'Learning session completed.',
            `${selectedCourse.title} · ${outcome.sourceCoveragePercent}% verified coverage (+${outcome.xpEligibleMinutes} XP).`,
            { dedupeKey: `learn_complete:${outcome.sessionId}`, persistent: true }
          );
        }}
        onOpenNextSession={(nextId) => {
          setActiveSessionId(nextId);
          void refreshData();
        }}
      />
    );
  }

  // Course Detail Sub-view
  if (selectedCourse) {
    return (
      <CourseDetailView
        course={selectedCourse}
        onBack={() => {
          setSelectedCourseId(null);
          void refreshData();
        }}
        onOpenSession={(sess) => setActiveSessionId(sess.id)}
        onCourseChanged={async (updated) => {
          const fresh = await getCourseAggregate(updated.id);
          setCourses((prev) => prev.map((c) => (c.id === fresh.id ? fresh : c)));
          const ov = await getTodayLearningOverview();
          setOverview(ov);
          onOverviewRefreshed?.(ov);
        }}
        onCourseDeleted={async (id, title) => {
          setSelectedCourseId(null);
          setActiveSessionId(null);
          setCourses((prev) => prev.filter((c) => c.id !== id));
          const ov = await getTodayLearningOverview();
          setOverview(ov);
          onOverviewRefreshed?.(ov);
          onNotify?.('general', 'Course deleted.', `Removed "${title}" from encrypted storage.`);
        }}
      />
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Workspace Masthead */}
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginTop: '6px' }}>
            <span className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
              YouTube Courses & Scheduled Study Plans
            </span>
            {storageStatus && (
              <span
                className="type-mono"
                title={storageStatus.encryptedCipher}
                style={{
                  fontSize: '0.68rem',
                  padding: '2px 7px',
                  borderRadius: '6px',
                  background: 'var(--surface-elevated)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--ink-muted)',
                }}
              >
                SQLCipher DPAPI
              </span>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
          <MeButton
            variant="secondary"
            size="sm"
            icon="settings"
            onClick={() => setShowKeyConfig((v) => !v)}
          >
            {storageStatus?.apiKeyConfigured ? 'API Key Configured' : 'YouTube API Key'}
          </MeButton>
          <MeButton
            variant="learn"
            icon="add"
            onClick={() => setAddModalOpen(true)}
          >
            Add Course
          </MeButton>
        </div>
      </header>

      {/* Optional YouTube API Key Configuration Drawer */}
      {showKeyConfig && (
        <div
          style={{
            padding: '16px 18px',
            borderRadius: 'var(--radius-secondary)',
            background: 'var(--surface-elevated)',
            border: '1px solid var(--border-strong)',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div className="type-title" style={{ fontSize: '0.98rem' }}>
            Optional YouTube Data API v3 Key (Sealed via Windows DPAPI)
          </div>
          <div style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
            Used strictly from the native Rust backend to expand playlists and inspect video durations automatically. Never exposed to the frontend or stored in plaintext.
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <input
              type="password"
              value={apiKeyDraft}
              onChange={(e) => setApiKeyDraft(e.target.value)}
              placeholder={
                storageStatus?.apiKeyConfigured
                  ? 'Enter new YouTube API v3 key to replace existing sealed key'
                  : 'Paste YouTube Data API v3 key (AIza...)'
              }
              style={{
                flex: '1 1 260px',
                padding: '9px 12px',
                borderRadius: '10px',
                border: '1px solid var(--border-strong)',
                background: 'var(--surface-sunken)',
              }}
            />
            <MeButton
              variant="learn"
              size="sm"
              disabled={!apiKeyDraft.trim() || keyBusy}
              onClick={() => void handleSaveApiKey()}
            >
              Seal Key
            </MeButton>
            {storageStatus?.apiKeyConfigured && (
              <MeButton
                variant="ghost"
                size="sm"
                disabled={keyBusy}
                onClick={() => void handleClearApiKey()}
              >
                Remove Key
              </MeButton>
            )}
          </div>
        </div>
      )}

      {loadError && (
        <div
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
          Unlocking encrypted learning vault...
        </div>
      ) : courses.length === 0 ? (
        /* Authentic Empty State */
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
            Turn any YouTube video or playlist into a calm daily syllabus.
          </h2>
          <p style={{ margin: 0, maxWidth: '580px', color: 'var(--ink-secondary)', fontSize: '0.94rem', lineHeight: 1.55 }}>
            Paste an official YouTube link, choose how many minutes per day you want to commit, and study inside ME. with encrypted local checkpoints.
          </p>
          <MeButton variant="learn" icon="add" onClick={() => setAddModalOpen(true)}>
            Add Your First Course
          </MeButton>
        </div>
      ) : (
        <>
          {/* Hero Continue Learning + Stats Split */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
              gap: '20px',
              alignItems: 'stretch',
            }}
          >
            {/* Hero Continue Learning Cobalt Card */}
            {continueTarget ? (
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
                    CONTINUE LEARNING · SESSION {String(continueTarget.session.sessionNumber).padStart(2, '0')} OF{' '}
                    {String(continueTarget.course.totalSessionsCount).padStart(2, '0')}
                  </div>
                  <h2 className="type-title" style={{ margin: 0, fontSize: '1.42rem', color: '#FFFFFF' }}>
                    {continueTarget.course.title}
                  </h2>
                  <div style={{ fontSize: '0.92rem', color: 'rgba(255,255,255,0.9)' }}>
                    {continueTarget.session.title}
                  </div>
                  <div className="type-mono" style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.78)' }}>
                    {continueTarget.session.scheduledDateLocal} at {continueTarget.course.preferredStartTimeLocal} ·{' '}
                    {continueTarget.course.checkpoints[continueTarget.session.id]
                      ? `Resume at ${formatSecondsClock(continueTarget.course.checkpoints[continueTarget.session.id].positionSec)}`
                      : `Duration ${formatSecondsClock(continueTarget.session.totalDurationSec)}`}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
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
                    {continueTarget.course.checkpoints[continueTarget.session.id]
                      ? 'Resume Session'
                      : 'Start Session'}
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
                    View Syllabus
                  </button>
                </div>
              </div>
            ) : (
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
                  SYLLABUS CLEAR
                </div>
                <div className="type-title" style={{ fontSize: '1.25rem' }}>
                  All active sessions are complete or paused.
                </div>
                <MeButton variant="learn" size="sm" icon="add" onClick={() => setAddModalOpen(true)}>
                  Add Another Course
                </MeButton>
              </div>
            )}

            {/* Real Learning Overview & 7-Day Bars */}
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
                  VERIFIED STUDY TELEMETRY
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '10px' }}>
                  <div>
                    <div className="type-title" style={{ fontSize: '1.35rem' }}>
                      {Math.round(overview.stats.totalVerifiedLearningSec / 60)}m
                    </div>
                    <div className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                      Verified Watched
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

                {/* 7-day miniature study cadence bar strip */}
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
                        title={`${pt.dateLocal}: ${pt.minutes} min`}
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

          {/* Course Collection Filter Tabs */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {(['active', 'completed', 'paused', 'archived'] as const).map((tab) => {
                const count = courses.filter((c) => c.status === tab).length;
                const active = filterTab === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setFilterTab(tab)}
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
                    {tab.charAt(0).toUpperCase() + tab.slice(1)} ({count})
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
                No {filterTab} courses right now.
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
                  const nextSess =
                    c.sessions.find((s) => s.state === 'in_progress' || s.state === 'ready') ??
                    c.sessions.find((s) => s.state !== 'completed');
                  return (
                    <div
                      key={c.id}
                      style={{
                        padding: '18px',
                        borderRadius: 'var(--radius-secondary)',
                        background: 'var(--surface-elevated)',
                        border: '1px solid var(--border-hairline)',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        gap: '14px',
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        <div className="type-kicker" style={{ color: 'var(--ink-muted)' }}>
                          {c.channelName} · {c.dailyTargetMinutes}M/DAY
                        </div>
                        <h3 className="type-title" style={{ margin: 0, fontSize: '1.08rem' }}>
                          {c.title}
                        </h3>
                        <div className="type-mono" style={{ fontSize: '0.76rem', color: 'var(--ink-secondary)' }}>
                          {c.completedSessionsCount}/{c.totalSessionsCount} sessions · {c.completionPercent}% covered
                        </div>
                        <div
                          style={{
                            height: '5px',
                            borderRadius: '999px',
                            background: 'var(--surface-sunken)',
                            overflow: 'hidden',
                            marginTop: '4px',
                          }}
                        >
                          <div
                            style={{
                              height: '100%',
                              width: `${Math.min(100, c.completionPercent)}%`,
                              background:
                                c.status === 'completed' ? 'var(--me-mineral)' : 'var(--me-cobalt)',
                            }}
                          />
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <MeButton
                          variant="secondary"
                          size="sm"
                          onClick={() => setSelectedCourseId(c.id)}
                        >
                          Open Course
                        </MeButton>
                        {nextSess && (
                          <MeButton
                            variant="learn"
                            size="sm"
                            icon="play"
                            onClick={() => {
                              setSelectedCourseId(c.id);
                              setActiveSessionId(nextSess.id);
                            }}
                          >
                            {c.checkpoints[nextSess.id] ? 'Resume' : 'Study'}
                          </MeButton>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {/* Guided 5-step Course Wizard */}
      <AddCourseModal
        open={addModalOpen}
        existingCourses={courses}
        storageStatus={storageStatus}
        onClose={() => setAddModalOpen(false)}
        onStorageStatusChange={(st) => setStorageStatus(st)}
        onCreated={(created, action) => {
          setAddModalOpen(false);
          setCourses((prev) => [created, ...prev]);
          setSelectedCourseId(created.id);
          if (action === 'start_session_1' && created.sessions[0]) {
            setActiveSessionId(created.sessions[0].id);
          }
          onNotify?.(
            'learning',
            'Learning course scheduled.',
            `${created.title} (${created.totalSessionsCount} sessions) saved to encrypted SQLCipher storage.`,
            { dedupeKey: `course_created:${created.id}`, persistent: true }
          );
          void refreshData();
        }}
      />
    </div>
  );
};
