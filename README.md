# ME.

**Become who you intend to be.**

`ME.` is a local-first personal discipline and learning operating system spanning Windows Desktop and Android Mobile, designed around a **Kinetic Editorial** aesthetic and a **contract-first, frontend-led** architecture.

---

## Project Status

**Current continuation (2026-12-17):** See [Codex engineering handover](./docs/CODEX_HANDOVER.md) and [repository working instructions](./AGENTS.md). The previous phase description below is historical, not the latest project status. GitHub remote now exists; the daily-goal branch is a draft integration, not a release.

- **Canonical Project Root:** `d:\ME` *(Single Project Root Policy — single local Git repository, no remote configured)*
- **Current Phase:** `Phase 03.1.2 — Intelligent Learning, Adaptive Sessions, Grounded Examinations & Complete UX Simplification` *(WATCH -> EXAM -> RESULT -> CONTINUE/FINISH loop, 30m study + 15m exam 45m calendar reservations, 600s shared daily skip allowance with automatic session boundary extension & cursor cascade, grounded 30-question MCQ examination engine with persistent UTC+monotonic recovery & fail-closed transcript gating, DPAPI + SQLCipher schema v3 persistence, chronological `Today's schedule`, and non-overlapping top-centre floating notifications)*
- **Next Permitted Phase:** `PDF / Document Learning Workspace, Local LLM Inference Weights Setup (Optional Ollama / llama.cpp), & Full Chronos Scheduling Vertical Slice`

---

## Workspace Structure

- `packages/contracts/` — Canonical TypeScript domain models (22 entities + Phase 02.1 progression + Phase 02.2A character contracts) & typed service interfaces (`@me/contracts`).
- `packages/progression/` — Pure isolated deterministic progression engine (`@me/progression`): XP math curve, reward/penalty policy evaluators, append-only ledger, exhaustive validator, and 10,500-profile synthetic simulator.
- `packages/characters/` — Modular 100-level Marvel progression character pack (`@me/characters`): catalogue definitions (`1–100`), pure projection state resolvers, offline budget metrics, and 100-entry asset provenance registry *(deferred until final character exhibition slice)*.
- `packages/learn/` — Pure YouTube URL validator, integer-second video/playlist segmentation, DST/leap-safe scheduler, and seek-resistant watched-interval progress engine (`@me/learn`).
- `apps/desktop/` — Tauri v2 + React + TypeScript + Rust desktop shell featuring `TODAY.`, `LEARN.` (`src/learn/` backed by default SQLCipher AES-256-CBC + Windows DPAPI vault in `src-tauri/src/`), isolated Vibrant Rank Identity tokens, and developer-only Design System Preview (`Ctrl+Shift+D` or `?view=ds`).
- `docs/` — Authoritative project specifications.

---

## Authoritative Documentation

All Phase 00 specifications live in [`docs/`](./docs/):

1. [Product Requirements](./docs/PRODUCT_REQUIREMENTS.md) — Vision, 17 approved feature groups, progression rules, non-goals.
2. [System Architecture](./docs/ARCHITECTURE.md) — Contract-first modular monolith, stack evaluation, 13 logical modules, YouTube & progression architecture.
3. [Design Guidelines](./docs/DESIGN_GUIDELINES.md) — Kinetic Editorial visual direction, colour semantics, typography, motion, anti-patterns.
4. [Data Contracts](./docs/DATA_CONTRACTS.md) — 22 domain models, lifecycle rules, sync conflict policies, typed service interfaces.
5. [Security & Privacy](./docs/SECURITY.md) — Threat model, SQLCipher/Privacy Vault, pairing, prompt-injection & blocker safety, migrations.
6. [Platform Feasibility](./docs/FEASIBILITY.md) — Windows, Android, YouTube, Local AI & LAN sync capability matrix + validation spikes.
7. [Development Roadmap](./docs/DEVELOPMENT_ROADMAP.md) — Phases 00–09 and explicit approval gates.
8. [Project State](./docs/PROJECT_STATE.md) — Current phase, completed/pending work, known limitations, unresolved decisions.
9. [Decision Log](./docs/DECISION_LOG.md) — Architectural Decision Records (`ADR-001` through `ADR-022`).
10. [Progression Specification](./docs/PROGRESSION_SPEC.md) — Authoritative Phase 02.1 XP curve (`T(L) = 100(L-1) + 20(L-1)^2`), 6-tier rank identity, 100-level table, reward/penalty policies, anti-farming rules, and 10,500-profile simulation calibration.
11. [Character Progression Specification](./docs/CHARACTER_PROGRESSION_SPEC.md) — Authoritative Phase 02.2A 100-level Marvel character universe, pure unlock/reclaim/demotion projection rules, empirical WebGL2 architecture spike, 6 stylized animated 3D collectible prototypes, and asset provenance/licensing registry.
12. [Functional Learning Engine Specification](./docs/LEARNING_SPEC.md) — Authoritative Phase 03.1–03.1.3 YouTube course import (`>= 30m/day` floor), adaptive skip reconciliation, boundary gap recovery, CS50 official courseware mapping, local Vulkan `llama-server.exe` grounded MCQ synthesis, Windows DPAPI + SQLCipher v4 encrypted storage, and `LEARN.` studio specification.
