# ME. — Architectural Decision Log (ADR)

**Phase:** 00 — Architecture & Project Foundation  

---

### ADR-001: Single Canonical Project Root & Modular Monolith
- **Decision:** Keep all desktop, mobile, shared contracts, and documentation inside `d:\ME` as a modular monolith of 13 logical modules.
- **Alternatives Considered:** Separate desktop/mobile repos; local microservice daemons (e.g., separate Python AI server + Node backend + Rust shell).
- **Reasoning:** Eliminates synchronization drift between contracts, avoids duplicate roots, minimizes idle resource footprint, and keeps deployment zero-cost for personal use.

### ADR-002: Contract-First, Frontend-Led Development Methodology
- **Decision:** Define domain schemas and typed service interfaces (`IChronosService`, `ILearnService`, etc.) before UI or DB code; implement full Kinetic Editorial UI against Mock Adapters first.
- **Alternatives Considered:** Database-first / backend-first vertical slices.
- **Reasoning:** Prevents UI rework, guarantees strict separation between presentation and persistence, and enables rapid visual validation of the Kinetic Editorial direction before tackling OS-specific Rust/Kotlin integration.

### ADR-003: Windows Desktop Stack — Tauri v2 + React + TypeScript + Rust
- **Decision:** Recommend Tauri v2 (MIT/Apache-2.0) with React + TypeScript UI and Rust core.
- **Alternatives Considered:** Electron, WinUI 3 / C#, Flutter Desktop.
- **Reasoning:** Electron carries high memory overhead (~150–300 MB idle) unsuitable for an always-resident tray/focus/reminder OS. WinUI 3 cannot share TypeScript UI/contracts cleanly with a future web/preview layer. Tauri v2 uses system WebView2, compiles Rust natively (`rustc 1.95.0` verified locally), and enforces capability-based IPC security.

### ADR-004: Mobile Companion Stack — Native Android (Kotlin + Jetpack Compose)
- **Decision:** Recommend Native Kotlin + Jetpack Compose over cross-platform mobile frameworks.
- **Alternatives Considered:** React Native, Flutter, Kotlin Multiplatform (KMP) UI.
- **Reasoning:** Reliable Android `AlarmManager` exact alarms, `WorkManager` reboot persistence, `UsageStatsManager` focus monitoring, `BiometricPrompt`, Android Keystore, and `android-youtube-player` lifecycle compliance are cleanest and least fragile in native Kotlin. Business/domain schemas mirror `packages/contracts` via codegen or shared JSON schemas.

### ADR-005: Local-First Storage & Encryption — SQLite + SQLCipher (Pending Spike S01)
- **Decision:** Recommend SQLite with SQLCipher (`bundled-sqlcipher` in `rusqlite` on Windows; `sqlcipher-android` + Room on Android), backed by Privacy Vault AEAD envelope encryption (`XChaCha20-Poly1305` / `AES-256-GCM`) and OS credential storage (DPAPI / Android Keystore).
- **Alternatives Considered:** Plaintext SQLite, IndexedDB, LevelDB/RocksDB.
- **Reasoning:** Relational SQL with WAL mode ensures crash resilience and deterministic queries for timelines, FSRS flashcards, and XP ledgers. Because Windows SQLCipher compilation requires OpenSSL headers, Spike S01 will validate build ergonomics early with an explicit fallback (standard SQLite + Vault envelope encryption).

### ADR-006: Local Open-Weight AI via Provider-Independent Interface
- **Decision:** Define `IIntelligenceService` decoupled from any model vendor, prioritizing local open-weight models via Ollama or `llama.cpp` (`llama-server` with GBNF JSON schema decoding), with mandatory non-AI manual fallbacks.
- **Alternatives Considered:** Mandatory OpenAI/Gemini cloud API; bundling a multi-GB LLM inside the app installer.
- **Reasoning:** Preserves zero-cost personal usage, keeps private schedules/notes off external clouds, prevents prompt-injection from corrupting structured outputs via GBNF schemas, and avoids bloating the core installer.

### ADR-007: Compliant YouTube Learning Integration (No Downloading / No Ad-Bypass)
- **Decision:** Embed official YouTube IFrame Player API (`WebView2` / `android-youtube-player`) in an isolated Learning Workspace; track completion via verified content playhead progression (`getCurrentTime()`) rather than wall-clock time; ground AI assessments on user notes and user-imported transcripts/captions.
- **Alternatives Considered:** Embedded `yt-dlp` downloader; DOM injection ad-skippers; scraping hidden caption endpoints.
- **Reasoning:** Downloading streams and bypassing ads violate YouTube ToS and create brittle legal/technical failure modes. Content-position tracking + explicit Error `101/150` fallback provides an honest, compliant, sustainable experience.

### ADR-008: Server-Free Encrypted LAN Synchronization
- **Decision:** Use peer-to-peer LAN discovery (mDNS/NSD) + QR/PAKE pairing + Ed25519 mTLS/Noise transport + Hybrid Logical Clock (HLC) delta sync.
- **Alternatives Considered:** Firebase/Supabase cloud sync; custom VPS relay.
- **Reasoning:** Achieves zero hosting expenditure and full local data sovereignty while supporting offline operation and deterministic conflict resolution.

### ADR-009: Motion Architecture (`motion/react` + GPU Compositor + Reduced Motion)
- **Decision:** Use `motion/react` (`LazyMotion` ~5 KB core, MIT license) + CSS WAAPI for standard transitions, paired with GPU-accelerated Canvas/WAAPI sequences for major Hall of Fame reveals, gated by OS `prefers-reduced-motion`.
- **Alternatives Considered:** Heavy 3D game engine (Three.js bundle overhead for core UI); paid Lottie/Rive licensing tiers.
- **Reasoning:** Keeps desktop bundle lean and animations 120fps on `transform`/`opacity` while honoring accessibility preferences.

### ADR-010: Strict Non-Punitive Isolation for Faith & Sensitive Private Habits
- **Decision:** Faith Engine (`PrayerRecord`, Quran/Ramadan) and sensitive `PrivateHabit` records—plus approved rest/illness/emergency windows—cannot emit negative `XpTransaction` events or trigger tier demotion.
- **Alternatives Considered:** Unified punitive streak/XP scoring across every module.
- **Reasoning:** Religious obligations and sensitive personal habits require reverence, psychological safety, and privacy; punitive gamification causes shame spirals and undermines honest logging.
