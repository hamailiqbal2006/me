# ME. — Design Guidelines (Kinetic Editorial — Refined)

**Wordmark:** `ME.`  
**Tagline:** `Become who you intend to be.`  
**Phase:** 01.2 — Refined Visual Direction & Custom ME Glyphs  

---

## 1. Visual Direction Overview

ME follows **Kinetic Editorial — Refined**: an original synthesis of contemporary editorial typography, calm native desktop ergonomics, bold geometric iconography (**ME Glyphs**), and restrained colour hierarchy.

It is **not** a generic SaaS dashboard, administrative portal, blog layout, gaming interface, or copy of *Awaaz-e-Awam*.

---

## 2. Brand Identity (LOCKED)

- **Wordmark:** `ME.` (heavy `Archivo 900`, tight `-0.06em` tracking, uppercase, exact period included).
- **Logo Mark Surface:** `#111111` background with `#F2EFE6` typography.
- **Tagline:** `Become who you intend to be.`

---

## 3. Approved Colour Palette & Restraint Rules

| Token Name | Hex | Functional Purpose |
|---|---|---|
| **Logo Background** | `#111111` | Brand mark container, dark focus stage, rail anchor. |
| **Carbon** | `#151515` | Primary dark foundation; primary ink on Warm Ivory. |
| **Warm Ivory** | `#F2EFE6` | Primary light canvas; primary ink on Carbon. |
| **Vermilion** | `#FF5934` | Primary actions, active navigation pill, focus timer control, progress ring accent. |
| **Electric Cobalt** | `#4263EB` | Primary learning surface (dominant chromatic anchor on Today). |
| **Mineral Green** | `#6F9D83` | Task completion glyphs, faith sanctuary tint, recovery stability. |
| **Champagne** | `#D9BD86` | Restrained level/XP prestige pill and achievement highlights. |

### Restraint & Theme Parity Rules
- **Single Dominant Chromatic Anchor:** Avoid displaying every accent colour simultaneously at maximum saturation. On Today, Electric Cobalt anchors learning while Daily Progress, Focus, and Next Prayer sit on calm neutral or softly tinted surfaces.
- **Carbon (Dark — Primary):** `#151515` canvas, `#1D1D1B` elevated surfaces, `#111111` floating rail, `rgba(111, 157, 131, 0.13)` faith tint.
- **Warm Ivory (Light — Deliberately Styled):** `#F2EFE6` canvas, `#FAF7F0` elevated paper surfaces, `#E8E2D4` floating rail (with `#111111` `ME.` badge), `rgba(111, 157, 131, 0.17)` faith tint. Never naive colour inversion.
- **Forbidden:** Unnecessary gradients, glassmorphism, neon glows, decorative shadows, or boxed borders around every row.

---

## 4. Refined Corner Radius Tokens (`tokens.css`)

| Token | Value | Usage |
|---|---|---|
| `--radius-major` | `22px` | Major workspace surfaces (Learning, Daily Progress, Focus, Schedule, Faith, Dialogs). |
| `--radius-secondary` | `14px` | Secondary panels, inline forms, drawers, inputs, toast surfaces. |
| `--radius-button` | `12px` | Standard buttons, compact duration chips, rail utility buttons. |
| `--radius-nav` | `20px` | Floating compact vertical navigation rail container. |
| `--radius-nav-active` | `13px` | Active navigation pill inside the rail. |
| `--radius-pill` | `9999px` | Circular playback/focus/add controls and fully rounded progress tracks. |

---

## 5. Typography Hierarchy

Locally bundled SIL OFL typefaces (`@fontsource/archivo`, `@fontsource/inter`, `@fontsource/jetbrains-mono`):
- **Wordmark (`.type-wordmark`):** `Archivo 900`, `-0.06em` tracking, uppercase (`ME.`).
- **Workspace Hero (`.type-hero`):** `Archivo 900`, `clamp(2.35rem, 3.6vw, 3.25rem)`, `-0.045em` tracking (`TODAY.`).
- **Primary Commitment (`.type-workspace`):** `Archivo 800`, `clamp(1.5rem, 2.3vw, 2.125rem)`, `-0.03em` tracking, natural sentence case.
- **Numerical Indicators (`.type-metric`):** `Archivo 900`, `tabular-nums`, `-0.04em` tracking (`2/5`).
- **Section Titles (`.type-section`):** `Archivo 800`, `1.0625rem`, natural sentence case (`Today's schedule`).
- **Task Names & Body (`.type-body`):** `Inter 400/500`, `0.9375rem`.
- **Compact Labels & Captions (`.type-label`, `.type-caption`):** `Inter 500/600`, `0.75rem–0.8125rem`, sentence case.
- **Timers & Telemetry (`.type-timer`):** `JetBrains Mono 700`, `tabular-nums` (`25:00`, `09:00`).

---

## 6. Custom Iconography — ME Glyphs (`MeIcon.tsx`)

- **Language:** Bold geometric solid and selectively filled silhouettes on an integer `24×24` viewBox with slightly rounded corners and balanced negative space (`currentColor`).
- **Sizing:** `24–28px` for workspace navigation glyphs; `16–22px` for inline action and status glyphs.
- **Restraint:** Inactive rail icons stay monochromatic; only the active destination pill (`Vermilion`) and contextual accents receive chromatic fills.
- **Covered Glyphs:** `today`, `learn`, `plan`, `focus`, `faith`, `habits`, `recover`, `growth`, `hallOfFame`, `settings`, `notifications`, `play`, `pause`, `resume`, `stop`, `add`, `close`, `search`, `complete`, `bookmark`, `volume`, `previous`, `next`, `expand`, `collapse`, `themeLight`, `themeDark`, `xp`, `levels`, `calendar`, `time`, `privacy`, `minimize`, `maximize`, `restore`, `snapLeft`, `snapRight`.

---

## 7. Today Workspace, Frameless Shell & Notification Design System

- **Frameless Native Window (`WindowChromeStrip.tsx`):** `"decorations": false` removes the OS Windows title bar while keeping Win32 `WS_THICKFRAME` / `WS_MINIMIZEBOX` / `WS_MAXIMIZEBOX` resize, taskbar, double-click maximize/restore, and lowered `minWidth: 480, minHeight: 520` half-screen constraints. Upper-right hosts three transparent custom glyph controls (`Minimize`, `Maximize` / `Restore` synced live with `isMaximized()`, and Vermilion-hover `Close`). Because Windows 11 DWM OS Snap Layout flyouts do not fire directly over frameless WebView2 DOM controls, an accessible custom **Snap Layout Menu** (`Left half`, `Right half`, `Maximize`/`Restore`, `Restore size` via right-click / dwell / `Shift+F10`) provides full snapping with exact `innerSize` restoration.
- **Navigation Active-State Integrity (`CompactIconRail.tsx`):** Active pill state (`Vermilion` + `layoutId`) binds strictly to `IMPLEMENTED_RAIL_ROUTES`; unimplemented destinations give restrained feedback without highlighting an inactive route. Responsive layout stacks columns cleanly at `<= 1040px` and tightens rail width below `720px` for 50% snapped windows.
- **Theme-Aware Tooltips (`MeTooltip`):**
  - *Carbon dark theme:* `#FF5934` background, `#111111` ink.
  - *Warm Ivory light theme:* `#111111` background, `#F2EFE6` ink.
  - Rendered via viewport-clamped portal (`150ms` hover delay, `:focus-visible` support, auto-flip pointer caret, immediate hide on pointer leave / activation / `Escape`).
- **ME Inbox Drawer (`NotificationCentrePanel`) & Top-Centre Floating Capsule (`FloatingNotificationRegion`):**
  - *Top-Centre Floating Status Capsule:* Horizontally centred within the usable main workspace (`main.me-today-canvas`, excluding navigation rail) at `top: 46px` beneath window controls (`padding-top: 108px` steady safe clearance below `1040px` so layout never jumps). Renders one status capsule at a time (`width: min(352px, calc(usableWidth - 28px))`, `18px` radius, `38px` functional glyph badge, Archivo title, concise Inter detail, slim expiration bar) while queuing subsequent messages in priority order (urgent alerts advance ahead), suppressing duplicates and nonessential alerts during active Focus/Learning, and animating with masked downward reveal (`280ms`) & upward contraction (`200ms`).
  - *INBOX. Drawer:* Dedicated right-side drawer (`top: 48px, right: 12px, bottom: 12px`, `width: min(404px, calc(100vw - 84px))`, `22px` outer radius, unified Carbon `--surface-drawer` `#191917` / Warm Ivory `#FAF7F0`, restrained backdrop dim without heavy blur). Features bold Archivo `INBOX.` header (`letter-spacing: -0.045em`), glyph-only `Mark all as read` + `Close`, animated `All` / `Unread` segmented filter pill (Vermilion in Carbon, Charcoal `#151515` in Warm Ivory, state preserved across toggles), flush chronological `Today.` & `Earlier.` groups (`42px` functional icon containers), discreet `Clear read notifications` footer preserving unread & persistent reminders, and minimal `All caught up.` empty state. Supports click-outside, `Escape` with focus return to the Bell trigger, and Bell active state while open.
- **Developer-Only Design System Access:** Hidden from normal application UI; accessible via **`Ctrl+Shift+D`** or **`?view=ds`**.

---

## 8. ME Completion Choreography, Motion & Accessibility Requirements

- **ME Completion Choreography (Stages A–E, 0–1500ms overlapping):** Immediate authoritative state & tactile press (`0–120ms`) -> animated SVG checkmark stroke draw + brief Mineral Green row wash + micro-sparks (`120–320ms`) -> curved quadratic Bézier geometric shards & tapered directional trails toward `XpProgressionPill` (`250–850ms`) -> synchronized XP arrival pulse + monotonic counter + Mineral Green track + left-anchored `+XP` delta (`600–1100ms`) -> RAF stop at 0 particles & single `Done.` notification (`900–1500ms`).
- **Daily Completion Sequence (`5/5`):** Smooth Mineral Green ring closure, animated center checkmark, soft card surface pulse, one-time orbital burst, and `All done.` confirmation guarded against zero-task days and re-toggling.
- **Canvas Particle System (`ParticleBurstLayer.tsx`):** DPR-scaled `<canvas>` (`pointer-events: none`) with bounded trails, staggered emission, idle RAF termination, and automatic pause/clear when `document.hidden`, minimized, or suppressed.
- **Launch Splash (`LaunchSplashOverlay.tsx` — `ME. — Formation`):** `~2.6s` cinematic startup sequence (`0–450ms` Emergence -> `340–1060ms` Curved Particle Formation + clip-mask typography sweep -> `900–1380ms` Vermilion full-stop pulse & 6-spark gesture -> `1120–1920ms` Tagline reveal -> `1920–2600ms` Ghost-free dissolve & synchronized `TODAY.` reveal) with Short (`~520ms`), Off, Reduced Motion (`~420ms` opacity), and instant skip support; never replays during theme/navigation/Inbox/minimize toggles.
- **Timing & Choreography Tokens (`motion/tokens.ts`):** `snap` (`150ms`), `icon` (`180ms`), `spatial` (`260ms`), `reveal` (`380ms`), `counter` (`480ms`), `tooltip` (`170ms`), `inbox` (`260ms`), and `ME_CHOREOGRAPHY` shared timings.
- **Accessibility Controls:** Honors OS & app-level Reduced Motion plus independent Preferences switches for **Enhanced animations**, **Particle effects**, and **Completion sound**.
- **Progression Boundary:** Phase 02.1 defines the six vibrant rank hues & accessible presentation tokens strictly for future rank artwork and tier celebrations. Sculptural rank emblems, celebration overlays, and Hall of Fame exhibition screens remain deferred until Phase 02.2 / 02.3 approval.

---

## 9. Canonical Six-Tier Rank Colour Identity (`apps/desktop/src/tokens/rankIdentity.ts`)

- **Purpose & Strict Restraint:** While ordinary workspaces (`Today.`, navigation rail, cards, and active workspace XP tracks using Mineral Green `--accent-complete`) keep their approved neutral + Mineral Green/Cobalt/Vermilion balance, **Active Rank Identity** defines the six explicitly approved canonical rank identities reserved exclusively for rank badges, upcoming Phase 02.2 sculptural rank emblems, and tier-transition celebrations:
  1. `origin` (*Levels 01–09*, **Ion Cyan**): Primary `#40C9FF` · Dark Surface `#142D38` · Highlight `#B5EEFF`
  2. `motion` (*Levels 10–19*, **Solar Orange**): Primary `#FF783E` · Dark Surface `#37251C` · Highlight `#FFBA91`
  3. `discipline` (*Levels 20–34*, **Emerald**): Primary `#46E89A` · Dark Surface `#173429` · Highlight `#B2FFD5`
  4. `ascent` (*Levels 35–49*, **Radiant Gold**): Primary `#FFD15C` · Dark Surface `#382F19` · Highlight `#FFF0B0`
  5. `mastery` (*Levels 50–74*, **Electric Amethyst**): Primary `#9C8CFF` · Dark Surface `#28243D` · Highlight `#D9D0FF`
  6. `legacy` (*Levels 75–100*, **Luminous Platinum**): Primary `#FFF2CE` · Dark Surface `#353128` · Highlight `#FFFFFF` · Secondary `#FFD15C` · Additional `#40C9FF`
- **Carbon & Warm Ivory Treatment:** Carbon cards ground directly on each tier's canonical dark supporting surface with accessible highlights; Warm Ivory cards pair soft accessible washes & high-contrast ink badges with dark emblem pedestals so canonical primary accents and `#FFF2CE` platinum remain vivid without washing out against `#F2EFE6`/`#FAF7F0`.
- **Presentation Separation:** Rank tokens key off `RankTierId` without duplicating XP thresholds or formulas, are regression-tested in `apps/desktop/tests/rankIdentity.test.ts`, and are previewed solely inside the developer-only Design System Preview (`06 · Rank Identity`, `?view=ds&section=ranks`).

---

## 10. Cinematic Application Startup — `ME. — Formation` (`LaunchSplashOverlay.tsx`)

- **Core Sequence & Timing (`ME_STARTUP_TIMING.cinematic`, ~`2.60s`):**
  1. **Stage 1 — Emergence (`0–450 ms`):** Near-black `#111111` plane with restrained subtle atmospheric glow; `32` small Warm Ivory `#F2EFE6`, soft stone, and Vermilion `#FF5934` geometric fragments/traces emerge inside an orbital halo proportioned cleanly for `1920×1080` down to `480×520`.
  2. **Stage 2 — Formation (`340–1060 ms`):** Fragments converge along staggered curved cubic/quadratic Bézier trajectories into the glyph anchors as the `Archivo 900` `ME.` wordmark (`-0.06em` tracking) reveals synchronously via directional `clip-path`.
  3. **Stage 3 — Wordmark Completion (`900–1380 ms`):** Wordmark settles firmly to `#F2EFE6` while the `.` full stop ignites briefly in `#FF5934` Vermilion (`920 ms`) alongside `6` localized micro-sparks (`emitFormationPeriodAccent`) before returning to `#F2EFE6`.
  4. **Stage 4 — Tagline Reveal (`1120–1920 ms`):** Deliberate `16px × 2px` Vermilion punctuation rule draws beneath `ME.` followed by upward masked reveal of *`Become who you intend to be.`* (`Inter 500`), leaving a clean readable hold without any status/loading text.
  5. **Stage 5 — Transition into `Today` (`1920–2600 ms`):** Phase 5A (`1920–2110 ms`) dissolves tagline, rule, and center wordmark completely on the opaque plane (eliminating cross-fade text ghosting across `TODAY.` / `Today's schedule`), after which Phase 5B (`2110–2580 ms`) dissolves `#111111` cleanly into Carbon `#151515`—or through a warm charcoal `#2B2823` tone into Warm Ivory `#F2EFE6` without white flash—releasing `TODAY.`'s masked reveal synchronously.
- **Shared Particle Infrastructure (`ParticleBurstLayer.tsx`):** Reuses the sole DPR-aware `<canvas>` particle engine (`emitFormationSequence`, `emitFormationPeriodAccent`, `clearAll()`), terminating all `requestAnimationFrame` loops immediately on settle/skip/hide (`0` idle pixels).
- **Preferences, Readiness & Accessibility:** Never blocks initialization; supports click (below `WindowChromeStrip`) or `Escape`/`Space`/`Enter` skip; persists **Startup animation** (`Cinematic 2.6S` / `Short 0.5S` / `Off`) inside `localStorage` (`me.startup.mode`) via `Preferences`; under Reduced Motion disables particles/spatial travel for a `~420ms` opacity dissolve; silent by default with zero automatic startup audio.

---

## 11. Character Progression Collectibles & Dev Preview (`Phase 02.2A` — `CHARACTER LAB.`)

- **Direction Transition:** Replaces abstract geometric rank trophies with stylized 3D-cartoon animated character collectibles spanning Levels `1–100` across the locked 6 rank tiers (full spec in [`CHARACTER_PROGRESSION_SPEC.md`](./CHARACTER_PROGRESSION_SPEC.md)).
- **Visual-First Collectibles Stage:** Dominant viewport (`>70%` area) on Carbon `#111111` or Warm Ivory `#F2EFE6`, pairing bold `Archivo 900` character headers and minimal tier/level pills with 6 bottom prototype cards (`Daredevil`, `Spider-Man`, `Iron Man`, `Thor`, `Scarlet Witch`, `Galactus`), orbit drag controls, replay/skip/static toggles, Reduced Motion static hero settle, and collapsible WebGL2 diagnostics & provenance inspection inside `DesignSystemPreview.tsx` (`?view=ds&section=characters`).
- **Workspace Restraint Preserved:** `Today` (`TodayWorkspace.tsx`), Mineral Green workspace XP bars, and Navigation Rail remain untouched, and Three.js is lazy-loaded (`0 KB` overhead on default workspace launch).

---

## 12. `LEARN.` Studio Workspace (`Phase 03.1.1`)

- **Shared Shell & Navigation (`CompactIconRail.tsx`):** `IMPLEMENTED_RAIL_ROUTES` activates `'learn'` alongside `'today'`, switching seamlessly between `TODAY.` and `LEARN.` inside the shared frameless shell with identical Cobalt (`#4263EB`), Mineral Green (`#6F9D83`), Vermilion (`#FF5934`), Carbon (`#151515`), and Warm Ivory (`#F2EFE6`) tokens without internal technical badges or exposed database terminology.
- **Global Floating Notifications & Settings Separation (`App.tsx`, `GlobalNotificationContext.tsx`, `NotificationSystem.tsx`, `TodayWorkspace.tsx`):** `INBOX.` persistence is decoupled cleanly from floating status capsules (`4s`/`6s`/`8s` finite timers with hover pause/resume and adaptive bottom-right placement avoiding chrome, rail, XP pill, Inbox bell, dialogs, and video iframes). YouTube Data API v3 integration (`Save`, `Test`, `Replace`, `Remove`) lives inside `Preferences -> Learning`.
- **Dedicated In-App Study Studio (`apps/desktop/src/learn/`):**
  - `LearnWorkspace.tsx`: Clean `LEARN.` masthead (`+ Add Course`), `Needs Repair` banner when integrity alerts exist, dominant Cobalt **Up Next** card, `Active | Needs Repair | Completed | Paused | Archived` tabs, thumbnail course cards, and 7-day cadence chart.
  - `AddCourseModal.tsx`: Calm 3-stage workflow (`1. IMPORT -> 2. COMMIT -> 3. CONFIRM`) featuring automatic embedded `YT.Player` duration verification, playlist/video & timestamp choices, mutually exclusive Fixed Pace vs Target Deadline modes, and windowed session preview.
  - `CourseRepairModal.tsx`: Guided source re-verification and transactional plan repair preserving user notes.
  - `CourseDetailView.tsx`: Primary `Resume Study` CTA, clean single `Manage` popover menu (`Adjust Schedule`, `Rename Course`, `Pause Course`, `Archive Course`, `Delete Course`), windowed sessions, and study notes.
  - `LearningPlayerView.tsx`: Unobstructed `16:9` official YouTube IFrame stage, runtime duration cross-check, monotonic `writeSeq` saving badge, seek-skip warning feedback, below-player boundary notice, strict completion gate, and compositor-clean Mineral Green **`SESSION COMPLETE.`** surface.

---

## 13. Phase `03.1.2` Simplified Study + Exam UX & Top-Centre Floating Capsule (`LEARN.`, `ExamSessionView.tsx`, `NotificationSystem.tsx`)

- **`WATCH -> EXAM -> RESULT -> CONTINUE OR FINISH` Layout Restraint:** Removes secondary technical telemetry chrome and manual `Save Checkpoint` actions from `LearningPlayerView.tsx`, sizing the `16:9` stage proportionally (`clamp(280px, calc(100vh - 250px), 680px)`), surfacing a subtle `Skip +1m · Xm Ys left` action beside dynamic boundary timers (`00:01:00 / 00:31:00`), and transitioning cleanly into `ExamSessionView.tsx` (`EXAM READY.` / fail-closed `INSUFFICIENT_MATERIAL` / focused single-question `RECALL.` with `15:00` header countdown / `RESULT.` with `Watch HH:MM:SS` lecture review cards).
- **Concise Short Titles & Chronological `Today.` Alignment:** Displays clean `shortTitle` headers (`Harvard CS50 AI`, `AI & Automation`) across single-click `Your Courses` cards and `TODAY.` rows sorted purely chronologically (`07:30 -> 09:00 -> ... -> 19:30`).
- **Top-Centre Floating Capsule Restoration (`notificationEngine.ts`, `NotificationSystem.tsx`):** Restores workspace-centred `'top-center'` floating notification placement below `WindowChromeStrip` with `[role="dialog"]`, header XP pill, and player collision avoidance, while automatically suppressing transient toasts during active exams (`examRunning`).

---

## 14. Phase `03.1.3` Reconstructed `LEARN.` Theatre & Exam Calm Ergonomics

- **Aligned Theatre Column (`LearningPlayerView.tsx`):** Constrains the header bar, `16:9` YouTube stage, progress bar, and control bar inside one unified `maxWidth: 1040px` column so edges align vertically across desktop viewports (`1920x1080` through `480x520`), replacing cumulative course timestamps with a clean `watched / quota` (`00:00 / 30:00`) primary readout and demoting `Skip · Xm available` + `Notes` to quiet secondary actions.
- **Clean `TODAY.` & `Exam` Spacing (`TodayWorkspace.tsx`, `ExamSessionView.tsx`):** Ensures `EXAM RESULT.` (`marginTop: 42px`) clears the top-centre `+30 XP` toast cleanly, displays truthful engine badges (`Local GPU AI` vs `Grounded comprehension engine`), renders live preparation progress (`PREPARING YOUR EXAM.`) with Cancel/Retry controls instead of blank/infinite spinners, and synchronizes the `Daily progress` ring denominator to match all visible schedule items (`Today's schedule` + single completed/next learning entries per course).
