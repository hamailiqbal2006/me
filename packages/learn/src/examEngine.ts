import {
  DAILY_EXAM_DURATION_SEC,
  EXAM_DISTINCTION_THRESHOLD_PERCENT,
  EXAM_PASS_THRESHOLD_PERCENT,
  type AssessmentDefinition,
  type ExamAnswerRecord,
  type ExamAttemptRecord,
  type ExamOptionKey,
  type ExamQuestionBreakdown,
  type ExamResultRecord,
  type UtcIsoString,
} from '@me/contracts';

export function createExamAttempt(params: {
  readonly attemptId: string;
  readonly assessment: AssessmentDefinition;
  readonly attemptNumber: number;
  readonly mode: 'graded' | 'practice';
  readonly nowUtcIso?: UtcIsoString;
}): ExamAttemptRecord {
  const startIso = params.nowUtcIso ?? new Date().toISOString();
  const startMs = Date.parse(startIso);
  const limitMs = Math.max(60, params.assessment.timeLimitSec || DAILY_EXAM_DURATION_SEC) * 1000;
  const deadlineIso = new Date(startMs + limitMs).toISOString();

  return {
    id: params.attemptId,
    assessmentId: params.assessment.id,
    courseId: params.assessment.courseId,
    sessionId: params.assessment.sessionId,
    attemptNumber: Math.max(1, params.attemptNumber),
    mode: params.mode,
    state: 'EXAM_ACTIVE',
    currentQuestionIndex: 0,
    startedAtUtc: startIso,
    deadlineAtUtc: deadlineIso,
    monotonicElapsedSec: 0,
    expiredOnRecovery: false,
    answers: {},
  };
}

export interface ExamClockStatus {
  readonly remainingSec: number;
  readonly elapsedSec: number;
  readonly totalLimitSec: number;
  readonly expired: boolean;
  readonly warningLevel: 'normal' | 'five_min' | 'one_min' | 'expired';
}

/**
 * Evaluates persistent exam timer using persisted UTC deadline + monotonic floor
 * so closing/reopening ME or rolling OS clocks backward never resets exam time.
 */
export function evaluateExamClock(params: {
  readonly attempt: Pick<ExamAttemptRecord, 'startedAtUtc' | 'deadlineAtUtc' | 'monotonicElapsedSec'>;
  readonly timeLimitSec: number;
  readonly nowUtcIso?: UtcIsoString;
}): ExamClockStatus {
  const startMs = Date.parse(params.attempt.startedAtUtc);
  const deadlineMs = Date.parse(params.attempt.deadlineAtUtc);
  const nowMs = Date.parse(params.nowUtcIso ?? new Date().toISOString());
  const totalLimitSec = Math.max(60, Math.round(params.timeLimitSec || (deadlineMs - startMs) / 1000));

  const wallElapsed = Number.isFinite(nowMs) && Number.isFinite(startMs)
    ? Math.max(0, Math.floor((nowMs - startMs) / 1000))
    : params.attempt.monotonicElapsedSec;

  const effectiveElapsed = Math.max(params.attempt.monotonicElapsedSec, wallElapsed);
  const remainingByWall = Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000));
  const remainingByMonotonic = Math.max(0, totalLimitSec - effectiveElapsed);
  const remainingSec = Math.min(remainingByWall, remainingByMonotonic);
  const expired = remainingSec <= 0;

  let warningLevel: ExamClockStatus['warningLevel'] = 'normal';
  if (expired) {
    warningLevel = 'expired';
  } else if (remainingSec <= 60) {
    warningLevel = 'one_min';
  } else if (remainingSec <= 300) {
    warningLevel = 'five_min';
  }

  return {
    remainingSec,
    elapsedSec: Math.min(totalLimitSec, effectiveElapsed),
    totalLimitSec,
    expired,
    warningLevel,
  };
}

export function saveAnswerInAttempt(
  attempt: ExamAttemptRecord,
  questionId: string,
  selectedOption: ExamOptionKey | undefined,
  flagged?: boolean,
  nowUtcIso?: UtcIsoString
): ExamAttemptRecord {
  if (attempt.state === 'GRADED' || attempt.state === 'EXPIRED') {
    return attempt;
  }
  const existing = attempt.answers[questionId];
  const updated: ExamAnswerRecord = {
    questionId,
    selectedOption: selectedOption !== undefined ? selectedOption : existing?.selectedOption,
    flagged: flagged !== undefined ? flagged : existing?.flagged ?? false,
    updatedAtUtc: nowUtcIso ?? new Date().toISOString(),
  };
  return {
    ...attempt,
    answers: {
      ...attempt.answers,
      [questionId]: updated,
    },
  };
}

export function gradeExamAttempt(params: {
  readonly resultId: string;
  readonly assessment: AssessmentDefinition;
  readonly attempt: ExamAttemptRecord;
  readonly expiredAutoSubmitted: boolean;
  readonly completedAtUtc?: UtcIsoString;
}): ExamResultRecord {
  const completedAt = params.completedAtUtc ?? new Date().toISOString();
  const totalQuestions = Math.max(1, params.assessment.questions.length);

  let answeredCount = 0;
  let correctCount = 0;

  const breakdown: ExamQuestionBreakdown[] = params.assessment.questions.map((q) => {
    const ans = params.attempt.answers[q.id];
    const selectedOption = ans?.selectedOption;
    if (selectedOption) answeredCount += 1;
    const isCorrect = selectedOption === q.correctOption;
    if (isCorrect) correctCount += 1;

    return {
      questionId: q.id,
      questionNumber: q.questionNumber,
      prompt: q.prompt,
      options: q.options,
      selectedOption,
      correctOption: q.correctOption,
      isCorrect,
      explanation: q.explanation,
      sourceVideoId: q.sourceVideoId,
      videoId: q.videoId,
      sourceStartSec: q.sourceStartSec,
      sourceEndSec: q.sourceEndSec,
      sourceExcerpt: q.sourceExcerpt,
    };
  });

  const scorePercent = Math.min(100, Math.max(0, Math.round((correctCount / totalQuestions) * 100)));
  const passed = scorePercent >= (params.assessment.passThresholdPercent || EXAM_PASS_THRESHOLD_PERCENT);
  const distinction = scorePercent >= EXAM_DISTINCTION_THRESHOLD_PERCENT;

  const xpAwarded =
    params.attempt.mode === 'graded' && passed
      ? distinction
        ? 30
        : 20
      : 0;

  return {
    id: params.resultId,
    attemptId: params.attempt.id,
    assessmentId: params.assessment.id,
    courseId: params.assessment.courseId,
    sessionId: params.assessment.sessionId,
    attemptNumber: params.attempt.attemptNumber,
    mode: params.attempt.mode,
    totalQuestions,
    answeredCount,
    correctCount,
    scorePercent,
    passed,
    distinction,
    expiredAutoSubmitted: params.expiredAutoSubmitted,
    xpAwarded,
    xpOutboxEventId: xpAwarded > 0 ? `exam_pass:${params.attempt.id}` : undefined,
    completedAtUtc: completedAt,
    breakdown,
  };
}
