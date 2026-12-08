import type {
  AuthoritativeLearningResolution,
  LearningCourseAggregate,
  ScheduledLearningSession,
  TodayLearningOverview,
} from '@me/contracts';
import { getCourseDisplayTitle } from './courseDisplay.ts';
import { formatHumanDuration, formatSecondsClock } from './segmentation.ts';
import { maxAllowedMissingSeconds } from './progressTracker.ts';

function isCourseRepairNeeded(course: LearningCourseAggregate): boolean {
  return course.integrityStatus !== 'ok' || course.metadataVerificationState !== 'verified';
}

function selectActiveSessionForCourse(
  course: LearningCourseAggregate,
  preferredSessionId?: string
): ScheduledLearningSession | undefined {
  if (preferredSessionId) {
    const found = course.sessions.find((s) => s.id === preferredSessionId);
    if (found) return found;
  }
  // Never reopen a second untouched session ahead of an active exam or existing partial session.
  return (
    course.sessions.find((s) => s.state === 'exam_active') ??
    course.sessions.find((s) => s.state === 'exam_ready') ??
    course.sessions.find((s) => s.state === 'content_complete') ??
    course.sessions.find((s) => s.state === 'in_progress') ??
    course.sessions.find((s) => s.state === 'incomplete_coverage') ??
    course.sessions.find((s) => s.state === 'ready') ??
    course.sessions.find((s) => s.state === 'missed') ??
    course.sessions.find((s) => s.state === 'paused') ??
    course.sessions.find((s) => s.state === 'upcoming') ??
    course.sessions[course.sessions.length - 1]
  );
}

/**
 * Computes the single authoritative learning/examination action for a course or explicit session.
 * Consumed by TodayWorkspace, LearnWorkspace, CourseDetailView, LearningPlayerView, ExamSessionView,
 * and scheduled reminders so every screen routes identically and never opens an exhausted player
 * when learning content is complete or an exam is active/ready/blocked on material.
 */
export function resolveLearningAction(
  course: LearningCourseAggregate | null | undefined,
  preferredSessionId?: string
): AuthoritativeLearningResolution {
  if (!course) {
    return {
      action: 'NO_ACTION_AVAILABLE',
      displayTitle: 'Start a Course.',
      positionSec: 0,
      uniqueCoveredSec: 0,
      targetQuotaSec: 0,
      remainingLearningSec: 0,
      examDurationSec: 0,
      primaryLabel: 'Add Course',
      secondaryLabel: 'Import a YouTube course to begin.',
      reason: 'No active courses available.',
    };
  }

  const displayTitle = getCourseDisplayTitle(course);

  if (isCourseRepairNeeded(course)) {
    return {
      action: 'REPAIR_COURSE',
      courseId: course.id,
      planVersion: course.planVersion,
      courseLifecycle: course.status,
      contentState: course.integrityStatus,
      displayTitle,
      positionSec: 0,
      uniqueCoveredSec: course.verifiedCoveredSec,
      targetQuotaSec: course.totalDurationSec,
      remainingLearningSec: Math.max(0, course.totalDurationSec - course.verifiedCoveredSec),
      examDurationSec: (course.examDurationMinutes ?? 15) * 60,
      scheduledTimeLabel: course.preferredStartTimeLocal,
      primaryLabel: 'Repair Course',
      secondaryLabel: course.integrityReason ?? 'Course length must be verified before continuing.',
      reason: course.integrityReason,
    };
  }

  const session = selectActiveSessionForCourse(course, preferredSessionId);
  if (!session) {
    return {
      action: 'NO_ACTION_AVAILABLE',
      courseId: course.id,
      planVersion: course.planVersion,
      courseLifecycle: course.status,
      displayTitle,
      positionSec: 0,
      uniqueCoveredSec: course.verifiedCoveredSec,
      targetQuotaSec: course.totalDurationSec,
      remainingLearningSec: 0,
      examDurationSec: 0,
      primaryLabel: 'View Course',
      secondaryLabel: 'All sessions complete.',
      reason: 'No remaining sessions in course.',
    };
  }

  const firstSeg = session.segments[0];
  const lastSeg = session.segments[session.segments.length - 1];
  const checkpoint = course.checkpoints[session.id];
  const quotaSec = session.targetQuotaSec && session.targetQuotaSec > 0 ? session.targetQuotaSec : session.totalDurationSec;
  const coveredSec = session.uniqueCoveredSec ?? session.verifiedCoverageSec ?? 0;
  const remainingLearningSec = Math.max(0, quotaSec - coveredSec);
  const tolerance = maxAllowedMissingSeconds(quotaSec);
  const learningSatisfied =
    (coveredSec > 0 && remainingLearningSec <= tolerance) ||
    session.state === 'exam_ready' ||
    session.state === 'exam_active' ||
    session.state === 'completed';

  const segStart = firstSeg?.startSec ?? session.cursorStartSec ?? 0;
  const segEnd = lastSeg?.endSec ?? segStart + quotaSec;
  let resumePos = checkpoint
    ? Math.max(segStart, Math.floor(checkpoint.positionSec))
    : segStart;

  // Never send a partially completed user straight back to an exhausted end boundary!
  let boundaryGapRecoverySec: number | undefined;
  if (!learningSatisfied && remainingLearningSec > tolerance && resumePos >= Math.max(segStart + 1, segEnd - 3)) {
    resumePos = Math.max(segStart, Math.min(segEnd - 1, Math.floor(segStart + coveredSec)));
    boundaryGapRecoverySec = remainingLearningSec;
  }

  const examDurationSec = session.examDurationSec ?? (course.examDurationMinutes ?? 15) * 60;
  const sessionLabel = `Session ${String(session.sessionNumber).padStart(2, '0')} of ${String(course.totalSessionsCount).padStart(2, '0')}`;

  if (session.state === 'completed') {
    if (session.assessmentStatus === 'passed') {
      return {
        action: 'VIEW_RESULT',
        courseId: course.id,
        sessionId: session.id,
        planVersion: course.planVersion,
        courseLifecycle: course.status,
        sessionState: session.state,
        contentState: course.integrityStatus,
        assessmentStatus: session.assessmentStatus,
        displayTitle,
        videoId: checkpoint?.videoId ?? firstSeg?.videoId,
        positionSec: resumePos,
        uniqueCoveredSec: coveredSec,
        targetQuotaSec: quotaSec,
        remainingLearningSec: 0,
        examDurationSec,
        scheduledTimeLabel: course.preferredStartTimeLocal,
        primaryLabel: 'View Result',
        secondaryLabel: `${sessionLabel} · Passed`,
      };
    }
    return {
      action: 'NO_ACTION_AVAILABLE',
      courseId: course.id,
      sessionId: session.id,
      planVersion: course.planVersion,
      courseLifecycle: course.status,
      sessionState: session.state,
      contentState: course.integrityStatus,
      assessmentStatus: session.assessmentStatus,
      displayTitle,
      positionSec: resumePos,
      uniqueCoveredSec: coveredSec,
      targetQuotaSec: quotaSec,
      remainingLearningSec: 0,
      examDurationSec,
      primaryLabel: 'View Course',
      secondaryLabel: `${sessionLabel} · Completed`,
    };
  }

  if (session.state === 'exam_active' || session.assessmentStatus === 'in_progress') {
    return {
      action: 'RESUME_EXAM',
      courseId: course.id,
      sessionId: session.id,
      planVersion: course.planVersion,
      courseLifecycle: course.status,
      sessionState: session.state,
      contentState: course.integrityStatus,
      assessmentStatus: session.assessmentStatus,
      displayTitle,
      videoId: checkpoint?.videoId ?? firstSeg?.videoId,
      positionSec: resumePos,
      uniqueCoveredSec: coveredSec,
      targetQuotaSec: quotaSec,
      remainingLearningSec: 0,
      examDurationSec,
      scheduledTimeLabel: course.preferredStartTimeLocal,
      primaryLabel: 'Resume Exam',
      secondaryLabel: `${sessionLabel} · 15m exam in progress`,
    };
  }

  if (learningSatisfied) {
    if (session.assessmentStatus === 'insufficient_material') {
      return {
        action: 'ADD_LEARNING_MATERIAL',
        courseId: course.id,
        sessionId: session.id,
        planVersion: course.planVersion,
        courseLifecycle: course.status,
        sessionState: session.state,
        contentState: course.integrityStatus,
        assessmentStatus: session.assessmentStatus,
        displayTitle,
        videoId: firstSeg?.videoId,
        positionSec: resumePos,
        uniqueCoveredSec: coveredSec,
        targetQuotaSec: quotaSec,
        remainingLearningSec: 0,
        examDurationSec,
        scheduledTimeLabel: course.preferredStartTimeLocal,
        primaryLabel: 'Add Lecture Material',
        secondaryLabel: `${sessionLabel} · Learning complete, material needed for exam`,
      };
    }

    if (session.assessmentStatus === 'ready') {
      return {
        action: 'START_EXAM',
        courseId: course.id,
        sessionId: session.id,
        planVersion: course.planVersion,
        courseLifecycle: course.status,
        sessionState: session.state,
        contentState: course.integrityStatus,
        assessmentStatus: 'ready',
        displayTitle,
        videoId: firstSeg?.videoId,
        positionSec: resumePos,
        uniqueCoveredSec: coveredSec,
        targetQuotaSec: quotaSec,
        remainingLearningSec: 0,
        examDurationSec,
        scheduledTimeLabel: course.preferredStartTimeLocal,
        primaryLabel: 'Start Exam',
        secondaryLabel: `${sessionLabel} · 30 questions · 15 minutes`,
      };
    }

    if (session.assessmentStatus === 'passed') {
      return {
        action: 'VIEW_RESULT',
        courseId: course.id,
        sessionId: session.id,
        planVersion: course.planVersion,
        courseLifecycle: course.status,
        sessionState: session.state,
        contentState: course.integrityStatus,
        assessmentStatus: 'passed',
        displayTitle,
        videoId: firstSeg?.videoId,
        positionSec: resumePos,
        uniqueCoveredSec: coveredSec,
        targetQuotaSec: quotaSec,
        remainingLearningSec: 0,
        examDurationSec,
        scheduledTimeLabel: course.preferredStartTimeLocal,
        primaryLabel: 'View Exam Result',
        secondaryLabel: `${sessionLabel} · Exam passed`,
      };
    }

    if (session.assessmentStatus === 'failed' || session.assessmentStatus === 'expired') {
      return {
        action: 'RETRY_EXAM_PREPARATION',
        courseId: course.id,
        sessionId: session.id,
        planVersion: course.planVersion,
        courseLifecycle: course.status,
        sessionState: session.state,
        contentState: course.integrityStatus,
        assessmentStatus: session.assessmentStatus,
        displayTitle,
        videoId: firstSeg?.videoId,
        positionSec: resumePos,
        uniqueCoveredSec: coveredSec,
        targetQuotaSec: quotaSec,
        remainingLearningSec: 0,
        examDurationSec,
        scheduledTimeLabel: course.preferredStartTimeLocal,
        primaryLabel: 'Retry Exam',
        secondaryLabel: `${sessionLabel} · Ready for retake`,
      };
    }

    // Content finished, but no verified assessment persisted yet -> open preparation screen!
    return {
      action: 'PREPARE_EXAM',
      courseId: course.id,
      sessionId: session.id,
      planVersion: course.planVersion,
      courseLifecycle: course.status,
      sessionState: session.state,
      contentState: course.integrityStatus,
      assessmentStatus: session.assessmentStatus,
      displayTitle,
      videoId: firstSeg?.videoId,
      positionSec: resumePos,
      uniqueCoveredSec: coveredSec,
      targetQuotaSec: quotaSec,
      remainingLearningSec: 0,
      examDurationSec,
      scheduledTimeLabel: course.preferredStartTimeLocal,
      primaryLabel: 'Prepare Exam',
      secondaryLabel: `${sessionLabel} · Checking lecture material for exam`,
    };
  }

  const hasProgress = Boolean(checkpoint && checkpoint.positionSec > segStart + 1) || coveredSec > 0;
  const remMinLabel = remainingLearningSec >= 60
    ? `${Math.ceil(remainingLearningSec / 60)} min learning`
    : `${formatHumanDuration(remainingLearningSec)} learning`;

  return {
    action: hasProgress ? 'RESUME_LEARNING' : 'START_LEARNING',
    courseId: course.id,
    sessionId: session.id,
    planVersion: course.planVersion,
    courseLifecycle: course.status,
    sessionState: session.state,
    contentState: course.integrityStatus,
    assessmentStatus: session.assessmentStatus,
    displayTitle,
    videoId: checkpoint?.videoId ?? firstSeg?.videoId ?? course.videos[0]?.videoId,
    positionSec: resumePos,
    boundaryGapRecoverySec,
    uniqueCoveredSec: coveredSec,
    targetQuotaSec: quotaSec,
    remainingLearningSec,
    examDurationSec,
    scheduledTimeLabel: course.preferredStartTimeLocal,
    primaryLabel: hasProgress ? 'Resume' : 'Start Learning',
    secondaryLabel:
      examDurationSec > 0
        ? `${remMinLabel} · ${Math.round(examDurationSec / 60)} min exam`
        : `${remMinLabel} remaining`,
  };
}

/**
 * Resolves Today overview DTO consistently with full courses array when available.
 */
export function resolveOverviewLearningAction(
  overview: TodayLearningOverview | null,
  courses?: readonly LearningCourseAggregate[]
): AuthoritativeLearningResolution {
  if (!overview) {
    return resolveLearningAction(null);
  }
  if (courses && overview.nextCourseId) {
    const found = courses.find((c) => c.id === overview.nextCourseId);
    if (found) {
      return resolveLearningAction(found, overview.nextSessionId);
    }
  }
  if (!overview.hasActiveCourses || !overview.nextCourseId || !overview.nextSessionId) {
    if (overview.repairRequiredCount > 0) {
      return {
        action: 'REPAIR_COURSE',
        displayTitle: 'Repair Course Schedule.',
        positionSec: 0,
        uniqueCoveredSec: 0,
        targetQuotaSec: 0,
        remainingLearningSec: 0,
        examDurationSec: 0,
        primaryLabel: 'Verify Course',
        secondaryLabel: `${overview.repairRequiredCount} course waiting for verification`,
      };
    }
    return resolveLearningAction(null);
  }

  const displayTitle = getCourseDisplayTitle({
    title: overview.nextCourseTitle ?? 'Course',
    shortTitle: overview.nextCourseShortTitle,
  });
  const remSec = overview.remainingDurationSec ?? 0;
  const assess = overview.nextAssessmentStatus;
  let action: AuthoritativeLearningResolution['action'] =
    (overview.resumePositionSec ?? 0) > 1 ? 'RESUME_LEARNING' : 'START_LEARNING';
  let primaryLabel = action === 'RESUME_LEARNING' ? 'Resume' : 'Start Learning';
  let secondaryLabel = `${Math.max(1, Math.ceil(remSec / 60))} min learning · 15 min exam`;

  if (assess === 'in_progress') {
    action = 'RESUME_EXAM';
    primaryLabel = 'Resume Exam';
    secondaryLabel = '30 questions · 15m exam in progress';
  } else if (assess === 'ready') {
    action = 'START_EXAM';
    primaryLabel = 'Start Exam';
    secondaryLabel = '30 questions · 15 minutes';
  } else if (assess === 'insufficient_material') {
    action = 'ADD_LEARNING_MATERIAL';
    primaryLabel = 'Add Lecture Material';
    secondaryLabel = 'Learning complete · material needed for exam';
  } else if (assess === 'passed') {
    action = 'VIEW_RESULT';
    primaryLabel = 'View Result';
    secondaryLabel = 'Exam passed';
  } else if (remSec === 0) {
    action = 'PREPARE_EXAM';
    primaryLabel = 'Prepare Exam';
    secondaryLabel = 'Preparing your exam from covered material';
  }

  return {
    action,
    courseId: overview.nextCourseId,
    sessionId: overview.nextSessionId,
    assessmentStatus: assess,
    displayTitle,
    positionSec: Math.round(overview.resumePositionSec ?? 0),
    uniqueCoveredSec: 0,
    targetQuotaSec: remSec,
    remainingLearningSec: remSec,
    examDurationSec: 900,
    scheduledTimeLabel: overview.scheduledTimeLabel,
    primaryLabel,
    secondaryLabel,
  };
}

export function formatSessionRelativeClock(coveredSec: number, quotaSec: number): string {
  const safeQuota = Math.max(0, Math.round(quotaSec));
  const safeCovered = Math.max(0, Math.min(safeQuota, Math.round(coveredSec)));
  const fmt = (sec: number) => {
    if (safeQuota >= 3600) return formatSecondsClock(sec);
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };
  return `${fmt(safeCovered)} / ${fmt(safeQuota)}`;
}
