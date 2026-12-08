# ME. — Data Architecture & Contracts

**Phase:** 00 — Architecture & Project Foundation  
**Purpose:** Canonical domain models, lifecycle states, validation rules, storage boundaries, sync conflict rules, and typed service interfaces for contract-first, frontend-led development.

---

## 1. Cross-Cutting Contract Invariants

1. **Identifiers:** All entities use `UUIDv7` (time-ordered globally unique IDs) generated offline without server coordination.
2. **Timestamps & Timezones:**
   - Instant fields (`createdAtUtc`, `updatedAtUtc`, `scheduledStartUtc`, `completedAtUtc`) are stored in **ISO-8601 UTC**.
   - Every scheduled/daily record also carries `timezoneId` (IANA string, e.g., `Asia/Karachi`) and, where day-boundary semantics matter (Today, Prayer, Quran, Ramadan, Daily XP Cap), an explicit civil date `localDate` (`YYYY-MM-DD`) computed in the event's local timezone at creation/scheduling time.
   - Moving across timezones preserves absolute instants for calendar events and allows user prompt/policy for floating daily routines (e.g., Fajr/tasks anchored to local civil time).
3. **Idempotency:** Write operations that trigger progression or state transitions accept an `idempotencyKey` (`UUID` or deterministic composite key such as `segment_complete:{sessionId}:{segmentId}`).
4. **Offline & Sync Metadata:** Syncable entities include `version` (monotonic integer), `hlcTimestamp` (Hybrid Logical Clock string), `originDeviceId`, and `deletedAtUtc?` (tombstone for safe cross-device deletion).
5. **Interrupted Sessions:** Active sessions (`LearningSession`, `FocusSession`, `AssessmentAttempt`) persist periodic checkpoints (`lastHeartbeatUtc`, `checkpointState`) so crashes, power loss, or OS kills allow clean resume or honest partial reconciliation without double-awarding XP.

---

## 2. Canonical Domain Models (All 22 Required Entities)

### 2.1 `Task`
- **Owner:** Chronos | **Storage:** Standard Encrypted DB | **Sync:** Full Sync
- **Fields:** `id`, `title` (1–200 chars), `notes?`, `status` (`backlog | scheduled | in_progress | completed | rescheduled | abandoned | cancelled`), `priority` (`p1 | p2 | p3 | p4`), `estimatedMinutes` (> 0), `actualMinutes?`, `dueAtUtc?`, `scheduledBlockId?`, `parentTaskId?`, `protectedReason?` (`none | planned_rest | illness | emergency | approved_reschedule`), `xpEligible` (boolean), `completedAtUtc?`, `version`, `hlcTimestamp`, `deletedAtUtc?`
- **Lifecycle:** `backlog <-> scheduled -> in_progress -> completed`; `scheduled/in_progress -> rescheduled` (via approved reschedule) or `abandoned` (unplanned miss after grace window).
- **Validation:** Cannot enter `completed` with negative `actualMinutes`; `rescheduled` with `protectedReason != none` never triggers XP penalty.

### 2.2 `RecurringCommitment`
- **Owner:** Chronos | **Storage:** Standard Encrypted DB | **Sync:** Full Sync
- **Fields:** `id`, `title`, `rrule` (RFC 5545 recurrence string), `timezoneId`, `defaultStartLocalTime` (`HH:mm`), `durationMinutes`, `category` (`work | learning | health | admin`), `isProtectedFromDemotion` (boolean), `activeFromDate`, `activeUntilDate?`, `pausedWindows[]` (`startDate`, `endDate`, `reason`), `version`, `hlcTimestamp`, `deletedAtUtc?`
- **Validation:** Materializes concrete `Task` or `CalendarEvent` instances up to a rolling horizon (e.g., 30 days) to prevent infinite DB rows.

### 2.3 `CalendarEvent`
- **Owner:** Chronos | **Storage:** Standard Encrypted DB | **Sync:** Full Sync
- **Fields:** `id`, `title`, `sourceType` (`manual | task_block | study_session | prayer_block | quran_block | recovery_block`), `sourceRefId?`, `startUtc`, `endUtc`, `timezoneId`, `localDate`, `isHardBlock` (boolean — prevents overlapping auto-scheduling), `status` (`planned | active | completed | missed | moved`), `version`, `hlcTimestamp`, `deletedAtUtc?`
- **Validation:** `endUtc > startUtc`. Prayer and hard-locked blocks emit conflict warnings if overlapping non-flexible blocks.

### 2.4 `Reminder`
- **Owner:** Chronos (delivered by Notification Engine) | **Storage:** Standard Encrypted DB | **Sync:** Full Sync (re-registered locally per device)
- **Fields:** `id`, `targetType` (`task | study_session | prayer | quran | habit | recovery`), `targetId`, `triggerAtUtc`, `offsetMinutes` (e.g., `-10` default for study sessions), `channel` (`standard | urgent | discreet`), `state` (`pending | scheduled_os | fired | snoozed | acknowledged | cancelled`), `snoozeUntilUtc?`, `version`, `hlcTimestamp`
- **Validation:** Must be idempotent when re-scheduling OS alarms after device reboot.

### 2.5 `Course`
- **Owner:** Learn Engine | **Storage:** Standard Encrypted DB | **Sync:** Full Sync (metadata/progress; local file paths mapped per device)
- **Fields:** `id`, `title`, `sourceKind` (`youtube_video | youtube_playlist | pdf | epub | book_manual | local_media`), `sourceUrlOrHash?`, `localFileFingerprint?`, `totalUnits` (seconds or pages), `completedUnits`, `targetDeadlineDate` (`YYYY-MM-DD`), `dailyTargetMinutes`, `defaultReminderOffsetMinutes` (default `10`), `status` (`active | paused | completed | archived`), `autoSegmented` (boolean), `version`, `hlcTimestamp`, `deletedAtUtc?`
- **Validation:** `targetDeadlineDate >= createdLocalDate`; `dailyTargetMinutes >= 5`.

### 2.6 `VideoSegment`
- **Owner:** Learn Engine | **Storage:** Standard Encrypted DB | **Sync:** Full Sync
- **Fields:** `id`, `courseId`, `orderIndex` (≥ 0), `videoId` (YouTube ID), `title`, `startSec` (≥ 0), `endSec` (`> startSec`), `durationSec` (`endSec - startSec`), `chapterLabel?`, `status` (`locked | pending | in_progress | awaiting_assessment | completed`), `assessmentId?`, `version`, `hlcTimestamp`
- **Validation:** Segments within the same video must not have `endSec > videoTotalDurationSec` (where known).

### 2.7 `LearningSession`
- **Owner:** Learn Engine | **Storage:** Standard Encrypted DB | **Sync:** Full Sync
- **Fields:** `id`, `courseId`, `segmentId?`, `calendarEventId?`, `mode` (`youtube_iframe | pdf_reader | book_timer`), `state` (`scheduled | active | paused_ad_or_idle | paused_boundary | awaiting_assessment | completed | interrupted`), `startedAtUtc?`, `endedAtUtc?`, `verifiedContentSeconds` (monotonic content progress, excludes ad stalls), `notes[]` (`id`, `anchorSecOrPage`, `text`, `isBookmark`, `createdAtUtc`), `idempotencyKey`, `version`, `hlcTimestamp`
- **Lifecycle:** `scheduled -> active -> paused_boundary -> awaiting_assessment -> completed`. Crash while `active` transitions on next boot to `interrupted` with resume prompt.

### 2.8 `PlaybackProgress`
- **Owner:** Learn Engine | **Storage:** Standard Encrypted DB | **Sync:** Full Sync (LWW by max `updatedAtUtc` or highest `lastPositionSec` per segment unless user explicitly rewinds)
- **Fields:** `id`, `courseId`, `segmentId`, `videoOrDocRef`, `lastPositionSecOrPage`, `furthestPositionSecOrPage`, `totalDurationSecOrPages`, `lastUpdatedUtc`, `deviceId`, `hlcTimestamp`
- **Validation:** `0 <= lastPositionSecOrPage <= totalDurationSecOrPages` (when total is known).

### 2.9 `Assessment`
- **Owner:** Assessment Engine | **Storage:** Standard Encrypted DB | **Sync:** Full Sync
- **Fields:** `id`, `courseId`, `segmentId?`, `title`, `generationMode` (`local_ai_grounded | manual_author | fallback_self_check`), `sourceGroundingRefs[]` (note/excerpt IDs), `status` (`draft | ready | in_progress | submitted | graded`), `scorePercent?` (`0..100`), `passThresholdPercent` (default `70`), `passed?`, `createdAtUtc`, `gradedAtUtc?`, `idempotencyKey`, `version`, `hlcTimestamp`
- **Validation:** AI-generated assessments must reference at least one non-empty grounded source excerpt or user note.

### 2.10 `Question` and `Answer`
- **Owner:** Assessment Engine | **Storage:** Standard Encrypted DB | **Sync:** Full Sync
- **`Question` Fields:** `id`, `assessmentId`, `orderIndex`, `kind` (`mcq | short_answer | recall_prompt`), `prompt`, `options?` (string[]), `expectedKeyPoints[]`, `groundingCitation`, `maxScore`
- **`Answer` Fields:** `id`, `questionId`, `assessmentId`, `userResponse`, `selectedOptionIndex?`, `awardedScore` (`0..maxScore`), `aiFeedback?`, `isCorrect`, `gradedBy` (`deterministic | local_ai | self_graded`), `answeredAtUtc`

### 2.11 `Flashcard`
- **Owner:** Assessment Engine | **Storage:** Standard Encrypted DB | **Sync:** Full Sync
- **Fields:** `id`, `courseId?`, `sourceNoteId?`, `front`, `back`, `tags[]`, `schedulerModel` (`fsrs_v5`), `stability`, `difficulty`, `reps`, `lapses`, `state` (`new | learning | review | relearning | suspended`), `dueAtUtc`, `lastReviewedAtUtc?`, `version`, `hlcTimestamp`, `deletedAtUtc?`
- **Conflict Resolution:** Append review logs or take latest `lastReviewedAtUtc` with deterministic FSRS recalculation.

### 2.12 `FocusSession`
- **Owner:** Focus Engine | **Storage:** Standard Encrypted DB | **Sync:** Full Sync
- **Fields:** `id`, `linkedTaskId?`, `linkedLearningSessionId?`, `profileId`, `plannedMinutes`, `actualFocusedMinutes`, `restrictionLevel` (`soft_overlay | app_block | hosts_and_app_block`), `blockedTargets[]`, `state` (`running | paused | completed | aborted | emergency_overridden | crashed_recovered`), `startedAtUtc`, `endedAtUtc?`, `overrideReason?`, `idempotencyKey`, `version`, `hlcTimestamp`
- **Safety Invariant:** On `completed`, `aborted`, `emergency_overridden`, or `crashed_recovered`, Focus Engine must guarantee restoration of modified OS blocking state.

### 2.13 `PrayerRecord`
- **Owner:** Faith Engine | **Storage:** Standard Encrypted DB (optional Privacy Vault masking) | **Sync:** Full Sync
- **Fields:** `id`, `localDate` (`YYYY-MM-DD`), `prayerName` (`fajr | dhuhr | asr | maghrib | isha`), `calculatedTimeUtc`, `status` (`upcoming | prayed_on_time | prayed_late | excused | missed | unlogged`), `loggedAtUtc?`, `calculationMethod`, `madhhab`, `latitudeRounded`, `longitudeRounded`, `version`, `hlcTimestamp`
- **Non-Punitive Rule:** `xpImpact` is permanently `0` for missed/late/unlogged prayers; Faith Engine never emits XP deduction events.

### 2.14 `PrivateHabit` (and `PrivateHabitLog`)
- **Owner:** Habit Engine | **Storage:** **Privacy Vault (Encrypted Envelope)** | **Sync:** E2EE Sync Only (excluded from unencrypted exports/AI logs)
- **`PrivateHabit` Fields:** `id`, `encryptedPayload` (`title`, `cue`, `replacementRoutine`, `notes`), `sensitivityLevel` (`standard_private | highly_sensitive`), `maskedDisplayLabel` (e.g., `"Personal Routine #1"`), `cadence`, `isXpIsolated` (forced `true` if `highly_sensitive`), `status` (`active | paused | archived`), `version`, `hlcTimestamp`, `deletedAtUtc?`
- **`PrivateHabitLog` Fields:** `id`, `habitId`, `localDate`, `status` (`honored | slipped | skipped_protected`), `encryptedReflection?`, `loggedAtUtc`, `hlcTimestamp`

### 2.15 `RecoveryPlan`
- **Owner:** Recovery Engine | **Storage:** Standard Encrypted DB | **Sync:** Full Sync
- **Fields:** `id`, `triggeredAtUtc`, `localDate`, `triggerReason` (`missed_tasks | missed_study_sessions | tier_demotion_recovery | excused_return`), `protectedContext` (`none | rest | illness | emergency`), `missedItemRefs[]`, `proposedActions[]` (`actionType`, `targetId`, `newScheduledUtc?`, `reducedMinutes?`), `recoveryChallenge?` (`title`, `requiredCompletions`, `bonusXpRestore`), `status` (`proposed | accepted | in_progress | completed | dismissed`), `version`, `hlcTimestamp`

### 2.16 `XpTransaction`
- **Owner:** Achievement Engine | **Storage:** Standard Encrypted DB (**Append-Only Ledger**) | **Sync:** Union-by-ID + `idempotencyKey` deduplication (never overwritten)
- **Fields:** `id`, `idempotencyKey` (unique), `occurredAtUtc`, `localDate`, `deltaXp` (signed integer; negative allowed only within daily/event cap), `category` (`task_complete | focus_block | study_segment | assessment_pass | flashcard_batch | recovery_challenge | abandonment_penalty | manual_adjustment`), `sourceEntityType`, `sourceEntityId`, `reasonCode`, `balanceAfter`, `deviceId`, `hlcTimestamp`
- **Invariants:** Negative `deltaXp` blocked if source is Faith/PrivateHabit or within an active `protectedReason` window.

### 2.17 `LevelState`
- **Owner:** Achievement Engine | **Storage:** Derived Projection + Cached Snapshot | **Sync:** Recomputed deterministically from `XpTransaction` ledger
- **Fields:** `currentLevel` (≥ 1), `totalNetXp` (≥ 0 floor), `xpIntoCurrentLevel`, `xpRequiredForNextLevel`, `highestLevelReached`, `lastRecomputedAtUtc`

### 2.18 `TierDefinition` & `TierState`
- **Owner:** Achievement Engine | **Storage:** Static Seed (`TierDefinition`) + Derived State (`TierState`) | **Sync:** Recomputed from ledger + hysteresis state
- **`TierDefinition`:** `tierIndex` (`1..6`), `code`, `displayName` (*pending approval*), `minActiveXpOrScore`, `sculpturalAssetKey`, `accentColorToken` (`Champagne` etc.)
- **`TierState`:** `activeTierIndex` (`1..6`), `peakTierIndex` (`1..6`), `demotionGraceRemainingDays`, `inRecoveryChallengeId?`, `lastTransitionAtUtc`, `lastTransitionKind` (`promoted | demoted | restored`)

### 2.19 `Achievement` & `AchievementUnlock`
- **Owner:** Achievement Engine | **Storage:** Static Catalog + Immutable Unlock Ledger | **Sync:** Union-by-ID (append-only; **never deleted on demotion**)
- **`Achievement`:** `id`, `code`, `title`, `rarity` (`small | medium | major | rare`), `category`, `criteriaSpec`, `sculpturalObjectKey`, `hasCinematicReveal` (boolean)
- **`AchievementUnlock`:** `id`, `achievementId`, `unlockedAtUtc`, `evidenceRefIds[]`, `isFeaturedInHallOfFame` (boolean), `revealViewedAtUtc?`, `idempotencyKey`

### 2.20 `Device`
- **Owner:** Sync Engine | **Storage:** Standard Encrypted DB + Device Public Key Registry | **Sync:** Replicated Pairing Registry
- **Fields:** `id`, `displayName`, `platform` (`windows_desktop | android_mobile`), `ed25519PublicKey`, `pairedAtUtc`, `lastSeenAtUtc?`, `lastSyncHlc?`, `trustState` (`trusted | revoked`), `appVersion`

### 2.21 `SyncEvent`
- **Owner:** Sync Engine | **Storage:** Local Outbox / Sync Journal | **Sync:** Transport Metadata
- **Fields:** `id`, `entityType`, `entityId`, `operation` (`upsert | tombstone`), `hlcTimestamp`, `originDeviceId`, `encryptedPayloadBytes`, `payloadSha256`, `ackedByDeviceIds[]`, `createdAtUtc`

### 2.22 `AppPreferences`
- **Owner:** ME Core | **Storage:** Standard Encrypted DB (sensitive defaults in Vault) | **Sync:** Field-level LWW
- **Fields:** `themeMode` (`editorial_light | carbon_dark | system`), `reducedMotion` (boolean), `timezoneId`, `studyReminderDefaultMinutes` (default `10`), `prayerSettings` (`lat`, `lon`, `method`, `madhhab`, `offsets`), `ramadanModeEnabled` (boolean), `xpDeductionCapDaily`, `aiProviderConfig` (`mode: disabled | ollama | llama_cpp | byok_opt_in`, `endpoint`, `modelName`), `vaultAutoLockMinutes`, `maskedPrivateMode` (boolean), `version`, `hlcTimestamp`

---

## 3. Synchronization & Conflict Resolution Rules

| Entity Group | Sync Boundary | Conflict Resolution Strategy |
|---|---|---|
| `XpTransaction`, `AchievementUnlock` | Full Sync | **Append-Only Set Union** keyed by `id` and `idempotencyKey`. Levels/Tiers are deterministically recomputed locally from the merged ledger. |
| `Task`, `CalendarEvent`, `Course`, `VideoSegment`, `AppPreferences` | Full Sync | **Field/Record LWW via HLC** (`hlcTimestamp`, tie-break `originDeviceId`), preserving tombstones (`deletedAtUtc`). |
| `PlaybackProgress` | Full Sync | **Max Progress / Latest Timestamp**: if both edited within 5 minutes, keep furthest `lastPositionSecOrPage` unless explicit rewind flag set. |
| `PrivateHabit`, `PrivateHabitLog` | **E2EE Sync Only** | Encrypted payload synced only between paired trusted devices holding the shared Vault key; never serialized to plaintext logs. |
| `FocusSession` (active), OS `Reminder` alarms | Local Runtime + Completed Sync | Active timers belong to the initiating device; completed records sync via append/LWW. |

---

## 4. Typed Service Interfaces (Frontend-Led Contract Boundary)

All UI components communicate exclusively with these TypeScript (and mirrored Kotlin) interfaces. Phase 03 builds UI against **Mock Adapters** implementing these exact contracts; Phase 05–06 swaps in **Real Adapters** (Tauri IPC / Room-SQLCipher).

```typescript
export interface ServiceResult<T> {
  ok: boolean;
  data?: T;
  error?: { code: string; message: string; recoverable: boolean };
}

export interface IChronosService {
  getTodayTimeline(localDate: string): Promise<ServiceResult<TodayTimelineDto>>;
  createTask(input: CreateTaskInput, idempotencyKey: string): Promise<ServiceResult<Task>>;
  rescheduleTask(taskId: string, newStartUtc: string, reason: ProtectedReason): Promise<ServiceResult<Task>>;
  completeTask(taskId: string, actualMinutes: number, idempotencyKey: string): Promise<ServiceResult<Task>>;
  detectConflicts(startUtc: string, endUtc: string): Promise<ServiceResult<CalendarEvent[]>>;
}

export interface ILearnService {
  importYouTubeSource(url: string, deadlineDate: string, dailyMinutes: number): Promise<ServiceResult<Course>>;
  importDocumentSource(fileRef: LocalDocumentRef, deadlineDate: string, dailyMinutes: number): Promise<ServiceResult<Course>>;
  openLearningSession(courseId: string, segmentId: string): Promise<ServiceResult<LearningSession>>;
  recordPlaybackCheckpoint(sessionId: string, positionSecOrPage: number, verifiedContentDeltaSec: number): Promise<ServiceResult<PlaybackProgress>>;
  addTimestampedNote(sessionId: string, anchor: number, text: string, isBookmark: boolean): Promise<ServiceResult<StudyNote>>;
  completeSegmentAndRequestAssessment(sessionId: string, idempotencyKey: string): Promise<ServiceResult<{ session: LearningSession; assessmentId: string }>>;
}

export interface IAssessmentService {
  generateOrLoadAssessment(segmentId: string, groundingRefs: string[]): Promise<ServiceResult<AssessmentBundle>>;
  submitAttempt(assessmentId: string, answers: SubmittedAnswer[], idempotencyKey: string): Promise<ServiceResult<AssessmentResult>>;
  getDueFlashcards(nowUtc: string, limit: number): Promise<ServiceResult<Flashcard[]>>;
  reviewFlashcard(cardId: string, rating: 1 | 2 | 3 | 4, idempotencyKey: string): Promise<ServiceResult<Flashcard>>;
}

export interface IFocusService {
  startFocusSession(input: StartFocusInput, idempotencyKey: string): Promise<ServiceResult<FocusSession>>;
  stopOrOverrideFocusSession(sessionId: string, outcome: 'completed' | 'aborted' | 'emergency_overridden', reason?: string): Promise<ServiceResult<FocusSession>>;
  getActiveSession(): Promise<ServiceResult<FocusSession | null>>;
}

export interface IFaithService {
  getDailyPrayers(localDate: string): Promise<ServiceResult<PrayerRecord[]>>;
  logPrayerStatus(prayerId: string, status: PrayerStatus): Promise<ServiceResult<PrayerRecord>>;
  getQuranRamadanPlan(localDate: string): Promise<ServiceResult<QuranPlanSummary>>;
}

export interface IHabitService {
  listPrivateHabits(includeMaskedDetails: boolean): Promise<ServiceResult<PrivateHabitView[]>>;
  logPrivateHabit(habitId: string, localDate: string, status: HabitLogStatus, reflection?: string): Promise<ServiceResult<void>>;
}

export interface IRecoveryService {
  evaluatePendingRecovery(localDate: string): Promise<ServiceResult<RecoveryPlan | null>>;
  applyRecoveryPlan(planId: string, selectedActionIds: string[]): Promise<ServiceResult<RecoveryPlan>>;
  registerProtectedWindow(startDate: string, endDate: string, reason: 'rest' | 'illness' | 'emergency'): Promise<ServiceResult<void>>;
}

export interface IAchievementService {
  getProgressionSummary(): Promise<ServiceResult<ProgressionSummary>>;
  listXpLedger(limit: number, cursor?: string): Promise<ServiceResult<XpTransaction[]>>;
  getHallOfFame(): Promise<ServiceResult<HallOfFameExhibition>>;
  markRevealViewed(unlockId: string): Promise<ServiceResult<void>>;
}

export interface IIntelligenceService {
  getCapabilityStatus(): Promise<ServiceResult<LocalAiStatus>>;
  generateGroundedQuestions(excerpts: string[], count: number): Promise<ServiceResult<QuestionDraft[]>>;
  draftRecoverySuggestions(context: RedactedScheduleSummary): Promise<ServiceResult<RecoverySuggestion[]>>;
}

export interface ISyncService {
  startPairingSession(): Promise<ServiceResult<PairingQrPayload>>;
  completePairing(payload: string, pin: string): Promise<ServiceResult<Device>>;
  syncNowWithPeer(deviceId: string): Promise<ServiceResult<SyncSummary>>;
  revokeDevice(deviceId: string): Promise<ServiceResult<void>>;
}

export interface IPrivacyVaultService {
  getVaultState(): Promise<ServiceResult<'locked' | 'unlocked' | 'uninitialized'>>;
  unlockVault(passphraseOrBiometricToken: string): Promise<ServiceResult<void>>;
  lockVault(): Promise<ServiceResult<void>>;
  exportEncryptedBackup(destinationPath: string): Promise<ServiceResult<BackupReceipt>>;
  wipeAllLocalData(confirmationToken: string): Promise<ServiceResult<void>>;
}
```

---

## 5. Phase 02.1 Authoritative Progression Engine Contracts (`packages/contracts/src/progression.ts`)

Added pure domain contracts consumed by `@me/progression` and future Phase 02.2 / Phase 05 adapters:

- **Standing & Classification:** `RankTierId` (`'origin' | 'motion' | 'discipline' | 'ascent' | 'mastery' | 'legacy'`), `ProgressionPolicyVersion` (`'2026.02.1'`), `RankTierSpec`, `LevelThresholdEntry`, `AuthoritativeLevelSnapshot`.
- **Append-Only Ledger & Events:** `ProgressionTransactionRecord` (`appliedXp`, `eligibleXp`, `requestedXp`, `eligibilityResult`, `capOrRejectionReason`, `reversedTransactionId`), `ProgressionDomainEvent` (`XP_EARNED`, `XP_DEDUCTED`, `XP_REVERSED`, `REWARD_CAPPED`, `REWARD_REJECTED`, `LEVEL_PROMOTED`, `LEVEL_DEMOTED`, `LEVEL_RECLAIMED`, `TIER_PROMOTED`, `TIER_DEMOTED`, `TIER_RECLAIMED`, `MAX_LEVEL_REACHED`), `ProgressionStandingSnapshot`.
- **Policy Evaluation Inputs:** `StandaloneTaskRewardInput`, `TimeActivityRewardInput`, `AssessmentRewardInput`, `CourseCompletionRewardInput`, `CustomChallengeRewardInput`, `MissedCommitmentPenaltyInput`, `CourseAbandonmentPenaltyInput`, `InactivityDayEvaluationInput`, `ProtectedWindowRule`.
- **Persistence Port:** `IProgressionLedgerRepository` (`loadTransactions`, `appendTransaction`, `loadProtectedWindows`, `saveProtectedWindow`).

---

## 6. Phase 02.2A Character Progression Universe Contracts (`packages/contracts/src/characters.ts`)

Added modular character catalogue, projection, and asset-provenance interfaces consumed by `@me/characters` and lazy-loaded desktop showcase views:

- **Taxonomy & Identity:** `CharacterId`, `CharacterCategory`, `CharacterAlignment`, `PowerClassification`, `AnimationFamily`, `CeremonyIntensity`, `PerformanceTierClass`, `CharacterDefinition`.
- **Animation & Asset Linking:** `CharacterAssetReference` (`prototypeKey`, `hasInteractive3dPrototype`, `fallbackMode`, `lazyModulePath`), `CharacterAnimationProfile` (`entranceKey`, `idleKey`, `promotionKey`, `demotionKey`, `recoveryKey`, `reducedMotionMode`), `CharacterAccentColors`.
- **Lifecycle Projections:** `CharacterUnlockRecord` (`firstUnlockedAtUtc`, `unlockCount`, `lastReclaimedAtUtc`), `CharacterTransitionDirective` (`none | first_unlock | reclaim | demotion_transition`, `skippable: true`), `CharacterProgressionProjection`.
- **Governance & Provenance:** `AssetLicenseStatus` (`procedural_prototype_only_unlicensed_ip`), `AssetProvenanceEntry`, `CharacterThemePackManifest`.

---

## 7. Phase 03.1 / 03.1.1 Functional Learning Workspace & SQLCipher Contracts (`packages/contracts/src/learning.ts`)

Added and hardened functional vertical-slice contracts consumed by `@me/learn`, Rust Tauri persistence (`learn_store.rs`, `0001_learning_foundation.sql`, `0002_learning_integrity_and_repair.sql`), and `LEARN.` desktop views:

- **Source Polymorphism:** `YouTubeSourceKind` (`'youtube_video' | 'youtube_playlist'`), `FutureDocumentSourceKind` (`'pdf_document' | 'epub_book' | 'text_notes'`), `LearningSourceKind`, and `SourceLearningPosition` discriminated union (`video_seconds` | `document_page` | `text_section`).
- **Verification State Machines & Metadata:** `ImportVerificationState`, `PlayerSessionLifecycleState`, `MetadataVerificationState` (`'verified' | 'provisional' | 'unverified' | 'repair_required'`), `IntegrityStatus` (`'ok' | 'repair_required' | 'unverified_draft'`), `ParsedYouTubeUrl`, `ChapterMarker`, `SourceVideoDescriptor` (`durationSource`, `isLiveOrUnbounded`), `VideoAvailabilityStatus`, `MetadataProviderKind` (`'youtube_data_api_v3' | 'youtube_player' | 'youtube_oembed' | 'manual'`), `YouTubeMetadataResult` (`requiresPlayerVerification`, `requiresManualFallback`).
- **Two-Mode Segmentation & Scheduling:** `SchedulingMode` (`'fixed_duration' | 'target_deadline'`), `DeadlineAnalysis`, `SegmentBoundaryInput`, `PlannedSessionSegment`, `PlannedLearningSession`, `ScheduledLearningSession`, `ScheduleConflict` (`kind`), `LearningScheduleConfig`, `GeneratedLearningPlan` (`configHash`).
- **Checkpoints, Coverage & Durable Outbox:** `WatchedTimeInterval`, `SegmentWatchSummary` (`missingSec`, `withinTolerance`), `LearningPlaybackCheckpoint` (`writeSeq`), `LearningCompletionRecord` (`xpPendingEventId`, `xpEligibleMinutes`, `xpSyncState`), `LearningContentReference`.
- **Workspace Aggregates & Today Bridge:** `LearningCourseAggregate` (metadata/integrity/plan-version fields), `TodayLearningOverview` (`repairRequiredCount`).

---

## 8. Phase 03.1.2 Adaptive Sessions & Grounded Examination Contracts (`packages/contracts/src/learning.ts`, `assessment.ts`)

- **Adaptive Scheduling & Skip Allowance (`learning.ts`):** Extended `LEARNING_POLICY_VERSION = '2026.03.1.2'` and `DAILY_INTENTIONAL_SKIP_LIMIT_SEC = 600` alongside `shortTitle`, `DailySkipBudgetRecord`, `SkippedContentInterval`, session adaptive cursor fields (`reservedEndUtc`, `examDurationSec`, `sessionMode`, `cursorStartSec`, `cursorStartVideoIndex`, `targetQuotaSec`, `uniqueCoveredSec`, `skippedSec`), `exam_ready` / `exam_active` statuses, and updated `TodayLearningOverview` summaries.
- **Transcripts, Coverage & Grounded Assessments (`assessment.ts`):** Added `DAILY_EXAM_DURATION_MINUTES = 15`, `DAILY_EXAM_DURATION_SEC = 900`, `EXAM_QUESTION_COUNT = 30`, `EXAM_PASS_THRESHOLD_PERCENT = 70`, `EXAM_DISTINCTION_THRESHOLD_PERCENT = 90`, `TranscriptSourceKind`, `ContentIntelligenceAvailability` (`'verified_transcript_available' | 'notes_only_sufficient' | 'captions_unavailable_via_api' | 'insufficient_grounded_material'`), `TranscriptSourceRecord`, `TranscriptEntry`, `WatchedTranscriptExcerpt`, `ExamCoverageSnapshot`, `ExamLifecycleState`, `GroundedAssessmentQuestion`, `AssessmentDefinition`, `ExamAnswerRecord`, `ExamAttemptRecord`, `ExamQuestionBreakdown`, `ExamResultRecord`, and `LocalAiRuntimeReport`.

---

## 9. Phase 03.1.3 Stabilization & Courseware Mapping Contracts (`learning.ts`, `assessment.ts`)

- **30-Minute Minimum Policy & Unified Resolution (`learning.ts`):** Updated `LEARNING_POLICY_VERSION = '2026.03.1.3'`, added `MIN_ORDINARY_DAILY_MINUTES = 30` / `MIN_ORDINARY_DAILY_SECONDS = 1800`, added `'content_complete'` to `LearningSessionState`, and introduced `AuthoritativeLearningResolution`, `LegacyShortPlanUpgradePreview`, `BoundaryGapRecoveryPlan`, `SessionIntelligenceBundle` (carrying `compilationMappings`), and official CS50 discovery DTOs (`OfficialCs50LectureResource`, `Cs50ImportResult`).
- **Compilation Mapping & Local LLM IPC (`assessment.ts`):** Added `'official_cs50_srt'` to `TranscriptSourceKind`, `CompilationOffsetMapping` (`sourceVideoId`, `lectureKey`, `compilationOffsetSec`, `lectureStartSec`, `lectureDurationSec`, `verified`), `AuthoritativeExamLifecycle`, and `LocalLlmGenerationResult` (`usedLocalLlm`, `modelIdentifier`, `backendLabel`, `startupMs`, `generationMs`, `questions`, `errorReason`).
- **SQLCipher Schema v4 (`0004_phase0313_stabilization.sql`):** Forward-only migration adding `content_complete` session state constraint, clearing false `exam_ready`/`ready` states lacking verified assessments, creating `compilation_transcript_mappings` and `course_material_resources`, and preserving 100% of v1–v3 encrypted user rows after transactional backup.
