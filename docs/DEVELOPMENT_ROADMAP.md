# ME. — Development Roadmap

**Methodology:** Contract-First, Frontend-Led Incremental Delivery  
**Current Phase:** Phase 00 (Completed pending approval)  

---

## Phase Overview

| Phase | Name | Primary Deliverable | Exit / Approval Gate |
|---|---|---|---|
| **00** | **Architecture & Project Foundation** *(Current)* | Complete authoritative `docs/` suite, root `README.md`, technology & feasibility evaluation, data contracts, security threat model. | **Explicit User Approval** before initializing code/scaffolding in Phase 01. |
| **01** | **Contracts & Kinetic Editorial Design System** | Scaffold single-root `packages/contracts`, `apps/desktop` (Tauri v2 shell + TypeScript interfaces), design tokens (`#111111`, `#151515`, `#F2EFE6`, `#FF5934`, `#4263EB`, `#6F9D83`, `#D9BD86`), typography scale, motion primitives, and **Spikes S01 & S02** (SQLCipher Windows build + WebView2 YouTube IFrame verification). | Visual token review + Spike S01/S02 pass/fallback recorded. |
| **02** | **Progression Spec & Sculptural Assets Approval** | Dedicated XP formula spec, daily deduction caps, 6 active tier names/thresholds, award balancing, and original sculptural rank artwork concepts (plus Android project skeleton `apps/android` with shared theme tokens). | **Separate Explicit Approval** of XP thresholds, tier artwork, and award rules. |
| **03** | **Frontend Implementation with Mock Services (Desktop & Mobile)** | Full UI implementation of all 17 feature groups against typed **Mock Service Adapters** (Today workspace, Chronos, YouTube/PDF Learning Workspace, Assessments, Flashcards, Focus, Faith, Private Habits, Recovery, Intelligence, Analytics, Hall of Fame). | Complete interactive walkthrough with realistic seeded mock data. |
| **04** | **Frontend Interaction & Visual Validation** | Kinetic Editorial design audit, animation smoothness & reduced-motion verification, responsive/asymmetric layout checks, and accessibility review. | User sign-off on UX, visual craft, and zero anti-patterns. |
| **05** | **Real Core & Platform Service Implementation** | Rust SQLCipher/Vault persistence, Chronos/Recovery/Achievement engines, Win32 Focus/Tray/Notification bridges, Android Room/AlarmManager/UsageStats, local Ollama/`llama.cpp` Intelligence adapter, and **Spikes S03–S07**. | Unit/integration test suite passing for all 13 logical modules. |
| **06** | **Module-by-Module Integration** | Swap Mock Adapters for Real Service Adapters incrementally (Core/Vault -> Chronos/Faith/Habit -> Learn/Assess -> Focus/Recovery/Achievement -> Intelligence -> Sync). | Parity verification against Phase 03/04 workflows; zero regressions. |
| **07** | **System-Level Testing** | Cross-device LAN pairing & HLC sync conflict tests, crash recovery (`hosts` cleanup, interrupted learning/focus sessions), timezone boundary & migration rollback tests. | All E2E and chaos/recovery test scenarios pass. |
| **08** | **Security & Performance Validation** | `cargo audit` / `npm audit`, CSP & prompt-injection testing, key zeroization audit, cold-start/RAM profiling, Windows MSI/NSIS + Android `adb` release verification. | Zero unresolved high/critical security findings. |
| **09** | **Personal Usage Trial (Dogfooding)** | Daily real-world personal operation across Windows & Android; balance tuning, recovery edge-case refinement, and stability hardening. | Personal readiness sign-off for v1.0 baseline. |
