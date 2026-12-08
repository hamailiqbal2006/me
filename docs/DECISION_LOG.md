# ME. — Architectural Decision Log (ADR)

**Phase:** 00 — Architecture & Project Foundation  

---

### ADR-001: Single Canonical Project Root & Modular Monolith
- **Decision:** Keep all desktop, mobile, shared contracts, and documentation inside `d:\ME` as a modular monolith of 13 logical modules.
- **Alternatives Considered:** Separate desktop/mobile repos; local microservice daemons (e.g., separate Python AI server + Node backend + Rust shell).
- **Reasoning:** Eliminates synchronization drift between contracts, avoids duplicate roots, minimizes idle resource footprint, and keeps deployment zero-cost for personal use.

### ADR-002: Contract-First, Frontend-Led Development Methodology
- **Decision:** Define domain schemas and typed service interfaces (`IChronosService`, `ILearnService`, etc.) before UI or DB code; implement full Kinetic Editorial UI against Mock Adapters first.
- **Alternatives Considered:** Database-first / backend-first vertical slices.
- **Reasoning:** Prevents UI rework, guarantees strict separation between presentation and persistence, and enables rapid visual validation of the Kinetic Editorial direction before tackling OS-specific Rust/Kotlin integration.

### ADR-003: Windows Desktop Stack — Tauri v2 + React + TypeScript + Rust
- **Decision:** Recommend Tauri v2 (MIT/Apache-2.0) with React + TypeScript UI and Rust core.
- **Alternatives Considered:** Electron, WinUI 3 / C#, Flutter Desktop.
- **Reasoning:** Electron carries high memory overhead (~150–300 MB idle) unsuitable for an always-resident tray/focus/reminder OS. WinUI 3 cannot share TypeScript UI/contracts cleanly with a future web/preview layer. Tauri v2 uses system WebView2, compiles Rust natively (`rustc 1.95.0` verified locally), and enforces capability-based IPC security.

### ADR-004: Mobile Companion Stack — Native Android (Kotlin + Jetpack Compose)
- **Decision:** Recommend Native Kotlin + Jetpack Compose over cross-platform mobile frameworks.
- **Alternatives Considered:** React Native, Flutter, Kotlin Multiplatform (KMP) UI.
- **Reasoning:** Reliable Android `AlarmManager` exact alarms, `WorkManager` reboot persistence, `UsageStatsManager` focus monitoring, `BiometricPrompt`, Android Keystore, and `android-youtube-player` lifecycle compliance are cleanest and least fragile in native Kotlin. Business/domain schemas mirror `packages/contracts` via codegen or shared JSON schemas.

### ADR-005: Local-First Storage & Encryption — SQLite + SQLCipher (Pending Spike S01)
- **Decision:** Recommend SQLite with SQLCipher (`bundled-sqlcipher` in `rusqlite` on Windows; `sqlcipher-android` + Room on Android), backed by Privacy Vault AEAD envelope encryption (`XChaCha20-Poly1305` / `AES-256-GCM`) and OS credential storage (DPAPI / Android Keystore).
- **Alternatives Considered:** Plaintext SQLite, IndexedDB, LevelDB/RocksDB.
- **Reasoning:** Relational SQL with WAL mode ensures crash resilience and deterministic queries for timelines, FSRS flashcards, and XP ledgers. Because Windows SQLCipher compilation requires OpenSSL headers, Spike S01 will validate build ergonomics early with an explicit fallback (standard SQLite + Vault envelope encryption).

### ADR-006: Local Open-Weight AI via Provider-Independent Interface
- **Decision:** Define `IIntelligenceService` decoupled from any model vendor, prioritizing local open-weight models via Ollama or `llama.cpp` (`llama-server` with GBNF JSON schema decoding), with mandatory non-AI manual fallbacks.
- **Alternatives Considered:** Mandatory OpenAI/Gemini cloud API; bundling a multi-GB LLM inside the app installer.
- **Reasoning:** Preserves zero-cost personal usage, keeps private schedules/notes off external clouds, prevents prompt-injection from corrupting structured outputs via GBNF schemas, and avoids bloating the core installer.

### ADR-007: Compliant YouTube Learning Integration (No Downloading / No Ad-Bypass)
- **Decision:** Embed official YouTube IFrame Player API (`WebView2` / `android-youtube-player`) in an isolated Learning Workspace; track completion via verified content playhead progression (`getCurrentTime()`) rather than wall-clock time; ground AI assessments on user notes and user-imported transcripts/captions.
- **Alternatives Considered:** Embedded `yt-dlp` downloader; DOM injection ad-skippers; scraping hidden caption endpoints.
- **Reasoning:** Downloading streams and bypassing ads violate YouTube ToS and create brittle legal/technical failure modes. Content-position tracking + explicit Error `101/150` fallback provides an honest, compliant, sustainable experience.

### ADR-008: Server-Free Encrypted LAN Synchronization
- **Decision:** Use peer-to-peer LAN discovery (mDNS/NSD) + QR/PAKE pairing + Ed25519 mTLS/Noise transport + Hybrid Logical Clock (HLC) delta sync.
- **Alternatives Considered:** Firebase/Supabase cloud sync; custom VPS relay.
- **Reasoning:** Achieves zero hosting expenditure and full local data sovereignty while supporting offline operation and deterministic conflict resolution.

### ADR-009: Motion Architecture (`motion/react` + GPU Compositor + Reduced Motion)
- **Decision:** Use `motion/react` (`LazyMotion` ~5 KB core, MIT license) + CSS WAAPI for standard transitions, paired with GPU-accelerated Canvas/WAAPI sequences for major Hall of Fame reveals, gated by OS `prefers-reduced-motion`.
- **Alternatives Considered:** Heavy 3D game engine (Three.js bundle overhead for core UI); paid Lottie/Rive licensing tiers.
- **Reasoning:** Keeps desktop bundle lean and animations 120fps on `transform`/`opacity` while honoring accessibility preferences.

### ADR-010: Strict Non-Punitive Isolation for Faith & Sensitive Private Habits
- **Decision:** Faith Engine (`PrayerRecord`, Quran/Ramadan) and sensitive `PrivateHabit` records—plus approved rest/illness/emergency windows—cannot emit negative `XpTransaction` events or trigger tier demotion.
- **Alternatives Considered:** Unified punitive streak/XP scoring across every module.
- **Reasoning:** Religious obligations and sensitive personal habits require reverence, psychological safety, and privacy; punitive gamification causes shame spirals and undermines honest logging.

### ADR-011: Phase 01 Typography & Custom Geometric Iconography
- **Decision:** Bundle `@fontsource/archivo` (weights 400–900), `@fontsource/inter` (400–700), and `@fontsource/jetbrains-mono` (400, 700) locally under SIL OFL 1.1; implement a zero-dependency bespoke 24×24 SVG icon system (`MeIcon`) instead of an external icon pack.
- **Alternatives Considered:** Google Fonts CDN (rejected for offline-first privacy); `lucide-react` generic strokes (rejected to maintain distinct ME. geometric identity); `@fontsource/syne` (stops at 800 weight and exhibits excessive horizontal expansion on tight tabular numerals).
- **Reasoning:** `Archivo` provides true 800/900 weights with tight grotesk tracking and crisp numerals compatible with `ME.`; `Inter` ensures display-scaling legibility; `JetBrains Mono` guarantees non-jittering `tabular-nums` timers; zero runtime font network calls.

### ADR-012: Windows SQLCipher via LibTomCrypt (`sqlcipher-src`) Instead of System OpenSSL
- **Decision:** Compile SQLCipher 4.20.0 against its bundled `libtomcrypt` 1.18.2 provider via `sqlcipher-src` + `cc` in `build.rs` and link `rusqlite` (`sqlcipher`) + `libsqlite3-sys` (`sqlcipher,bundled_bindings`) on Windows.
- **Alternatives Considered:** `rusqlite` `bundled-sqlcipher` (failed on Windows without `OPENSSL_DIR`); `bundled-sqlcipher-vendored-openssl` (requires external Perl + NASM); dropping full-DB encryption.
- **Reasoning:** Empirically validated in Spike **S01**: produces genuine encrypted SQLCipher databases with zero OpenSSL/Perl/NASM prerequisites on developer machines and no security downgrade.

### ADR-013: Phase 01 Vite 8 + React 19 + Tauri v2 Build Alignment
- **Decision:** Use React 19.3.1, TypeScript 7.0.2, Vite 8.4.1 (Rolldown/Oxc native minifier), `@vitejs/plugin-react` 6.3.1, `motion` 15.0.1 (`LazyMotion`), and Tauri v2 (`tauri` 2.13.0, `tauri-build` 2.8.0).
- **Alternatives Considered:** Legacy Vite 6 + esbuild explicit minifier (caused missing `esbuild` error in Vite 8 until switched to boolean `minify`); Tauri 3 alpha (rejected for stability).
- **Reasoning:** Clean, lockfile-pinned, zero-vulnerability frontend dependency tree (`37` total npm packages) with sub-second production builds (~310 ms).

### ADR-014: Phase 01.1 Kinetic Editorial Visual Correction (Today Prototype & Compact Rail)
- **Decision:** Replace the text-heavy documentation preview default with an authentic **Kinetic Editorial Today Workspace** (`TodayWorkspace.tsx`) backed by typed mock services (`MockTodayService` implementing `IChronosService`) and a compact `72px` icon-led vertical navigation rail (`CompactIconRail.tsx`), keeping the Phase 01 Design System Preview accessible via a developer-only `DS` rail action.
- **Alternatives Considered:** Keeping the wide text sidebar and documentation boxes as the primary shell; using accents only as small badges/outlines.
- **Reasoning:** Phase 01 review rightly identified the documentation preview as overly administrative. Switching to bold architectural colour surfaces (`#4263EB` Electric Cobalt learning surface, `#FF5934` Vermilion daily completion & focus block, `#6F9D83` Mineral Green protected faith strip, `#D9BD86` Champagne retention strip, `#111111` compact icon rail & upcoming monolith) with oversized `Archivo 900` display typography delivers the intended Kinetic Editorial identity without prose clutter.

### ADR-015: Phase 01.2 Kinetic Editorial — Refined (Rounded Geometry, ME Glyphs & Surface Restraint)
- **Decision:** Introduce centralized rounded geometry tokens (`22px` major, `14px` secondary, `12px` buttons, `20px` floating rail, `13px` active pill), replace thin-outline icons with custom bold solid/selectively-filled **ME Glyphs** (`MeIcon.tsx`), restrict full chromatic saturation on Today to the Electric Cobalt learning surface (moving Daily Progress, Focus, and Next Prayer onto calm neutral/softly-tinted surfaces), switch ordinary labels to sentence case, and hide the Design System Preview behind `Ctrl+Shift+D` / `?view=ds`.
- **Alternatives Considered:** Sharp `0–4px` industrial boxes with multiple competing full-saturation colour blocks (`#FF5934`, `#6F9D83`, `#D9BD86` side by side); thin-stroke icon packs.
- **Reasoning:** Sharp heavy rectangular slabs felt overly aggressive for extended daily use. Rounded tactile surfaces, solid custom silhouettes, and deliberate colour restraint preserve Kinetic Editorial's bold typographic character while delivering native application calm and visual hierarchy.

### ADR-016: Phase 01.3 Frameless Window Chrome, Mineral XP Particles & Upper-Right Notifications
- **Decision:** Replace the OS Windows title bar with a `"decorations": false` Tauri v2 frameless window backed by `WindowChromeStrip.tsx` (upper-right `Minimize` & Vermilion-hover `Close` ME Glyphs plus `data-tauri-drag-region` and toggle-maximize capabilities), Mineral Green `XpProgressionPill.tsx` with left-anchored auto-fading `+XP` delta badge, centralized `ParticleBurstLayer.tsx` Canvas emitter (auto-stopping on idle and suppressed during Focus/Learning or Reduced Motion), 8-variant `UpperRightToastStack` + `NotificationCentrePanel` (`mockNotificationService.ts`), mount-only `LaunchSplashOverlay.tsx`, and optional local Web Audio `soundFeedback.ts` toggle.
- **Alternatives Considered:** Standard OS Windows title bar; DOM-node particle spam; bottom-right toast stack overlapping workspace cards; keeping floating toasts visible over the open Notification Centre.
- **Reasoning:** Custom frameless controls preserve OS resize/snap/taskbar behavior while eliminating chrome clutter; a single DPR-aware `<canvas>` avoids React reconciliation overhead during bursts; placing the `+XP` badge to the pill's left and hiding floating toasts while the Notification Centre is open prevents visual collisions cleanly.

### ADR-017: Phase 01.4 Native Maximize/Snap Fallback, ME Inbox, Theme Tooltips & Completion Choreography
- **Decision:** Add live-synced `Maximize`/`Restore` + custom accessible Snap Layout Menu (`innerSize` restoration) with `480x520` minimum window dimensions (`WindowChromeStrip.tsx`); bind navigation pill exclusively to `IMPLEMENTED_RAIL_ROUTES` (`CompactIconRail.tsx`); upgrade `MeTooltip` to a portal-clamped theme-aware tooltip (`#FF5934`/`#111111` Carbon, `#111111`/`#F2EFE6` Warm Ivory); redesign the notification drawer as a unified Bell-anchored `Inbox` paired with masked native floating status pills (`NotificationSystem.tsx`); and unify task completion into Stages A–E choreography with `ParticleBurstLayer.tsx` (`visibilitychange`/idle RAF cleanup), `XpProgressionPill.tsx` absorption response, one-time `5/5` ring sequence, and three independent motion/sound switches.
- **Alternatives Considered:** Cross-process Win32 Chromium child-HWND subclassing for Windows 11 DWM `HTMAXBUTTON` hover flyouts; hardcoded DOM-parent tooltips that clip at rail boundaries; multi-card notification dropdowns.
- **Reasoning:** Avoids fragile Chromium internal HWND hooks while preserving full snapping and restoration ergonomics on Windows 10/11; portal tooltips prevent clipping across all viewports; unified Bell-anchored `Inbox` and overlapping Stages A–E completion choreography deliver responsive native feedback at measured ~57 FPS with zero idle loop cost.

### ADR-018: Phase 01.5 Top-Centre Floating Status Capsule & Right-Side `INBOX.` Drawer
- **Decision:** Replace upper-right toast stacking with a single-at-a-time workspace-centred `FloatingNotificationRegion` (FIFO + urgent priority queue, `top: 46px`, static narrow-width top band clearance below `1040px`) and replace the bell-anchored dropdown with a dedicated right-docked `INBOX.` drawer (`NotificationCentrePanel`) featuring `Archivo 900` typography, `All`/`Unread` segmented filter persistence, flush `Today.`/`Earlier.` groups, non-destructive `Clear read notifications` (preserving unread & persistent reminders), restrained scrim dimming, and `Escape` focus return to the Bell button.
- **Alternatives Considered:** Keeping upper-right toasts over workspace metrics; keeping a bell-anchored dropdown menu; showing floating toasts directly above `TODAY.` without narrow-viewport top clearance.
- **Reasoning:** Dynamic usable-workspace centring guarantees zero collisions with `TODAY.`, `WindowChromeStrip`, XP pill, Bell, and Learning controls from `1920px` down to `480px`; single-capsule queuing prevents notification sprawl; and a true slide-in drawer establishes clear spatial separation and visual parity with `TODAY.`.

### ADR-019: Phase 02.1 Pure Progression Engine & Vibrant Rank Identity Isolation
- **Decision:** Isolate progression mathematics (`T(L) = 100(L-1) + 20(L-1)^2`, Levels `1–100`, `0..205,920` XP), reward/penalty evaluators, anti-farming enforcement, append-only `ProgressionLedger`, exhaustive validator, and 10,500-profile simulator inside pure dependency-free package `@me/progression` (`packages/progression/`), backed by contracts in `@me/contracts` (`packages/contracts/src/progression.ts`) and strictly decoupled from Vibrant Rank Identity colour tokens (`apps/desktop/src/tokens/rankIdentity.ts`) and Mineral Green workspace XP tracks (`TodayWorkspace.tsx`).
- **Alternatives Considered:** Embedding progression calculations inside React UI services or mixing CSS/hex colour definitions directly into domain tier constants; allowing cumulative overflow XP past Level 100 (`205,920`) or hidden negative XP debt below `0`.
- **Reasoning:** Separating domain invariants from UI presentation prevents coupling or accidental colour/layout regressions, enables Node 24 native TypeScript verification (`node --test`) and `205,921`-point exhaustive math proof + 10,500-profile Monte Carlo balance auditing without headless DOM overhead, and maintains future Rust/SQLCipher repository parity via `IProgressionLedgerRepository`.

### ADR-020: Phase 02.1.1 Canonical Rank Palette Enforcement & Exploit Hardening Boundaries
- **Decision:** Enforce exact approved canonical hex definitions for all six ranks (`Ion Cyan #40C9FF`, `Solar Orange #FF783E`, `Emerald #46E89A`, `Radiant Gold #FFD15C`, `Electric Amethyst #9C8CFF`, `Luminous Platinum #FFF2CE` + `#FFD15C`/`#40C9FF`) grounded on canonical dark emblem wells in both Carbon and Warm Ivory; resolve six deterministic progression ledger vulnerabilities (`challengeId` & penalty deduplication, dual-bucket reversal restoration, assessment partial-cap leak & upgrade slot enforcement, IANA `localDate` vs UTC verification, merged interval overlaps, and out-of-order 7-day penalty window clamping) while preserving approved formulas and documenting local-first client trust limits without surveillance.
- **Alternatives Considered:** Substituting bespoke tier hues; re-balancing XP formulas or adding intrusive OS process/eyetracking checks to catch user clock manipulation.
- **Reasoning:** Exact canonical colour tokens satisfy design system alignment across phases without touching `Today.`; deterministic ledger invariants eliminate accidental/API replay, date-spoofing, and cap-leak bugs while respecting ME.'s local-first, non-surveillant philosophy.

### ADR-021: Phase 02.1.2 Cinematic `ME. — Formation` Startup & Two-Phase Zero-Ghost Transition
- **Decision:** Refactor `LaunchSplashOverlay.tsx` cleanly around `ME_STARTUP_TIMING` (~`2.60s` Cinematic, `~520ms` Short, Disabled, `~420ms` opacity-only Reduced Motion) reusing `ParticleBurstLayer.tsx` (`emitFormationSequence` / `emitFormationPeriodAccent` / `clearAll()`), persist `Startup animation` in `Preferences`, coordinate `TODAY.` entrance right at Stage 5B, and use a two-phase exit (clearing tagline/wordmark on `#111111` first before dissolving backdrop opacity via `#2B2823` in Warm Ivory) instead of cross-viewport shared-element flying text across `TODAY.`.
- **Alternatives Considered:** Keeping the ~740ms quick fade; spawning an independent startup `<canvas>` engine; flying central `ME.` diagonally across `TODAY.` toward the left icon rail during cross-dissolve (empirically shown in WebView2 Stage 5 keyframes to stamp semi-transparent ghosted `ME.` / tagline text over `TODAY.` and `Today's schedule`).
- **Reasoning:** Inspecting live WebView2 keyframes revealed shared-rail flyout collided visually with `TODAY.` while backdrop opacity dropped; separating element clear (`190ms`) from scrim dissolve eliminates text ghosting across both Carbon and Warm Ivory while delivering cohesive, ~56–59 FPS GPU-smooth motion without touching the accepted `Today` layout or navigation rail.

### ADR-022: Phase 02.2A Modular Character Progression Pack & Hybrid Real-Time Three.js Collectibles
- **Decision:** Replace abstract rank trophies with a modular, replaceable 100-level **Character Progression Universe** isolated in `@me/characters` (`packages/characters/`) behind `packages/contracts/src/characters.ts` and driven strictly by pure `@me/progression` projections; adopt **Approach C (Hybrid Real-Time `Three.js` PBR Stylized Rigs + Procedural CanvasTextures + Lazy Bundle Splitting + 3D Tier Sculpt Fallback)** inside `apps/desktop/src/characters/` (`DesignSystemPreview` `CHARACTER LAB.` only); and explicitly mark `ASSET_PROVENANCE_REGISTRY` as `procedural_prototype_only_unlicensed_ip` (`isCommercialDistributionAuthorized: false`).
- **Alternatives Considered:** Pre-rendered 2.5D parallax image sprites (lacks real-time orbit/parallax depth and collectible statue materiality); scraping third-party Marvel stills or models (explicitly prohibited copyright/quality violation); embedding `three` eagerly inside the main `Today` workspace entry bundle (unacceptable cold-start payload cost).
- **Reasoning:** Code-splitting `CharacterLabPanel` guarantees **0 KB** cold-start impact on `Today`; procedural Bezier spline-lathe rigs + `RoomEnvironment` PMREM + vertex cloth + CanvasTexture details run at steady **60 FPS** natively inside WebView2 without external Blender/CDN build dependencies during Phase `02.2A`, while keeping the `@me/contracts` `CharacterDefinition` boundary cleanly swappable to pre-authored Draco GLB assets or an alternate original character universe in Phase `02.2B`+.

### ADR-023: Phase 02.2A.1 Offline Catmull-Clark Subdivision GLB Pipeline & Chibi Benchmark Standard
- **Decision:** Reject un-rigged Three.js primitive humanoid assembly (`Lathe`/`Capsule`/`Sphere`) in favor of **~2.2–2.5-head Chibi Collectible proportions** built as offline-compiled, semi-sharp **Catmull-Clark Subdivision-Surfaced, 19-bone `SkinnedMesh` glTF 2.0 (`.glb`) assets** (`tools/build_iron_man_chibi_glb.py`) played back via `GLTFLoader` (`apps/desktop/src/characters/prototypes/ironMan.ts`), paired with an `import.meta.env.DEV`-only `Preferences` shortcut (`TodayWorkspace.tsx`). Validate **Iron Man** alone as the master artistic benchmark before revisiting the other five prototypes or 94 characters.
- **Alternatives Considered:** Tweaking procedural Three.js lathes/spheres with particles/shaders (rejected — cannot fix silhouette, head-to-body ratio, hand anatomy, or exposed spherical joints); installing/relying on unverified Blender installations or scraping third-party game models (explicitly prohibited / unavailable locally).
- **Reasoning:** Auditing local tooling confirmed Blender is absent on host; compiling continuous semi-sharp subdivided quad cages into binary `.glb` assets with linear-space PBR materials and real skeletal skinning produces cohesive studio-collectible geometry without third-party IP scraping or paid services, while documenting Draco compression and eventual Blender authoring as the recommended production upgrade once benchmark proportions are approved.

### ADR-024: Phase 03.1 Pivot to Functional Vertical-Slice Learning Engine (`@me/learn` + SQLCipher DPAPI)
- **Decision:** Temporarily defer remaining Phase `02.2B` character artwork and Hall of Fame exhibition polish in order to deliver a genuinely functional first vertical slice (`LEARN.`): pure URL/segmentation/DST-scheduler/coverage engine (`@me/learn`), always-on SQLCipher persistence sealed via Windows DPAPI + `BCryptGenRandom` (`vault_key.rs`, `migrations.rs`, `learn_store.rs`), native Rust WinHTTP YouTube metadata resolution (`youtube_meta.rs`) supporting zero-key `oEmbed` + optional DPAPI-sealed YouTube Data API v3 keys + explicit manual fallback, and an integrated YouTube Studio player (`LearningPlayerView.tsx`) wired live into `TodayWorkspace.tsx`.
- **Alternatives Considered:** Building another UI-only mock prototype inside React memory or `localStorage`; storing unencrypted SQLite files or hardcoding API keys; bypassing YouTube embedding policies.
- **Reasoning:** Shipping encrypted transactional storage, honest API boundaries (including explicit manual playlist/duration fallbacks without an API key and zero `onAdStart` assumptions), and fail-closed interval-merged completion telemetry establishes real daily utility for ME. without modifying frozen character artwork or `@me/progression` rules (`LEARNING_SPEC.md`).

### ADR-025: Phase 03.1.1 Strict Metadata Verification, Mode Separation, Strict Completion Tolerance & Global Notification Architecture
- **Decision:** Reconstruct the learning pipeline to remove ordinary manual duration inputs via an automatic official `YT.Player` duration check + pure `metadataStateMachine`, isolate manual duration fallback exclusively behind provisional unverified drafts, split Fixed Daily Pace vs Target Deadline scheduling cleanly without silent mutation, tighten session completion from `90%` to `missingSec <= min(2, floor(1%))` with zero `<60s` `+1 XP` inflation, preserve existing user SQLCipher databases via forward-only `0002_learning_integrity_and_repair.sql` migration + transactional `repair_required` recovery + durable `progression_outbox`, and promote notifications into an App-shell global controller (`GlobalNotificationContext.tsx`) with finite auto-dismiss timers (`4s`/`6s`/`8s`) and collision-avoiding placement.
- **Alternatives Considered:** Resetting existing local user databases (rejected — destroys user notes and saved history); weakening verification for unkeyed videos by asking users for duration manually (rejected — caused the `1s` corrupted-course failure); leaving notifications inside `TodayWorkspace` (rejected — caused permanent banners and route-switch drops).
- **Reasoning:** Official `YT.Player.getDuration()` resolves exact video duration reliably in WebView2 without a Data API key, strict backend invariants + `audit_existing_courses_conn` protect DB integrity across upgrades, and App-shell notification ownership guarantees bounded, unobstructed feedback (`LEARNING_SPEC.md`).

### ADR-026: Phase 03.1.2 Adaptive Learning Loop, Shared 600s Daily Skip Allowance, Fail-Closed Grounded Examination Engine & Chronological UX Simplification
- **Decision:** Unify `LEARN.` and `TODAY.` around a minimal **`WATCH -> EXAM -> RESULT -> CONTINUE / FINISH`** loop (`LEARNING_POLICY_VERSION = '2026.03.1.2'`): schedule combined **`45m` (`30m study + 15m exam`)** sessions sorted chronologically on `TODAY.`; introduce a shared **`600s` (10-minute)** daily per-course skip budget (`daily_skip_budgets` / `skipped_intervals` in SQLCipher schema v3 via safe pre-transaction `PRAGMA foreign_keys = OFF` table rebuild) that automatically extends the active session boundary (`00:30:00 -> 00:31:00`) and shifts downstream cursors; align transcripts strictly against non-skipped watched intervals (`coverageAlignment.ts`); synthesize **30 grounded comprehension MCQs** under a persistent **15-minute UTC+monotonic countdown** (`ExamSessionView.tsx`, `+20 XP` pass `>=70%`, `+30 XP` distinction `>=90%`, `0 XP` practice mode); fail closed (`INSUFFICIENT_MATERIAL`) when grounded captions/notes are missing; remove manual `Save Checkpoint` chrome; and restore non-overlapping **top-centre** floating status capsules (`[role="dialog"]`-aware collision avoidance).
- **Alternatives Considered:** Generating ungrounded generic AI trivia when transcripts are absent (rejected — violates zero-hallucination educational integrity); scraping undocumented YouTube watch pages for transcripts (rejected — ToS violation); blocking all playback seeking rigidly with zero skip margin (rejected — prevents skipping sponsorships/intros/known segments).
- **Reasoning:** Real host auditing confirmed `ollama`/`llama-server` weights are absent on this machine and YouTube `captions.download` is owner-OAuth restricted, so combining `.srt`/`.vtt`/creator-transcript/notes ingestion + fail-closed deterministic grounded MCQ synthesis with atomic skip extension and persistent SQLCipher exam recovery delivers reliable, honest learning mastery immediately while staying pluggable for local LLM weights in Phase 05.
