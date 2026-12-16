import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import type { CalendarEvent, ExamResultRecord, LevelState, PrayerRecord, Task, TodayLearningOverview } from '@me/contracts';
import { formatSecondsClock, resolveOverviewLearningAction } from '@me/learn';
import { LearnWorkspace, type LearnNavigationRequest } from '../learn/LearnWorkspace';
import { listCourseraCourses } from '../learn/courseraApi';
import { COURSERA_REMINDER_EVENT, readStudyReminders, dueStudyReminders, clearStudyReminder } from '../learn/courseraReminders';
import { LinksWorkspace } from '../links/LinksWorkspace';
import './todayWorkspace.css';
import { PlanWorkspace } from '../plan/PlanWorkspace';
import { listPlanWindow, setPlanCompleted, dayBounds, type PlanItem } from '../plan/planApi';
import {
  clearYouTubeApiKey,
  getLearningStorageStatus,
  getTodayLearningOverview,
  isTauriRuntime,
  listProgressionOutbox,
  markProgressionOutboxApplied,
  setYouTubeApiKey,
  testYouTubeApiKey,
  toUserFriendlyError,
  type CompleteSessionOutcome,
} from '../learn/learningApi';
import { MeIcon } from '../icons/MeIcon';
import {
  AnimatedNumber,
  AnimatedProgressTrack,
  CollapsibleSurface,
  MaskedTypography,
  ProgressiveReveal,
} from '../motion/MotionPrimitives';
import { ParticleBurstLayer, type ParticleBurstHandle } from '../motion/ParticleBurstLayer';
import { ME_CHOREOGRAPHY, ME_DURATION, ME_EASING, ME_TRANSITION } from '../motion/tokens';
import { mockTodayService } from '../services/mockTodayService';
import { soundFeedback } from '../services/soundFeedback';
import {
  CompactIconRail,
  IMPLEMENTED_RAIL_ROUTES,
  type RailRouteId,
} from '../components/shell/CompactIconRail';
import { MeTooltip } from '../components/primitives/FeedbackAndOverlays';
import { useGlobalNotifications } from '../components/notifications/GlobalNotificationContext';
import {
  NotificationCentrePanel,
  type InboxFilter,
} from '../components/notifications/NotificationSystem';
import { XpProgressionPill } from '../components/progression/XpProgressionPill';
import type { StartupAnimationMode } from '../components/shell/LaunchSplashOverlay';

export interface TodayWorkspaceProps {
  theme: 'carbon' | 'ivory';
  onToggleTheme: () => void;
  reducedMotion: boolean;
  onToggleReducedMotion: () => void;
  startupMode?: StartupAnimationMode;
  onChangeStartupMode?: (next: StartupAnimationMode) => void;
  startupPhase?: 'running' | 'exiting' | 'done';
  onOpenCharacterLab?: () => void;
}

const RAIL_LABELS: Record<RailRouteId, string> = {
  today: 'Today',
  learn: 'Learn',
  links: 'Links',
  plan: 'Plan',
  focus: 'Focus',
  faith: 'Faith',
  habits: 'Habits',
  recover: 'Recover',
  growth: 'Growth',
  hallOfFame: 'Hall of Fame',
};

function formatClock(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function formatTodayLocalDate(): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  }).format(new Date());
}

export const TodayWorkspace: React.FC<TodayWorkspaceProps> = ({
  theme,
  onToggleTheme,
  reducedMotion,
  onToggleReducedMotion,
  startupMode = 'cinematic',
  onChangeStartupMode,
  startupPhase = 'done',
  onOpenCharacterLab,
}) => {
  const [activeRoute, setActiveRoute] = useState<RailRouteId>('today');
  const [personalPlan, setPersonalPlan] = useState<PlanItem[]>([]);
  const [planQuickAdd, setPlanQuickAdd] = useState(false);
  const refreshPersonalPlan = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const [start,end] = dayBounds(new Date());
      setPersonalPlan((await listPlanWindow(start,end)).filter(item => !item.courseId));
    } catch (err) {
      console.error('Unable to load personal schedule', err);
    }
  }, []);
  useEffect(() => {
    if (activeRoute !== 'today') return;
    void refreshPersonalPlan();
    const timer = window.setInterval(() => void refreshPersonalPlan(), 60000);
    return () => window.clearInterval(timer);
  }, [activeRoute, refreshPersonalPlan]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [prayers, setPrayers] = useState<PrayerRecord[]>([]);
  const [levelState, setLevelState] = useState<LevelState>(() => mockTodayService.getLevelSnapshot());

  // XP progression & choreography refs
  const [lastXpDelta, setLastXpDelta] = useState<number | null>(null);
  const [xpPulseId, setXpPulseId] = useState(0);
  const [xpArrivalPulseId, setXpArrivalPulseId] = useState(0);
  const [recentCompletedIds, setRecentCompletedIds] = useState<Record<string, boolean>>({});
  const [dailySurfaceFlash, setDailySurfaceFlash] = useState(false);

  const xpPillRef = useRef<HTMLDivElement | null>(null);
  const bellButtonRef = useRef<HTMLButtonElement | null>(null);
  const workspaceRef = useRef<HTMLElement | null>(null);
  const progressRingRef = useRef<HTMLDivElement | null>(null);
  const particleRef = useRef<ParticleBurstHandle | null>(null);
  const celebratedTotalRef = useRef<number>(0);

  // Learning surface interactive play/pause + live encrypted course overview
  const [learningPlaying, setLearningPlaying] = useState(false);
  const [examRunning, setExamRunning] = useState(false);
  const [learnHomeResetNonce, setLearnHomeResetNonce] = useState(0);
  const [sessionExpanded, setSessionExpanded] = useState(false);
  const [learningOverview, setLearningOverview] = useState<TodayLearningOverview | null>(null);
  const [learningLoaded, setLearningLoaded] = useState(false);
  const [learnNavRequest, setLearnNavRequest] = useState<LearnNavigationRequest | null>(null);

  // Quick Task Creation disclosure
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskMinutes, setNewTaskMinutes] = useState<15 | 25 | 45>(25);

  // Compact Focus Timer
  const [focusSeconds, setFocusSeconds] = useState(25 * 60);
  const [focusRunning, setFocusRunning] = useState(false);

  // Global Notifications Queue & ME INBOX. Drawer
  const {
    centreItems,
    pushNotification,
    cancelNotificationsByPrefix,
    markRead,
    markAllRead,
    dismissCentreItem,
    clearRead,
    setSuppressFloating,
  } = useGlobalNotifications();
  const [centreOpen, setCentreOpen] = useState(false);
  const [inboxFilter, setInboxFilter] = useState<InboxFilter>('all');

  // Settings / Preferences popover with General & Learning YouTube Integration tabs
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tutorThoughts,setTutorThoughts]=useState(()=>{try{return localStorage.getItem('me.tutor.thoughts')!=='off';}catch{return true;}});
  function toggleTutorThoughts(){const next=!tutorThoughts;setTutorThoughts(next);try{localStorage.setItem('me.tutor.thoughts',next?'on':'off');}catch{/* preference remains active for this run */}}
  const [settingsTab, setSettingsTab] = useState<'general' | 'learning'>('general');
  const [enhancedAnimations, setEnhancedAnimations] = useState(true);
  const [particlesEnabled, setParticlesEnabled] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [ytApiKeyConfigured, setYtApiKeyConfigured] = useState(false);
  const [ytApiKeyInput, setYtApiKeyInput] = useState('');
  const [ytApiKeyBusy, setYtApiKeyBusy] = useState(false);
  const [ytApiKeyFeedback, setYtApiKeyFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const inTauri = isTauriRuntime();
  const demoFeatured = mockTodayService.getFeaturedLearningSession();
  const featured = useMemo(() => {
    if (!inTauri) {
      return {
        isLive: false,
        hasCourse: true,
        courseId: undefined as string | undefined,
        sessionId: undefined as string | undefined,
        courseTitle: `${demoFeatured.courseTitle} (Demo)`,
        upNextTimeLabel: demoFeatured.upNextTimeLabel,
        sessionProgressLabel: demoFeatured.sessionProgressLabel,
        remainingLabel: demoFeatured.remainingLabel,
        progressPercent: demoFeatured.progressPercent,
        resumePositionLabel: demoFeatured.resumePositionLabel,
        notesAnchoredCount: demoFeatured.notesAnchoredCount,
      };
    }

    if (learningOverview?.hasActiveCourses && learningOverview.nextCourseTitle) {
      const actionRes = resolveOverviewLearningAction(learningOverview);
      const isExamMode =
        actionRes.action === 'START_EXAM' ||
        actionRes.action === 'RESUME_EXAM' ||
        actionRes.action === 'PREPARE_EXAM' ||
        actionRes.action === 'ADD_LEARNING_MATERIAL';
      return {
        isLive: true,
        hasCourse: true,
        courseId: actionRes.courseId ?? learningOverview.nextCourseId,
        sessionId: actionRes.sessionId ?? learningOverview.nextSessionId,
        preferView: (isExamMode ? 'exam' : 'player') as 'player' | 'exam',
        actionLabel: actionRes.primaryLabel,
        actionKind: actionRes.action,
        courseTitle: actionRes.displayTitle,
        upNextTimeLabel:
          actionRes.action === 'START_EXAM' || actionRes.action === 'RESUME_EXAM'
            ? `Exam ready · ${learningOverview.scheduledTimeLabel ?? 'Today'}`
            : `Up next · ${learningOverview.scheduledTimeLabel ?? 'Today'}`,
        sessionProgressLabel: `Session ${String(learningOverview.nextSessionNumber ?? 1).padStart(2, '0')} of ${String(learningOverview.totalSessions ?? 1).padStart(2, '0')}`,
        remainingLabel: actionRes.secondaryLabel,
        progressPercent: learningOverview.courseProgressPercent ?? 0,
        resumePositionLabel:
          learningOverview.resumePositionSec !== undefined
            ? formatSecondsClock(learningOverview.resumePositionSec)
            : '00:00:00',
        notesAnchoredCount: learningOverview.notesCount ?? 0,
      };
    }

    return {
      isLive: true,
      hasCourse: false,
      courseId: undefined as string | undefined,
      sessionId: undefined as string | undefined,
      preferView: 'course' as const,
      actionLabel:
        learningOverview && learningOverview.repairRequiredCount > 0
          ? 'Verify Course'
          : 'Add YouTube Course',
      actionKind: 'NO_ACTION_AVAILABLE' as const,
      courseTitle:
        learningOverview && learningOverview.repairRequiredCount > 0
          ? 'Course Needs Repair.'
          : 'Start a Course.',
      upNextTimeLabel:
        learningOverview && learningOverview.repairRequiredCount > 0
          ? `${learningOverview.repairRequiredCount} course waiting for verification`
          : learningLoaded
            ? 'No active courses scheduled'
            : 'Loading your courses...',
      sessionProgressLabel: 'Import a YouTube video or playlist',
      remainingLabel: 'Guided daily study plan',
      progressPercent: 0,
      resumePositionLabel: '00:00:00',
      notesAnchoredCount: 0,
    };
  }, [demoFeatured, inTauri, learningLoaded, learningOverview]);
  const todayDateLabel = useMemo(() => formatTodayLocalDate(), []);
  const activeEnhanced = !reducedMotion && enhancedAnimations;
  const activeParticles = !reducedMotion && enhancedAnimations && particlesEnabled;

  // Reveal TODAY. strictly once as startup enters coordinated Stage 5 exit
  const [todayEntranceReleased, setTodayEntranceReleased] = useState(
    () => startupPhase !== 'running'
  );
  useEffect(() => {
    if (startupPhase !== 'running' && !todayEntranceReleased) {
      setTodayEntranceReleased(true);
    }
  }, [startupPhase, todayEntranceReleased]);

  useEffect(() => {
    setSuppressFloating(centreOpen || focusRunning || learningPlaying || examRunning);
  }, [centreOpen, focusRunning, learningPlaying, examRunning, setSuppressFloating]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const refreshLearningStorageStatus = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const st = await getLearningStorageStatus();
      setYtApiKeyConfigured(st.apiKeyConfigured);
    } catch {
      // Ignore if running outside desktop runtime
    }
  }, []);

  const syncPendingOutboxXp = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const items = await listProgressionOutbox();
      let latestLevel: LevelState | null = null;
      for (const item of items) {
        if (item.status !== 'pending') continue;
        if (item.eventKind === 'exam_pass') {
          const res = mockTodayService.awardExamAssessmentXp(
            item.eventId,
            item.scorePercent ?? 70,
            true
          );
          latestLevel = res.levelState;
          await markProgressionOutboxApplied(item.eventId);
        } else if (item.xpEligibleMinutes > 0) {
          const res = mockTodayService.awardLearningSessionXp(
            item.eventId,
            item.xpEligibleMinutes
          );
          latestLevel = res.levelState;
          await markProgressionOutboxApplied(item.eventId);
        }
      }
      if (latestLevel) {
        setLevelState(latestLevel);
      }
    } catch {
      // Resilient offline fallback
    }
  }, []);

  const refreshLearningOverview = useCallback(async () => {
    if (!isTauriRuntime()) return;
    try {
      const ov = await getTodayLearningOverview();
      setLearningOverview(ov);
      await syncPendingOutboxXp();
    } catch {
      // Keep cleanly resilient if DB uninitialized yet
    } finally {
      setLearningLoaded(true);
    }
  }, [syncPendingOutboxXp]);

  useEffect(() => {
    void refreshLearningStorageStatus();
  }, [refreshLearningStorageStatus]);

  useEffect(() => {
    void (async () => {
      const res = await mockTodayService.getTodayTimeline('2026-12-07');
      if (res.ok && res.data) {
        setTasks(res.data.tasks);
        setEvents(res.data.events);
        setPrayers(res.data.prayers);
      }
      await refreshLearningOverview();
    })();
  }, [refreshLearningOverview]);

  useEffect(() => {
    if (activeRoute === 'today') {
      void refreshLearningOverview();
    }
  }, [activeRoute, refreshLearningOverview]);

  // Deduplicated in-app reminder for learning sessions starting within 10 minutes
  useEffect(() => {
    if (!learningOverview?.todaySessions.length) return;
    const nowMs = Date.now();
    for (const s of learningOverview.todaySessions) {
      if (s.state === 'completed' || s.state === 'paused') continue;
      const startMs = Date.parse(s.scheduledStartUtc);
      if (!Number.isFinite(startMs)) continue;
      const deltaMin = (startMs - nowMs) / 60000;
      if (deltaMin >= -5 && deltaMin <= 10) {
        const displayCourse = s.courseShortTitle ?? s.courseTitle;
        const examMin = s.examDurationMinutes ?? 15;
        pushNotification(
          'learning_reminder',
          'Learning block starts soon.',
          `${displayCourse} · ${s.durationMinutes}m study + ${examMin}m exam`,
          {
            dedupeKey: `learn_t10:${s.courseId}:${s.sessionId}`,
            recordInCentre: true,
            durationMs: 6000,
            actionLabel: 'Open',
            onAction: () => {
              openCourseOrLearn(s.courseId, s.sessionId);
            },
          }
        );
      }
    }
  }, [learningOverview, pushNotification]);

  useEffect(() => {
    if (!focusRunning || focusSeconds <= 0) return;
    const id = window.setInterval(() => {
      setFocusSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [focusRunning, focusSeconds]);

  // Keyboard shortcuts (non-conflicting with Windows OS shortcuts)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;

      if (e.key === 'Escape') {
        if (settingsOpen) setSettingsOpen(false);
        if (quickAddOpen) setQuickAddOpen(false);
        return;
      }

      if (e.altKey && !e.ctrlKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setSettingsOpen(false);
        setCentreOpen((o) => !o);
        return;
      }

      if (e.altKey && !e.ctrlKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFocusRunning((r) => !r);
        return;
      }

      if (activeRoute === 'today' && ((e.altKey && e.key.toLowerCase() === 't') || (!inEditable && !e.ctrlKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 'n'))) {
        e.preventDefault();
        if (isTauriRuntime()) {
          setPlanQuickAdd(true);
          setActiveRoute('plan');
        } else setQuickAddOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [centreOpen, settingsOpen, quickAddOpen, activeRoute]);

  const visibleTasks = useMemo(
    () =>
      tasks.filter(
        (t) => !(featured.isLive && t.id === '0193f8a0-1004-7000-8000-000000000004')
      ),
    [tasks, featured.isLive]
  );

  // Daily progress matches EVERY visible commitment in Today's schedule cleanly (tasks + live learning blocks)
  const todayLearningTotalCount = learningOverview?.todaySessions?.length ?? 0;
  const todayLearningCompletedCount = (learningOverview?.todaySessions ?? []).filter(
    (s) => s.state === 'completed'
  ).length;
  const totalCount = visibleTasks.length + todayLearningTotalCount + personalPlan.length;
  const completedCount =
    visibleTasks.filter((t) => t.status === 'completed').length +
    todayLearningCompletedCount +
    personalPlan.filter((item) =>
      item.completed &&
      item.courseraSessionStatus !== 'partial' &&
      !(item.courseraSessionStatus != null && item.courseraTargetAchieved === false)
    ).length;
  const completionRatio = totalCount > 0 ? completedCount / totalCount : 0;
  const allCompleted = totalCount > 0 && completedCount === totalCount;

  // Identify current active / upcoming task cleanly
  const highlightedTaskId = useMemo(() => {
    const inProg = tasks.find((t) => t.status === 'in_progress');
    if (inProg) return inProg.id;
    return tasks.find((t) => t.status === 'scheduled')?.id ?? null;
  }, [tasks]);

  // One-time celebration when all scheduled commitments reach completion (guards against zero-task days & re-toggling)
  useEffect(() => {
    if (totalCount > 0 && allCompleted && celebratedTotalRef.current !== totalCount) {
      celebratedTotalRef.current = totalCount;
      soundFeedback.playAllDoneChord(soundEnabled);

      if (activeEnhanced) {
        setDailySurfaceFlash(true);
        window.setTimeout(() => setDailySurfaceFlash(false), 900);
      }

      const ringRect = progressRingRef.current?.getBoundingClientRect();
      if (ringRect && activeParticles) {
        particleRef.current?.emitAllComplete({
          x: ringRect.left + ringRect.width / 2,
          y: ringRect.top + ringRect.height / 2,
        });
      }

      pushNotification('success', 'All done.', `${totalCount}/${totalCount} commitments completed.`, {
        dedupeKey: `all-daily-complete-${totalCount}`,
        recordInCentre: true,
        centreTitle: 'Daily goal reached.',
        centreDetail: `${totalCount}/${totalCount} commitments completed.`,
      });
    }
  }, [allCompleted, totalCount, soundEnabled, activeEnhanced, activeParticles, pushNotification]);

  // Circular ring metrics
  const ringSize = 94;
  const ringStroke = 9;
  const ringRadius = (ringSize - ringStroke) / 2;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - completionRatio);

  const handleToggleTask = async (
    task: Task,
    event: React.MouseEvent<HTMLButtonElement>
  ) => {
    const wasCompleted = task.status === 'completed';
    const rowRect = event.currentTarget.getBoundingClientRect();
    const key = `today_complete_${task.id}`;

    // Stage A (0–120ms): update authoritative service state immediately without waiting on animation
    const prevXpSnapshot = mockTodayService.getLevelSnapshot().totalNetXp;
    const resPromise = mockTodayService.completeTask(task.id, task.estimatedMinutes, key);
    const nextLevel = mockTodayService.getLevelSnapshot();
    const res = await resPromise;

    if (res.ok && res.data) {
      setTasks((prev) => prev.map((t) => (t.id === task.id ? res.data! : t)));

      if (!wasCompleted) {
        // Stage B (120–320ms): localized task pulse + animated SVG checkmark formation
        if (activeEnhanced) {
          setRecentCompletedIds((prev) => ({ ...prev, [task.id]: true }));
          window.setTimeout(() => {
            setRecentCompletedIds((curr) => {
              if (!curr[task.id]) return curr;
              const copy = { ...curr };
              delete copy[task.id];
              return copy;
            });
          }, 680);
        }

        const delta = nextLevel.totalNetXp - prevXpSnapshot;
        if (delta > 0) {
          setLevelState(nextLevel);
          setLastXpDelta(delta);
          setXpPulseId((p) => p + 1);
          soundFeedback.playCompletionChime(soundEnabled);

          // Stage C (250–850ms): curved particle energy transfer from completion glyph to XP pill
          if (activeParticles) {
            particleRef.current?.emitTaskToXp(
              { x: rowRect.left + 77, y: rowRect.top + rowRect.height / 2 },
              () => {
                const r = xpPillRef.current?.getBoundingClientRect();
                return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
              }
            );
          }

          // Stage D (600–1100ms): XP indicator localized arrival kick & resolution
          window.setTimeout(
            () => setXpArrivalPulseId((p) => p + 1),
            activeParticles ? ME_CHOREOGRAPHY.xpArrivalDelayMs : 0
          );

          // Stage E (900–1500ms): unified clean status capsule & Inbox record
          pushNotification('xp_earned', 'Commitment completed.', `+${delta} XP`, {
            dedupeKey: `xp:${task.id}`,
            durationMs: 3600,
            recordInCentre: true,
            centreTitle: `+${delta} XP`,
            centreDetail: task.title,
          });
        } else {
          soundFeedback.playCompletionChime(soundEnabled);
        }
      }
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    const res = await mockTodayService.createTask(
      {
        title: newTaskTitle,
        priority: 'p2',
        estimatedMinutes: newTaskMinutes,
      },
      `quick_${Date.now()}`
    );
    if (res.ok && res.data) {
      const timeline = await mockTodayService.getTodayTimeline('2026-12-07');
      if (timeline.ok && timeline.data) {
        setTasks(timeline.data.tasks);
        setEvents(timeline.data.events);
      }
      setNewTaskTitle('');
      setQuickAddOpen(false);
      pushNotification('task_complete', 'Scheduled.', `${res.data.title} (${newTaskMinutes}m)`, {
        dedupeKey: `add:${res.data.id}`,
      });
    }
  };

  const handleAwardLearningXp = useCallback(
    (outcome: CompleteSessionOutcome, courseTitle: string) => {
      const result = mockTodayService.awardLearningSessionXp(
        outcome.xpPendingEventId,
        outcome.xpEligibleMinutes
      );
      setLevelState(result.levelState);
      if (isTauriRuntime()) {
        void markProgressionOutboxApplied(outcome.xpPendingEventId);
      }
      if (result.deltaXp > 0) {
        setLastXpDelta(result.deltaXp);
        setXpPulseId((v) => v + 1);
        setXpArrivalPulseId((v) => v + 1);
        soundFeedback.playCompletionChime(soundEnabled);
        pushNotification(
          'xp_earned',
          `+${result.deltaXp} XP earned.`,
          `${courseTitle} · verified session`,
          { dedupeKey: `xp:${outcome.xpPendingEventId}`, durationMs: 4000 }
        );
      }
    },
    [pushNotification, soundEnabled]
  );

  const handleExamResultRecorded = useCallback(
    async (res: ExamResultRecord) => {
      if (res.passed && res.xpOutboxEventId) {
        const out = mockTodayService.awardExamAssessmentXp(
          res.xpOutboxEventId,
          res.scorePercent,
          true
        );
        setLevelState(out.levelState);
        if (isTauriRuntime()) {
          await markProgressionOutboxApplied(res.xpOutboxEventId).catch(() => {});
        }
        if (out.deltaXp > 0) {
          setLastXpDelta(out.deltaXp);
          setXpPulseId((v) => v + 1);
          setXpArrivalPulseId((v) => v + 1);
          soundFeedback.playCompletionChime(soundEnabled);
          pushNotification(
            'xp_earned',
            `+${out.deltaXp} XP exam passed.`,
            `${res.scorePercent}% (${res.correctCount}/${res.totalQuestions})`,
            { dedupeKey: `xp:${res.xpOutboxEventId}`, durationMs: 4200 }
          );
        }
      }
      await refreshLearningOverview();
    },
    [pushNotification, soundEnabled, refreshLearningOverview]
  );

  const openCourseOrLearn = useCallback(
    (courseId?: string, sessionId?: string, preferView?: 'player' | 'exam' | 'course' | 'coursera') => {
      if (courseId) {
        setLearnNavRequest({
          requestId: `nav_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          courseId,
          sessionId,
          preferView,
        });
      }
      setActiveRoute('learn');
    },
    []
  );

  // Study-start reminders run at the workspace root, even when Learn is not visible.
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    let checking = false;
    const check = async () => {
      if (disposed || checking) return;
      checking = true;
      try {
        const due = dueStudyReminders(readStudyReminders(localStorage), Date.now());
        if (!due.length) return;
        const courses = await listCourseraCourses();
        if (disposed) return;
        for (const item of due) {
          const course = courses.find((entry) => entry.id === item.courseId);
          // Claim only the exact persisted reminder; do not cancel a rescheduled one.
          if (!clearStudyReminder(localStorage, item.courseId, item.dueAt)) continue;
          if (!course) continue;
          pushNotification('learning_reminder', 'Time to study.', course.title, {
            dedupeKey: `coursera:study-start:${course.id}:${item.dueAt}`,
            recordInCentre: true, durationMs: 8000, actionLabel: 'Open course',
            onAction: () => openCourseOrLearn(course.id, undefined, 'coursera'),
          });
        }
        window.dispatchEvent(new Event(COURSERA_REMINDER_EVENT));
      } catch {
        // Storage/database may be initializing; retry next tick.
      } finally { checking = false; }
    };
    void check();
    const timer = window.setInterval(() => void check(), 5000);
    window.addEventListener(COURSERA_REMINDER_EVENT, check);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener(COURSERA_REMINDER_EVENT, check);
    };
  }, [pushNotification, openCourseOrLearn]);

  const handleSelectRail = (route: RailRouteId) => {
    if (IMPLEMENTED_RAIL_ROUTES.has(route)) {
      if (route === 'learn') {
        setLearnNavRequest(null);
        if (activeRoute === 'learn') {
          setLearnHomeResetNonce((n) => n + 1);
        }
      }
      setPlanQuickAdd(false);
      setActiveRoute(route);
      return;
    }
    setActiveRoute('today');
    pushNotification(
      'general',
      `${RAIL_LABELS[route]} is coming soon.`,
      'Staying on Today.',
      { dedupeKey: `nav:${route}`, durationMs: 2600, allowDuringFocus: true }
    );
  };

  const nextPrayer = prayers.find((p) => p.status === 'upcoming') ?? prayers[prayers.length - 1];
  const focusMins = String(Math.floor(focusSeconds / 60)).padStart(2, '0');
  const focusSecs = String(focusSeconds % 60).padStart(2, '0');
  const focusModified = focusRunning || focusSeconds !== 25 * 60;
  const unreadNotifCount = centreItems.filter((i) => !i.read).length;

  return (
    <div
      data-theme={theme}
      className="me-today-shell"
      style={{ background: 'var(--surface-canvas)', color: 'var(--ink-primary)' }}
    >
      <ParticleBurstLayer
        ref={particleRef}
        reducedMotion={reducedMotion}
        enabled={activeParticles}
        suppressed={focusRunning || learningPlaying}
      />

      <CompactIconRail
        activeRoute={activeRoute}
        onSelectRoute={handleSelectRail}
        theme={theme}
        onToggleTheme={onToggleTheme}
        reducedMotion={reducedMotion}
        onToggleReducedMotion={onToggleReducedMotion}
        onOpenSettings={() => {
          setCentreOpen(false);
          setSettingsOpen((o) => !o);
        }}
      />

      <main ref={workspaceRef} className="me-today-canvas">
        {activeRoute === 'learn' ? (
          <LearnWorkspace
            showTutorThoughts={tutorThoughts}
            navigationRequest={learnNavRequest}
            resetHomeNonce={learnHomeResetNonce}
            onConsumeNavigationRequest={() => setLearnNavRequest(null)}
            onFinishForToday={() => {
              setActiveRoute('today');
              void refreshLearningOverview();
            }}
            onAwardLearningXp={handleAwardLearningXp}
            onOverviewRefreshed={(ov) => setLearningOverview(ov)}
            onPlayingStateChange={(playing) => setLearningPlaying(playing)}
            onExamStateChange={(active) => setExamRunning(active)}
            onExamResultRecorded={handleExamResultRecorded}
            onOpenLearningSettings={() => {
              setSettingsTab('learning');
              setSettingsOpen(true);
            }}
            onCancelCourseNotifications={(courseId) => {
              cancelNotificationsByPrefix(`learn_t10:${courseId}:`);
              cancelNotificationsByPrefix(`course:${courseId}:`);
            }}
            onNotify={(variant, title, detail, opts) => {
              const mappedVariant =
                variant === 'learning' ? 'learning_reminder' : variant;
              pushNotification(mappedVariant, title, detail, {
                dedupeKey: opts?.dedupeKey,
                durationMs: opts?.durationMs,
                recordInCentre: opts?.recordInCentre ?? true,
                actionLabel: opts?.actionLabel,
                onAction: opts?.onAction,
              });
            }}
          />
        ) : activeRoute === 'links' ? (
          <LinksWorkspace
            theme={theme}
            reducedMotion={reducedMotion}
            onNotify={(variant, title, detail, opts) => {
              const mappedVariant =
                variant === 'learning' ? 'learning_reminder' : variant;
              pushNotification(mappedVariant, title, detail, {
                dedupeKey: opts?.dedupeKey,
                durationMs: opts?.durationMs,
                recordInCentre: opts?.recordInCentre ?? false,
              });
            }}
          />
        ) : activeRoute === 'plan' ? (
          <PlanWorkspace
            initialAdd={planQuickAdd}
            onOpenLearning={(courseId, sessionId, state, externalCourseId, externalSessionId) => {
              setPlanQuickAdd(false);
              if (externalCourseId) {
                openCourseOrLearn(externalCourseId, externalSessionId ?? undefined, 'coursera');
              } else {
                openCourseOrLearn(courseId, sessionId, ['exam_ready','exam_active','content_complete','completed'].includes(state ?? '') ? 'exam' : 'player');
              }
            }}
            onChanged={() => void refreshPersonalPlan()}
          />
        ) : (
        <>
        {/* REFINED HEADER: Live Local Date + TODAY. + Mineral Green XP Pill + Inbox Bell */}
        <header className="me-today-header me-day-header">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span className="type-caption" style={{ color: 'var(--ink-muted)' }}>
              {todayDateLabel} · {featured.isLive ? 'Local library' : 'Sample schedule'}
            </span>
            <MaskedTypography
              text="TODAY."
              revealKey={todayEntranceReleased ? 'today-refined-released' : 'today-refined-hold'}
              reduced={reducedMotion || !todayEntranceReleased}
              as="h1"
              className="type-hero"
              style={{ margin: 0, opacity: todayEntranceReleased ? 1 : 0 }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <XpProgressionPill
              pillRef={xpPillRef}
              levelState={levelState}
              lastDelta={lastXpDelta}
              pulseId={xpPulseId}
              arrivalPulseId={xpArrivalPulseId}
              reducedMotion={!activeEnhanced}
            />

            {/* Inbox Bell anchored trigger */}
            <MeTooltip text="Inbox (Alt+N)" reducedMotion={reducedMotion}>
              <m.button
                ref={bellButtonRef}
                type="button"
                aria-label="Notifications"
                aria-expanded={centreOpen}
                whileHover={!activeEnhanced ? undefined : { scale: 1.04 }}
                whileTap={!activeEnhanced ? undefined : { scale: 0.91 }}
                transition={{ duration: 0.12, ease: ME_EASING.snap }}
                onClick={() => {
                  setSettingsOpen(false);
                  setCentreOpen((o) => !o);
                }}
                style={{
                  position: 'relative',
                  width: 44,
                  height: 44,
                  borderRadius: 'var(--radius-pill)',
                  background: centreOpen
                    ? theme === 'ivory'
                      ? 'var(--ink-primary)'
                      : 'var(--me-vermilion)'
                    : 'var(--surface-elevated)',
                  border: centreOpen ? 'none' : '1px solid var(--border-hairline)',
                  color: centreOpen
                    ? theme === 'ivory'
                      ? 'var(--ink-inverse)'
                      : '#111111'
                    : 'var(--ink-primary)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  transition: reducedMotion ? 'none' : 'background-color 150ms ease, color 150ms ease',
                }}
              >
                <MeIcon name="notifications" size={19} label="Notifications" />
                {unreadNotifCount > 0 && (
                  <m.span
                    key={unreadNotifCount}
                    aria-hidden="true"
                    initial={!activeEnhanced ? { scale: 1 } : { scale: 0.6 }}
                    animate={{ scale: 1 }}
                    transition={ME_TRANSITION.snap}
                    style={{
                      position: 'absolute',
                      top: 9,
                      right: 10,
                      width: 8,
                      height: 8,
                      borderRadius: 'var(--radius-pill)',
                      background: centreOpen
                        ? theme === 'ivory'
                          ? 'var(--me-vermilion)'
                          : '#111111'
                        : 'var(--me-vermilion)',
                    }}
                  />
                )}
              </m.button>
            </MeTooltip>
          </div>
        </header>

          {/* BALANCED ASYMMETRIC TWO-COLUMN COMPOSITION */}
          <ProgressiveReveal reduced={reducedMotion}>
            <div className="me-today-columns me-day-layout" data-reduced-motion={reducedMotion}>
              {/* PRIMARY COLUMN: Learning Surface + Today's Schedule */}
              <div className="me-today-primary-col">
                {/* DOMINANT ELECTRIC COBALT LEARNING SURFACE */}
                <section
                  aria-label="Next learning session"
                  className="me-day-featured"
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                    <span
                      className="type-caption"
                      style={{
                        color: 'rgba(255, 255, 255, 0.9)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '8px',
                      }}
                    >
                      <MeIcon name="learn" size={18} color="#FFFFFF" />
                      {featured.upNextTimeLabel}
                    </span>

                    <MeTooltip text={sessionExpanded ? 'Hide session details' : 'Session details'}>
                      <m.button
                        type="button"
                        aria-label={sessionExpanded ? 'Collapse session details' : 'Expand session details'}
                        aria-expanded={sessionExpanded}
                        whileTap={reducedMotion ? undefined : { scale: 0.92 }}
                        onClick={() => setSessionExpanded((v) => !v)}
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 'var(--radius-pill)',
                          background: 'rgba(17, 17, 17, 0.22)',
                          color: '#FFFFFF',
                          border: 'none',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <MeIcon name={sessionExpanded ? 'collapse' : 'expand'} size={17} color="#FFFFFF" />
                      </m.button>
                    </MeTooltip>
                  </div>

                  <div className="me-day-featured-content">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <h2
                        className="type-workspace"
                        style={{
                          margin: 0,
                          color: '#FFFFFF',
                          fontSize: 'clamp(1.85rem, 2.9vw, 2.65rem)',
                          overflowWrap: 'anywhere',
                        }}
                      >
                        {featured.courseTitle}
                      </h2>
                      <div
                        className="type-body"
                        style={{ color: 'rgba(255, 255, 255, 0.92)', marginTop: '10px', fontSize: '0.9375rem' }}
                      >
                        {featured.sessionProgressLabel} · {featured.remainingLabel}
                      </div>
                    </div>

                    {/* Authoritative Dynamic Action Button (Matches Start Exam / Resume / Add Material / Play) */}
                    <MeTooltip text={featured.hasCourse ? (featured as { actionLabel?: string }).actionLabel ?? 'Open session' : 'Add YouTube course'}>
                      <m.button
                        type="button"
                        data-testid="today-hero-action-btn"
                        className="me-day-learning-action"
                        aria-label={featured.hasCourse ? (featured as { actionLabel?: string }).actionLabel ?? 'Open session' : 'Add YouTube course'}
                        whileHover={reducedMotion ? undefined : { scale: 1.04 }}
                        whileTap={reducedMotion ? undefined : { scale: 0.94 }}
                        transition={ME_TRANSITION.snap}
                        onClick={() => {
                          if (featured.isLive) {
                            openCourseOrLearn(
                              featured.courseId,
                              featured.sessionId,
                              (featured as { preferView?: 'player' | 'exam' | 'course' }).preferView
                            );
                            return;
                          }
                          const next = !learningPlaying;
                          setLearningPlaying(next);
                          pushNotification(
                            'learning_reminder',
                            next ? 'Time to learn.' : 'Session paused.',
                            `${featured.courseTitle} · ${featured.resumePositionLabel}`,
                            {
                              dedupeKey: `learn:${next ? 'play' : 'pause'}`,
                              durationMs: 3200,
                              allowDuringFocus: true,
                            }
                          );
                        }}
                      >
                        <AnimatePresence mode="wait" initial={false}>
                          <m.span
                            key={featured.hasCourse ? (learningPlaying ? 'pause' : 'play') : 'add'}
                            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.78 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.78 }}
                            transition={{ duration: reducedMotion ? 0 : ME_DURATION.icon }}
                            style={{ display: 'inline-flex' }}
                          >
                            <MeIcon
                              name={featured.hasCourse ? (learningPlaying ? 'pause' : 'play') : 'add'}
                              size={22}
                              color="#FFFFFF"
                              label={featured.hasCourse ? 'Play' : 'Add'}
                            />
                          </m.span>
                        </AnimatePresence>
                        <span>{featured.isLive
                          ? (featured as { actionLabel?: string }).actionLabel ?? 'Open session'
                          : learningPlaying ? 'Pause' : 'Start session'}</span>
                      </m.button>
                    </MeTooltip>
                  </div>

                  {/* Course progress, using the existing learning data. */}
                  <div className="me-day-featured-progress">
                    {featured.hasCourse && (
                      <div className="me-day-course-progress">
                        <span>Course progress</span>
                        <span>{Math.round(featured.progressPercent)}%</span>
                      </div>
                    )}
                    <AnimatedProgressTrack
                      progress={featured.progressPercent}
                      accent="#FFFFFF"
                      trackBackground="rgba(17, 17, 17, 0.24)"
                      height={6}
                      reduced={reducedMotion}
                    />
                  </div>

                  {/* Clean Secondary Expansion */}
                  <CollapsibleSurface expanded={sessionExpanded} reduced={reducedMotion}>
                    <div
                      style={{
                        borderRadius: 'var(--radius-secondary)',
                        background: 'rgba(17, 17, 17, 0.22)',
                        padding: '14px 16px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
                        <span className="type-caption" style={{ color: '#FFFFFF', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <MeIcon name="time" size={15} color="#FFFFFF" />
                          Resume from {featured.resumePositionLabel}
                        </span>
                        <span className="type-caption" style={{ color: 'rgba(255,255,255,0.88)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <MeIcon name="bookmark" size={15} color="#FFFFFF" />
                          {featured.notesAnchoredCount} saved notes
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          openCourseOrLearn(
                            featured.courseId,
                            featured.sessionId,
                            (featured as { preferView?: 'player' | 'exam' | 'course' }).preferView
                          )
                        }
                        style={{
                          background: '#FFFFFF',
                          color: '#111111',
                          border: 'none',
                          borderRadius: 'var(--radius-button)',
                          padding: '7px 14px',
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        {featured.hasCourse ? (featured as { actionLabel?: string }).actionLabel ?? 'Open session' : 'Go to Learn'}
                      </button>
                    </div>
                  </CollapsibleSurface>
                </section>

                {/* TODAY'S SCHEDULE — Clean Chronological List + Compact Quick Add */}
                <section
                  aria-label="Today's schedule"
                  className="me-day-schedule"
                >
                  <div className="me-day-schedule-heading">
                    <div>
                      <h2 className="type-workspace" style={{ margin: 0 }}>
                        Today's schedule
                      </h2>
                      <p className="me-day-schedule-summary">{totalCount} {totalCount === 1 ? 'commitment' : 'commitments'} · {todayLearningTotalCount} learning {todayLearningTotalCount === 1 ? 'session' : 'sessions'}</p>
                    </div>

                    <MeTooltip text={quickAddOpen ? 'Close quick add (Esc)' : 'Add task (N)'}>
                      <m.button
                        type="button"
                        aria-label={quickAddOpen ? 'Cancel adding task' : 'Add task'}
                        className="me-day-add-task"
                        aria-expanded={quickAddOpen}
                        whileHover={reducedMotion ? undefined : { scale: 1.05 }}
                        whileTap={reducedMotion ? undefined : { scale: 0.93 }}
                        transition={ME_TRANSITION.snap}
                        onClick={() => {
                          if (inTauri) {
                            setPlanQuickAdd(true);
                            setActiveRoute('plan');
                          } else setQuickAddOpen((v) => !v);
                        }}
                        style={{
                          background: quickAddOpen ? 'var(--surface-interactive)' : 'var(--me-vermilion)',
                          color: quickAddOpen ? 'var(--ink-primary)' : '#111111',
                        }}
                      >
                        <MeIcon name={quickAddOpen ? 'close' : 'add'} size={17} />
                        <span>{quickAddOpen ? 'Cancel' : 'Add task'}</span>
                      </m.button>
                    </MeTooltip>
                  </div>

                  {/* Smoothly Revealed Inline Task Creation Form */}
                  <CollapsibleSurface expanded={quickAddOpen} reduced={reducedMotion}>
                    <form
                      onSubmit={handleAddTask}
                      style={{
                        background: 'var(--surface-interactive)',
                        borderRadius: 'var(--radius-secondary)',
                        padding: '12px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        flexWrap: 'wrap',
                        marginBottom: '4px',
                      }}
                    >
                      <input
                        type="text"
                        aria-label="New task title"
                        value={newTaskTitle}
                        onChange={(e) => setNewTaskTitle(e.target.value)}
                        placeholder="What needs to be completed?"
                        autoFocus
                        style={{
                          flex: '1 1 200px',
                          background: 'var(--surface-canvas)',
                          border: '1px solid var(--border-hairline)',
                          borderRadius: 'var(--radius-button)',
                          padding: '9px 12px',
                          fontSize: '0.875rem',
                          color: 'var(--ink-primary)',
                        }}
                      />
                      <div
                        style={{
                          display: 'inline-flex',
                          background: 'var(--surface-canvas)',
                          borderRadius: 'var(--radius-button)',
                          padding: '2px',
                        }}
                      >
                        {([15, 25, 45] as const).map((mVal) => (
                          <button
                            key={mVal}
                            type="button"
                            onClick={() => setNewTaskMinutes(mVal)}
                            className="type-caption"
                            style={{
                              padding: '6px 10px',
                              borderRadius: '10px',
                              border: 'none',
                              cursor: 'pointer',
                              background: newTaskMinutes === mVal ? 'var(--ink-primary)' : 'transparent',
                              color: newTaskMinutes === mVal ? 'var(--ink-inverse)' : 'var(--ink-secondary)',
                            }}
                          >
                            {mVal}m
                          </button>
                        ))}
                      </div>
                      <button
                        type="submit"
                        style={{
                          background: 'var(--me-vermilion)',
                          color: '#111111',
                          border: 'none',
                          borderRadius: 'var(--radius-button)',
                          padding: '9px 14px',
                          fontSize: '0.8125rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setQuickAddOpen(false);
                          setNewTaskTitle('');
                        }}
                        style={{
                          background: 'transparent',
                          color: 'var(--ink-muted)',
                          border: 'none',
                          padding: '8px 10px',
                          fontSize: '0.8125rem',
                          cursor: 'pointer',
                        }}
                      >
                        Cancel
                      </button>
                    </form>
                  </CollapsibleSurface>

                  {/* Unboxed Chronological Schedule List (Unified Local Time Sort) */}
                  <div className="me-day-schedule-list">
                    {totalCount > 0 ? (
                      <div className="me-day-schedule-columns" aria-hidden="true">
                        <span>Time</span><span /><span>Activity</span><span>Duration</span>
                      </div>
                    ) : (
                      <p className="me-day-schedule-summary">Nothing scheduled for today.</p>
                    )}
                    {(() => {
                      const parseClockMinutes = (hhmm: string): number => {
                        const [h, m] = hhmm.split(':').map(Number);
                        if (!Number.isFinite(h) || !Number.isFinite(m)) return 24 * 60;
                        return h * 60 + m;
                      };
                      type MergedItem =
                        | { kind: 'personal'; sortMin: number; key: string; item: PlanItem }
                        | {
                            kind: 'learn';
                            sortMin: number;
                            key: string;
                            ls: NonNullable<typeof learningOverview>['todaySessions'][number];
                          }
                        | {
                            kind: 'task';
                            sortMin: number;
                            key: string;
                            task: Task;
                            timeLabel: string;
                          };

                      const combined: MergedItem[] = personalPlan.map(item => ({
                        kind: 'personal', sortMin: parseClockMinutes(formatClock(new Date(item.startSec * 1000).toISOString())),
                        key: item.id, item
                      }));
                      for (const ls of learningOverview?.todaySessions ?? []) {
                        const clock = formatClock(ls.scheduledStartUtc);
                        combined.push({
                          kind: 'learn',
                          sortMin: parseClockMinutes(clock),
                          key: `ls_${ls.sessionId}`,
                          ls,
                        });
                      }
                      visibleTasks.forEach((task, idx) => {
                        const ev = events[idx];
                        const timeLabel = ev ? formatClock(ev.startUtc) : 'Today';
                        combined.push({
                          kind: 'task',
                          sortMin: ev ? parseClockMinutes(timeLabel) : 23 * 60 + 59,
                          key: task.id,
                          task,
                          timeLabel,
                        });
                      });
                      combined.sort((a, b) => a.sortMin - b.sortMin);

                      return combined.map((entry) => {
                        if (entry.kind === 'personal') {
                          const item = entry.item;
                          if (item.externalCourseId) {
                            return (
                              <button
                                key={entry.key}
                                type="button"
                                className="me-day-row me-day-learning-row"
                                data-completed={item.completed}
                                title={`${item.title} · Open in ME.`}
                                onClick={() =>
                                  openCourseOrLearn(
                                    item.externalCourseId ?? undefined,
                                    item.externalSessionId ?? undefined,
                                    'coursera'
                                  )
                                }
                              >
                                <span
                                  className="type-timer me-day-time"
                                  style={{ color: item.completed ? 'var(--ink-muted)' : 'var(--accent-learn)' }}
                                >
                                  {formatClock(new Date(item.startSec * 1000).toISOString())}
                                </span>
                                <span
                                  style={{
                                    width: 22,
                                    height: 22,
                                    borderRadius: '8px',
                                    background: item.completed ? 'var(--surface-wash-complete)' : 'var(--notif-tint-cobalt)',
                                    color: item.completed ? 'var(--accent-complete)' : 'var(--accent-learn)',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                  }}
                                >
                                  <MeIcon name={item.completed ? 'complete' : 'learn'} size={14} color={item.completed ? 'var(--accent-complete)' : 'var(--accent-learn)'} />
                                </span>
                                <span className="me-day-row-copy">
                                  <span className="me-day-row-title" style={{ textDecoration: item.completed ? 'line-through' : 'none', color: item.completed ? 'var(--ink-muted)' : undefined }}>{item.title}</span>
                                  <span className="me-day-row-detail">
                                    {item.courseraSessionStatus === 'partial'
                                      ? 'Coursera · Partial target'
                                      : item.courseraSessionStatus === 'completed'
                                        ? 'Coursera · Target completed'
                                        : item.dailyGoalDayEndSec !== undefined ? 'Coursera · Daily goal' : 'Coursera · Open lesson'}
                                  </span>
                                </span>
                                <span className="me-day-duration">{Math.round((item.endSec - item.startSec) / 60)}m</span>
                              </button>
                            );
                          }
                          return (
                            <button key={entry.key} type="button" className="me-day-row me-day-task-row"
                              aria-pressed={item.completed} title={item.title}
                              onClick={async () => {
                                try {
                                  await setPlanCompleted(item.id, !item.completed);
                                  await refreshPersonalPlan();
                                } catch (err) {
                                  pushNotification('warning', 'Could not update activity.', toUserFriendlyError(err));
                                }
                              }}>
                              <span className="type-timer me-day-time">{formatClock(new Date(item.startSec * 1000).toISOString())}</span>
                              <span aria-hidden="true" style={{width:22,height:22,borderRadius:8,display:'grid',placeItems:'center',border:'1px solid var(--border-strong)',background:item.completed?'var(--me-mineral)':'transparent',color:'#111'}}>
                                {item.completed && <MeIcon name="complete" size={14}/>}
                              </span>
                              <span className="me-day-row-copy">
                                <span className="me-day-row-title" style={{textDecoration:item.completed?'line-through':'none',color:item.completed?'var(--ink-muted)':undefined}}>{item.title}</span>
                                <span className="me-day-panel-caption">{item.category}</span>
                              </span>
                              <span className="me-day-duration">{Math.round((item.endSec-item.startSec)/60)}m</span>
                            </button>
                          );
                        }
                        if (entry.kind === 'learn') {
                          const { ls } = entry;
                          const examMin = ls.examDurationMinutes ?? 15;
                          const totalMin = ls.durationMinutes + examMin;
                          const titleLabel = ls.courseShortTitle ?? ls.courseTitle;
                          const isExamWaiting =
                            ls.state === 'exam_ready' || ls.state === 'exam_active' || ls.assessmentStatus === 'ready';
                          const isMaterialNeeded =
                            ls.state === 'content_complete' && ls.assessmentStatus === 'insufficient_material';
                          const preferDest =
                            isExamWaiting || isMaterialNeeded || ls.state === 'content_complete'
                              ? 'exam'
                              : 'player';
                          const rowSubLabel =
                            ls.state === 'completed'
                              ? 'Completed'
                              : ls.state === 'exam_active'
                                ? 'Resume Exam'
                                : isExamWaiting
                                  ? 'Start Exam'
                                  : isMaterialNeeded
                                    ? 'Add Material'
                                    : ls.state === 'content_complete'
                                      ? 'Prepare Exam'
                                      : `Session ${String(ls.sessionNumber).padStart(2, '0')}`;
                          return (
                            <button
                              key={entry.key}
                              type="button"
                              onClick={() => openCourseOrLearn(ls.courseId, ls.sessionId, preferDest)}
                              className="me-day-row me-day-learning-row"
                              data-completed={ls.state === 'completed'}
                              title={`${titleLabel} · ${rowSubLabel}`}
                            >
                              <span className="type-timer me-day-time" style={{ color: ls.state === 'completed' ? 'var(--ink-muted)' : 'var(--accent-learn)' }}>
                                {formatClock(ls.scheduledStartUtc)}
                              </span>
                              <span
                                style={{
                                  width: 22,
                                  height: 22,
                                  borderRadius: '8px',
                                  background: ls.state === 'completed' ? 'var(--surface-wash-complete)' : 'var(--notif-tint-cobalt)',
                                  color: ls.state === 'completed' ? 'var(--accent-complete)' : 'var(--accent-learn)',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                <MeIcon name={ls.state === 'completed' ? 'complete' : 'learn'} size={14} color={ls.state === 'completed' ? 'var(--accent-complete)' : 'var(--accent-learn)'} />
                              </span>
                              <span className="me-day-row-copy">
                                <span className="me-day-row-title">{titleLabel}</span>
                                <span className="me-day-row-detail">{rowSubLabel}</span>
                              </span>
                              <span className="me-day-duration">
                                {totalMin}m
                              </span>
                            </button>
                          );
                        }

                        const { task, timeLabel } = entry;
                        const done = task.status === 'completed';
                        const isCurrent = !done && task.id === highlightedTaskId;
                        const isJustCompleted = Boolean(recentCompletedIds[task.id]);
                        return (
                          <m.button
                            key={entry.key}
                            type="button"
                            onClick={(e) => void handleToggleTask(task, e)}
                            whileTap={!activeEnhanced ? undefined : { scale: 0.988 }}
                            transition={ME_TRANSITION.snap}
                            aria-pressed={done}
                            className="me-day-row me-day-task-row"
                            title={task.title}
                            data-completed={done}
                            style={{
                              background: isJustCompleted
                                ? 'var(--surface-wash-complete)'
                                : isCurrent
                                ? 'var(--surface-interactive)'
                                : 'transparent',
                              transition: !activeEnhanced
                                ? 'none'
                                : 'background-color 280ms ease',
                            }}
                            onMouseEnter={(e) => {
                              if (!isJustCompleted) {
                                e.currentTarget.style.background = 'var(--surface-interactive)';
                              }
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.background = isJustCompleted
                                ? 'var(--surface-wash-complete)'
                                : isCurrent
                                ? 'var(--surface-interactive)'
                                : 'transparent';
                            }}
                          >
                            <span
                              className="type-timer me-day-time"
                              style={{
                                color: isCurrent
                                  ? 'var(--accent-action)'
                                  : done
                                  ? 'var(--ink-muted)'
                                  : 'var(--ink-secondary)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                              }}
                            >
                              {isCurrent && (
                                <span
                                  aria-label="Up next"
                                  style={{
                                    width: 6,
                                    height: 6,
                                    borderRadius: 'var(--radius-pill)',
                                    background:
                                      task.status === 'in_progress'
                                        ? 'var(--me-cobalt)'
                                        : 'var(--me-vermilion)',
                                    flexShrink: 0,
                                  }}
                                />
                              )}
                              {timeLabel}
                            </span>

                            <m.span
                              aria-hidden="true"
                              animate={
                                isJustCompleted && activeEnhanced
                                  ? { scale: [1, 1.14, 1] }
                                  : { scale: 1 }
                              }
                              transition={{ duration: 0.24, ease: ME_EASING.editorial }}
                              style={{
                                width: 22,
                                height: 22,
                                borderRadius: '8px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                background: done ? 'var(--me-mineral)' : 'transparent',
                                border: `2px solid ${
                                  done
                                    ? 'var(--me-mineral)'
                                    : isCurrent
                                    ? 'var(--accent-action)'
                                    : 'var(--border-strong)'
                                }`,
                                color: '#111111',
                                transition: !activeEnhanced ? 'none' : 'background-color 180ms ease, border-color 180ms ease',
                              }}
                            >
                              {done && (
                                <svg
                                  width="13"
                                  height="13"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  style={{ display: 'block' }}
                                >
                                  <m.path
                                    d="M5.2 12.6L9.8 17.2L18.8 7.6"
                                    stroke="#111111"
                                    strokeWidth="3.1"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    initial={
                                      isJustCompleted && activeEnhanced
                                        ? { pathLength: 0, opacity: 0.4 }
                                        : { pathLength: 1, opacity: 1 }
                                    }
                                    animate={{ pathLength: 1, opacity: 1 }}
                                    transition={
                                      !activeEnhanced
                                        ? { duration: 0 }
                                        : {
                                            duration: ME_CHOREOGRAPHY.completionCheckDrawSec,
                                            ease: ME_EASING.editorial,
                                          }
                                    }
                                  />
                                </svg>
                              )}
                            </m.span>

                            <span
                              className="type-body me-day-row-title"
                              style={{
                                color: done ? 'var(--ink-muted)' : 'var(--ink-primary)',
                                textDecoration: done ? 'line-through' : 'none',
                                fontWeight: isCurrent ? 600 : done ? 400 : 500,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                transition: !activeEnhanced ? 'none' : 'color 240ms ease',
                              }}
                            >
                              {task.title}
                            </span>

                            <span className="me-day-duration">
                              {task.estimatedMinutes}m
                            </span>
                          </m.button>
                        );
                      });
                    })()}
                  </div>
                </section>
              </div>

              {/* SECONDARY COLUMN: Daily Progress + Focus + Next Prayer */}
              <div className="me-today-secondary-col">
                {/* DAILY PROGRESS — Prominent count, non-duplicated on-demand % tooltip, one-time All done. */}
                <m.section
                  aria-label="Daily progress"
                  className="me-day-progress-panel"
                  animate={
                    dailySurfaceFlash && activeEnhanced
                      ? { scale: [1, 1.014, 1] }
                      : { scale: 1 }
                  }
                  transition={{ duration: 0.36, ease: ME_EASING.editorial }}
                  style={{
                    background: dailySurfaceFlash ? 'var(--surface-wash-complete)' : 'var(--surface-elevated)',
                    transition: !activeEnhanced ? 'none' : 'background-color 380ms ease',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <h2 className="type-section me-day-panel-heading">Daily progress</h2>
                    <div className="type-metric me-day-progress-count">
                      <AnimatedNumber value={completedCount} reduced={!activeEnhanced} />
                      <span style={{ color: 'var(--ink-muted)', fontWeight: 700 }}>/{totalCount}</span>
                    </div>
                    <m.span
                      key={allCompleted ? 'all-done' : totalCount === 0 ? 'empty' : 'active'}
                      initial={!activeEnhanced ? { opacity: 1 } : { opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={ME_TRANSITION.snap}
                      className="type-caption"
                      style={{
                        color: allCompleted ? 'var(--accent-complete)' : 'var(--ink-muted)',
                        fontWeight: allCompleted ? 700 : 500,
                      }}
                    >
                      {totalCount === 0 ? 'No tasks yet' : allCompleted ? 'All done.' : 'Completed today'}
                    </m.span>
                    {totalCount > 0 && !allCompleted && (
                      <span className="me-day-panel-caption">{totalCount - completedCount} remaining</span>
                    )}
                  </div>

                  {/* Animated Circular Ring (percentage shown on hover/focus without visual duplication) */}
                  <MeTooltip
                    text={
                      totalCount === 0
                        ? '0 scheduled tasks'
                        : `${Math.round(completionRatio * 100)}% completed`
                    }
                    reducedMotion={reducedMotion}
                  >
                    <div
                      ref={progressRingRef}
                      role="progressbar"
                      tabIndex={0}
                      aria-label="Daily task completion"
                      aria-valuenow={Math.round(completionRatio * 100)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      style={{
                        position: 'relative',
                        width: ringSize,
                        height: ringSize,
                        flexShrink: 0,
                        borderRadius: 'var(--radius-pill)',
                      }}
                    >
                      <svg width={ringSize} height={ringSize} style={{ transform: 'rotate(-90deg)' }}>
                        <circle
                          cx={ringSize / 2}
                          cy={ringSize / 2}
                          r={ringRadius}
                          fill="none"
                          stroke="var(--surface-interactive)"
                          strokeWidth={ringStroke}
                        />
                        <m.circle
                          cx={ringSize / 2}
                          cy={ringSize / 2}
                          r={ringRadius}
                          fill="none"
                          stroke={allCompleted ? 'var(--me-mineral)' : 'var(--me-vermilion)'}
                          strokeWidth={ringStroke}
                          strokeLinecap="round"
                          strokeDasharray={ringCircumference}
                          initial={false}
                          animate={{ strokeDashoffset: ringOffset }}
                          transition={
                            !activeEnhanced
                              ? { duration: 0 }
                              : { duration: ME_DURATION.counter, ease: ME_EASING.editorial }
                          }
                        />
                      </svg>
                      <div
                        style={{
                          position: 'absolute',
                          inset: 0,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {allCompleted ? (
                          <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                            <m.path
                              d="M5.5 12.5L10.2 17.2L18.8 7.5"
                              stroke="var(--accent-complete)"
                              strokeWidth="2.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              initial={!activeEnhanced ? { pathLength: 1 } : { pathLength: 0 }}
                              animate={{ pathLength: 1 }}
                              transition={
                                !activeEnhanced
                                  ? { duration: 0 }
                                  : { duration: 0.34, delay: 0.12, ease: ME_EASING.editorial }
                              }
                            />
                          </svg>
                        ) : (
                          <MeIcon
                            name="today"
                            size={22}
                            color="var(--ink-muted)"
                            label={`${Math.round(completionRatio * 100)}% completed`}
                          />
                        )}
                      </div>
                    </div>
                  </MeTooltip>
                </m.section>

                {/* FOCUS — Compact Independent Neutral Surface + Restrained Vermilion Action */}
                <section
                  aria-label="Focus timer"
                  className="me-day-focus-panel"
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h2 className="type-section me-day-panel-heading me-day-focus-heading">
                      <MeIcon name="focus" size={17} color="var(--accent-action)" />
                      Focus
                    </h2>
                    <span className="me-day-panel-caption" style={{ color: focusRunning ? 'var(--accent-action)' : undefined }}>
                      {focusRunning ? 'Active' : focusSeconds === 0 ? 'Finished' : focusModified ? 'Paused' : 'Ready'}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px' }}>
                    <div className="type-timer me-day-focus-clock">
                      {focusMins}:{focusSecs}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      {focusModified && (
                        <MeTooltip text="Reset timer">
                          <m.button
                            type="button"
                            aria-label="Reset focus timer"
                            whileTap={reducedMotion ? undefined : { scale: 0.92 }}
                            onClick={() => {
                              setFocusRunning(false);
                              setFocusSeconds(25 * 60);
                            }}
                            style={{
                              width: 38,
                              height: 38,
                              borderRadius: 'var(--radius-pill)',
                              background: 'var(--surface-interactive)',
                              color: 'var(--ink-primary)',
                              border: 'none',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                            }}
                          >
                            <MeIcon name="recover" size={17} label="Reset timer" />
                          </m.button>
                        </MeTooltip>
                      )}

                      <MeTooltip text={focusRunning ? 'Pause focus (Alt+F)' : 'Start focus (Alt+F)'}>
                        <m.button
                          type="button"
                          aria-label={focusRunning ? 'Pause focus timer' : 'Start focus timer'}
                          whileHover={reducedMotion ? undefined : { scale: 1.04 }}
                          whileTap={reducedMotion ? undefined : { scale: 0.94 }}
                          transition={ME_TRANSITION.snap}
                          onClick={() => {
                            const next = !focusRunning;
                            setFocusRunning(next);
                            pushNotification(
                              'focus_status',
                              next ? 'Focus started.' : 'Focus paused.',
                              `${Math.ceil(focusSeconds / 60)} minutes`,
                              {
                                dedupeKey: `focus:${next ? 'run' : 'pause'}`,
                                durationMs: 3000,
                                allowDuringFocus: true,
                              }
                            );
                          }}
                          style={{
                            width: 46,
                            height: 46,
                            borderRadius: 'var(--radius-pill)',
                            background: 'var(--me-vermilion)',
                            color: '#111111',
                            border: 'none',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                          }}
                        >
                          <MeIcon
                            name={focusRunning ? 'pause' : 'play'}
                            size={19}
                            color="#111111"
                            label={focusRunning ? 'Pause' : 'Start'}
                          />
                        </m.button>
                      </MeTooltip>
                    </div>
                  </div>
                  <div className="me-day-focus-progress">
                    <AnimatedProgressTrack
                      progress={Math.min(100, Math.max(0, (1 - focusSeconds / (25 * 60)) * 100))}
                      accent="var(--accent-action)"
                      trackBackground="var(--surface-interactive)"
                      height={4}
                      reduced={reducedMotion}
                    />
                    <span className="me-day-panel-caption">25-minute focus session</span>
                  </div>
                </section>

                {/* NEXT PRAYER — Compact Mineral-Tinted Surface (Non-Punitive, Demo Labeled) */}
                {nextPrayer && (
                  <section
                    aria-label="Next prayer"
                    className="me-day-prayer-panel"
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                      <div
                        style={{
                          width: 42,
                          height: 42,
                          borderRadius: 'var(--radius-secondary)',
                          background: 'var(--surface-elevated)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <MeIcon name="faith" size={20} color="var(--accent-complete)" label="Next prayer" />
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        <span className="type-caption" style={{ color: 'var(--ink-secondary)' }}>
                          Next prayer · Demo
                        </span>
                        <div className="type-section" style={{ textTransform: 'capitalize', fontSize: '1.15rem' }}>
                          {nextPrayer.prayerName}{' '}
                          <span className="type-timer" style={{ fontSize: '0.95rem', color: 'var(--accent-complete)', marginLeft: 4 }}>
                            15:42
                          </span>
                        </div>
                      </div>
                    </div>

                    <MeTooltip
                      text={
                        nextPrayer.status === 'prayed_on_time'
                          ? 'Logged (no XP impact)'
                          : 'Mark prayed (no XP impact)'
                      }
                    >
                      <m.button
                        type="button"
                        aria-label={nextPrayer.status === 'prayed_on_time' ? 'Prayer logged' : 'Mark prayer completed'}
                        aria-pressed={nextPrayer.status === 'prayed_on_time'}
                        whileTap={reducedMotion ? undefined : { scale: 0.92 }}
                        onClick={() => {
                          const updated = mockTodayService.togglePrayerStatus(nextPrayer.id);
                          setPrayers(updated);
                        }}
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 'var(--radius-pill)',
                          background:
                            nextPrayer.status === 'prayed_on_time'
                              ? 'var(--me-mineral)'
                              : 'var(--surface-elevated)',
                          color: nextPrayer.status === 'prayed_on_time' ? '#111111' : 'var(--ink-secondary)',
                          border: 'none',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <MeIcon name="complete" size={16} />
                      </m.button>
                    </MeTooltip>
                  </section>
                )}
              </div>
            </div>
          </ProgressiveReveal>
        </>
        )}
        </main>

        <NotificationCentrePanel
          open={centreOpen}
          anchorRef={bellButtonRef}
          items={centreItems}
          filter={inboxFilter}
          theme={theme}
          onChangeFilter={setInboxFilter}
          onClose={() => setCentreOpen(false)}
          onMarkRead={markRead}
          onMarkAllRead={markAllRead}
          onDismissItem={dismissCentreItem}
          onClearRead={clearRead}
          reducedMotion={reducedMotion}
          enhancedAnimations={enhancedAnimations}
        />

        {/* Preferences / General & Learning YouTube Integration Popover */}
        <AnimatePresence>
          {settingsOpen && (
            <m.section
              role="dialog"
              aria-label="Quick preferences"
              initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.98 }}
              transition={reducedMotion ? { duration: 0.08 } : ME_TRANSITION.spatial}
              style={{
                position: 'fixed',
                left: 88,
                bottom: 16,
                width: 356,
                maxWidth: 'calc(100vw - 104px)',
                maxHeight: 'calc(100vh - 64px)',
                overflowY: 'auto',
                background: 'var(--surface-elevated)',
                border: '1px solid var(--border-strong)',
                borderRadius: 'var(--radius-major)',
                padding: '18px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                zIndex: 85,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
                <span className="type-section" style={{ fontSize: '0.95rem' }}>
                  Preferences
                </span>
                <button
                  type="button"
                  aria-label="Close preferences"
                  onClick={() => setSettingsOpen(false)}
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: '8px',
                    background: 'var(--surface-interactive)',
                    border: 'none',
                    color: 'var(--ink-secondary)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <MeIcon name="close" size={13} />
                </button>
              </div>

              <div
                role="tablist"
                aria-label="Preference sections"
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: '4px',
                  background: 'var(--surface-sunken)',
                  padding: '3px',
                  borderRadius: '10px',
                }}
              >
                {(['general', 'learning'] as const).map((tab) => {
                  const selected = settingsTab === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      data-testid={`preferences-tab-${tab}`}
                      onClick={() => setSettingsTab(tab)}
                      className="type-caption"
                      style={{
                        padding: '6px 8px',
                        borderRadius: '7px',
                        border: 'none',
                        cursor: 'pointer',
                        fontSize: '0.75rem',
                        fontWeight: 700,
                        background: selected ? 'var(--surface-elevated)' : 'transparent',
                        color: selected ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                      }}
                    >
                      {tab === 'general' ? 'General' : 'Learning'}
                    </button>
                  );
                })}
              </div>

              {settingsTab === 'learning' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <button type="button" role="switch" aria-checked={tutorThoughts} data-testid="settings-tutor-thoughts" onClick={toggleTutorThoughts} style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,textAlign:'left',padding:'10px 12px',border:'1px solid var(--border-hairline)',borderRadius:'var(--radius-secondary)',background:'var(--surface-interactive)',color:'var(--ink-primary)',cursor:'pointer'}}><span><strong>Show ME thoughts</strong><br/><small>Research and processing steps</small></span><span style={{color:tutorThoughts?'var(--accent-complete)':'var(--ink-muted)',fontWeight:700}}>{tutorThoughts?'ON':'OFF'}</span></button>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '10px 12px',
                      borderRadius: 'var(--radius-secondary)',
                      background: 'var(--surface-interactive)',
                    }}
                  >
                    <span className="type-caption" style={{ fontWeight: 700 }}>
                      YouTube Integration
                    </span>
                    <span
                      className="type-timer"
                      style={{
                        fontSize: '0.7rem',
                        color: ytApiKeyConfigured ? 'var(--accent-complete)' : 'var(--ink-muted)',
                      }}
                    >
                      {ytApiKeyConfigured ? 'API KEY SAVED' : 'OPTIONAL'}
                    </span>
                  </div>

                  <p className="type-caption" style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: '0.76rem', lineHeight: 1.45 }}>
                    Single YouTube videos verify duration automatically without a key. Add a YouTube Data API v3 key to import full multi-video playlists automatically.
                  </p>

                  <input
                    type="password"
                    data-testid="settings-yt-api-key-input"
                    value={ytApiKeyInput}
                    onChange={(e) => setYtApiKeyInput(e.target.value)}
                    placeholder={ytApiKeyConfigured ? 'Enter new key to replace saved key' : 'AIza...'}
                    aria-label="YouTube Data API v3 key"
                    style={{
                      width: '100%',
                      padding: '9px 11px',
                      borderRadius: '10px',
                      border: '1px solid var(--border-strong)',
                      background: 'var(--surface-sunken)',
                      color: 'var(--ink-primary)',
                      fontSize: '0.8rem',
                      fontFamily: 'var(--font-mono)',
                      boxSizing: 'border-box',
                    }}
                  />

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    <button
                      type="button"
                      data-testid="settings-yt-save-btn"
                      disabled={ytApiKeyBusy || !ytApiKeyInput.trim()}
                      onClick={async () => {
                        setYtApiKeyBusy(true);
                        setYtApiKeyFeedback(null);
                        try {
                          const st = await setYouTubeApiKey(ytApiKeyInput.trim());
                          setYtApiKeyConfigured(st.apiKeyConfigured);
                          setYtApiKeyInput('');
                          setYtApiKeyFeedback({ ok: true, text: 'YouTube API key saved locally.' });
                          pushNotification('success', 'YouTube API key saved.', 'Playlist import enabled.', {
                            dedupeKey: 'settings:yt-key-saved',
                            durationMs: 4000,
                          });
                        } catch (err) {
                          setYtApiKeyFeedback({ ok: false, text: toUserFriendlyError(err) });
                        } finally {
                          setYtApiKeyBusy(false);
                        }
                      }}
                      className="type-caption"
                      style={{
                        flex: 1,
                        padding: '8px 10px',
                        borderRadius: '10px',
                        border: 'none',
                        background: 'var(--accent-action)',
                        color: '#111111',
                        fontWeight: 700,
                        fontSize: '0.75rem',
                        cursor: ytApiKeyBusy || !ytApiKeyInput.trim() ? 'not-allowed' : 'pointer',
                        opacity: !ytApiKeyInput.trim() ? 0.55 : 1,
                      }}
                    >
                      {ytApiKeyConfigured ? 'Replace Key' : 'Save Key'}
                    </button>

                    <button
                      type="button"
                      data-testid="settings-yt-test-btn"
                      disabled={ytApiKeyBusy || (!ytApiKeyInput.trim() && !ytApiKeyConfigured)}
                      onClick={async () => {
                        setYtApiKeyBusy(true);
                        setYtApiKeyFeedback(null);
                        try {
                          const res = await testYouTubeApiKey(ytApiKeyInput.trim() || undefined);
                          setYtApiKeyFeedback({ ok: res.ok, text: res.message });
                        } catch (err) {
                          setYtApiKeyFeedback({ ok: false, text: toUserFriendlyError(err) });
                        } finally {
                          setYtApiKeyBusy(false);
                        }
                      }}
                      className="type-caption"
                      style={{
                        padding: '8px 10px',
                        borderRadius: '10px',
                        border: '1px solid var(--border-strong)',
                        background: 'var(--surface-interactive)',
                        color: 'var(--ink-primary)',
                        fontWeight: 600,
                        fontSize: '0.75rem',
                        cursor: ytApiKeyBusy || (!ytApiKeyInput.trim() && !ytApiKeyConfigured) ? 'not-allowed' : 'pointer',
                      }}
                    >
                      Test
                    </button>

                    {ytApiKeyConfigured && (
                      <button
                        type="button"
                        data-testid="settings-yt-remove-btn"
                        disabled={ytApiKeyBusy}
                        onClick={async () => {
                          setYtApiKeyBusy(true);
                          setYtApiKeyFeedback(null);
                          try {
                            const st = await clearYouTubeApiKey();
                            setYtApiKeyConfigured(st.apiKeyConfigured);
                            setYtApiKeyFeedback({ ok: true, text: 'YouTube API key removed.' });
                          } catch (err) {
                            setYtApiKeyFeedback({ ok: false, text: toUserFriendlyError(err) });
                          } finally {
                            setYtApiKeyBusy(false);
                          }
                        }}
                        className="type-caption"
                        style={{
                          padding: '8px 10px',
                          borderRadius: '10px',
                          border: '1px solid var(--border-hairline)',
                          background: 'transparent',
                          color: 'var(--me-vermilion)',
                          fontWeight: 600,
                          fontSize: '0.75rem',
                          cursor: ytApiKeyBusy ? 'not-allowed' : 'pointer',
                        }}
                      >
                        Remove
                      </button>
                    )}
                  </div>

                  {ytApiKeyFeedback && (
                    <div
                      className="type-caption"
                      style={{
                        padding: '8px 10px',
                        borderRadius: '9px',
                        background: ytApiKeyFeedback.ok ? 'rgba(111,157,131,0.16)' : 'rgba(255,89,52,0.14)',
                        color: ytApiKeyFeedback.ok ? 'var(--accent-complete)' : 'var(--me-vermilion)',
                        fontSize: '0.74rem',
                      }}
                    >
                      {ytApiKeyFeedback.text}
                    </div>
                  )}
                </div>
              ) : (
                <>

              <button
                type="button"
                role="switch"
                aria-checked={enhancedAnimations}
                onClick={() => setEnhancedAnimations((v) => !v)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '9px 12px',
                  borderRadius: 'var(--radius-secondary)',
                  background: 'var(--surface-interactive)',
                  border: 'none',
                  cursor: 'pointer',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <MeIcon
                    name="xp"
                    size={15}
                    color={enhancedAnimations && !reducedMotion ? 'var(--accent-complete)' : 'var(--ink-muted)'}
                  />
                  <span className="type-caption" style={{ fontWeight: 600 }}>
                    Enhanced animations
                  </span>
                </span>
                <span
                  className="type-timer"
                  style={{
                    fontSize: '0.72rem',
                    color: enhancedAnimations && !reducedMotion ? 'var(--accent-complete)' : 'var(--ink-muted)',
                  }}
                >
                  {enhancedAnimations && !reducedMotion ? 'ON' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={particlesEnabled}
                onClick={() => setParticlesEnabled((v) => !v)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '9px 12px',
                  borderRadius: 'var(--radius-secondary)',
                  background: 'var(--surface-interactive)',
                  border: 'none',
                  cursor: 'pointer',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <MeIcon
                    name="growth"
                    size={15}
                    color={activeParticles ? 'var(--accent-complete)' : 'var(--ink-muted)'}
                  />
                  <span className="type-caption" style={{ fontWeight: 600 }}>
                    Particle effects
                  </span>
                </span>
                <span
                  className="type-timer"
                  style={{
                    fontSize: '0.72rem',
                    color: activeParticles ? 'var(--accent-complete)' : 'var(--ink-muted)',
                  }}
                >
                  {activeParticles ? 'ON' : 'OFF'}
                </span>
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={soundEnabled}
                onClick={() => setSoundEnabled((s) => !s)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '9px 12px',
                  borderRadius: 'var(--radius-secondary)',
                  background: 'var(--surface-interactive)',
                  border: 'none',
                  cursor: 'pointer',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                  <MeIcon name="volume" size={16} color={soundEnabled ? 'var(--accent-complete)' : 'var(--ink-muted)'} />
                  <span className="type-caption" style={{ fontWeight: 600 }}>
                    Completion sound
                  </span>
                </span>
                <span
                  className="type-timer"
                  style={{
                    fontSize: '0.72rem',
                    color: soundEnabled ? 'var(--accent-complete)' : 'var(--ink-muted)',
                  }}
                >
                  {soundEnabled ? 'ON' : 'OFF'}
                </span>
              </button>

              {onChangeStartupMode && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                    padding: '9px 12px',
                    borderRadius: 'var(--radius-secondary)',
                    background: 'var(--surface-interactive)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span className="type-caption" style={{ fontWeight: 600 }}>
                      Startup animation
                    </span>
                    <span className="type-timer" style={{ fontSize: '0.7rem', color: 'var(--ink-muted)' }}>
                      {startupMode === 'cinematic' ? '2.6S' : startupMode === 'short' ? '0.5S' : 'OFF'}
                    </span>
                  </div>
                  <div
                    role="radiogroup"
                    aria-label="Startup animation mode"
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, 1fr)',
                      gap: '4px',
                      background: 'var(--surface-sunken)',
                      padding: '3px',
                      borderRadius: '10px',
                    }}
                  >
                    {(['cinematic', 'short', 'disabled'] as const).map((option) => {
                      const selected = startupMode === option;
                      return (
                        <button
                          key={option}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => onChangeStartupMode(option)}
                          className="type-caption"
                          style={{
                            padding: '5px 4px',
                            borderRadius: '7px',
                            border: 'none',
                            cursor: 'pointer',
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            background: selected ? 'var(--accent-action)' : 'transparent',
                            color: selected ? '#111111' : 'var(--ink-secondary)',
                            transition: reducedMotion ? 'none' : 'background-color 140ms ease, color 140ms ease',
                          }}
                        >
                          {option === 'cinematic' ? 'Cinematic' : option === 'short' ? 'Short' : 'Off'}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {import.meta.env.DEV && onOpenCharacterLab && (
                <button
                  type="button"
                  data-testid="preferences-open-character-lab"
                  onClick={() => {
                    setSettingsOpen(false);
                    onOpenCharacterLab();
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: 'var(--radius-secondary)',
                    border: '1px solid var(--border-strong)',
                    background: 'var(--surface-sunken)',
                    color: 'var(--ink-primary)',
                    cursor: 'pointer',
                  }}
                >
                  <span className="type-caption" style={{ fontWeight: 700 }}>
                    Character Lab (Dev)
                  </span>
                  <span className="type-timer" style={{ fontSize: '0.7rem', color: 'var(--accent-action)', fontWeight: 700 }}>
                    BENCHMARK →
                  </span>
                </button>
              )}

              <div className="type-caption" style={{ color: 'var(--ink-muted)', fontSize: '0.74rem', marginTop: 2 }}>
                Shortcuts: N add task · Alt+N Inbox · Alt+F focus
              </div>
              </>
              )}
            </m.section>
          )}
        </AnimatePresence>
      </div>
  );
};
