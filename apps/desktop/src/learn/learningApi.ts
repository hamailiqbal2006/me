import { invoke } from '@tauri-apps/api/core';
import type {
  AssessmentDefinition,
  CourseStatus,
  DailySkipBudgetRecord,
  ExamAttemptRecord,
  ExamCoverageSnapshot,
  ExamOptionKey,
  ExamResultRecord,
  GeneratedLearningPlan,
  LearningContentReference,
  LearningCourseAggregate,
  LearningPlaybackCheckpoint,
  LearningSessionStatus,
  LearningSourceKind,
  LocalAiRuntimeReport,
  MetadataProviderKind,
  MetadataVerificationState,
  SourceVideoDescriptor,
  TodayLearningOverview,
  TranscriptEntry,
  TranscriptSourceRecord,
  YouTubeMetadataResult,
} from '@me/contracts';
import { LEARNING_POLICY_VERSION } from '@me/contracts';
import { addDaysToLocalDate } from '@me/learn';

export interface LearningStorageStatus {
  readonly encryptedCipher: string;
  readonly apiKeyConfigured: boolean;
  readonly dbInitialized: boolean;
}

export interface ApiKeyTestResult {
  readonly ok: boolean;
  readonly statusCode: number;
  readonly message: string;
}

export interface WatchTickPersistedSummary {
  readonly sessionId: string;
  readonly actualElapsedSec: number;
  readonly verifiedCoverageSec: number;
  readonly uniqueCoveredSec?: number;
  readonly skippedSec?: number;
  readonly targetQuotaSec?: number;
  readonly missingSec: number;
  readonly allowedMissingSec: number;
  readonly coveragePercent: number;
  readonly eligibleForCompletion: boolean;
  readonly sessionState?: string;
}

export interface AcceptIntentionalSkipResult {
  readonly accepted: boolean;
  readonly shouldSnapBack: boolean;
  readonly snapBackSec: number;
  readonly targetSec: number;
  readonly netSkippedSec: number;
  readonly budget: DailySkipBudgetRecord;
  readonly summary: WatchTickPersistedSummary;
  readonly adaptiveExtendedEndSec: number;
  readonly message: string;
}

export interface CompilationTranscriptMappingItem {
  readonly id: string;
  readonly sourceVideoId: string;
  readonly lectureKey: string;
  readonly lectureTitle: string;
  readonly compilationStartSec: number;
  readonly compilationEndSec: number;
  readonly verifiedStatus: 'verified' | 'unverified_manual' | 'mismatch_excluded' | string;
}

export interface SessionIntelligenceBundle {
  readonly sources: readonly TranscriptSourceRecord[];
  readonly entries: readonly TranscriptEntry[];
  readonly watchedIntervals: readonly { readonly sourceVideoId: string; readonly startSec: number; readonly endSec: number }[];
  readonly skippedIntervals: readonly { readonly sourceVideoId: string; readonly startSec: number; readonly endSec: number }[];
  readonly compilationMappings?: readonly CompilationTranscriptMappingItem[];
}

export interface BoundaryRecoveryResult {
  readonly mode: 'seek_internal_gap' | 'extended_boundary' | 'eligible_for_content_complete' | string;
  readonly resumeTargetSec: number;
  readonly segmentId: string;
  readonly videoId: string;
  readonly missingSec: number;
  readonly adaptiveExtendedSec?: number;
  readonly adaptiveEndSec: number;
  readonly message: string;
}

export interface LegacyShortPlanUpgradePreview {
  readonly courseId: string;
  readonly courseTitle: string;
  readonly currentDailyMinutes: number;
  readonly proposedDailyMinutes: number;
  readonly remainingSourceSec: number;
  readonly completedSessionsPreserved: number;
  readonly estimatedRemainingSessions: number;
  readonly updatedCompletionDateLocal: string;
  readonly examDurationMinutes: number;
  readonly conflictCount: number;
  readonly conflictSummary?: string;
}

export interface DiscoveredCs50Lecture {
  readonly weekNumber: number;
  readonly lectureKey: string;
  readonly title: string;
  readonly srtUrl: string;
  readonly txtUrl: string;
  readonly notesUrl: string;
  readonly estimatedDurationSec: number;
  readonly suggestedCompilationStartSec: number;
  readonly suggestedCompilationEndSec: number;
  readonly alreadyImported: boolean;
  readonly verifiedMappingStatus: string;
}

export interface Cs50DiscoveryResult {
  readonly courseId: string;
  readonly track: string;
  readonly trackLabel: string;
  readonly isCompilationCourse: boolean;
  readonly lectures: readonly DiscoveredCs50Lecture[];
  readonly message: string;
}

export interface LocalLlmGeneratedQuestionItem {
  readonly prompt: string;
  readonly optionsA: string;
  readonly optionsB: string;
  readonly optionsC: string;
  readonly optionsD: string;
  readonly correctOption: 'A' | 'B' | 'C' | 'D';
  readonly explanation: string;
  readonly quote: string;
  readonly sourceVideoId: string;
  readonly videoId: string;
  readonly sourceStartSec: number;
  readonly sourceEndSec: number;
}

export interface LocalLlmGenerationResult {
  readonly usedLocalLlm: boolean;
  readonly modelIdentifier?: string;
  readonly backendLabel: string;
  readonly startupMs: number;
  readonly generationMs: number;
  readonly questions: readonly LocalLlmGeneratedQuestionItem[];
  readonly errorReason?: string;
}

export interface SessionExamOverview {
  readonly assessment: AssessmentDefinition | null;
  readonly activeAttempt: ExamAttemptRecord | null;
  readonly results: readonly ExamResultRecord[];
}

export interface YouTubeCaptionProbeResult {
  readonly videoId: string;
  readonly tracksListedCount: number;
  readonly tracks: readonly { readonly id: string; readonly language: string; readonly trackKind: string; readonly name: string }[];
  readonly downloadableViaApiKey: boolean;
  readonly availabilityStatus: string;
  readonly explanation: string;
}

export interface CompleteSessionOutcome {
  readonly sessionId: string;
  readonly courseId: string;
  readonly courseCompleted: boolean;
  readonly nextReadySessionId?: string;
  readonly verifiedContentSec: number;
  readonly actualElapsedSec: number;
  readonly sourceCoveragePercent: number;
  readonly xpPendingEventId: string;
  readonly xpEligibleMinutes: number;
  readonly xpSyncState: 'pending_progression_persistence' | 'corrected_revoked';
}

export interface ProgressionOutboxItem {
  readonly id: string;
  readonly courseId: string;
  readonly sessionId: string;
  readonly eventId: string;
  readonly xpEligibleMinutes: number;
  readonly eventKind: 'study_session' | 'exam_pass' | string;
  readonly assessmentId?: string;
  readonly scorePercent?: number;
  readonly status: 'pending' | 'applied' | 'revoked';
  readonly reason?: string;
  readonly createdAtUtc: string;
  readonly updatedAtUtc: string;
}

export function toUserFriendlyError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (!raw.trim()) return 'Something unexpected happened. Please try again.';
  // Strip SQLite / file path / internal stack details cleanly
  if (
    raw.includes('courses.normalized_source_key') ||
    raw.includes('already in your library')
  ) {
    return 'This course link is already in your library.';
  }
  if (raw.includes('WinHttp') || raw.includes('offline') || raw.includes('TLS')) {
    return 'Unable to reach YouTube right now. Check your internet connection and try again.';
  }
  if (raw.includes('SQLCipher') || raw.includes('PRAGMA') || raw.includes('Failed')) {
    return raw.replace(/:\s*[^:]*sqlite[^:]*/gi, '').slice(0, 200);
  }
  return raw;
}

export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);
}

function assertTauri(): void {
  if (!isTauriRuntime()) {
    throw new Error('Local course storage requires launching inside ME. Desktop.');
  }
}

export function createLearningId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

export function getLocalTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLocalIanaTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function getRecent7LocalDates(todayLocal = getLocalTodayDateString()): string[] {
  const dates: string[] = [];
  for (let delta = -6; delta <= 0; delta += 1) {
    dates.push(addDaysToLocalDate(todayLocal, delta));
  }
  return dates;
}

export async function getLearningStorageStatus(): Promise<LearningStorageStatus> {
  assertTauri();
  return invoke<LearningStorageStatus>('get_learning_storage_status');
}

export async function setYouTubeApiKey(apiKey: string): Promise<LearningStorageStatus> {
  assertTauri();
  return invoke<LearningStorageStatus>('set_youtube_api_key', { apiKey });
}

export async function clearYouTubeApiKey(): Promise<LearningStorageStatus> {
  assertTauri();
  return invoke<LearningStorageStatus>('clear_youtube_api_key');
}

export async function testYouTubeApiKey(apiKey?: string): Promise<ApiKeyTestResult> {
  assertTauri();
  return invoke<ApiKeyTestResult>('test_youtube_api_key', {
    apiKey: apiKey?.trim() ? apiKey.trim() : null,
  });
}

export async function fetchYouTubeMetadata(
  videoId?: string,
  playlistId?: string
): Promise<YouTubeMetadataResult> {
  assertTauri();
  return invoke<YouTubeMetadataResult>('fetch_youtube_metadata', {
    videoId: videoId ?? null,
    playlistId: playlistId ?? null,
  });
}

export interface CreateCoursePayload {
  readonly id: string;
  readonly title: string;
  readonly shortTitle?: string;
  readonly sourceKind: LearningSourceKind;
  readonly sourceUrl: string;
  readonly normalizedSourceKey: string;
  readonly channelName: string;
  readonly thumbnailUrl?: string;
  readonly metadataVerificationState: Extract<MetadataVerificationState, 'verified' | 'provisional'>;
  readonly metadataProvider: MetadataProviderKind;
  readonly metadataVerifiedAtUtc?: string;
  readonly videos: readonly SourceVideoDescriptor[];
  readonly plan: GeneratedLearningPlan;
  readonly targetCompletionDateLocal?: string;
}

export async function createCourseWithPlan(
  payload: CreateCoursePayload
): Promise<LearningCourseAggregate> {
  assertTauri();
  return invoke<LearningCourseAggregate>('create_course_with_plan', {
    input: {
      id: payload.id,
      title: payload.title,
      shortTitle: payload.shortTitle?.trim() || null,
      sourceKind: payload.sourceKind,
      sourceUrl: payload.sourceUrl,
      normalizedSourceKey: payload.normalizedSourceKey,
      channelName: payload.channelName,
      thumbnailUrl: payload.thumbnailUrl ?? null,
      metadataVerificationState: payload.metadataVerificationState,
      metadataProvider: payload.metadataProvider,
      metadataVerifiedAtUtc: payload.metadataVerifiedAtUtc ?? null,
      schedulingMode: payload.plan.schedulingMode,
      policyVersion: LEARNING_POLICY_VERSION,
      configHash: payload.plan.configHash,
      createdAtUtc: new Date().toISOString(),
      videos: payload.videos,
      planId: payload.plan.planId,
      segmentationMode: payload.plan.segmentationMode,
      dailyMinutes: payload.plan.dailyMinutes,
      examDurationMinutes: payload.plan.examDurationMinutes ?? 15,
      startDateLocal: payload.plan.startDateLocal,
      estimatedCompletionDateLocal: payload.plan.estimatedCompletionDateLocal,
      targetCompletionDateLocal: payload.targetCompletionDateLocal ?? null,
      selectedWeekdays: [...payload.plan.selectedWeekdays],
      preferredTimeLocal: payload.plan.preferredTimeLocal,
      timezoneId: payload.plan.timezoneId,
      totalDurationSec: payload.plan.totalDurationSec,
      sessions: payload.plan.sessions,
    },
  });
}

export interface RepairCoursePayload {
  readonly courseId: string;
  readonly title: string;
  readonly shortTitle?: string;
  readonly channelName: string;
  readonly thumbnailUrl?: string;
  readonly metadataProvider: MetadataProviderKind;
  readonly metadataVerifiedAtUtc: string;
  readonly videos: readonly SourceVideoDescriptor[];
  readonly plan: GeneratedLearningPlan;
  readonly targetCompletionDateLocal?: string;
}

export async function repairCourseWithVerifiedMetadata(
  payload: RepairCoursePayload
): Promise<LearningCourseAggregate> {
  assertTauri();
  return invoke<LearningCourseAggregate>('repair_course_with_verified_metadata', {
    input: {
      courseId: payload.courseId,
      title: payload.title,
      shortTitle: payload.shortTitle?.trim() || null,
      channelName: payload.channelName,
      thumbnailUrl: payload.thumbnailUrl ?? null,
      metadataVerificationState: 'verified',
      metadataProvider: payload.metadataProvider,
      metadataVerifiedAtUtc: payload.metadataVerifiedAtUtc,
      schedulingMode: payload.plan.schedulingMode,
      configHash: payload.plan.configHash,
      updatedAtUtc: new Date().toISOString(),
      videos: payload.videos,
      planId: payload.plan.planId,
      segmentationMode: payload.plan.segmentationMode,
      dailyMinutes: payload.plan.dailyMinutes,
      examDurationMinutes: payload.plan.examDurationMinutes ?? 15,
      startDateLocal: payload.plan.startDateLocal,
      estimatedCompletionDateLocal: payload.plan.estimatedCompletionDateLocal,
      targetCompletionDateLocal: payload.targetCompletionDateLocal ?? null,
      selectedWeekdays: [...payload.plan.selectedWeekdays],
      preferredTimeLocal: payload.plan.preferredTimeLocal,
      timezoneId: payload.plan.timezoneId,
      totalDurationSec: payload.plan.totalDurationSec,
      sessions: payload.plan.sessions,
    },
  });
}

export async function flagCourseRepairRequired(
  courseId: string,
  reason: string
): Promise<LearningCourseAggregate> {
  assertTauri();
  return invoke<LearningCourseAggregate>('flag_course_repair_required', {
    courseId,
    reason,
    updatedAtUtc: new Date().toISOString(),
  });
}

export async function listCourses(): Promise<LearningCourseAggregate[]> {
  assertTauri();
  return invoke<LearningCourseAggregate[]>('list_courses', {
    todayLocalDate: getLocalTodayDateString(),
  });
}

export async function getCourseAggregate(courseId: string): Promise<LearningCourseAggregate> {
  assertTauri();
  return invoke<LearningCourseAggregate>('get_course_aggregate', {
    courseId,
    todayLocalDate: getLocalTodayDateString(),
  });
}

export async function savePlaybackCheckpoint(
  checkpoint: Omit<LearningPlaybackCheckpoint, 'updatedAtUtc'>
): Promise<void> {
  assertTauri();
  return invoke('save_playback_checkpoint', {
    input: {
      ...checkpoint,
      updatedAtUtc: new Date().toISOString(),
    },
  });
}

export async function recordWatchedInterval(input: {
  readonly sessionId: string;
  readonly segmentId: string;
  readonly startSec: number;
  readonly endSec: number;
  readonly addElapsedSec: number;
  readonly recordedAtUtc?: string;
}): Promise<WatchTickPersistedSummary> {
  assertTauri();
  return invoke<WatchTickPersistedSummary>('record_watched_interval', {
    input: {
      ...input,
      recordedAtUtc: input.recordedAtUtc ?? new Date().toISOString(),
    },
  });
}

export async function completeLearningSession(
  courseId: string,
  sessionId: string
): Promise<CompleteSessionOutcome> {
  assertTauri();
  return invoke<CompleteSessionOutcome>('complete_learning_session', {
    input: {
      courseId,
      sessionId,
      completedAtUtc: new Date().toISOString(),
    },
  });
}

export async function listProgressionOutbox(): Promise<ProgressionOutboxItem[]> {
  assertTauri();
  return invoke<ProgressionOutboxItem[]>('list_progression_outbox');
}

export async function markProgressionOutboxApplied(eventId: string): Promise<void> {
  assertTauri();
  return invoke('mark_progression_outbox_applied', {
    eventId,
    updatedAtUtc: new Date().toISOString(),
  });
}

export async function updateCourseMetaOrStatus(
  courseId: string,
  updates: { readonly title?: string; readonly shortTitle?: string; readonly status?: CourseStatus }
): Promise<LearningCourseAggregate> {
  assertTauri();
  return invoke<LearningCourseAggregate>('update_course_meta_or_status', {
    courseId,
    title: updates.title ?? null,
    shortTitle: updates.shortTitle ?? null,
    status: updates.status ?? null,
    updatedAtUtc: new Date().toISOString(),
  });
}

export async function getDailySkipBudget(
  courseId: string,
  timezoneId = getLocalIanaTimezone(),
  civilDateLocal = getLocalTodayDateString()
): Promise<DailySkipBudgetRecord> {
  assertTauri();
  return invoke<DailySkipBudgetRecord>('get_daily_skip_budget', {
    courseId,
    civilDateLocal,
    timezoneId,
    nowUtc: new Date().toISOString(),
  });
}

export async function acceptIntentionalSkip(input: {
  readonly courseId: string;
  readonly sessionId: string;
  readonly segmentId: string;
  readonly sourceVideoId: string;
  readonly videoId: string;
  readonly timezoneId: string;
  readonly civilDateLocal?: string;
  readonly fromSec: number;
  readonly toSec: number;
  readonly reason: 'explicit_skip_control' | 'native_seek_forward';
}): Promise<AcceptIntentionalSkipResult> {
  assertTauri();
  return invoke<AcceptIntentionalSkipResult>('accept_intentional_skip', {
    input: {
      skipId: createLearningId('skip'),
      courseId: input.courseId,
      sessionId: input.sessionId,
      segmentId: input.segmentId,
      sourceVideoId: input.sourceVideoId,
      videoId: input.videoId,
      civilDateLocal: input.civilDateLocal ?? getLocalTodayDateString(),
      timezoneId: input.timezoneId,
      fromSec: input.fromSec,
      toSec: input.toSec,
      reason: input.reason,
      nowUtc: new Date().toISOString(),
    },
  });
}

export async function saveCourseTranscriptBundle(
  source: TranscriptSourceRecord,
  entries: readonly TranscriptEntry[]
): Promise<TranscriptSourceRecord> {
  assertTauri();
  return invoke<TranscriptSourceRecord>('save_course_transcript_bundle', {
    input: {
      source,
      entries,
    },
  });
}

export async function getSessionIntelligenceBundle(
  courseId: string,
  sessionId: string
): Promise<SessionIntelligenceBundle> {
  assertTauri();
  return invoke<SessionIntelligenceBundle>('get_session_intelligence_bundle', {
    courseId,
    sessionId,
  });
}

export async function saveExamCoverageAndAssessment(input: {
  readonly snapshot: ExamCoverageSnapshot;
  readonly assessment: AssessmentDefinition;
  readonly newAssessmentStatus: 'ready' | 'insufficient_material' | 'pending';
}): Promise<AssessmentDefinition> {
  assertTauri();
  return invoke<AssessmentDefinition>('save_exam_coverage_and_assessment', {
    input: {
      snapshot: input.snapshot,
      assessment: input.assessment,
      newAssessmentStatus: input.newAssessmentStatus,
    },
  });
}

export async function replaceLegacyExam(sessionId: string, assessmentId: string): Promise<void> {
  assertTauri();
  return invoke('replace_legacy_exam', { sessionId, assessmentId });
}

export async function startOrResumeExamAttempt(input: {
  readonly assessmentId: string;
  readonly courseId: string;
  readonly sessionId: string;
  readonly timeLimitSec: number;
}): Promise<SessionExamOverview> {
  assertTauri();
  const startedAtUtc = new Date().toISOString();
  const deadlineAtUtc = new Date(
    Date.now() + Math.max(60, input.timeLimitSec) * 1000
  ).toISOString();
  return invoke<SessionExamOverview>('start_or_resume_exam_attempt', {
    input: {
      attemptId: createLearningId('att'),
      assessmentId: input.assessmentId,
      courseId: input.courseId,
      sessionId: input.sessionId,
      startedAtUtc,
      deadlineAtUtc,
    },
  });
}

export async function saveExamAnswer(input: {
  readonly attemptId: string;
  readonly questionId: string;
  readonly selectedOption?: ExamOptionKey;
  readonly flagged: boolean;
  readonly currentQuestionIndex: number;
  readonly monotonicElapsedSec: number;
}): Promise<void> {
  assertTauri();
  return invoke('save_exam_answer', {
    input: {
      attemptId: input.attemptId,
      questionId: input.questionId,
      selectedOption: input.selectedOption ?? null,
      flagged: input.flagged,
      currentQuestionIndex: input.currentQuestionIndex,
      monotonicElapsedSec: input.monotonicElapsedSec,
      updatedAtUtc: new Date().toISOString(),
    },
  });
}

export async function submitOrExpireExamAttempt(input: {
  readonly attemptId: string;
  readonly expiredAutoSubmitted: boolean;
}): Promise<ExamResultRecord> {
  assertTauri();
  return invoke<ExamResultRecord>('submit_or_expire_exam_attempt', {
    input: {
      resultId: createLearningId('res'),
      attemptId: input.attemptId,
      expiredAutoSubmitted: input.expiredAutoSubmitted,
      completedAtUtc: new Date().toISOString(),
    },
  });
}

export async function getSessionExamOverview(sessionId: string): Promise<SessionExamOverview> {
  assertTauri();
  return invoke<SessionExamOverview>('get_session_exam_overview', { sessionId });
}

export async function getLocalAiRuntimeReport(): Promise<LocalAiRuntimeReport> {
  assertTauri();
  return invoke<LocalAiRuntimeReport>('get_local_ai_runtime_report');
}

export async function probeYouTubeCaptions(videoId: string): Promise<YouTubeCaptionProbeResult> {
  assertTauri();
  return invoke<YouTubeCaptionProbeResult>('probe_youtube_captions', { videoId });
}

export async function updateSessionState(
  sessionId: string,
  newState: Exclude<LearningSessionStatus, 'completed'>
): Promise<void> {
  assertTauri();
  return invoke('update_session_state', {
    sessionId,
    newState,
    updatedAtUtc: new Date().toISOString(),
  });
}

export async function regenerateFutureSessions(
  courseId: string,
  plan: GeneratedLearningPlan,
  targetCompletionDateLocal?: string
): Promise<LearningCourseAggregate> {
  assertTauri();
  return invoke<LearningCourseAggregate>('regenerate_future_sessions', {
    input: {
      courseId,
      planId: plan.planId,
      schedulingMode: plan.schedulingMode,
      configHash: plan.configHash,
      segmentationMode: plan.segmentationMode,
      dailyMinutes: plan.dailyMinutes,
      examDurationMinutes: plan.examDurationMinutes ?? 15,
      startDateLocal: plan.startDateLocal,
      estimatedCompletionDateLocal: plan.estimatedCompletionDateLocal,
      targetCompletionDateLocal: targetCompletionDateLocal ?? null,
      selectedWeekdays: [...plan.selectedWeekdays],
      preferredTimeLocal: plan.preferredTimeLocal,
      timezoneId: plan.timezoneId,
      updatedAtUtc: new Date().toISOString(),
      futureSessions: plan.sessions,
    },
  });
}

export async function deleteCourseAtomic(courseId: string): Promise<void> {
  assertTauri();
  return invoke('delete_course_atomic', { courseId });
}

export async function upsertCourseContentRef(input: {
  readonly id?: string;
  readonly courseId: string;
  readonly sessionId?: string;
  readonly sourceKind?: LearningContentReference['sourceKind'];
  readonly title: string;
  readonly contentText: string;
  readonly anchorSec?: number;
}): Promise<LearningContentReference> {
  assertTauri();
  return invoke<LearningContentReference>('upsert_course_content_ref', {
    input: {
      id: input.id ?? createLearningId('note'),
      courseId: input.courseId,
      sessionId: input.sessionId ?? null,
      sourceKind: input.sourceKind ?? 'user_notes',
      title: input.title,
      contentText: input.contentText,
      anchorSec: input.anchorSec ?? null,
      nowUtc: new Date().toISOString(),
    },
  });
}

export async function deleteCourseContentRef(noteId: string): Promise<void> {
  assertTauri();
  return invoke('delete_course_content_ref', { noteId });
}

export async function getTodayLearningOverview(): Promise<TodayLearningOverview> {
  assertTauri();
  const todayLocalDate = getLocalTodayDateString();
  const recent7Dates = getRecent7LocalDates(todayLocalDate);
  return invoke<TodayLearningOverview>('get_today_learning_overview', {
    todayLocalDate,
    recent7Dates,
  });
}

export async function recoverSessionBoundaryGap(
  courseId: string,
  sessionId: string
): Promise<BoundaryRecoveryResult> {
  assertTauri();
  return invoke<BoundaryRecoveryResult>('recover_session_boundary_gap', {
    courseId,
    sessionId,
    nowUtc: new Date().toISOString(),
  });
}

export async function previewLegacyShortPlanUpgrade(
  courseId: string
): Promise<LegacyShortPlanUpgradePreview> {
  assertTauri();
  return invoke<LegacyShortPlanUpgradePreview>('preview_legacy_short_plan_upgrade', {
    courseId,
    todayLocalDate: getLocalTodayDateString(),
  });
}

export async function applyLegacyShortPlanUpgrade(
  courseId: string,
  preferredTimeLocal?: string
): Promise<LearningCourseAggregate> {
  assertTauri();
  return invoke<LearningCourseAggregate>('apply_legacy_short_plan_upgrade', {
    courseId,
    todayLocalDate: getLocalTodayDateString(),
    preferredTimeLocal: preferredTimeLocal?.trim() ? preferredTimeLocal.trim() : null,
    updatedAtUtc: new Date().toISOString(),
  });
}

export async function discoverOfficialCs50Resources(
  courseId: string,
  trackHint?: 'cs50x' | 'cs50ai'
): Promise<Cs50DiscoveryResult> {
  assertTauri();
  return invoke<Cs50DiscoveryResult>('discover_official_cs50_resources', {
    courseId,
    trackHint: trackHint ?? null,
    nowUtc: new Date().toISOString(),
  });
}

export async function importCs50LectureSrtWithMapping(input: {
  readonly courseId: string;
  readonly sourceVideoId: string;
  readonly videoId: string;
  readonly lectureKey: string;
  readonly lectureTitle: string;
  readonly srtUrl: string;
  readonly compilationStartSec: number;
  readonly compilationEndSec: number;
  readonly verifiedStatus: 'verified' | 'unverified_manual' | 'mismatch_excluded';
}): Promise<TranscriptSourceRecord> {
  assertTauri();
  return invoke<TranscriptSourceRecord>('import_cs50_lecture_srt_with_mapping', {
    courseId: input.courseId,
    sourceVideoId: input.sourceVideoId,
    videoId: input.videoId,
    lectureKey: input.lectureKey,
    lectureTitle: input.lectureTitle,
    srtUrl: input.srtUrl,
    compilationStartSec: input.compilationStartSec,
    compilationEndSec: input.compilationEndSec,
    verifiedStatus: input.verifiedStatus,
    nowUtc: new Date().toISOString(),
  });
}

export async function generateGroundedQuestionsLocalLlm(input: {
  readonly courseTitle: string;
  readonly passages: readonly {
    readonly sourceVideoId: string;
    readonly videoId: string;
    readonly startSec: number;
    readonly endSec: number;
    readonly text: string;
  }[];
  readonly questionCount: number;
}): Promise<LocalLlmGenerationResult> {
  assertTauri();
  return invoke<LocalLlmGenerationResult>('generate_grounded_questions_local_llm', {
    courseTitle: input.courseTitle,
    passages: input.passages,
    questionCount: input.questionCount,
  });
}

export async function cancelLocalLlmGeneration(): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke('cancel_local_llm_generation');
}

export async function fetchTeachingReference(sourceId:string):Promise<string>{assertTauri();return invoke<string>('fetch_teaching_reference',{sourceId});}

export async function getTutorRevision(sessionId:string):Promise<string>{assertTauri();return invoke<string>('get_tutor_revision',{sessionId});}
export async function saveTutorRevision(sessionId:string,stateJson:string):Promise<void>{assertTauri();await invoke('save_tutor_revision',{sessionId,stateJson});}
