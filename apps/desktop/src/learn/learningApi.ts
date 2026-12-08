import { invoke } from '@tauri-apps/api/core';
import type {
  CourseStatus,
  GeneratedLearningPlan,
  LearningContentReference,
  LearningCourseAggregate,
  LearningPlaybackCheckpoint,
  LearningSessionStatus,
  LearningSourceKind,
  MetadataProviderKind,
  MetadataVerificationState,
  SourceVideoDescriptor,
  TodayLearningOverview,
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
  readonly missingSec: number;
  readonly allowedMissingSec: number;
  readonly coveragePercent: number;
  readonly eligibleForCompletion: boolean;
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
}): Promise<WatchTickPersistedSummary> {
  assertTauri();
  return invoke<WatchTickPersistedSummary>('record_watched_interval', {
    input: {
      ...input,
      recordedAtUtc: new Date().toISOString(),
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
  updates: { readonly title?: string; readonly status?: CourseStatus }
): Promise<LearningCourseAggregate> {
  assertTauri();
  return invoke<LearningCourseAggregate>('update_course_meta_or_status', {
    courseId,
    title: updates.title ?? null,
    status: updates.status ?? null,
    updatedAtUtc: new Date().toISOString(),
  });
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
