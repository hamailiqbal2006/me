# ME. — Project State

**Last Updated:** 2026-12-08  
**Canonical Project Root:** `d:\ME`  
**Current Phase:** `Phase 03.1.1 — Complete Learning System Reconstruction, Logic Stabilization & Premium UX Correction (Completed — Pending User Review)`  
**Next Permitted Phase:** `PDF / Document Learning Workspace & Chronos Planning Vertical Slice` *(or resumption of deferred character phases per priority roadmap)*  

---

## 1. Approved Product & Architectural Decisions

- **Identity (LOCKED):** Wordmark `ME.` and tagline `Become who you intend to be.`
- **Single Project Root Policy:** `d:\ME` is the sole canonical root and single local Git repository (no remote configured).
- **Visual Direction (Kinetic Editorial — Refined):** Softly rounded editorial surfaces (`22px` major, `14px` secondary, `12px` buttons, `20px` floating rail), restrained colour hierarchy (Electric Cobalt dominant learning surface; neutral Daily Progress & Focus with Vermilion accents; subtle Mineral Green faith surface; Champagne prestige pill), custom **ME Glyphs** solid geometric SVG iconography, `Archivo` + `Inter` + `JetBrains Mono`.
- **Developer Preview Access:** Internal Design System Preview & S01/S02 spike lab hidden from normal UI; accessible via `Ctrl+Shift+D` or `?view=ds`.
- **Authorized Stack:** Tauri v2 (`2.13.0`), React (`19.3.1`), TypeScript (`7.0.2`), Rust (`1.95.0`), `motion` (`15.0.1`), SQLite + SQLCipher (`4.20.0` via `sqlcipher-src` + `libtomcrypt`), Native Android (deferred to later phase).

---

## 2. Completed Work

### Phase 00 (`3dc9b89`), Phase 01 (`cf9f9e0`), Phase 01.1 (`bb71fc7`)
- Established canonical architecture, `@me/contracts`, Tauri v2 desktop shell, SQLCipher S01 validation, YouTube S02 WebView2 validation, and initial Today workspace prototype.

### Phase 01.2 (Premium UI Refinement & Custom ME Glyphs)
- **Centralized Radius & Theme Tokens (`tokens.css`, `global.css`):** Added `--radius-major` (`22px`), `--radius-secondary` (`14px`), `--radius-button` (`12px`), `--radius-nav` (`20px`), `--radius-nav-active` (`13px`), `--radius-pill` (`9999px`), and deliberately styled Warm Ivory light theme (`#F2EFE6` / `#FAF7F0` / `#E8E2D4` rail).
- **Custom ME Glyphs (`MeIcon.tsx`):** Redesigned all 32+ workspace and action icons into bold solid/selectively-filled geometric SVG silhouettes (`today`, `learn`, `plan`, `focus`, `faith`, `habits`, `recover`, `growth`, `hallOfFame`, `settings`, `notifications`, plus full playback/action/time/privacy glyphs).
- **Floating Icon Rail (`CompactIconRail.tsx`):** Compact `72px` rounded floating rail with Vermilion active pill (`layoutId`), monochrome inactive ME Glyphs, right-aligned tooltips, keyboard navigation, theme/reduced-motion/settings controls, and hidden `DS` trigger (`Ctrl+Shift+D` / `?view=ds`).
- **Refined Today Workspace (`TodayWorkspace.tsx`):** Clean two-column asymmetric composition (`LLM Fundamentals.` Electric Cobalt learning surface with circular play/pause + expandable details; clean unboxed `Today's schedule` with `+` expandable inline task creation; neutral `Daily progress` with rounded-cap circular ring; independent `Focus` timer; subtle `Next prayer · Demo` non-punitive faith surface; Champagne level/XP header pill + notification indicator).
- **Idempotency Fix:** Fixed task completion idempotency key (`today_complete_${task.id}`) so toggling a task complete -> incomplete -> complete does not award duplicate XP.
- **Full QA Verification (Live `me-desktop.exe` WebView2 CDP):** Zero console errors, zero uncaught exceptions, `overflowX: false` across `1920×1080`, `1366×768`, `1280×800`, `960×640` and `100%` / `125%` / `150%` display scaling, plus verified interactive task creation, progress ring, non-duplicate XP, Focus countdown/reset, prayer check, theme toggle, reduced-motion toggle, and `Ctrl+Shift+D` shortcut.

---

## 3. Pending Work

- **User Visual Approval of Phase 01.2 Refined Today Workspace & ME Glyphs.**
- **Phase 02 (Next):** Progression Spec (XP formulas, daily deduction caps, 6 active tier names/thresholds, award balancing, original sculptural rank artwork concepts) — **do not start until explicitly approved**.
- **Phases 03–09:** Mock-backed UI workspaces, visual validation, real core/platform services (Spikes S03–S07), Android companion, integration, security audit, and personal trial.

---

## 4. Known Limitations & Unresolved Decisions

1. **YouTube Ad Detection:** YouTube IFrame Player API lacks `onAdStart`/`onAdEnd` events; ad exclusion relies on content playhead progression rather than ad-hook events.
2. **YouTube Transcripts & Background Play:** Unchanged per YouTube ToS (user notes / imported transcripts only; visible player required).
3. **Android Initialization Deferred:** Android project (`apps/android`) intentionally not initialized yet.
4. **Spikes S03–S07 Pending Phase 05:** LAN sync, Windows focus enforcement modes, NSIS toast callbacks, local LLM benchmarks, and Android exact-alarm/UsageStats validation remain scheduled for Phase 05.
5. **Phase 02 Progression Gate:** Exact XP formulas, deduction caps, tier artwork, and award balancing require explicit Phase 02 approval.
6. **Mock-Only Today Data:** Today workspace uses `MockTodayService` in-memory seed data; persistence and real prayer calculation begin in Phase 05.

---

### Phase 01.3 — Native Window, Motion & Final Visual Polish (Completed — Pending Approval)

- **Frameless Native Desktop Shell:** Disabled default OS decorations (`tauri.conf.json`) while preserving Win32 resize, snap, taskbar, and maximize/restore behavior (`ClientRect 1360x880`, zero OS caption bar). Scoped Tauri capabilities (`core:window:allow-minimize`, `core:window:allow-close`, `core:window:allow-start-dragging`, `core:window:allow-toggle-maximize`) power upper-right custom `Minimize` and Vermilion-hover `Close` controls (`WindowChromeStrip.tsx`).
- **Animated XP Progression & Canvas Particles:** `XpProgressionPill.tsx` renders Mineral Green (`#6F9D83` / `#8BC4A3`) progress feedback, animated XP counter, derived level track, and a temporary left-anchored auto-fading `+XP` delta badge with duplicate-XP guard preserved. `ParticleBurstLayer.tsx` renders DPR-aware geometric particles with automatic RAF cleanup and suppression during active learning/focus sessions or Reduced Motion.
- **Notification Stack & Notification Centre:** `UpperRightToastStack` (`top: 116px, right: 24px`) supports all 8 variants, expiration progress bar, duplicate suppression, persistent alerts, and automatic yielding while `NotificationCentrePanel` (`Alt+N` / Bell toggle) is open.
- **Today Polish & Launch Reveal:** Added ~740ms mount-only `LaunchSplashOverlay.tsx`, live local date (`Intl.DateTimeFormat`), active/upcoming task indicator dot, tooltip-only Daily Progress percentage, one-time `All done` completion celebration, safe keyboard shortcuts (`N`/`Alt+T`, `Alt+N`, `Alt+F`, `Escape`, `Ctrl+Shift+D`), and an optional Web Audio completion sound toggle inside the Settings popover.
- **Gate Status:** Verified in live `me-desktop.exe` across `1920x1080`, `1366x768`, `1280x800`, `960x640` and `100%`/`125%`/`150%` scaling with zero console/runtime exceptions. Phase 02 remains blocked pending explicit user approval of Phase 01.3.

---

### Phase 01.4 — Native Experience, Notification Redesign & Premium Motion (Completed — Pending Approval)

- **Native Window Controls & Snap Support:** Refactored `WindowChromeStrip.tsx` to expose `Minimize`, live-synced `Maximize` / `Restore` (`isMaximized()` + `onResized`), and Vermilion-hover `Close` controls (`maximize`, `restore`, `snapLeft`, `snapRight` ME Glyphs added in `MeIcon.tsx`). Adjusted `minWidth: 480, minHeight: 520` (`tauri.conf.json`) and expanded scoped window capabilities (`default.json`) so half-screen snapped widths (`640px` / `683px` / `960px`) stack columns cleanly with zero horizontal overflow. Documented Windows 11 DWM hover flyout limitation over frameless WebView2 controls and provided an accessible custom Snap Layout Menu (`Left half`, `Right half`, `Maximize`/`Restore`, `Restore size` with exact `innerSize` recovery).
- **Tooltip & Navigation State Fixes:** Redesigned `MeTooltip` as a viewport-clamped portal (`#FF5934`/`#111111` in Carbon, `#111111`/`#F2EFE6` in Warm Ivory, directional pointer, `150ms` hover delay, `:focus-visible`, exit on pointer leave or activation). Bound rail selection strictly to `IMPLEMENTED_RAIL_ROUTES` (`CompactIconRail.tsx`) so unimplemented destinations never mis-highlight `Today`.
- **ME Inbox & Floating Status Messages:** Replaced card-heavy Notification Centre with unified `Inbox` panel anchored dynamically to the Bell button (`transformOrigin: 'top right'`, row stagger, `Mark all as read`, `Clear read`, clean sample copy) and refined compact floating status messages with masked reveal, `Done. / +35 XP earned` consolidation, active-session suppression, and persistent reminder preservation.
- **ME Completion Choreography, Particles, XP & Performance:** Implemented overlapping Stages A–E choreography (animated SVG checkmark stroke draw, Mineral Green wash flash, curved staggered Canvas particle transfer with bounded tapered trails, synchronized `XpProgressionPill` absorption pulse + monotonic counter, one-time `5/5` `All done.` ring completion sequence) plus independent **Enhanced animations**, **Particle effects**, and **Completion sound** Preferences switches.
- **Measured QA & Performance:** Verified in live `me-desktop.exe` across Win32 checks (`Maximize 1920x1200`, `Restore 1360x880`, `Minimize IsIconic=True`, `Resize 480x520`), WebView2 CDP across 7 viewports + 3 scaling ratios (`0` console/runtime errors, `0` idle canvas pixels, `57` est. FPS / `17.4ms` avg frame / `16.8ms` p95 during particle burst, `30 MB` JS heap), plus continuous MP4/GIF motion recordings (`p014_rec_inbox`, `p014_rec_completion_xp`, `p014_rec_notifications`, `p014_rec_reduced_motion`, `p014_rec_window_controls`).
- **Known Limitations Verified:** Windows 11 native DWM hover Snap Layout flyout does not appear automatically over frameless WebView2 DOM buttons (`custom Snap Layout menu` fallback handles half-screen & maximize snapping reliably); synthetic Win32 `keybd_event(LWIN+Arrow)` shortcuts in non-interactive background test automation do not move desktop windows (explorer shell security boundary), whereas user desktop keyboard & custom Snap Menu / `ShowWindow` work natively.

---

### Phase 01.5 — Notification Experience Redesign (Completed — Pending Approval)

- **Top-Centre Floating Status Capsule & Priority Queue:** Removed upper-right floating toast placement and replaced it with `FloatingNotificationRegion` in [NotificationSystem.tsx](file:///d:/ME/apps/desktop/src/components/notifications/NotificationSystem.tsx), dynamically centred inside `main.me-today-canvas` (excluding the compact icon rail) below `WindowChromeStrip` with static safe top clearance below `1040px`. Displays one compact `18px`-radius capsule at a time (`38px` coloured glyph container, Archivo bold title, Inter detail, slim expiration track), queuing subsequent messages in priority order, combining completion + XP (`Commitment completed. · +35 XP`), deduplicating repeats, and suppressing nonessential alerts during active Focus/Learning sessions.
- **Dedicated `INBOX.` Right-Side Drawer:** Replaced the bell dropdown with a full right-docked drawer (`width: min(404px, calc(100vw - 84px))`, `22px` outer radius, restrained dim scrim without heavy blur), typographic `INBOX.` header (`Archivo 900`, glyph-only `Mark all as read` + `Close`), animated `All` / `Unread` filter switch (persisting selection & read state across reopen), flush `Today.` / `Earlier.` chronological rows (`42px` glyph containers), `Clear read notifications` footer (`mockNotificationService.clearRead()` preserving unread and persistent reminders), `All caught up.` empty state, Carbon & Warm Ivory palettes, and `Escape` focus restoration to the Bell trigger.
- **Verification & QA Artifacts:** Verified in live `me-desktop.exe` across `1920x1080`, `1366x768`, `1280x800`, `960x640`, half-screen (`683x768`, `640x800`, `960x1200`), `480x520` min, and `100%`/`125%`/`150%` scaling with zero horizontal overflow, `0–1px` workspace center alignment, zero control overlaps, `0` console/runtime errors, screenshots (`p015_01`–`p015_04`), and continuous `.mp4`/`.gif` recordings stored inside `docs/qa/phase-01.5/`.
- **Gate Status:** Phase 02.2 (sculptural rank artwork) remains blocked pending explicit user approval of Phase 02.1.

---

### Phase 02.1 — Progression Mathematics, Domain Engine & Vibrant Rank Identity (Completed — Pending Approval)

- **Contracts (`packages/contracts/src/progression.ts`):** Added authoritative progression types, event taxonomy, reward/penalty inputs, protected window rules, standing snapshot, and `IProgressionLedgerRepository`.
- **Pure Domain Engine (`packages/progression/`):** Implemented `thresholdForLevel` (\(T(L) = 100(L-1) + 20(L-1)^2\)) across Levels `1–100` (`0..205,920` active XP), 6 rank tiers (`Origin`, `Motion`, `Discipline`, `Ascent`, `Mastery`, `Legacy`), max-level safety (`L100` `nextLevelMinXp: null`), reward/anti-farming evaluators (`10` XP task max 5/d + fingerprint blocking; `1` XP/min shared `120` XP/d time cap with `20` XP/d revision sub-cap, UTC-day-indexed overlap removal, pause/idle/ad/skip exclusion, segment replay protection; `20`/`30` non-stacking graded assessment with upgrade deltas max 2/d; `100` XP one-time course completion; custom challenge hook; `250` XP/day ordinary cap), penalty evaluators (`-10` missed commitment after 24h grace max `30`/d, `-50` explicit abandonment, `0/40/60` inactivity streak, non-stacking `max(missed, inactivity)`, `60`/d & rolling 7-day `250` caps, `0` XP floor, Faith/PrivateHabit/ProtectedWindow/Pre-tracking immunity), append-only `ProgressionLedger` with idempotency, DST-safe civil dates, demotion/reclaim separation, and task completion reversal + capped restoration.
- **Exhaustive Math & 10,500-Profile Synthetic Simulation:** Verified all `205,921` active XP states (`0` discrepancies) and simulated `10,500` synthetic user histories across `1,825` days (`12` archetypes, `500` full ledger parity audits with `0` mismatches).
- **Vibrant Rank Presentation Tokens & Dev Preview:** Created isolated `apps/desktop/src/tokens/rankIdentity.ts` and added developer-only `06 · Rank Identity` preview tab in `DesignSystemPreview.tsx` (`?view=ds&section=ranks`), visually verified in Carbon & Warm Ivory (`docs/qa/phase-02.1/`) while leaving `TodayWorkspace.tsx` and Mineral Green workspace XP tracks untouched.
- **Documentation:** Authored [`docs/PROGRESSION_SPEC.md`](./PROGRESSION_SPEC.md) and updated `DESIGN_GUIDELINES.md`, `DATA_CONTRACTS.md`, `ARCHITECTURE.md`, `DECISION_LOG.md`, `DEVELOPMENT_ROADMAP.md`, and `README.md`.

---

### Phase 02.1.1 — Progression Validation & Rank Colour Correction (Completed — Pending Approval)

- **Canonical Rank Colour Identity Restored (`apps/desktop/src/tokens/rankIdentity.ts`):** Corrected all six tier colour identities to the explicitly approved palette (**Origin** Ion Cyan `#40C9FF` / `#142D38` / `#B5EEFF`; **Motion** Solar Orange `#FF783E` / `#37251C` / `#FFBA91`; **Discipline** Emerald `#46E89A` / `#173429` / `#B2FFD5`; **Ascent** Radiant Gold `#FFD15C` / `#382F19` / `#FFF0B0`; **Mastery** Electric Amethyst `#9C8CFF` / `#28243D` / `#D9D0FF`; **Legacy** Luminous Platinum `#FFF2CE` / `#353128` / `#FFFFFF` + `#FFD15C` secondary + `#40C9FF` crest) with Warm Ivory accessible contrast badges paired against canonical dark emblem wells. Added automated regression coverage (`apps/desktop/tests/rankIdentity.test.ts`) and updated the dev-only `06 · Rank Identity` preview tab in `DesignSystemPreview.tsx`.
- **Six Genuine Exploit Vulnerabilities Resolved (`packages/progression/src/policy.ts`, `ledger.ts`):** Added custom `challengeId` deduplication; added domain-level duplicate penalty blocking for missed commitments & abandonment events; bounded `reverseTaskCompletion` restoration across both original and restoration day buckets (`250 XP/day` invariant); prevented assessment overflow leakage across days and cross-day upgrade slot bypassing; added strict IANA timezone + UTC civil `localDate` anti-spoofing (supporting legitimate midnight-spanning intervals); hardened merged overlap unions, finite numeric telemetry checks, trimmed fingerprints, and out-of-order delayed rolling 7-day `250 XP` penalty window enforcement.
- **Anti-Farming Simulation Audit (`packages/progression/src/simulator.ts`):** Quantified the exact `69.56%` (`275,927,400 / 396,663,750` XP) policy block breakdown and proved `0` exploitation XP accepted (`120,736,350` XP policy-accepted came strictly from legitimate completed tasks/minutes/assessments within daily limits, and `64,864,800` XP actually credited after `205,920` max cap clamping).
- **21-Scenario Adversarial Suite & Native Tauri Verification:** Added `packages/progression/tests/adversarial.test.ts` (`5/5` groups covering all 21 adversarial scenarios; `22/22` progression tests + `1/1` rank token test passing) and captured live `me-desktop.exe` native Tauri screenshots (`docs/qa/phase-02.1.1/`) confirming untouched `Today.` workspace and crisp Carbon / Warm Ivory rank cards.

---

### Phase 02.1.2 — Cinematic Application Startup Experience (`ME. — Formation`) (Completed — Pending Visual Approval)

- **Refactored Startup Overlay (`LaunchSplashOverlay.tsx`) & Motion Tokens (`tokens.ts`):** Upgraded the ~740ms reveal into `ME. — Formation` (~`2.60s` cinematic default: Stage 1 Emergence `0–450ms`, Stage 2 Curved Particle Formation `340–1060ms`, Stage 3 Wordmark Completion + Vermilion Period Gesture `900–1380ms`, Stage 4 Tagline Reveal `1120–1920ms`, Stage 5 Ghost-Free Scrim Dissolve + Synchronized `TODAY.` Reveal `1920–2600ms`), with Warm Ivory `#2B2823` transition plane avoiding white flash.
- **Reused Particle Canvas (`ParticleBurstLayer.tsx`):** Added `emitFormationSequence`, `emitFormationPeriodAccent`, and `clearAll()` to the existing DPR-aware `<canvas>` engine (zero duplicate particle engine, zero confetti/rainbow, zero idle RAF loops after settle/skip).
- **Preferences, Non-Replay & Skip Support (`App.tsx`, `TodayWorkspace.tsx`):** Persisted `Startup animation` (`Cinematic`, `Short` ~`520ms`, `Off`) in `Preferences` (`localStorage` `me.startup.mode`), suppressed splash replay during theme/inbox/DS/minimize toggles, honored OS & toggle Reduced Motion (`~420ms` pure opacity fade), left initialization unblocked underneath, and enabled instant skip via click or `Escape`/`Space`/`Enter`.
- **Live Tauri Recordings & Measured Performance (`docs/qa/phase-02.1.2/`):** Captured continuous `.mp4`/`.gif` recordings & keyframes across Carbon (`56.5 FPS` avg / `16.9ms` p95), Warm Ivory (`58.4 FPS` / `16.9ms` p95), Narrow `480×520` (`59.0 FPS`), Short (`55.4 FPS`), Reduced Motion (`54.6 FPS`), Skip (`55.9 FPS`), Disabled, plus `1920×1080` / `1366×768` / `1280×800@125%` / `960×640@150%` / `480×520` (`0` overflow, `0` console/page errors, `0` idle canvas pixels). Refinement removed early shared-rail flyout ghosting across `TODAY.`/`Today's schedule` verified in Stage 5 keyframes.
- **Known Limitations:** Visual QA ran via WebView2 CDP screencast in debug `me-desktop.exe`; software/remote desktop GPUs or battery-saver throttled WebView2 instances may run below 60 Hz cleanly within the wall-clock timeline, and `me.startup.mode` persistence uses `localStorage` until SQLite preferences storage lands in Phase 05.

---

### Phase 02.2A — Marvel Character Progression Universe & Cinematic Cartoon Prototypes (Completed — Pending Approval)

- **Replaced Abstract Sculptural Direction:** Authored complete **100-level Marvel Character Progression Universe** (`@me/characters` + `packages/contracts/src/characters.ts` + [`docs/CHARACTER_PROGRESSION_SPEC.md`](./CHARACTER_PROGRESSION_SPEC.md)) mapped strictly onto `Origin (1–9)` -> `Motion (10–19)` -> `Discipline (20–34)` -> `Ascent (35–49)` -> `Mastery (50–74)` -> `Legacy (75–100)`, strictly downstream of `@me/progression` without altering any progression math, rules, or rank colors.
- **Modular Lifecycle Projection & Provenance:** Added `resolveCharacterProgressionState`, `resolveCharacterTransitionDirective` (multi-level jump coalescing, permanent unlock preservation under demotion, distinct `reclaim` vs `first_unlock`, Level 100 apex, missing-asset sculpt fallback), and `ASSET_PROVENANCE_REGISTRY` (`100` entries marking `procedural_prototype_only_unlicensed_ip` / `isCommercialDistributionAuthorized: false`), verified by `6/6` tests in `packages/characters/tests/catalogue.test.ts`.
- **Empirical WebGL2 Architecture Spike & Lazy-Loaded 3D Stage (`three@0.187.0`):** Selected **Approach C (Hybrid Real-Time Three.js PBR Stylized Rigs + Procedural CanvasTextures + Lazy Bundle Splitting + Tier Sculpt Fallback)**. Live WebView2 CDP measurement confirmed **0 KB** `Three.js` / `@me/characters` payload loaded on `Today` startup (`index` `503.58 kB`, lazy `CharacterLabPanel` `743.61 kB`), `0 ms` p50 / `0.1 ms` p95 spike render overhead on `ANGLE Intel(R) UHD Graphics (0x00009BC4) Direct3D11`, and steady **60 FPS** stage playback across all prototypes with strict WebGL cleanup.
- **Six Stylized 3D-Cartoon Collectible Prototypes & `CHARACTER LAB.`:** Implemented articulated spline-lathe rigs, vertex-animated cloth capes, procedural CanvasTexture faces/emblems, bespoke entrances, and idle animations for **Daredevil** (L9), **Spider-Man** (L32), **Iron Man** (L45), **Thor** (L72), **Scarlet Witch** (L88), and **Galactus** (L92), showcased inside dev-only `?view=ds&section=characters` across Carbon & Warm Ivory, Reduced Motion, and fallback testing (`docs/qa/phase-02.2a/`).
- **Known Limitations:** Procedural Three.js spline-lathe prototypes are internal prototype sculpts with visible articulated pivot seams, stylized simplified hands, and Canvas-painted facial topology rather than full Blender/Draco `SkinnedMesh` characters (targeted for Phase `02.2B` upon approval), and the Marvel universe IP is unlicensed for commercial distribution without formal licensing or theme-pack replacement.

---

### Phase 02.2A.1 — Chibi Collectible Direction Correction (`Iron Man` Benchmark — Pending Approval)

- **Rejected Procedural Approach Documented:** Following artistic rejection of the previous Phase `02.2A` tall procedural humanoid prototypes (undersized heads, exposed sphere joints, long narrow limbs, capsule/cylinder appearance), the pipeline shifted strictly away from un-rigged Three.js geometric primitives toward offline-compiled subdivision-surfaced `.glb` collectibles.
- **Local Pipeline Investigation & Tooling Reality:** Verified `where.exe blender` is absent on the host machine; built an offline deterministic semi-sharp **Catmull-Clark Subdivision Surface + 19-bone GLB compiler** (`tools/build_iron_man_chibi_glb.py`, Python 3.14 + NumPy) generating [`iron_man_chibi.glb`](file:///d:/ME/apps/desktop/src/characters/assets/iron_man_chibi.glb) (`1,957,156` bytes, `65` sculpted primitives, `26,356` vertices, `52,452` triangles) loaded at runtime via `THREE.GLTFLoader` (`SkinnedMesh` + linear-calibrated satin PBR materials).
- **Chibi Collectible Benchmark (`Iron Man` Only):** Sculpted `~2.35`-head proportions (`44%` large multi-layered crimson/gold helmet with carved brow chevron, cyan eye bezels, ear discs & jawline vent; `32%` broad barrel chest with proud circular beveled Arc Reactor & dorsal airbrake pack; oversized 5-finger articulated hands with clenched left fist & glowing right palm repulsor; `25%` compact bent-knee legs & flared sabatons on a red/gold/cyan-rimmed collectible plinth), paired with a 5-stage `4.4s` skeletal entrance & alive idle animation inside `CHARACTER LAB.`. Remaining five prototypes and 94 catalogue characters were untouched intentionally.
- **Dev-Only Review Accessibility (`TodayWorkspace.tsx`, `App.tsx`):** Added `Character Lab (Dev)` entry inside the `Preferences` popover guarded strictly by `import.meta.env.DEV` (stripped from production builds; ordinary `Today` startup remains untouched with `0 KB` Three.js/GLB payload).
- **Measured Native Verification (`docs/qa/phase-02.2a.1/`):** Captured all 8 required static inspection views, 5-stage entrance & idle `.mp4`/`.gif`, Carbon & Warm Ivory, Reduced Motion, Preferences entry flow, and side-by-side comparison vs rejected Iron Man inside live `me-desktop.exe` (`60 FPS · 16.5–16.8 ms`, `107,192` rendered triangles, `2.2 ms` GLB load, `28.8 MB` JS heap, `0` console/page errors).

---

### Phase 03.1 — YouTube Learning Workspace & Functional Learning Engine (Rejected — Reconstructed in Phase 03.1.1)

- Implemented initial SQLCipher persistence, `@me/learn`, and `LEARN.` desktop views, but real user validation exposed critical flaws: prompting users for manual duration during ordinary single-video imports when `oEmbed` returned `0`, accepting a `1s` duration for long videos (turning `27h 31m 52s` into a 1-second session), silent deadline pace clamping, a `90%` early completion loophole with `+1 XP` rounding on sub-minute sessions, floating notifications locked permanently over controls via `persistent: true`, and secondary course session ID collisions in SQLite. Corrected thoroughly in Phase `03.1.1`.

---

### Phase 03.1.1 — Complete Learning System Reconstruction, Logic Stabilization & Premium UX Correction (Completed — Pending Approval)

- **Automatic Metadata Verification State Machine & Strict Backend Invariants (`packages/learn/`, `packages/contracts/`, `learn_store.rs`):** Added `metadataStateMachine.ts` (`IDLE -> VERIFIED | PROVISIONAL | UNAVAILABLE | FAILED`), punycode/lookalike URL rejection (`urlParser.ts`), automatic embedded `YT.Player` duration lookup during course import (reading `e5ExoaAJtxc` `99,112s` / `27h 31m 52s` cleanly with zero manual prompt), two mutually exclusive authoritative scheduling modes (`fixed_duration` vs `target_deadline` in `scheduler.ts`), globally unique plan-scoped session/segment IDs across multi-course libraries, strict completion gating (`missingSec <= min(2, floor(1%))`) eliminating both `90%` premature unlock and `<60s` `+1 XP` inflation (`mockTodayService.ts` + `learn_store.rs`), and monotonic `performance.now()` / `write_seq` checkpointing (`23/23` `@me/learn` tests covering `10,500` generated property cases).
- **Safe Encrypted DB Upgrade (`0002_learning_integrity_and_repair.sql`, `migrations.rs`, `learn_store.rs`):** Preserves existing encrypted `me_learning.db` via automatic `pre_v2` encrypted backup + forward-only transaction, flags corrupted `1s` or invalid-completion courses cleanly as `repair_required`, introduces durable `progression_outbox` synchronization (`pending | applied | revoked`), and powers transactional `CourseRepairModal.tsx` while keeping user study notes intact (`6/6` Rust SQLCipher tests passing).
- **App-Shell Notifications & Reconstructed `LEARN.` UX (`App.tsx`, `GlobalNotificationContext.tsx`, `NotificationSystem.tsx`, `TodayWorkspace.tsx`, `src/learn/`):** Separated Inbox persistence from auto-dismissing (`4s`/`6s`/`8s`) hover-pausable floating capsules with dynamic collision-avoiding placement (`5/5` desktop tests); relocated YouTube Data API v3 settings cleanly into `Preferences -> Learning`; redesigned `AddCourseModal` into 3 concise steps (`1. IMPORT -> 2. COMMIT -> 3. CONFIRM`); simplified `CourseDetailView` with a single `Manage` menu and windowed timelines; and hardened `LearningPlayerView` runtime duration cross-checking + compositor-clean `SESSION COMPLETE.` transitions (`docs/LEARNING_SPEC.md`, `docs/qa/phase-03.1.1/`).
- **Live Native Verification (`docs/qa/phase-03.1.1/`):** Verified inside live native `me-desktop.exe` (isolated `ME_DEBUG_VAULT_DIR`, zero impact to user DB) for `e5ExoaAJtxc` (`27h 31m 52s`, `56` sessions at `30m/day`), target-deadline mode, seek-skip rejection, close/relaunch checkpoint resume (`jNQXAC9IVRw` `37%` restored cleanly to `00:00:07`), strict completion with zero phantom `+1 XP` (`+0 XP` verified on 19s clip), auto-dismissing notifications (`toastAutoDismissed: true`), `Preferences -> Learning`, playlist guidance, Carbon & Warm Ivory themes, and `0` horizontal overflow across `1920x1080` through `480x520` (`0` console/page errors).
