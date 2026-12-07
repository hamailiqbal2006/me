# ME.

**Become who you intend to be.**

`ME.` is a local-first personal discipline and learning operating system spanning Windows Desktop and Android Mobile, designed around a **Kinetic Editorial** aesthetic and a **contract-first, frontend-led** architecture.

---

## Project Status

- **Canonical Project Root:** `d:\ME` *(Single Project Root Policy — single local Git repository, no remote configured)*
- **Current Phase:** `Phase 01.4 — Native Experience, Notification Redesign & Premium Motion` *(Completed, awaiting visual & UX approval)*
- **Next Permitted Phase:** `Phase 02 — Progression Spec & Sculptural Assets Approval` *(awaiting explicit user approval)*

---

## Workspace Structure

- `packages/contracts/` — Canonical TypeScript domain models (22 entities) & typed service interfaces (`@me/contracts`).
- `apps/desktop/` — Tauri v2 + React + TypeScript + Rust desktop shell featuring the refined **Today** workspace (default) and developer-only Design System Preview (`Ctrl+Shift+D` or `?view=ds`).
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
9. [Decision Log](./docs/DECISION_LOG.md) — Architectural Decision Records (`ADR-001` through `ADR-010`).
