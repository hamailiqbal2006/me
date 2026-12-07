# ME. — Design Guidelines (Kinetic Editorial)

**Wordmark:** `ME.`  
**Tagline:** `Become who you intend to be.`  
**Phase:** 00 — Requirements Only (Do **not** implement the design system or UI screens yet)  

---

## 1. Visual Direction Overview

ME follows an original **Kinetic Editorial** aesthetic inspired by high-craft Swiss/editorial print systems, architectural monographs, and precision instrumentation.

It is **not** a rounded SaaS dashboard, generic Tailwind/Shadcn card grid, or neon-purple AI wrapper. Every screen must feel intentional, quiet, disciplined, and tactile.

---

## 2. Brand Identity

- **Wordmark:** `ME.` (exact period included; never altered to `ME App`, `MeOS`, etc.)
- **Logo Mark Surface:** `#111111` background with crisp Warm Ivory (`#F2EFE6`) geometric/editorial typography.
- **Tagline:** `Become who you intend to be.` (unchanged across onboarding, splash, about, and Hall of Fame).

---

## 3. Approved Colour Palette & Purposeful Semantics

Colour is used strictly to communicate state, hierarchy, and intent—never as arbitrary decoration or gradient noise.

| Token Name | Hex | Role & Semantic Purpose |
|---|---|---|
| **Logo Background** | `#111111` | Primary brand mark surface, deep focus blackout stage, cinematic Hall of Fame backdrop. |
| **Carbon** | `#151515` | Primary ink on Warm Ivory; primary dark-mode structural surface; heavy display typography. |
| **Warm Ivory** | `#F2EFE6` | Primary light-mode editorial canvas; high-contrast ink on Carbon/Logo Black; paper-like calm reading surface. |
| **Vermilion** | `#FF5934` | Urgent commitment, active focus timer pulse, deadline pressure, unplanned abandonment warning, critical CTA. |
| **Electric Cobalt** | `#4263EB` | Active learning state, YouTube/PDF study blocks, assessment prompts, scheduled knowledge retention. |
| **Mineral Green** | `#6F9D83` | Verified completion, prayer/Quran serenity state, adaptive recovery stability, sustainable growth metrics. |
| **Champagne** | `#D9BD86` | Tier prestige, sculptural rank highlights, major/rare Hall of Fame awards, mastery milestones. |

### Colour Restraint Rules
- Maximum **one** chromatic accent (`Vermilion`, `Electric Cobalt`, `Mineral Green`, or `Champagne`) dominates a single focal region against `#111111` / `#151515` / `#F2EFE6`.
- **Forbidden:** Purple/violet "AI gradients", rainbow status pills, pastel SaaS card backgrounds, excessive translucent glassmorphism.

---

## 4. Typography & Numerical Hierarchy

- **Display Headings:** Heavy weight, tight negative tracking, sharp editorial contrast, uppercase or tight sentence case depending on context.
- **Oversized Numerical Indicators:** Time remaining, XP delta, segment progress (`03 / 12`), prayer countdowns, and level numbers act as primary architectural anchors rather than tiny badges.
- **Tabular Numerals (`tabular-nums`):** Mandatory for all timers, video timestamps, XP ledgers, and timeline hours to prevent jitter during live updates.
- **Minimal Explanatory Text:** Replace multi-sentence tooltips and helper paragraphs with crisp labels, structured metadata, and direct affordances.

---

## 5. Layout & Composition Rules

### Desktop Composition (Windows)
- **Asymmetric Editorial Grid:** Strong typographic anchor rail + primary workspace canvas + contextual rail (no 3-column generic card grids).
- **Hairline Dividers over Card Boxes:** Prefer sharp `1px` structural rules, whitespace, and tonal shifts (`#F2EFE6` vs `#151515`) over drop-shadowed rounded boxes (`border-radius` kept sharp or minimal—e.g. `0px` to `4px`, never bubbly `16px–24px` SaaS cards).
- **Learning Mode Isolation:** When a YouTube or PDF session opens, chrome collapses to player/document, segment progress bar, timestamped note drawer, and boundary status. Zero feeds, comments, or unrelated navigation distractions.

### Mobile Composition (Android)
- Distinct **vertical editorial rhythm** optimized for single-hand thumb reach—not a shrunken desktop layout.
- Oversized active commitment header ("NOW"), crisp timeline list, and quick-action bottom bar for Prayer, Focus, Flashcards, and Capture.

---

## 6. Iconography & Sculptural Rank Objects

- **Iconography:** Expressive, crisp geometric strokes with consistent optical weight; immediately recognizable without text clutter.
- **Sculptural Rank Objects (6 Tiers):** Each of the 6 active tiers is represented by an original, geometric/architectural sculptural emblem rendered with subtle directional light and Champagne/Carbon/Ivory materiality—never cartoon shields, stars, or generic gaming badges.
- **Award Tiers:**
  - *Small Awards:* Crisp typographic/geometric seals.
  - *Medium Awards:* Two-tone architectural plaques.
  - *Major Awards:* Interactive sculptural objects with GPU-composited reveal motion.
  - *Rare Awards:* Signature Hall of Fame exhibition pieces with dedicated inspection view.
- *Approval Note:* Final tier names, sculptural visual concepts, and award taxonomy require separate user approval before asset creation in Phase 02+.

---

## 7. Motion & Accessibility Requirements

- **Purposeful Motion:** Animations communicate spatial continuity, focus transitions, and weight (e.g., timeline snapping, segment boundary lock, rank promotion).
- **GPU Acceleration:** All recurring UI transitions must animate compositor-friendly properties (`transform`, `opacity`) via WAAPI / `motion/react` or Jetpack Compose `graphicsLayer`.
- **Major Sequences:** Level promotions and Major/Rare Hall of Fame reveals feature calibrated, unhurried cinematic sequences (~1.2s–2.4s, skippable on click/tap).
- **Reduced Motion Compliance:** Respect OS `prefers-reduced-motion` (Windows) and Android `ANIMATOR_DURATION_SCALE` / app-level Reduced Motion preference. When enabled, kinetic translations and cinematic reveals degrade gracefully to instantaneous state changes or soft opacity crossfades.

---

## 8. Explicit Anti-Patterns Checklist

Every Phase 02+ design review must fail if any of the following appear:
- [ ] Generic SaaS sidebar + 4-KPI-card top row + chart grid
- [ ] Excessive rounded corners (`> 6px` on containers) or soft drop shadows
- [ ] Generic unstyled Shadcn/Material default components
- [ ] Purple/blue "AI magic" gradients or sparkle icons
- [ ] Heavy glassmorphism (`backdrop-blur` stacked cards)
- [ ] Blog-style prose blocks explaining how to use the app
- [ ] Childish gamification (confetti explosions, cartoon avatars, streak flames)
- [ ] Visual or structural borrowing from *Awaaz-e-Awam*
- [ ] Recommendation feeds or comment drawers inside Learning Workspace
