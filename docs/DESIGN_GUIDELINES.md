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
- **Covered Glyphs:** `today`, `learn`, `plan`, `focus`, `faith`, `habits`, `recover`, `growth`, `hallOfFame`, `settings`, `notifications`, `play`, `pause`, `resume`, `stop`, `add`, `close`, `search`, `complete`, `bookmark`, `volume`, `previous`, `next`, `expand`, `collapse`, `themeLight`, `themeDark`, `xp`, `levels`, `calendar`, `time`, `privacy`.

---

## 7. Today Workspace, Frameless Shell & Floating Rail Composition

- **Frameless Native Window (`WindowChromeStrip.tsx`):** `"decorations": false` removes the OS Windows title bar while keeping Win32 `WS_THICKFRAME` / `WS_MINIMIZEBOX` resize, snap, taskbar, and double-click maximize/restore behavior via scoped Tauri v2 capabilities (`core:window:allow-minimize`, `core:window:allow-close`, `core:window:allow-start-dragging`, `core:window:allow-toggle-maximize`). Exactly two transparent upper-right custom glyph controls are exposed: `Minimize` and `Close` (Vermilion hover highlight `#FF5934`).
- **Floating Icon Rail (`CompactIconRail.tsx`):** `72px` wide, inset `14–16px` from edge (`--radius-nav`), `ME.` mark, 9 workspace ME Glyphs with right-placed tooltips and keyboard navigation, plus theme, reduced-motion, and settings popover (including opt-in Web Audio completion sound).
- **Developer-Only Design System Access:** Hidden from normal application UI; accessible via **`Ctrl+Shift+D`** or **`?view=ds`**.
- **Asymmetric Two-Column Today Layout (`TodayWorkspace.tsx`):**
  - *Primary Column:* Wide balanced canvas (`max-width: 1480px`), live local date (`Intl.DateTimeFormat`), honest `Sample schedule` / `Demo` context markers, Electric Cobalt learning surface, and unboxed `Today's schedule` list with an active/upcoming indicator dot and discreet `+` inline task creation (`N` / `Alt+T`).
  - *Secondary Column:* Neutral `Daily progress` card (prominent count, percentage exposed on tooltip/hover rather than duplicated inline, one-time `All done` state), neutral `Focus` card (`Alt+F` toggle), and Mineral Green `Next prayer · Demo` card.
- **XP Progression (`XpProgressionPill.tsx`) & Notifications (`NotificationSystem.tsx`):** Mineral Green (`#6F9D83`) foundation + `#8BC4A3` gain highlight, derived level progress track, animated counter, left-anchored temporary `+XP` delta badge, upper-right toast stack (`top: 116px, right: 24px`) that yields when the Bell-triggered Notification Centre (`Alt+N`) opens, and duplicate suppression.

---

## 8. Motion & Accessibility Requirements

- **Launch Splash (`LaunchSplashOverlay.tsx`):** ~740ms mount-only masked `ME.` wordmark reveal; automatically bypassed under Reduced Motion.
- **Canvas Particle System (`ParticleBurstLayer.tsx`):** Single DPR-aware `<canvas>` (`pointer-events: none`) emitting restrained geometric fragments (`#6F9D83`, `#8BC4A3`, `#F2EFE6`, `#D9BD86`) from completed commitments into the XP pill plus a one-time completion ring burst; cancels animation frames on idle and suppresses emission during active Focus/Learning playback or Reduced Motion.
- **Timing (`motion/tokens.ts`):** `snap` (`150ms`), `icon` (`180ms`), `spatial` (`260ms`), `reveal` (`380ms`), `counter` (`480ms`).
- **GPU Compositing:** Prioritize `transform` (`scale`, `scaleX`, `y`) and `opacity`; zero continuous decorative floating/glowing animations.
- **Reduced Motion:** `MotionConfig` honors OS `prefers-reduced-motion` and app-level Reduced Motion toggle.
- **Progression Boundary:** Final tier names, sculptural rank artwork, XP thresholds, and Hall of Fame design remain deferred until Phase 02 approval.
