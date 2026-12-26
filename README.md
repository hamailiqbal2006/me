<div align="center">

# ME.

**Become who you intend to be.**

A local-first personal discipline and learning operating system.<br>
Plan deliberately. Study deeply. Build habits that last.

![Status](https://img.shields.io/badge/status-active_development-FF5934?style=flat-square&labelColor=151515)
![Desktop](https://img.shields.io/badge/platform-Windows-3044EE?style=flat-square&labelColor=151515)
![Architecture](https://img.shields.io/badge/architecture-local--first-6F9D83?style=flat-square&labelColor=151515)
![Phase](https://img.shields.io/badge/phase-03.1.3-F2EFE6?style=flat-square&labelColor=151515)

[Overview](#overview) · [Learning](#learning) · [Architecture](#architecture) · [Getting started](#getting-started) · [Roadmap](#roadmap)

</div>

---

## Overview

ME. brings learning, planning, focus and personal routines into one intentional workspace. It is designed for offline-capable personal use, with local encrypted learning records and no required cloud account, paid AI API or software subscription.

The goal is not another to-do dashboard: it is a system that turns commitments into scheduled action, meaningful learning and measurable progress, while protecting rest, privacy and faith from punitive scoring.

**Current baseline:** Phase 03.1.3 — Critical Learning Stabilization and Real Assessment Integration. Windows desktop is the active platform; Android is planned. This is a pre-release project, not a finished product.

## The experience

<table>
<tr>
<td width="50%"><img src="docs/qa/phase-03.1.3/04_learn_home_carbon.png" alt="ME. Learn workspace in Carbon theme" width="100%"></td>
<td width="50%"><img src="docs/qa/phase-03.1.3/05_learn_home_ivory.png" alt="ME. Learn workspace in Warm Ivory theme" width="100%"></td>
</tr>
<tr><td>Carbon · Learning workspace</td><td>Warm Ivory · Learning workspace</td></tr>
</table>

<img src="docs/qa/phase-03.1.3/06_player_theatre_carbon.png" alt="Learning theatre from the Phase 03.1.3 native QA run" width="100%">

*Screens from the repository's December 8, 2026 native QA run; not fresh screenshots or proof of every feature.*

The **Kinetic Editorial** identity uses restrained colour, Archivo, Inter and JetBrains Mono typography, custom ME Glyphs, a frameless Windows shell, responsive layouts and optional motion. See the [design guidelines](docs/DESIGN_GUIDELINES.md).

## Learning

The active learning slice supports video-course planning with official YouTube metadata/player integration, study schedules, resume checkpoints, coverage tracking, notes and grounded examinations. CS50 courseware discovery and local model inference are available through documented, constrained paths.

```mermaid
flowchart LR
    A[Import course] --> B[Verify metadata]
    B --> C[Plan study sessions]
    C --> D[Watch and track coverage]
    D --> E{Grounded material available?}
    E -->|Yes| F[Prepare exam]
    E -->|No| G[Import permitted material]
    G --> F
    F --> H[Complete assessment]
    H --> I[Review and continue]
```

- Ordinary commitments require at least 30 minutes of study; the default exam reservation adds 15 minutes.
- A shared daily 600-second skip allowance extends the remaining study boundary, rather than awarding credit for skipped material.
- Completion and verified exam readiness are separate states.
- Questions are grounded in available study material; insufficient material produces an explicit refusal. Local GPU AI and deterministic fallback are distinguished.
- Coursera integration is an upcoming investigation, **not a supported provider in this repository baseline**. Do not assume enrollment, content or playback can be imported automatically.

See the [learning specification](docs/LEARNING_SPEC.md) for precise policies and provider limitations.

## Feature status

| Workspace / capability | Status |
| --- | --- |
| Windows desktop shell, themes, navigation and notification UI | Implemented |
| Today timeline and native learning overview | Partial — general tasks, prayer records and XP integration still use mock services |
| YouTube learning, adaptive scheduling, assessments and encrypted persistence | Implemented in Phase 03.1.3; native verification recorded |
| Local GPU assessment generation and CS50 courseware | Implemented; runtime/model availability and question quality require verification |
| Progression policies, XP math and character projection | Engine implemented; persistent end-to-end progression not complete |
| PDF / book learning, full Chronos, flashcards and focus enforcement | Planned |
| Faith, private habits, recovery, growth and personal AI | Planned |
| Final character exhibition, Android, LAN sync and release | Deferred / planned |

All 17 approved feature groups remain in the [product requirements](docs/PRODUCT_REQUIREMENTS.md).

## Architecture

A contract-first modular monolith separates presentation, pure domain rules and native platform services.

```mermaid
flowchart TD
    UI["React + TypeScript · TODAY / LEARN"] --> API["Typed learning API"]
    UI --> Domain["@me/contracts · @me/learn"]
    UI --> Mock["Mock Today adapter · interim"]
    API --> IPC["Tauri IPC"]
    IPC --> Rust["Rust learning + exam stores"]
    Rust --> Vault["SQLCipher · Windows DPAPI"]
    IPC --> Provider["YouTube metadata / CS50 courseware"]
    IPC --> AI["Loopback llama-server · optional"]
    Progression["@me/progression · pure engine"] --> Characters["@me/characters · projection"]
```

| Layer | Technology |
| --- | --- |
| Desktop | Windows, Tauri v2, WebView2 |
| Interface | React, TypeScript, Vite, Motion |
| Domain logic | TypeScript workspace packages |
| Native services | Rust, Tauri IPC |
| Learning storage | SQLite / SQLCipher, Windows DPAPI |
| Optional local inference | llama.cpp server, Vulkan, Qwen2.5-1.5B-Instruct GGUF |
| Prototype 3D collectibles | Three.js, local GLB assets |

## Getting started

The supported development target is Windows. Install Git, Node.js/npm, Rust with the MSVC toolchain, Visual Studio C++ build tools and WebView2. Use the versions recorded in the project specifications or check compatibility with the locked dependencies before upgrading.

```powershell
git clone https://github.com/hamailiqbal2006/me.git
cd me
npm ci
npm run desktop:dev
```

The Tauri app is required for the native encrypted learning flow. For a browser-only UI preview:

```powershell
npm --workspace @me/desktop run dev
```

A browser preview is not a substitute for native persistence, playback or Windows QA. Optional YouTube Data API configuration is available through Preferences; do not commit API keys. Local AI requires a compatible local server and model; see [learning specification](docs/LEARNING_SPEC.md) and [platform feasibility](docs/FEASIBILITY.md).

## Verification

```powershell
npm run typecheck
npm run test:learn
npm run test:desktop
npm run test:progression
npm run test:characters
npm run desktop:build
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
```

`desktop:build` checks and builds the web frontend; native bundling is a separate Tauri operation.

The [Phase 03.1.3 historical QA report](docs/qa/phase-03.1.3/qa_report.json) and [project state](docs/PROJECT_STATE.md) record native playback, assessment, boundary recovery, encrypted storage and viewport checks. The project state reports 35 learning, 5 desktop, 22 progression, 6 character and 11 Rust SQLCipher tests passing in that phase. These are historical results, not a current CI badge or newly executed tests.

## Repository structure

```text
me/
├── apps/desktop/        # Tauri + React desktop UI, Rust IPC, encrypted migrations
├── packages/
│   ├── contracts/       # Canonical domain models and service interfaces
│   ├── learn/           # Scheduling, playback coverage, assessments
│   ├── progression/     # Deterministic XP ledger and policy engine
│   └── characters/      # Downstream character projection and asset provenance
├── docs/                # Authoritative specifications and QA evidence
└── tools/               # Offline asset tooling
```

## Roadmap

The immediate next work is to inspect the reported Coursera integration problem and define a compliant, practical provider path. The existing functional sequence remains: PDF/document learning and multi-lecture mapping, full Chronos planning, notifications, focus, assessment and retention, faith, private habits, recovery, analytics, personal AI, character exhibition, Android, sync and release.

See the [development roadmap](docs/DEVELOPMENT_ROADMAP.md) and [current project state](docs/PROJECT_STATE.md) for approval gates. Core UI and personalization decisions must not be silently replaced.

## Documentation

| Product and design | Engineering and delivery |
| --- | --- |
| [Product requirements](docs/PRODUCT_REQUIREMENTS.md) | [Architecture](docs/ARCHITECTURE.md) |
| [Design guidelines](docs/DESIGN_GUIDELINES.md) | [Data contracts](docs/DATA_CONTRACTS.md) |
| [Learning specification](docs/LEARNING_SPEC.md) | [Security and privacy](docs/SECURITY.md) |
| [Progression specification](docs/PROGRESSION_SPEC.md) | [Platform feasibility](docs/FEASIBILITY.md) |
| [Character progression](docs/CHARACTER_PROGRESSION_SPEC.md) | [Decision log (ADR-001–027)](docs/DECISION_LOG.md) |
| [Development roadmap](docs/DEVELOPMENT_ROADMAP.md) | [Project state](docs/PROJECT_STATE.md) |

ME. follows the [DevDNA development knowledge base](https://github.com/hamailiqbal2006/DevDNA); see [AGENTS.md](AGENTS.md) for project-specific guidance. Contributions and security reports should follow [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## Maintainer and distribution

Maintained by [@hamailiqbal2006](https://github.com/hamailiqbal2006). The repository is publicly viewable; no open-source license is asserted here. Existing Marvel-related character prototypes are unlicensed for commercial distribution; see the [asset provenance specification](docs/CHARACTER_PROGRESSION_SPEC.md).

---

<div align="center">

**ME. — Build the person you intend to become.**

</div>
