# ME. — Functional Learning Engine & Workspace Specification

**Phase:** `03.1.1 — Complete Learning System Reconstruction, Logic Stabilization & Premium UX Correction`  
**Canonical Project Root:** `d:\ME`  
**Status:** Verified (Desktop — Windows Tauri v2 + Encrypted SQLCipher)  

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
