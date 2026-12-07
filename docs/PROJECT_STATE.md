# ME. — Project State

**Last Updated:** 2026-12-07  
**Canonical Project Root:** `d:\ME`  
**Current Phase:** `Phase 01.1 — Visual Direction Correction (Completed, awaiting visual approval)`  
**Next Permitted Phase:** `Phase 02 — Progression Spec & Sculptural Assets Approval` *(BLOCKED until explicit visual approval of Phase 01.1)*  

---

## 1. Approved Product & Architectural Decisions

- **Identity (LOCKED):** Wordmark `ME.` and tagline `Become who you intend to be.`
- **Single Project Root Policy:** `d:\ME` is the sole canonical root and single local Git repository (no remote configured).
- **Visual Direction:** **Kinetic Editorial** using bold architectural colour blocks (`#111111`, `#151515`, `#F2EFE6`, `#FF5934`, `#4263EB`, `#6F9D83`, `#D9BD86`), compact `72px` icon-led navigation rail, oversized `Archivo 900` typography, `Inter` body, `JetBrains Mono` timers, and bespoke 24×24 geometric SVG icons (`MeIcon`).
- **Authorized Stack:** Tauri v2 (`2.13.0`), React (`19.3.1`), TypeScript (`7.0.2`), Rust (`1.95.0`), `motion` (`15.0.1`), SQLite + SQLCipher (`4.20.0` via `sqlcipher-src` + `libtomcrypt`), Native Android (deferred to later phase).
- **Non-Punitive Boundaries:** Prayer, Quran/Ramadan, sensitive Private Habits, planned rest, illness, emergencies, and approved rescheduling never trigger punitive XP loss.

---

## 2. Completed Work

### Phase 00 (Git Checkpoint `3dc9b89`)
- Inspected `d:\ME`, verified toolchain, evaluated stack & feasibility, and authored the complete 9-document `docs/` suite + root `README.md`.

### Phase 01 (Git Checkpoint `cf9f9e0`)
- Initialized local Git repository in `d:\ME` (`3dc9b89`), created `@me/contracts` (`packages/contracts`) and Tauri v2 desktop scaffold (`apps/desktop`).
- Built Kinetic Editorial token architecture, typography, bespoke geometric icons, `motion/react` primitives, foundational UI primitives, and internal Design System Preview.
- Validated **S01** (`sqlcipher-src` 4.20.0 + `libtomcrypt` 1.18.2 encrypted SQLite compilation & HMAC wrong-key rejection) and **S02** (live YouTube IFrame playback, duration, `getCurrentTime()`, seek/resume, boundary auto-pause, Error `150` fallback in Tauri WebView2).

### Phase 01.1 (Visual Direction Correction)
- Replaced the administrative preview default with an expressive **Kinetic Editorial Today Workspace Prototype** (`apps/desktop/src/today/TodayWorkspace.tsx`) backed by `MockTodayService` (`apps/desktop/src/services/mockTodayService.ts`, implementing `IChronosService` from `@me/contracts`).
- Built `CompactIconRail` (`72px`, `#111111`) with `ME.` wordmark, icon-led navigation, tooltips, keyboard focus, theme switch (Carbon/Warm Ivory), reduced-motion toggle, and a developer-only `DS` button preserving the Phase 01 Design System Preview.
- Applied bold full-surface colour blocks: dominant Electric Cobalt (`#4263EB`) expandable learning-session block, oversized Vermilion (`#FF5934`) daily completion & live focus block (`40% -> 60%`), `#111111` upcoming commitment monolith, Mineral Green (`#6F9D83`) protected faith strip, and Champagne (`#D9BD86`) retention strip.
- Verified in live Tauri WebView2 (`me-desktop.exe`) across `1920×1080`, `1366×768`, `1280×800`, and `960×640` plus `1.25x` & `1.5x` display scaling with zero console errors, zero exceptions, and zero horizontal overflow; refined Vermilion progress track contrast (`rgba(17,17,17,0.24)`) and full-width editorial framing after inspecting initial captures.

---

## 3. Pending Work

- **User Visual Approval of Phase 01.1 Today Workspace Prototype.**
- **Phase 02 (Next):** Progression Spec (XP formulas, daily deduction caps, 6 active tier names/thresholds, award balancing, original sculptural rank artwork concepts) — **do not start until explicitly approved**.
- **Phases 03–09:** Mock-backed UI workspaces, visual validation, real core/platform services (Spikes S03–S07), Android companion, integration, security audit, and personal trial.

---

## 4. Known Limitations & Unresolved Decisions

1. **YouTube Ad Detection:** YouTube IFrame Player API lacks `onAdStart`/`onAdEnd` events; ad exclusion relies on content playhead progression rather than ad-hook events.
2. **YouTube Transcripts & Background Play:** Unchanged per YouTube ToS (user notes / imported transcripts only; visible player required).
3. **Android Initialization Deferred:** Android project (`apps/android`) intentionally not initialized yet.
4. **Spikes S03–S07 Pending Phase 05:** LAN sync, Windows focus enforcement modes, NSIS toast callbacks, local LLM benchmarks, and Android exact-alarm/UsageStats validation remain scheduled for Phase 05.
5. **Phase 02 Progression Gate:** Exact XP formulas, deduction caps, tier artwork, and award balancing require explicit Phase 02 approval.
