# ME. — Functional Learning Engine & Workspace Specification

**Phase:** `03.1.2 — Intelligent Learning, Adaptive Sessions, Grounded Examinations & Complete UX Simplification`  
**Canonical Project Root:** `d:\ME`  
**Status:** Verified (Desktop — Windows Tauri v2 + Encrypted SQLCipher Schema v3)  

---

## 1. Strategic Priority & Honest Boundaries

ME. prioritizes functional vertical slices delivering immediate real personal utility before visual exhibition extensions:
1. **YouTube Learning Workspace & Encrypted Persistent Engine (Phase `03.1` -> Reconstructed Phase `03.1.1`)**
2. PDF / document & text learning (`PdfDocument` / `TextNotes` planned)
3. Full Planning & Scheduling (`Chronos`)
4. Native OS Reminders & Background Scheduling
5. Focus Enforcement
6. AI Integration, Assessments & Spaced Repetition (SRS)
7. Faith Engine (non-punitive)
8. Private Habits (vault-isolated, non-punitive)
9. Adaptive Recovery & Protected Windows
10. Growth & Analytics
11. Personal AI Intelligence
12. Final 100-Character Production Artwork & Hall of Fame
13. Native Android App & Cross-Device LAN Sync
14. Security, Performance Audit & Release Packaging

Character progression artwork, 3D Character Lab experiments, Hall of Fame UI, and XP/tier math remain frozen and deferred cleanly without disturbing Phase `02.2A.1`.

### Honest External Platform Limitations
1. **YouTube Ad Detection:** The official YouTube IFrame Player API exposes **no** `onAdStart` or `onAdEnd` events. Coverage uses real monotonic wall-clock elapsed time (`performance.now()`) paired with content playhead advancement (`getCurrentTime()`), preventing seek-ahead or pause inflation, while acknowledging that any brief pre-roll ad buffer before content progression does not advance content playhead coverage.
2. **Embedding Restrictions (Error 101 / 150 / 100):** Video owners may disable external IFrame embedding. `LearningPlayerView` never disguises these failures; it displays a clean notice and provides a direct link to open the video on YouTube.
3. **Playlist Auto-Expansion & Automatic Duration Verification:** Zero-key YouTube `oEmbed` returns verified video title, creator/channel, and thumbnail URL for single videos **without** duration or playlist item lists. Instead of prompting users for manual minutes/seconds during ordinary single-video imports, Phase `03.1.1` drives a deterministic metadata verification state machine (`metadataStateMachine.ts`) paired with an automatic official `YT.Player` duration check (`normalizePlayerDurationSeconds`) inside the import modal, reading exact integer durations without audio playback (falling back to a guided click-play gesture only if WebView2 blocks initial readiness). Full multi-video playlist item expansion remains gated cleanly to an optional YouTube Data API v3 key configured in `Preferences -> Learning -> YouTube Integration`, while manual duration entry is hidden behind an explicit advanced disclosure creating a `provisional` (`unverified_draft`) course blocked from XP emission until verified.
4. **Autoplay Restrictions:** Chromium/WebView2 restricts unmuted autoplay without user gesture; sessions require explicit user interaction (`Start Study` / `Resume Study`).
5. **Segment Boundary Precision & Monotonic Timing:** Playback polling uses monotonic `performance.now()` (`400ms` cadence) with rate-change/seek/gap baseline resets (`MAX_VALID_POLL_GAP_MS = 3500ms`) and automatic boundary pause at `segment.endSec - 0.35s`.
6. **Strict Completion Tolerance (`<= min(2s, floor(1%))`):** Phase `03.1.1` removes the prior `90%` early-completion loophole. Every segment and the session total must satisfy missing coverage `<= min(2, floor(duration * 0.01))` seconds with zero `<60s` `+1 XP` rounding exploit (`xpEligibleMinutes = floor(min(elapsed, covered) / 60)`). Playback coverage still measures attention exposure rather than intellectual mastery (assessments/SRS remain future phases).

---

## 2. Canonical Domain Architecture (`@me/contracts` + `@me/learn`)

### 2.1 Contracts (`packages/contracts/src/learning.ts`)
- **Source Polymorphism:** `YouTubeSourceKind` (`'youtube_video' | 'youtube_playlist'`) sits cleanly beside future `FutureDocumentSourceKind` (`'pdf_document' | 'epub_book' | 'text_notes'`) via discriminated union `SourceLearningPosition` (`video_seconds` | `document_page` | `text_section`).
- **Verification State Machines & Aggregates:** `ImportVerificationState`, `PlayerSessionLifecycleState`, `MetadataVerificationState`, `IntegrityStatus`, `SchedulingMode`, `DeadlineAnalysis`, `LearningCourseAggregate`, `SourceVideoDescriptor`, `GeneratedLearningPlan` (`configHash`), `ScheduledLearningSession`, `PlannedSessionSegment`, `WatchedTimeInterval`, `LearningPlaybackCheckpoint` (`writeSeq`), `LearningCompletionRecord` (`xpSyncState`), `LearningContentReference`, `TodayLearningOverview` (`repairRequiredCount`).

### 2.2 Pure Domain Engine (`packages/learn/`)
Zero DOM/browser/database coupling; 100% unit and property tested (`node --test`):
- **`metadataStateMachine.ts`:** Strict import verification state machine (`IDLE -> VALIDATING_URL -> FETCHING_METADATA -> WAITING_FOR_PLAYER / WAITING_FOR_USER_GESTURE / VERIFYING_DURATION -> VERIFIED | PROVISIONAL | UNAVAILABLE | FAILED`), request-ID stale-response rejection, live-stream rejection, manual `HH:MM:SS` parser, and `auditCourseIntegrity` detector.
- **`urlParser.ts`:** Enforces `https:` only, official YouTube host allowlist, punycode/IDN lookalike (`xn--`) and credential rejection, canonical normalization, duplicate-detection keys (`yt:video:<id>`, `yt:playlist:<id>`), `video_with_playlist` detection, and `t=`/`start=` offset parsing.
- **`segmentation.ts`:** Partitions single videos and multi-video playlists chronologically with exact integer-second `[startSec, endSec)` boundaries, `dailyTargetSeconds` support, `formatHumanDuration` (`27h 31m 52s`), cross-video composition, optional chapter snapping (`resolveChapterAssistedEndSec`), `validateSegmentationInvariants`, and `computeRemainingSourceBoundaries`.
- **`scheduler.ts`:** Authoritative two-mode engine (`buildAuthoritativeLearningPlan`) cleanly separating **Mode A (`fixed_duration`)** and **Mode B (`target_deadline`, `ceil(D/A)`)** via `analyzeDeadlineFeasibility`, deterministic `configHash`, unambiguous `formatDisplayDate` (`8 Dec 2026`), DST/leap-year IANA wall-clock mapping, and course-unique scoped IDs (`${planId}_s<n>`, `${sessionId}_g<i>`).
- **`progressTracker.ts`:**
  - `evaluateWatchTick`: Monotonic playhead evaluator resetting baseline cleanly on pause, buffer, rate change, seek jump, or poll gaps `> 3500ms`.
  - `mergeWatchedIntervals`: Unions overlapping intervals clipped cleanly to `[segmentStart, segmentEnd]`.
  - `summarizeSessionCoverage` & `buildSessionCompletionRecord`: Enforces **`missingSec <= min(2, floor(totalSec * 0.01))`** across **every segment and overall session**, emitting durable outbox events with `xpEligibleMinutes = floor(min(actualElapsedSec, verifiedCoverageSec) / 60)`.

---

## 3. Native Encrypted Persistence & Security (`apps/desktop/src-tauri/`)

### 3.1 Key Management & Fail-Closed Vault (`src/vault_key.rs`)
- **256-bit DEK Generation:** Uses Windows CSPRNG `BCryptGenRandom` (`BCRYPT_USE_SYSTEM_PREFERRED_RNG`).
- **Windows DPAPI Sealing:** Seals the 32-byte DB DEK (`db.key.dpapi`) and optional YouTube Data API v3 key (`youtube_api.key.dpapi`) via `CryptProtectData` (`CRYPTPROTECT_UI_FORBIDDEN`) tied strictly to the signed-in Windows user account.
- **Zero Plaintext Fallback:** If `me_learning.db` already exists without `db.key.dpapi`, startup refuses to overwrite keys or open plaintext SQLite.

### 3.2 SQLCipher Database & Atomic Migrations (`src/migrations.rs`, `0001_learning_foundation.sql`, `0002_learning_integrity_and_repair.sql`)
- Built natively via `rusqlite` `0.43.0` (`sqlcipher`) + `sqlcipher-src` `420.0.0` (LibTomCrypt static compilation, AES-256-CBC with HMAC verification).
- Verifies `PRAGMA cipher_version;` (fail-closed) and enforces `PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;`.
- Before applying pending forward-only migrations, automatically writes a pre-migration encrypted backup (`backups/pre_v<N>_<epoch>.db.bak`) and runs migration SQL inside an exclusive transaction.
- `0002_learning_integrity_and_repair.sql` adds verification/integrity/scheduling columns (`metadata_verification_state`, `metadata_provider`, `metadata_verified_at_utc`, `integrity_status`, `integrity_reason`, `scheduling_mode`, `config_hash`, monotonic checkpoint `write_seq`), adds `progression_outbox` (`pending | applied | revoked`), and safely flags legacy corrupted courses (such as `1s` durations or invalid completions) as `repair_required` while keeping all user notes intact.

### 3.3 Native YouTube Metadata & Course Repair (`src/youtube_meta.rs`, `src/learn_store.rs`)
- Uses Windows native `WinHttp` HTTPS stack strictly pinned to `www.youtube.com` (`/oembed`) and `www.googleapis.com` (`/youtube/v3/*`), validating live broadcast flags (`liveBroadcastContent`), ISO-8601 durations, API connectivity checks (`test_youtube_api_key`), and sanitizing external error strings.
- `learn_store.rs` enforces full backend plan invariant checks (`validate_course_plan_invariants`), monotonic `write_seq` checkpoint rejection, bulk tick span caps (`<= 20s`), strict `min(2, floor(1%))` completion verification, atomic transactional `repair_course_with_verified_metadata`, and durable `progression_outbox` synchronization.

---

## 4. Desktop Workspace Integration (`apps/desktop/src/learn/`, `notifications/`, `TodayWorkspace.tsx`)

- **App-Shell Global Notifications (`App.tsx`, `GlobalNotificationContext.tsx`, `NotificationSystem.tsx`, `notificationEngine.ts`):** Separates persistent `INBOX.` storage from transient floating capsules (`4s` success/info, `6s` warning/reminder, `8s` error), adds hover pause/resume, prefix cancellation when courses change, and adaptive bottom-right safe placement avoiding WindowChrome, Rail, XP Pill, Bell, Modals, and YouTube iframe.
- **Settings Integration (`TodayWorkspace.tsx` -> `Preferences -> Learning`):** Hosts optional YouTube Data API v3 key configuration (`Save`, `Replace`, `Test`, `Remove`) without technical jargon inside `LEARN.`.
- **Reconstructed `LEARN.` Studio (`apps/desktop/src/learn/`):**
  - `LearnWorkspace.tsx`: Clean `LEARN.` masthead (`+ Add Course`), `Repair Required` alert banner, Cobalt `UP NEXT` surface, `Active | Needs Repair | Completed | Paused | Archived` filters, thumbnail cards, and 7-day cadence chart.
  - `AddCourseModal.tsx`: 3-stage workflow (`1. IMPORT -> 2. COMMIT -> 3. CONFIRM`) with automatic embedded `YT.Player` duration check, video-vs-playlist and start-timestamp choices, mutually exclusive Mode A vs Mode B pace/deadline controls, windowed session preview, and atomic save.
  - `CourseRepairModal.tsx`: Guided repair workflow re-verifying corrupted or unverified courses from YouTube, comparing before/after lengths, revoking invalid claims cleanly, and preserving study notes.
  - `CourseDetailView.tsx`: Primary `Resume Study` CTA + single `Manage` menu (`Adjust Schedule`, `Rename`, `Pause`, `Archive`, `Delete`), windowed sessions, and study notes.
  - `LearningPlayerView.tsx`: Unobstructed `16:9` official `YT.Player`, runtime duration cross-check against saved plan, monotonic telemetry + `writeSeq` saving badge, seek-skip rejection, below-player boundary notice, and `SESSION COMPLETE.` view.

---

## 5. Phase `03.1.2` — Adaptive Sessions, 10-Minute Daily Skip Allowance & Grounded Examination Loop

Phase `03.1.2` simplifies daily learning strictly around **`WATCH -> EXAM -> RESULT -> CONTINUE OR FINISH`** without forcing manual telemetry management, while eliminating unfair rigid-session friction and ungrounded quiz questions.

### 5.1 Simplified Course Identity & Calendar Scheduling (`packages/learn/src/courseDisplay.ts`, `scheduler.ts`)
- **Concise Short Course Names:** Every course stores an automatically derived readable `shortTitle` alongside its canonical full source `title` (editable on import, e.g., `Harvard CS50 AI`, `AI & Automation`), rendered cleanly across `TODAY.` schedule rows, `LEARN.` cards, and compact top-centre notifications without overlapping metadata.
- **Combined 45-Minute Study + Exam Reservations (`LEARNING_POLICY_VERSION = '2026.03.1.2'`):** Daily calendar blocks reserve **`targetQuotaSec + 15m exam`** (`30m + 15m = 45m` total by default, persisted as `exam_duration_minutes = 15`, `reserved_end_utc`). `scheduler.ts` (`suggestConflictFreeTimeSlots`) detects 45-minute calendar overlaps (such as conflicting with an existing `19:30–20:15` block when adding a second course at `19:45`) and proposes non-overlapping slots directly inside `AddCourseModal.tsx`.
- **Unified Chronological `Today's schedule` (`TodayWorkspace.tsx`, `learn_store.rs`):** Both native `get_today_learning_overview` (`scheduled_start_utc ASC`) and `TodayWorkspace` sort learning blocks alongside scheduled Focus/Task blocks cleanly by clock time (`07:30 -> 09:00 -> 11:30 -> 14:00 -> 17:00 -> 19:30`) with synchronized status, short titles, and exact resume points.

### 5.2 Shared 10-Minute Daily Skip Allowance & Adaptive Boundaries (`skipAllowance.ts`, `adaptiveSession.ts`, `learn_store.rs`)
- **Shared Daily Budget (`DAILY_INTENTIONAL_SKIP_LIMIT_SEC = 600`):** Users receive a **single shared `600s` (10-minute)** daily intentional skip budget per course per civil study day (not per segment/button tap), persisted atomically in `daily_skip_budgets` and `skipped_intervals`.
- **Automatic Boundary Extension & Cursor Cascade:** Intentionally skipping up to `600s` (either via the player `Skip +1m · Xm Ys left` control or native forward player seek within the remaining budget) marks `[startSec, endSec)` in `skipped_intervals`, preserves `uniqueCoveredSec = 0` for the skipped portion, **extends the active session's upper video boundary** (`00:30:00 -> 00:31:00`) so the user still absorbs **full `30m` unique content**, and updates `cursorStartSec` + `regenerateFutureSessions` so tomorrow's sessions shift seamlessly with zero orphaned gaps. Exceeding the 10-minute budget snaps the player cleanly back (`snapBackSec`) without losing progress.

### 5.3 Lecture-Grounded 30-Question Examination & Fail-Closed Refusal (`packages/contracts/src/assessment.ts`, `transcriptParser.ts`, `coverageAlignment.ts`, `assessmentGenerator.ts`, `examEngine.ts`, `exam_store.rs`)
- **Strict Grounding First (Zero Fabrication):** Immediately upon completing unique session coverage (`state -> exam_ready`), ME checks watched-only transcript coverage (`ExamCoverageSnapshot`) via `coverageAlignment.ts`, strictly **excluding** `skipped_intervals`, unreached video timestamps, and future sessions.
  - **YouTube Platform Boundary:** Official YouTube Data API v3 `captions.download` requires channel-owner OAuth; third-party courses cannot legally fetch captions with an API key alone (`probe_youtube_captions_metadata` reports `captions_unavailable_via_api` accurately). Instead, `ExamSessionView` accepts user-imported `.srt`/`.vtt`/creator transcripts or study notes, sanitizing delimiter/instruction payloads (`transcriptParser.ts`) and refusing fail-closed (`INSUFFICIENT_MATERIAL`) when grounded material is missing rather than fabricating questions.
- **Assessment Engine & Anti-Farming Progression Rules:**
  - Builds **`30` grounded MCQs** (`EXAM_QUESTION_COUNT = 30`) under a **`15:00` countdown** (`DAILY_EXAM_DURATION_SEC = 900`) anchored to both UTC `deadlineAtUtc` and monotonic elapsed duration, surviving app restarts (`exam_attempts`, `exam_answers`) and auto-submitting expired deadlines cleanly on recovery.
  - **Keyboard-Driven Clean Exam UX (`ExamSessionView.tsx`):** Single question focus with `1–4` / `A–D`, `F` flag, arrow navigation, top bar timer + progress count, early-submit confirmation (`Submit Exam Now`), and post-submit **`RESULT.`** (`PASS >= 70%`, `MASTERED >= 90%`) with clickable lecture timestamp answer review (`Watch HH:MM:SS`) plus **`Continue Learning`** or **`Finish for Today`**.
  - **Authoritative XP Synchronization (`@me/progression` + `mockTodayService.ts` + `progression_outbox`):** Passing (`70%–89%`) awards **`+20 XP`**, distinction (`>= 90%`) awards **`+30 XP`** (non-stacking upgrade delta only, max 2 graded assessments/day, additional retries switch to **`0 XP` practice mode**).

---

## 9. Phase `03.1.3` Critical Stabilization, `>= 30m` Ordinary Policy, Local GPU LLM & CS50 Courseware (`LEARNING_POLICY_VERSION = '2026.03.1.3'`)

Phase `03.1.2` UAT revealed critical state, boundary, assessment-loop, and UX defects (false `exam_ready` completion with 0 persisted questions, `< 30m` ordinary daily commitment, `115/120` boundary deadlock near segment end, infinite exam loading spinner, stale future session ranges after skips, unaligned player theatre, and `Today.` progress numerator mismatch). Phase `03.1.3` resolves every root cause deterministically:

- **Minimum `30`-Minute Ordinary Daily Commitment (`MIN_ORDINARY_DAILY_MINUTES = 30`):** Ordinary course creation (`scheduler.ts`, `AddCourseModal.tsx`, `learn_store.rs`) strictly rejects commitments `< 30` minutes (`30m` minimum + `15m` exam = `45m` minimum reservation). Existing legacy `< 30m` plans remain intact on disk via encrypted schema v4 (`0004_phase0313_stabilization.sql`) and surface a non-destructive **`preview_legacy_short_plan_upgrade` -> `apply_legacy_short_plan_upgrade`** migration banner inside `CourseDetailView.tsx` preserving 100% of completed sessions, watched intervals, skip budgets, notes, and exams while regenerating remaining footage at `>= 30m/day`.
- **Unified Action State & `content_complete` Lifecycle (`actionResolver.ts`):** Splits watch completion (`content_complete` — all non-skipped session segments covered) cleanly from verified exam creation (`exam_ready` requires an existing SQLCipher `assessments` row with `grounding_verified = 1 AND question_count >= 1`). `TODAY.` hero and `LEARN.` cards consume the identical `resolveLearningAction` / `resolveOverviewLearningAction` contract.
- **Deterministic Boundary Gap Recovery & Live Future-Session Shift (`adaptiveSession.ts`, `learn_store.rs`):** `recover_session_boundary_gap` inspects `[startSec, endSec]` across all session segments after every pause/stall/resume, seeking internally to `firstMissingStart` (never snapping past missing frames or deadlocking at `115/120`). Calling `accept_intentional_skip` immediately executes `reconcile_future_sessions_after_adaptive_shift_tx` across upcoming sessions so Session `02..N` ranges update live.
- **Real Local Vulkan LLM Inference + Official Harvard CS50 Courseware (`local_ai.rs`, `cs50_provider.rs`):** Integrates managed loopback (`127.0.0.1`) `llama-server.exe` running `qwen2.5-1.5b-instruct-q4_k_m.gguf` on GPU (`Vulkan1`, NVIDIA Quadro T2000 4 GB VRAM), uniform passage striding, JSON Schema decoding, Jaccard stem deduplication (`< 0.68`), prompt-injection XML delimiting, live cancellation, and honest attribution (`generatorKind: 'local_llm'` vs `'deterministic_grounded'` — never disguised as AI). When a verified course matches Harvard CS50x or CS50 AI (via course title/ID), `cs50_provider.rs` offers one-click pinned-HTTPS discovery/import from `cs50.harvard.edu` and `cdn.cs50.net` with compilation offset mapping (`compilation_transcript_mappings`).
- **Session-Relative Player Clock & `TODAY.` Consistency:** `LearningPlayerView.tsx` displays `watched / quota` (`00:00 / 30:00`) prominently alongside secondary `Skip · Xm available` controls, collapsible `Notes` (`@ HH:MM:SS`), aligned `1040px` `16:9` theatre edges, single same-day completed row deduplication in `get_today_learning_overview`, and synchronized `Daily progress` ring denominators (`visibleTasks + activeLearningEntries`).
