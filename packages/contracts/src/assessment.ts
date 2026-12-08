import type { LocalDateString, UtcIsoString, UuidV7 } from './models.ts';

export const DAILY_EXAM_DURATION_MINUTES = 15 as const;
export const DAILY_EXAM_DURATION_SEC = DAILY_EXAM_DURATION_MINUTES * 60;
export const EXAM_QUESTION_COUNT = 30 as const;
export const EXAM_PASS_THRESHOLD_PERCENT = 70 as const;
export const EXAM_DISTINCTION_THRESHOLD_PERCENT = 90 as const;

export type TranscriptSourceKind =
  | 'srt_import'
  | 'vtt_import'
  | 'official_cs50_srt'
  | 'creator_transcript'
  | 'youtube_captions_api_authorized'
  | 'whisper_local_authorized_media'
  | 'manual_notes';

export type ContentIntelligenceAvailability =
  | 'verified_transcript_available'
  | 'notes_only_sufficient'
  | 'captions_unavailable_via_api'
  | 'insufficient_grounded_material';

export interface TranscriptEntry {
  readonly id: string;
  readonly courseId: UuidV7;
  readonly sourceId: string;
  readonly sourceVideoId: string;
  readonly videoId: string;
  readonly orderIndex: number;
  readonly startSec: number;
  readonly endSec: number;
  readonly text: string;
  readonly sanitized: boolean;
}

export interface TranscriptSourceRecord {
  readonly id: string;
  readonly courseId: UuidV7;
  readonly sourceKind: TranscriptSourceKind;
  readonly languageCode: string;
  readonly label: string;
  readonly entryCount: number;
  readonly coveredSec: number;
  readonly attributionNote?: string;
  readonly createdAtUtc: UtcIsoString;
}

export interface WatchedTranscriptExcerpt {
  readonly entryId: string;
  readonly sourceVideoId: string;
  readonly videoId: string;
  readonly startSec: number;
  readonly endSec: number;
  readonly text: string;
}

export interface ExamCoverageSnapshot {
  readonly id: string;
  readonly sessionId: UuidV7;
  readonly courseId: UuidV7;
  readonly snapshotHash: string;
  readonly civilDateLocal: LocalDateString;
  readonly cursorStartSec: number;
  readonly cursorEndSec: number;
  readonly uniqueWatchedSec: number;
  readonly skippedSec: number;
  readonly watchedIntervalsJson: string;
  readonly skippedIntervalsJson: string;
  readonly groundedExcerptCount: number;
  readonly totalGroundedWords: number;
  readonly availabilityStatus: ContentIntelligenceAvailability;
  readonly createdAtUtc: UtcIsoString;
}

export type ExamLifecycleState =
  | 'NOT_REQUIRED'
  | 'WATCHING'
  | 'EXAM_READY'
  | 'PREPARING_EXAM'
  | 'EXAM_ACTIVE'
  | 'SUBMITTING_EXAM'
  | 'GRADED'
  | 'EXPIRED'
  | 'INSUFFICIENT_MATERIAL'
  | 'RECOVERY_REQUIRED';

export type AuthoritativeExamLifecycle =
  | 'LEARNING_INCOMPLETE'
  | 'CONTENT_COMPLETE'
  | 'CHECKING_MATERIAL'
  | 'MATERIAL_REQUIRED'
  | 'PROVIDER_UNAVAILABLE'
  | 'GENERATING'
  | 'VALIDATING'
  | 'READY'
  | 'IN_PROGRESS'
  | 'SUBMITTING'
  | 'GRADED'
  | 'GENERATION_FAILED'
  | 'RECOVERY_REQUIRED';

export interface CompilationOffsetMapping {
  readonly compilationSourceId: string;
  readonly lectureKey: string;
  readonly lectureTitle: string;
  readonly transcriptId: string;
  readonly compilationStartSec: number;
  readonly compilationEndSec: number;
  readonly transcriptRelativeOffsetSec: number;
  readonly verifiedStatus: 'verified' | 'unverified_manual' | 'mismatch_excluded';
  readonly mappingVersion: string;
}

export type ExamOptionKey = 'A' | 'B' | 'C' | 'D';

export interface GroundedAssessmentQuestion {
  readonly id: string;
  readonly questionNumber: number;
  readonly prompt: string;
  readonly options: Readonly<Record<ExamOptionKey, string>>;
  readonly correctOption: ExamOptionKey;
  readonly explanation: string;
  readonly sourceVideoId: string;
  readonly videoId: string;
  readonly sourceStartSec: number;
  readonly sourceEndSec: number;
  readonly sourceExcerpt: string;
  readonly groundingScore: number;
}

export interface AssessmentDefinition {
  readonly id: string;
  readonly courseId: UuidV7;
  readonly sessionId: UuidV7;
  readonly snapshotId: string;
  readonly generatorKind: 'local_llm' | 'deterministic_grounded' | 'unavailable';
  readonly modelIdentifier?: string;
  readonly questionCount: number;
  readonly timeLimitSec: number;
  readonly passThresholdPercent: number;
  readonly questions: readonly GroundedAssessmentQuestion[];
  readonly groundingVerified: boolean;
  readonly createdAtUtc: UtcIsoString;
}

export interface ExamAnswerRecord {
  readonly questionId: string;
  readonly selectedOption?: ExamOptionKey;
  readonly flagged: boolean;
  readonly updatedAtUtc: UtcIsoString;
}

export interface ExamAttemptRecord {
  readonly id: string;
  readonly assessmentId: string;
  readonly courseId: UuidV7;
  readonly sessionId: UuidV7;
  readonly attemptNumber: number;
  readonly mode: 'graded' | 'practice';
  readonly state: ExamLifecycleState;
  readonly currentQuestionIndex: number;
  readonly startedAtUtc: UtcIsoString;
  readonly deadlineAtUtc: UtcIsoString;
  readonly monotonicElapsedSec: number;
  readonly submittedAtUtc?: UtcIsoString;
  readonly expiredOnRecovery: boolean;
  readonly answers: Readonly<Record<string, ExamAnswerRecord>>;
}

export interface ExamQuestionBreakdown {
  readonly questionId: string;
  readonly questionNumber: number;
  readonly prompt: string;
  readonly options: Readonly<Record<ExamOptionKey, string>>;
  readonly selectedOption?: ExamOptionKey;
  readonly correctOption: ExamOptionKey;
  readonly isCorrect: boolean;
  readonly explanation: string;
  readonly sourceVideoId: string;
  readonly videoId: string;
  readonly sourceStartSec: number;
  readonly sourceEndSec: number;
  readonly sourceExcerpt: string;
}

export interface ExamResultRecord {
  readonly id: string;
  readonly attemptId: string;
  readonly assessmentId: string;
  readonly courseId: UuidV7;
  readonly sessionId: UuidV7;
  readonly attemptNumber: number;
  readonly mode: 'graded' | 'practice';
  readonly totalQuestions: number;
  readonly answeredCount: number;
  readonly correctCount: number;
  readonly scorePercent: number;
  readonly passed: boolean;
  readonly distinction: boolean;
  readonly expiredAutoSubmitted: boolean;
  readonly xpAwarded: number;
  readonly xpOutboxEventId?: string;
  readonly completedAtUtc: UtcIsoString;
  readonly breakdown: readonly ExamQuestionBreakdown[];
}

export interface LocalAiRuntimeReport {
  readonly ollamaDetected: boolean;
  readonly llamaCliDetected: boolean;
  readonly whisperCliDetected: boolean;
  readonly whisperModelPath?: string;
  readonly cpuSummary: string;
  readonly ramGb: number;
  readonly gpuSummary: string;
  readonly activeLlmModel?: string;
  readonly statusMessage: string;
}
