# ME. — Development Roadmap

**Methodology:** Contract-First Functional Vertical Slices  
**Current Phase:** Phase 03.1 — YouTube Learning Workspace & Functional Learning Engine *(Implemented; character progression art deferred cleanly)*  

---

## Phase Overview

| Phase | Name | Primary Deliverable | Exit / Approval Gate |
|---|---|---|---|
| **00** | **Architecture & Project Foundation** *(Approved)* | Complete authoritative `docs/` suite, root `README.md`, technology & feasibility evaluation, data contracts, security threat model. | Approved (`3dc9b89`). |
| **01.0–01.5** | **Contracts, Kinetic Editorial & Native Polish** *(Approved)* | Canonical `packages/contracts`, `apps/desktop` (Tauri v2 shell, design tokens, custom ME Glyphs, frameless window + custom Snap menu, `Today` workspace, completion/particle choreography, top-centre floating status capsule & `INBOX.` drawer), Spikes S01 & S02. | Visually approved (`8358e51`). |
| **02.1–02.1.2** | **Progression Engine, Canonical Rank Palette & `ME. — Formation`** *(Implemented)* | Authoritative `docs/PROGRESSION_SPEC.md`, pure `@me/progression` engine (`205,921`-point math + `10,500`-profile audit), canonical `rankIdentity.ts` palette, and `ME. — Formation` 2.60s startup overlay. | Conditionally accepted; visual approval alongside `02.2A`. |
| **02.2A** | **Character Progression Universe & 3D Prototypes** *(Deferred cleanly)* | Authoritative `docs/CHARACTER_PROGRESSION_SPEC.md`, `@me/characters` 100-level pack, `iron_man_chibi.glb` Chibi benchmark (`CHARACTER LAB.`). Remaining art deferred until core functional modules land. | Frozen without modification until character exhibition slice. |
| **03.1** | **YouTube Learning Workspace & Encrypted Engine** *(Completed)* | Authoritative `docs/LEARNING_SPEC.md`, `@me/learn` engine, default SQLCipher AES-256-CBC + DPAPI vault (`vault_key.rs`, `migrations.rs`, `learn_store.rs`, `youtube_meta.rs`), `LEARN.` studio UI (`AddCourseModal`, `CourseDetailView`, `LearningPlayerView`), live `TODAY.` integration & native WebView2 E2E QA (`docs/qa/phase-03.1/`). | Live encrypted persistence + E2E verified (`0` console errors). |
| **03.2+** | **Functional Vertical Sequence** *(Planned)* | 2. PDF/document learning -> 3. Full Chronos planning -> 4. Native tray/notifications -> 5. Focus enforcement -> 6. AI Assessments/SRS -> 7. Faith -> 8. Private Habits -> 9. Recovery -> 10. Growth -> 11. Personal AI -> 12. Hall of Fame & final character art -> 13. Android -> 14. Sync -> 15. Security/release. | Module-by-module real local verification. |
| **03** | **Frontend Implementation with Mock Services (Desktop & Mobile)** | Full UI implementation of all 17 feature groups against typed **Mock Service Adapters** (Today workspace, Chronos, YouTube/PDF Learning Workspace, Assessments, Flashcards, Focus, Faith, Private Habits, Recovery, Intelligence, Analytics, Hall of Fame). | Complete interactive walkthrough with realistic seeded mock data. |
| **04** | **Frontend Interaction & Visual Validation** | Kinetic Editorial design audit, animation smoothness & reduced-motion verification, responsive/asymmetric layout checks, and accessibility review. | User sign-off on UX, visual craft, and zero anti-patterns. |
| **05** | **Real Core & Platform Service Implementation** | Rust SQLCipher/Vault persistence, Chronos/Recovery/Achievement engines, Win32 Focus/Tray/Notification bridges, Android Room/AlarmManager/UsageStats, local Ollama/`llama.cpp` Intelligence adapter, and **Spikes S03–S07**. | Unit/integration test suite passing for all 13 logical modules. |
| **06** | **Module-by-Module Integration** | Swap Mock Adapters for Real Service Adapters incrementally (Core/Vault -> Chronos/Faith/Habit -> Learn/Assess -> Focus/Recovery/Achievement -> Intelligence -> Sync). | Parity verification against Phase 03/04 workflows; zero regressions. |
| **07** | **System-Level Testing** | Cross-device LAN pairing & HLC sync conflict tests, crash recovery (`hosts` cleanup, interrupted learning/focus sessions), timezone boundary & migration rollback tests. | All E2E and chaos/recovery test scenarios pass. |
| **08** | **Security & Performance Validation** | `cargo audit` / `npm audit`, CSP & prompt-injection testing, key zeroization audit, cold-start/RAM profiling, Windows MSI/NSIS + Android `adb` release verification. | Zero unresolved high/critical security findings. |
| **09** | **Personal Usage Trial (Dogfooding)** | Daily real-world personal operation across Windows & Android; balance tuning, recovery edge-case refinement, and stability hardening. | Personal readiness sign-off for v1.0 baseline. |

*Phase `03.1.1` Note (2026-12-08):* Phase `03.1` (`LEARN.`) was reconstructed and hardened as Phase `03.1.1` (automatic `YT.Player` duration verification, `fixed_duration` vs `target_deadline` mode separation, strict `min(2s, 1%)` completion gating, encrypted v1->v2 DB repair migration + `progression_outbox`, App-shell non-overlapping auto-dismissing notifications, and Settings `YouTube Integration`) prior to proceeding to PDF/Chronos or resuming deferred Phase `02.2B` character artwork.
