# ME. — Functional Learning Engine & Workspace Specification

**Phase:** `03.1 — YouTube Learning Workspace & Functional Learning Engine`  
**Canonical Project Root:** `d:\ME`  
**Status:** Implemented (Desktop — Windows Tauri v2 + Encrypted SQLCipher)  

---

## 1. Strategic Priority & Honest Boundaries

ME. prioritizes functional vertical slices delivering immediate real personal utility before visual exhibition extensions:
1. **YouTube Learning Workspace & Encrypted Persistent Engine (Phase `03.1`)**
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
1. **YouTube Ad Detection:** The official YouTube IFrame Player API exposes **no** `onAdStart` or `onAdEnd` events. Coverage uses real wall-clock elapsed time paired with content playhead advancement (`getCurrentTime()`), preventing seek-ahead or pause inflation, while acknowledging that any brief pre-roll ad buffer before content progression does not advance content playhead coverage.
2. **Embedding Restrictions (Error 101 / 150 / 100):** Video owners may disable external IFrame embedding. `LearningPlayerView` never disguises these failures; it displays the official error state and provides a direct link to open the segment on YouTube externally.
3. **Playlist Auto-Expansion & Duration Metadata:** Zero-key YouTube `oEmbed` returns verified video title, creator/channel, and thumbnail URL for single videos, **without** duration or full playlist item lists. Automatic playlist item expansion and exact duration/embeddability lookup require an optional user-configured **YouTube Data API v3 key** (stored encrypted via Windows DPAPI, never embedded in the app binary or sent to the frontend). Full manual duration & manual playlist video addition remain first-class supported workflows when no API key is configured.
4. **Autoplay Restrictions:** Chromium/WebView2 restricts unmuted autoplay without user gesture; sessions require explicit user interaction (`Start Study` / `Resume Study`).
5. **Segment Boundary Precision:** Polling runs at `500ms` cadence (`~±1s` YouTube IFrame tolerance) and pauses automatically at `segment.endSec - 0.35s`.
6. **Playback Coverage ≠ Comprehension:** Verified watch coverage (`≥ 90%` across every constituent segment) measures attention exposure rather than intellectual mastery; comprehension assessments and flashcards belong to the future Assessment & SRS phase.

---

## 2. Canonical Domain Architecture (`@me/contracts` + `@me/learn`)

### 2.1 Contracts (`packages/contracts/src/learning.ts`)
- **Source Polymorphism:** `YouTubeSourceKind` (`'youtube_video' | 'youtube_playlist'`) sits cleanly beside future `FutureDocumentSourceKind` (`'pdf_document' | 'epub_book' | 'text_notes'`) via discriminated union `SourceLearningPosition` (`video_seconds` | `document_page` | `text_section`).
- **Aggregates & Telemetry:** `LearningCourseAggregate`, `SourceVideoDescriptor`, `GeneratedLearningPlan`, `ScheduledLearningSession`, `PlannedSessionSegment`, `WatchedTimeInterval`, `LearningPlaybackCheckpoint`, `LearningCompletionRecord`, `LearningContentReference`, `TodayLearningOverview`.

### 2.2 Pure Domain Engine (`packages/learn/`)
Zero DOM/browser/database coupling; 100% unit and property tested (`node --test`):
- **`urlParser.ts`:** Enforces `https:` only, official YouTube host allowlist (`youtube.com`, `www.youtube.com`, `m.youtube.com`, `music.youtube.com`, `youtu.be`, `www.youtu.be`, `youtube-nocookie.com`, `www.youtube-nocookie.com`), blocks embedded credentials, normalizes canonical URLs & duplicate-detection keys (`yt:video:<id>`, `yt:playlist:<id>`), and parses `t=`/`start=` offsets.
- **`segmentation.ts`:** Partitions single videos and multi-video playlists chronologically with exact integer-second `[startSec, endSec)` boundaries, cross-video session composition (`Part 1` -> `Part 2`), optional user-supplied YouTube chapter snapping within daily commitments (`resolveChapterAssistedEndSec`), and `computeRemainingSourceBoundaries` for plan regeneration without mutating completed history.
- **`scheduler.ts`:** Maps planned sessions onto user-selected `WeekdayIndex` arrays (`[0..6]`) starting from `startDateLocal`, handles leap years and `Intl.DateTimeFormat` fixed-point IANA timezone / spring-fall DST wall-clock preservation, and flags overlaps via `detectScheduleConflicts`.
- **`progressTracker.ts`:**
  - `evaluateWatchTick`: Classifies `500ms` player samples (`normal_playback`, `paused_or_idle`, `buffering`, `backward_seek`, `forward_seek_skipped`) so seek jumps never count toward coverage and playback speed (`1.5x` / `2.0x`) never inflates wall-clock study time.
  - `mergeWatchedIntervals`: Unions overlapping intervals clipped cleanly to `[segmentStart, segmentEnd]` (`0.5s` micro-jitter tolerance) so re-watching the same minutes never inflates coverage above `100%`.
  - `summarizeSessionCoverage` & `buildSessionCompletionRecord`: Enforces **`>= 90%`** coverage across **both overall session duration and every individual segment**, emitting idempotent `@me/progression` completion events (`learn_complete:<sessionId>` with `xpEligibleMinutes` bounded by `min(actualElapsedSec, verifiedCoverageSec)`).

---

## 3. Native Encrypted Persistence & Security (`apps/desktop/src-tauri/`)

### 3.1 Key Management & Fail-Closed Vault (`src/vault_key.rs`)
- **256-bit DEK Generation:** Uses Windows CSPRNG `BCryptGenRandom` (`BCRYPT_USE_SYSTEM_PREFERRED_RNG`).
- **Windows DPAPI Sealing:** Seals the 32-byte DB DEK (`db.key.dpapi`) and optional YouTube Data API v3 key (`youtube_api.key.dpapi`) via `CryptProtectData` (`CRYPTPROTECT_UI_FORBIDDEN`) tied strictly to the signed-in Windows user account.
- **Zero Plaintext Fallback:** If `me_learning.db` already exists without `db.key.dpapi`, startup refuses to overwrite keys or open plaintext SQLite.

### 3.2 SQLCipher Database & Atomic Migrations (`src/migrations.rs`, `migrations/0001_learning_foundation.sql`)
- Built natively via `rusqlite` `0.43.0` (`sqlcipher`) + `sqlcipher-src` `420.0.0` (LibTomCrypt static compilation, AES-256-CBC with HMAC verification).
- Verifies `PRAGMA cipher_version;` (fail-closed) and enforces `PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;`.
- Before applying pending forward-only migrations, automatically writes a pre-migration encrypted backup (`backups/pre_v<N>_<epoch>.db.bak`) and runs migration SQL inside an exclusive transaction.
- Normalized tables: `schema_migrations`, `courses`, `source_videos`, `learning_plans`, `learning_sessions`, `learning_session_segments`, `playback_checkpoints`, `watched_intervals`, `learning_completions`, `course_content_refs`.

### 3.3 Native YouTube Metadata Fetcher (`src/youtube_meta.rs`)
- Uses Windows native `WinHttp` HTTPS stack strictly pinned to `www.youtube.com` (`/oembed`) and `www.googleapis.com` (`/youtube/v3/*`), with explicit video/playlist ID character validation (`[A-Za-z0-9_-]`), ISO-8601 duration parsing (`parse_iso8601_duration_sec`), control-character sanitization, and zero secret exposure to the frontend WebView.

---

## 4. Desktop Workspace Integration (`apps/desktop/src/learn/` + `TodayWorkspace.tsx`)

- **Navigation Rail (`CompactIconRail.tsx`):** `IMPLEMENTED_RAIL_ROUTES` activates `today` and `learn`; clicking `Learn` enters the dedicated `LEARN.` Studio without any placeholder toast.
- **Workspaces Implemented:**
  - `LearnWorkspace.tsx`: Masthead (`LEARN.`, SQLCipher badge, DPAPI YouTube API key sheet), clean empty-vault state, Cobalt **Continue Learning** surface, `Active | Completed | Paused | Archived` filter tabs, and verified 7-day SQLCipher study telemetry.
  - `AddCourseModal.tsx`: 5-step guided creation wizard (`URL -> Source Scope/Durations/Chapters -> Commitment/Weekdays/Target Pace -> Plan Review & Overlap Check -> Encrypted Persist & Start`).
  - `CourseDetailView.tsx`: Syllabus timeline, `Study Early`, inline commitment rescheduling (`regenerateFutureSessions` preserving completed history), Pause/Resume/Archive/Rename/Delete, and timestamped study notes (`course_content_refs`).
  - `LearningPlayerView.tsx`: Full `16:9` official `YT.Player` stage (`>= 480x270`), checkpoint persistence every `5s` plus pause/blur/visibility/unmount flushes, multi-video playlist `Continue` transitions, seek-skip rejection notice, `Error 101/150` fallback, and Mineral Green **`SESSION COMPLETE.`** surface.
- **`Today` & Notifications Integration (`TodayWorkspace.tsx`):**
  - Replaces static `'LLM Fundamentals.'` mock copy when running inside Tauri (`isTauriRuntime()`), binding Cobalt featured card and `Today's schedule` directly to real SQLCipher `TodayLearningOverview`.
  - Emits deduplicated in-app `learning_reminder` (`T-10m`), course scheduling, and `+XP` notifications recorded cleanly in `INBOX.`.
