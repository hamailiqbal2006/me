import type {
  Achievement,
  AchievementUnlock,
  Assessment,
  CalendarEvent,
  Course,
  Device,
  Flashcard,
  FocusSession,
  HabitLogStatus,
  LearningSession,
  LevelState,
  LocalDateString,
  PlaybackProgress,
  PrayerRecord,
  PrayerStatus,
  ProtectedReason,
  Question,
  RecoveryPlan,
  StudyNote,
  Task,
  TaskPriority,
  TierState,
  UtcIsoString,
  UuidV7,
  XpTransaction,
} from './models.ts';

export interface ServiceError {
  code: string;
  message: string;
  recoverable: boolean;
}

export interface ServiceResult<T> {
  ok: boolean;
  data?: T;
  error?: ServiceError;
}

export interface TodayTimelineDto {
  localDate: LocalDateString;
  events: CalendarEvent[];
  tasks: Task[];
  prayers: PrayerRecord[];
}

export interface CreateTaskInput {
  title: string;
  priority: TaskPriority;
  estimatedMinutes: number;
  dueAtUtc?: UtcIsoString;
  notes?: string;
}

export interface IChronosService {
  getTodayTimeline(localDate: LocalDateString): Promise<ServiceResult<TodayTimelineDto>>;
  createTask(input: CreateTaskInput, idempotencyKey: string): Promise<ServiceResult<Task>>;
  rescheduleTask(
    taskId: UuidV7,
    newStartUtc: UtcIsoString,
    reason: ProtectedReason
  ): Promise<ServiceResult<Task>>;
  completeTask(
    taskId: UuidV7,
    actualMinutes: number,
    idempotencyKey: string
  ): Promise<ServiceResult<Task>>;
  detectConflicts(startUtc: UtcIsoString, endUtc: UtcIsoString): Promise<ServiceResult<CalendarEvent[]>>;
}

export interface LocalDocumentRef {
  fileName: string;
  mimeType: string;
  byteSize: number;
  localPathHint?: string;
}

export interface ILearnService {
  importYouTubeSource(
    url: string,
    deadlineDate: LocalDateString,
    dailyMinutes: number
  ): Promise<ServiceResult<Course>>;
  importDocumentSource(
    fileRef: LocalDocumentRef,
    deadlineDate: LocalDateString,
    dailyMinutes: number
  ): Promise<ServiceResult<Course>>;
  openLearningSession(courseId: UuidV7, segmentId: UuidV7): Promise<ServiceResult<LearningSession>>;
  recordPlaybackCheckpoint(
    sessionId: UuidV7,
    positionSecOrPage: number,
    verifiedContentDeltaSec: number
  ): Promise<ServiceResult<PlaybackProgress>>;
  addTimestampedNote(
    sessionId: UuidV7,
    anchor: number,
    text: string,
    isBookmark: boolean
  ): Promise<ServiceResult<StudyNote>>;
  completeSegmentAndRequestAssessment(
    sessionId: UuidV7,
    idempotencyKey: string
  ): Promise<ServiceResult<{ session: LearningSession; assessmentId: UuidV7 }>>;
}

export interface AssessmentBundle {
  assessment: Assessment;
  questions: Question[];
}

export interface SubmittedAnswer {
  questionId: UuidV7;
  userResponse: string;
  selectedOptionIndex?: number;
}

export interface AssessmentResult {
  assessment: Assessment;
  passed: boolean;
  scorePercent: number;
}

export interface IAssessmentService {
  generateOrLoadAssessment(
    segmentId: UuidV7,
    groundingRefs: string[]
  ): Promise<ServiceResult<AssessmentBundle>>;
  submitAttempt(
    assessmentId: UuidV7,
    answers: SubmittedAnswer[],
    idempotencyKey: string
  ): Promise<ServiceResult<AssessmentResult>>;
  getDueFlashcards(nowUtc: UtcIsoString, limit: number): Promise<ServiceResult<Flashcard[]>>;
  reviewFlashcard(
    cardId: UuidV7,
    rating: 1 | 2 | 3 | 4,
    idempotencyKey: string
  ): Promise<ServiceResult<Flashcard>>;
}

export interface StartFocusInput {
  plannedMinutes: number;
  profileId: string;
  linkedTaskId?: UuidV7;
  linkedLearningSessionId?: UuidV7;
  restrictionLevel: FocusSession['restrictionLevel'];
}

export interface IFocusService {
  startFocusSession(
    input: StartFocusInput,
    idempotencyKey: string
  ): Promise<ServiceResult<FocusSession>>;
  stopOrOverrideFocusSession(
    sessionId: UuidV7,
    outcome: 'completed' | 'aborted' | 'emergency_overridden',
    reason?: string
  ): Promise<ServiceResult<FocusSession>>;
  getActiveSession(): Promise<ServiceResult<FocusSession | null>>;
}

export interface QuranPlanSummary {
  localDate: LocalDateString;
  targetPages: number;
  completedPages: number;
  ramadanModeActive: boolean;
}

export interface IFaithService {
  getDailyPrayers(localDate: LocalDateString): Promise<ServiceResult<PrayerRecord[]>>;
  logPrayerStatus(prayerId: UuidV7, status: PrayerStatus): Promise<ServiceResult<PrayerRecord>>;
  getQuranRamadanPlan(localDate: LocalDateString): Promise<ServiceResult<QuranPlanSummary>>;
}

export interface PrivateHabitView {
  id: UuidV7;
  displayLabel: string;
  isMasked: boolean;
  status: 'active' | 'paused' | 'archived';
}

export interface IHabitService {
  listPrivateHabits(includeMaskedDetails: boolean): Promise<ServiceResult<PrivateHabitView[]>>;
  logPrivateHabit(
    habitId: UuidV7,
    localDate: LocalDateString,
    status: HabitLogStatus,
    reflection?: string
  ): Promise<ServiceResult<void>>;
}

export interface IRecoveryService {
  evaluatePendingRecovery(localDate: LocalDateString): Promise<ServiceResult<RecoveryPlan | null>>;
  applyRecoveryPlan(
    planId: UuidV7,
    selectedActionIds: UuidV7[]
  ): Promise<ServiceResult<RecoveryPlan>>;
  registerProtectedWindow(
    startDate: LocalDateString,
    endDate: LocalDateString,
    reason: 'rest' | 'illness' | 'emergency'
  ): Promise<ServiceResult<void>>;
}

export interface ProgressionSummary {
  level: LevelState;
  tier: TierState;
}

export interface HallOfFameExhibition {
  catalog: Achievement[];
  unlocks: AchievementUnlock[];
}

export interface IAchievementService {
  getProgressionSummary(): Promise<ServiceResult<ProgressionSummary>>;
  listXpLedger(limit: number, cursor?: string): Promise<ServiceResult<XpTransaction[]>>;
  getHallOfFame(): Promise<ServiceResult<HallOfFameExhibition>>;
  markRevealViewed(unlockId: UuidV7): Promise<ServiceResult<void>>;
}

export interface LocalAiStatus {
  available: boolean;
  provider: 'disabled' | 'ollama' | 'llama_cpp' | 'byok_opt_in';
  modelName?: string;
}

export interface QuestionDraft {
  kind: Question['kind'];
  prompt: string;
  options?: string[];
  groundingCitation: string;
}

export interface RedactedScheduleSummary {
  localDate: LocalDateString;
  overdueCount: number;
  availableMinutes: number;
}

export interface RecoverySuggestion {
  summary: string;
  proposedAction: 'reschedule' | 'downsize' | 'defer';
}

export interface IIntelligenceService {
  getCapabilityStatus(): Promise<ServiceResult<LocalAiStatus>>;
  generateGroundedQuestions(
    excerpts: string[],
    count: number
  ): Promise<ServiceResult<QuestionDraft[]>>;
  draftRecoverySuggestions(
    context: RedactedScheduleSummary
  ): Promise<ServiceResult<RecoverySuggestion[]>>;
}

export interface PairingQrPayload {
  payload: string;
  sasCode: string;
  expiresAtUtc: UtcIsoString;
}

export interface SyncSummary {
  deviceId: UuidV7;
  sentCount: number;
  receivedCount: number;
  completedAtUtc: UtcIsoString;
}

export interface ISyncService {
  startPairingSession(): Promise<ServiceResult<PairingQrPayload>>;
  completePairing(payload: string, pin: string): Promise<ServiceResult<Device>>;
  syncNowWithPeer(deviceId: UuidV7): Promise<ServiceResult<SyncSummary>>;
  revokeDevice(deviceId: UuidV7): Promise<ServiceResult<void>>;
}

export interface BackupReceipt {
  archivePath: string;
  sha256: string;
  createdAtUtc: UtcIsoString;
}

export interface IPrivacyVaultService {
  getVaultState(): Promise<ServiceResult<'locked' | 'unlocked' | 'uninitialized'>>;
  unlockVault(passphraseOrBiometricToken: string): Promise<ServiceResult<void>>;
  lockVault(): Promise<ServiceResult<void>>;
  exportEncryptedBackup(destinationPath: string): Promise<ServiceResult<BackupReceipt>>;
  wipeAllLocalData(confirmationToken: string): Promise<ServiceResult<void>>;
}
