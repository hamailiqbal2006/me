# ME. — System Architecture

**Phase:** 00 — Architecture & Project Foundation  
**Methodology:** Contract-First, Frontend-Led Modular Monolith  

---

## 1. Architectural Philosophy

ME is structured as a **local-first modular monolith** across two client runtimes—a **Windows Desktop Application** and an **Android Mobile Companion**—sharing canonical domain contracts, progression rules, and sync schemas.

### Why Modular Monolith (Not Microservices)
- A single-user personal operating system running locally on desktop and phone has zero need for distributed service orchestration, message brokers, or cloud microservices.
- Clear in-process module boundaries enforce separation of concerns, testability, and future extensibility without network serialization overhead or deployment complexity.

### Contract-First, Frontend-Led Development Workflow
1. **Architecture & Data Contracts (Phase 00 — Current):** Define domain entities, invariants, module boundaries, and typed service interfaces.
2. **Design System:** Codify Kinetic Editorial tokens, typography scale, motion primitives, and sculptural rank placeholders.
3. **Frontend Implementation with Realistic Mock Services:** Build complete UI flows against typed service interfaces backed by deterministic in-memory/local mock implementations.
4. **Frontend Interaction & Visual Validation:** Validate layout, responsiveness, animations, reduced-motion, and workflow ergonomics before writing persistence/OS hooks.
5. **Real Service Implementation:** Implement SQLite/SQLCipher repositories, Rust native capabilities, Kotlin Android services, and local AI adapters behind the exact same service interfaces.
6. **Module-by-Module Integration:** Swap mock adapters for real adapters incrementally per module.
7. **System-Level Testing:** End-to-end testing across desktop, mobile, sync, and crash recovery.
8. **Security & Performance Validation:** Threat audit, dependency audit, memory/startup profiling.
9. **Personal Usage Trial:** Dogfooding in real daily life before declaring v1.0.

**Golden Rule:** React / Jetpack Compose UI components must **only** call typed service interfaces (`IChronosService`, `ILearnService`, etc.). UI code must never import SQLite drivers, Rust IPC raw commands directly outside service adapters, AI SDKs, or external HTTP clients.

---

## 2. Recommended Technology Stack & Evaluation

| Layer | Candidate / Recommendation | License | Compatibility & Local Verification | Tradeoffs & Decision |
|---|---|---|---|---|
| **Desktop Shell** | **Tauri v2** (Rust backend + WebView2 on Windows) | MIT / Apache-2.0 | Verified locally: `rustc 1.95.0`, `cargo 1.95.0`, `node v24.15.0`, `npm 11.12.1`. Windows 10/11 ships WebView2 runtime. | **Recommended** over Electron: ~5–15 MB binaries, low idle RAM for tray/background residence, native Win32/Rust access. Requires Visual Studio C++ Build Tools + MSI/NSIS packaging for Windows toast notifications. |
| **Desktop UI** | **React 19 + TypeScript (strict)** | MIT | Standard ecosystem; zero runtime cost. | **Recommended.** Clean type alignment with `DATA_CONTRACTS.md` interfaces. |
| **Desktop Motion** | **Motion (`motion/react`)** + CSS WAAPI + selective Canvas/WebGL for major Hall of Fame reveals | MIT (core) | `motion/react` `LazyMotion` drops core footprint to ~5 KB; uses browser WAAPI for GPU-composited `transform`/`opacity`; built-in `useReducedMotion` and `MotionConfig`. | **Recommended** over heavy game engines or paid Lottie/Rive tiers. |
| **Mobile Companion** | **Native Android (Kotlin + Jetpack Compose)** | Apache-2.0 | Verified locally: JDK 17, `adb` and Android SDK `platforms` present. | **Recommended** over React Native/Flutter for reliable `WorkManager`, `AlarmManager`, `UsageStatsManager`, `NotificationManager`, and Android Keystore integration. |
| **Local Persistence** | **SQLite + SQLCipher** (`rusqlite` `bundled-sqlcipher` on Rust; `sqlcipher-android` + Room on Android) | SQLite (Public Domain), `rusqlite` (MIT), SQLCipher Community (BSD-style), OpenSSL (Apache-2.0) | **Requires Phase 00/01 Spike:** Compiling `bundled-sqlcipher` on Windows requires MSVC + OpenSSL headers (`OPENSSL_DIR`). | **Recommended conditionally.** Fallback if Windows OpenSSL static build proves brittle: SQLite WAL + application-level AES-256-GCM envelope encryption for Privacy Vault + OS key protection (DPAPI/BitLocker), though full-DB SQLCipher remains preferred. |
| **Local AI Inference** | **Provider-Independent `IntelligenceProvider`** + **Ollama** / **`llama.cpp` (`llama-server`)** | MIT (both Ollama and `llama.cpp`) | Local check: `ollama` not currently installed on host. Both support GBNF grammar-constrained JSON output and CUDA/Vulkan/CPU execution. | **Recommended.** Zero paid API cost. Hardware minimum for smooth local 7B–8B Q4 models: 16 GB RAM (or 8 GB VRAM GPU). Lightweight 3B–4B models or deterministic non-AI fallback supported for constrained machines. |
| **Cross-Device Sync** | **Peer-to-Peer LAN Sync** (mDNS/NSD discovery + mTLS/Noise-encrypted WebSocket/HTTP + HLC event log) | Open standards / MIT crates | Zero cloud cost, zero paid relay. | **Recommended.** Works offline on same LAN/hotspot; optional user-configured Tailscale/WireGuard tunnel for remote sync without ME-hosted servers. |

---

## 3. Logical Architecture & Module Boundaries

All 13 logical modules live within the single canonical repository and communicate exclusively through typed interfaces and domain events.

```mermaid
flowchart TD
    UI["Presentation Layer (React Desktop / Compose Android)"] --> Core["ME Core (Domain Events, Clock, ID, Validation)"]
    UI --> Chronos["Chronos (Tasks, Calendar, Reminders)"]
    UI --> Learn["Learn Engine (YouTube, PDF, Books, Segments)"]
    UI --> Assess["Assessment Engine (Quizzes, Grading, Flashcards/SRS)"]
    UI --> Focus["Focus Engine (Timers, App/Web Restrictions)"]
    UI --> Faith["Faith Engine (Prayer, Quran, Ramadan)"]
    UI --> Habit["Habit Engine (Private Routines)"]
    UI --> Ach["Achievement Engine (XP, Levels, 6 Tiers, Hall of Fame)"]
    UI --> Rec["Recovery Engine (Missed Workloads, Excused Windows)"]
    UI --> Intel["Intelligence Engine (Local AI Adapter, Grounded Prompts)"]
    UI --> Sync["Sync Engine (Pairing, Encrypted LAN Delta Sync)"]
    UI --> Notif["Notification Engine (Windows Toast / Android Alarms)"]
    
    Habit --> Vault["Privacy Vault (Envelope Encryption, OS Keystore/DPAPI)"]
    Faith --> Vault
    Learn --> Vault
    Sync --> Vault
    
    Chronos --> Core
    Learn --> Core
    Assess --> Core
    Focus --> Core
    Recovery["Recovery Engine"] --> Chronos
    Ach --> Core
    Intel -.->|Read-Only Redacted Context| Vault
```

### Module Responsibilities & Boundaries

| Module | Primary Responsibility | Owns Data | Allowed Dependencies | Forbidden Couplings |
|---|---|---|---|---|
| **ME Core** | Canonical IDs (UUIDv7), Timezone/Clock abstraction, domain event bus, shared error/result types, preference schema. | `AppPreferences` | None (leaf foundation). | Must never depend on UI, DB drivers, or feature modules. |
| **Chronos** | Tasks, recurring commitments, calendar events, time-blocking, conflict detection, reminders. | `Task`, `RecurringCommitment`, `CalendarEvent`, `Reminder` | ME Core, Notification Engine (via event/port). | Must never directly mutate XP or read Private Habits. |
| **Learn Engine** | Course creation (YouTube/PDF/book), auto-segmentation, deadline pacing, distraction-free playback tracking, segment boundary pause, timestamped notes/bookmarks. | `Course`, `VideoSegment`, `LearningSession`, `PlaybackProgress` | ME Core, Chronos (schedules study blocks), Privacy Vault (notes encryption option). | Must never embed YouTube recommendations/comments or implement video downloading. |
| **Assessment Engine** | Grounded comprehension checks, grading orchestration, flashcard deck & spaced repetition scheduling (FSRS/SM-2). | `Assessment`, `Question`, `Answer`, `Flashcard` | ME Core, Learn Engine (source excerpts/segments), Intelligence Engine (optional AI generation/grading). | Must never fabricate facts outside grounded user material; must work in manual fallback mode without AI. |
| **Recovery Engine** | Detects missed/overdue items, enforces Protected Reasons (rest, illness, emergency, approved reschedule), redistributes workload, issues recovery challenges. | `RecoveryPlan` | ME Core, Chronos, Learn Engine, Achievement Engine (emits recovery events). | Must never penalize Faith Engine or Private Habit records. |
| **Focus Engine** | Focus timers, distraction blocking profiles, Windows/Android restriction enforcement, crash-safe cleanup, emergency override audit. | `FocusSession` | ME Core, Chronos, Notification Engine, OS Platform Bridge. | Must never permanently brick networking/hosts or block critical OS/medical apps. |
| **Faith Engine** | Offline prayer time calculation, prayer completion logging, Quran reading/memorization scheduling, Ramadan pacing mode. | `PrayerRecord`, Quran/Ramadan schedule extensions | ME Core, Chronos (protective calendar blocks), Notification Engine. | **Zero punitive coupling to Achievement Engine.** Cannot trigger XP loss or tier demotion. |
| **Habit Engine** | Private personal routines, triggers, discreet check-ins, masked/redacted mode. | `PrivateHabit` | ME Core, Privacy Vault (mandatory encrypted storage). | **Zero punitive coupling to Achievement Engine.** Sensitive habits must not leak to logs or unredacted AI prompts. |
| **Achievement Engine** | Append-only XP ledger, idempotency guard, level calculation, 6 active tiers, capped demotion/recovery, permanent Hall of Fame awards. | `XpTransaction`, `LevelState`, `TierState`, `Achievement` | ME Core (subscribes to verified completion/abandonment domain events). | Must never delete historical achievements or completed learning records on demotion. |
| **Intelligence Engine** | Provider-independent LLM interface (`generateStructured`, `gradeResponse`, `proposeSchedule`), prompt-injection sanitization, local Ollama/`llama.cpp` adapter. | Ephemeral inference logs (redacted) | ME Core, explicit read-only context builders. | Must never write directly to DB, award XP, or access Privacy Vault without explicit per-call user opt-in. |
| **Sync Engine** | QR/PAKE device pairing, mDNS/NSD LAN discovery, mutual-auth encrypted transport, HLC delta exchange, deterministic conflict resolution. | `Device`, `SyncEvent` | ME Core, Privacy Vault (device keys), all syncable module stores via Sync Adapter. | Must never route personal data through third-party cloud servers by default. |
| **Notification Engine** | Reliable 10-min pre-session reminders, prayer alerts, focus completion, missed-check prompts across Windows Toast & Android AlarmManager/WorkManager. | Delivery queue state | ME Core, OS Notification Bridges. | Must never embed sensitive Privacy Vault habit titles in lock-screen/toast text when masked mode is enabled. |
| **Privacy Vault** | Master key management (Argon2id + DPAPI/Android Keystore), field/envelope encryption (AES-256-GCM / XChaCha20-Poly1305), lock/unlock session timeout, secure export/wipe. | Vault keyring metadata, encrypted blobs | ME Core, OS Keystore/Credential Manager. | Must never log keys, passphrases, or decrypted sensitive payloads. |

---

## 4. YouTube Learning & Compliant Playback Architecture

### Ingestion & Segmentation Flow
1. **Import:** User supplies a YouTube video URL or playlist URL.
   - Metadata (title, duration, chapter timestamps from description, video ID) is fetched via compliant official endpoints (YouTube Data API v3 using user/local app key within free 10,000 units/day quota, or oEmbed + user-supplied chapter/duration fallback).
2. **Segmentation:** Learn Engine divides the video/playlist into `VideoSegment` units (`startSec`, `endSec`, `estimatedMinutes`) respecting chapter boundaries where available or splitting by user's target daily study duration (e.g., 25–45 min blocks) toward the user's deadline.
3. **Scheduling:** Chronos schedules daily study blocks and registers a default **T-10 minute** notification with Notification Engine.
4. **Distraction-Free Workspace:**
   - **Desktop (Tauri WebView2):** Dedicated Learning View embedding the official **YouTube IFrame Player API** (`youtube-nocookie.com` or `youtube.com` per embed policy) at ≥ 480×270px (minimum policy requirement 200×200px) with `rel=0`, modest controls, and zero surrounding sidebar/recommendations/comments.
   - **Android (Kotlin):** `android-youtube-player` (official IFrame API wrapper inside controlled `WebView`) pausing automatically on `onPause()` to comply with background audio restrictions.
5. **Exact Resume & Boundary Pause:**
   - `PlaybackProgress` persists `lastPositionSec` locally every few seconds and on pause/exit.
   - `urlParser.ts` enforces strict HTTPS, official YouTube hostnames, punycode lookalike rejection, and canonical normalization.
   - `metadataStateMachine.ts` drives automatic source & `YT.Player` duration verification (`IDLE -> VERIFIED | PROVISIONAL | UNAVAILABLE | FAILED`) plus `auditCourseIntegrity`.
   - `scheduler.ts` cleanly separates **Fixed Daily Pace** (`fixed_duration`) from **Finish by Target Date** (`target_deadline`) and scopes unique plan session/segment IDs.
   - On session open, player verifies live `player.getDuration()` against stored video duration (flagging `repair_required` on mismatch), seeks to `max(segment.startSec, lastPositionSec)`, polls playhead monotonically via `performance.now()` (`400ms`), resets baseline on seek/rate/gap (`>3500ms`), pauses cleanly at `segment.endSec`, enforces missing coverage `<= min(2s, floor(1%))` without `<60s` XP inflation, and records durable `progression_outbox` completion events.
6. **Ad Exclusion & Honest Measurement Boundaries:**
   - The YouTube IFrame Player API provides **no** `onAdStart`/`onAdEnd` event. During pre-roll/mid-roll ads, `getCurrentTime()` either reflects ad time or stalls relative to content duration depending on player version, and `getVideoData()`/state transitions (`BUFFERING`/`UNSTARTED`) are heuristic signals only.
   - **Compliant Approach:** Study completion is anchored to **content-position progress** (`segment.startSec` -> `segment.endSec` verified against `getDuration()` and monotonic content playhead checkpoints, rather than raw wall-clock elapsed time alone), preventing ad wait time from inflating content progress. Where ad breaks stall the content playhead, wall-clock focus timers pause or separate "ad wait" from "content position" transparently.
7. **Transcripts & Grounding Without Scraping/Downloading:**
   - Because the IFrame API does not expose raw captions cross-origin and downloading YouTube streams violates YouTube ToS:
     - **Primary Grounding:** User timestamped notes, bookmarked key takeaways, and manually pasted/imported creator transcripts or `.srt`/`.vtt` files (or user-owned channel captions via official YouTube Data API `captions.download` OAuth).
     - **Local Media Exception:** Only for user-owned *local* video/audio files (outside YouTube), optional local speech-to-text (e.g., Whisper.cpp) may generate local transcripts.

---

## 5. Progression & Achievement Architecture (4 Layers)

```
Verified Domain Action (Task / Study Segment / Assessment / Focus / Recovery)
   │
   ├─► Idempotency Check (sourceEventId already processed?) ──► Reject Duplicate
   │
   ├─► Protection Filter (Faith? Private Habit? Excused Window?) ──► Non-Punitive Path
   │
   ▼
[Layer 1: Append-Only XpTransaction Ledger]
   │
   ├──► [Layer 2: Active Level Computation]
   │       │
   │       └──► [Layer 3: Active Tier Evaluation (6 Sculptural Tiers)]
   │               ▲  (May demote on sustained unplanned abandonment;
   │               │   earned back via Recovery & genuine XP)
   │
   └──► [Layer 4: Permanent Hall of Fame & Milestones]
           (Small / Medium / Major / Rare Awards — IMMUTABLE, never deleted)
```

- **Status (Phase 02.1):** Authoritative XP curve (\(T(L) = 100(L-1) + 20(L-1)^2\)), 6 tiers, reward/penalty caps, anti-farming enforcement, append-only ledger (`ProgressionLedger`), exhaustive validation (`0..205,920`), and 10,500-profile synthetic simulation are specified in [PROGRESSION_SPEC.md](./PROGRESSION_SPEC.md) and implemented inside pure zero-UI package [`packages/progression/`](../packages/progression/). Sculptural rank artwork, live celebration UI, and Hall of Fame exhibition remain gated until explicit approval of Phases 02.2 / 02.3.

---

## 6. Canonical Single-Root Repository Layout (Planned for Future Phases)

Nothing in the runtime tree below is created during Phase 00; it documents the planned organization inside `d:\ME`:

```text
d:\ME\
├── README.md
├── docs\                        # Authoritative Phase 00+ documentation
├── packages\
│   ├── contracts\               # Canonical TypeScript/JSON Schema contracts & fixtures (Phase 01+)
│   ├── progression\             # Pure isolated deterministic progression domain engine (Phase 02.1+)
│   ├── characters\              # Modular character catalogue, provenance & pure progression projections (Phase 02.2A+)
│   └── learn\                   # Pure YouTube URL, segmentation, DST scheduler & progress tracker engine (Phase 03.1+)
├── apps\
│   ├── desktop\                 # Tauri v2 + React + TypeScript + Rust core (Phase 01+)
│   │   ├── src\                 # Kinetic Editorial UI, LEARN. Studio (src/learn/), rankIdentity tokens, lazy Character Lab
│   │   └── src-tauri\           # Rust modular monolith core + SQLCipher (vault_key, migrations, learn_store, youtube_meta)
│   └── android\                 # Native Kotlin + Jetpack Compose companion (Phase 02/05+)
└── .gitignore
```

*Strict Policy:* All desktop, mobile, and contract code resides inside this single `d:\ME` root. No `ME-v2`, `new-frontend`, or parallel repositories may ever be created.

### Phase `03.1.2` Runtime Extensions
- **`@me/learn` Additions:** `courseDisplay.ts` (`shortTitle`), `skipAllowance.ts` (`600s` shared daily skip budget + snap-back), `adaptiveSession.ts` (boundary extension & downstream cursor shift), `transcriptParser.ts` (`.srt`/`.vtt`/notes parser & prompt-injection sanitization), `coverageAlignment.ts` (strict skipped-interval exclusion), `assessmentGenerator.ts` (30Q grounded MCQ synthesizer/verifier + fail-closed `insufficient_grounded_material`), and `examEngine.ts` (persistent UTC+monotonic timer, `20`/`30 XP` & `0 XP` practice grading).
- **SQLCipher Schema v3 & Rust Core (`apps/desktop/src-tauri/`):** `0003_adaptive_sessions_and_assessments.sql` (`migrations.rs` with pre-transaction `PRAGMA foreign_keys = OFF` and post-commit `PRAGMA foreign_key_check`), `exam_store.rs` (transcript bundles, exam attempts/answers/results, `detect_local_ai_runtime`), and `youtube_meta.rs` (`probe_youtube_captions_metadata`).
- **Frontend Loop (`apps/desktop/src/`):** `ExamSessionView.tsx` (`WATCH -> EXAM -> RESULT -> CONTINUE / FINISH`), simplified `LearningPlayerView.tsx` (`Skip +1m` without `Save Checkpoint`), unified chronological `TodayWorkspace.tsx` schedule, and restored `[role="dialog"]`-aware top-centre floating notifications (`NotificationSystem.tsx`).

### Phase `03.1.3` Stabilization, Local GPU LLM & CS50 Provider Extensions
- **`@me/learn` Additions:** `actionResolver.ts` (`resolveLearningAction`, `resolveOverviewLearningAction`, `formatSessionRelativeClock`), updated `scheduler.ts` (`MIN_ORDINARY_DAILY_MINUTES = 30`), `adaptiveSession.ts` (`findSessionUnresolvedGaps`), `coverageAlignment.ts` (compilation mapping window projection), and `assessmentGenerator.ts` (adverb/pronoun stopword guard + `generateFromPassages` async LLM path with `< 0.72` stem deduplication).
- **SQLCipher Schema v4 & Rust Services (`apps/desktop/src-tauri/src/`):** `0004_phase0313_stabilization.sql` (`compilation_transcript_mappings`, `course_material_resources`, false-ready/false-exam state cleanup), `learn_store.rs` (`recover_session_boundary_gap`, `preview_legacy_short_plan_upgrade`, `apply_legacy_short_plan_upgrade`, `reconcile_future_sessions_after_adaptive_shift_tx`, same-day completed deduplication), `local_ai.rs` (loopback-only `127.0.0.1` managed `llama-server.exe` Vulkan lifecycle, cancellation & `Drop` teardown, JSON Schema decoding), and `cs50_provider.rs` (host-pinned `cs50.harvard.edu` / `cdn.cs50.net` WinHTTP discovery & compilation `.srt` importer).
- **Frontend UX Reconstruction (`apps/desktop/src/learn/`):** Aligned `1040px` `16:9` theatre column with session-relative `00:00 / 30:00` progress & collapsible `Notes`, keyed single-pass `ExamSessionView` prep/recall/result flow (clearing top-centre XP toast spacing), legacy `< 30m` upgrade banner + paginated schedule in `CourseDetailView`, collapsed advanced options + conflict acknowledgment gate in `AddCourseModal`, and synchronized `TodayWorkspace` ring/schedule counts.
