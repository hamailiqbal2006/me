# ME. — Security & Privacy Architecture

**Phase:** 00 — Architecture & Project Foundation  
**Posture:** Local-First, Zero-Trust External Inputs, Privacy-by-Default  

---

## 1. Threat Model

### Assets to Protect
1. **Privacy Vault Contents:** Sensitive private habits, reflections, study notes marked private, device identity private keys.
2. **Schedule & Behavioural History:** Daily timeline, prayer logs, course progress, recovery windows, XP ledger integrity.
3. **Host OS Stability:** Windows `hosts` file, process state, Android Focus accessibility/VPN/overlay state.
4. **Device Pairing & Sync Channel:** Local network delta synchronization between Windows desktop and Android phone.

### Threat Actors & Attack Surfaces
- **Local Physical/Shared Device Access:** Shoulder surfing or unauthorized access to an unlocked workstation/phone.
- **Rogue LAN Peers:** Spoofed mDNS broadcasts or passive sniffing on untrusted Wi-Fi networks during sync.
- **Malicious External Content:** Crafted PDFs, oversized/malformed documents, malicious YouTube URLs, or prompt-injection embedded in video descriptions/transcripts/documents fed to the local LLM.
- **Supply-Chain / Dependency Compromise:** Compromised npm, Cargo, or Gradle packages.
- **Self-Inflicted Lockout / Crash Corruption:** Application crash mid-focus block leaving `hosts` entries orphaned or SQLite journal corrupted.

---

## 2. Core Security Controls (All 17 Mandated Areas)

### 2.1 Local Database Security
- Primary SQLite database encrypted at rest via **SQLCipher** (AES-256-CBC with HMAC-SHA512 per-page authentication, WAL mode enabled).
- Database encryption key (DEK) is randomly generated (256-bit CSPRNG) at first initialization—never derived directly from a weak hardcoded string.

### 2.2 Sensitive Information Encryption (Privacy Vault)
- `PrivateHabit`, `PrivateHabitLog`, private reflections, and Vault backup keys use **envelope encryption** (AEAD `XChaCha20-Poly1305` or `AES-256-GCM`) with a dedicated Vault Key derived via **Argon2id** (user passphrase/PIN) wrapped alongside OS keystore sealing.
- Auto-lock timeout (configurable, e.g., 5–15 minutes of inactivity or screen lock) zeros decrypted vault keys from memory and enables **Masked Mode** in the UI.

### 2.3 Secure Credential Storage
- **Windows:** Master wrapping key / device key stored in **Windows Credential Manager** protected by **DPAPI** (`CryptProtectData` scoped to current Windows user).
- **Android:** Wrapping keys stored in **Android Keystore** (hardware-backed StrongBox/TEE where available), with biometric prompt gating (`BiometricPrompt`) for Privacy Vault unlock.
- **Zero Hardcoded Secrets:** API keys (e.g., optional YouTube Data API key or optional opt-in BYOK AI key) are never committed to source or bundled in binaries; stored solely in OS secure storage.

### 2.4 Permission Boundaries
- **Tauri v2 Capabilities:** Strict capability manifests in `src-tauri/capabilities/` limiting frontend WebView access solely to explicit allowlisted IPC commands; `shell:allow-open` restricted strictly to validated `https://` URLs; zero arbitrary filesystem read/write from JS.
- **Android Least Privilege:** Request runtime permissions (`POST_NOTIFICATIONS`, `SCHEDULE_EXACT_ALARM`, `PACKAGE_USAGE_STATS`, `CAMERA` for QR pairing only) **just-in-time** when the user enables the specific feature—never at first launch.

### 2.5 Desktop-to-Mobile Authentication
- Each device generates an **Ed25519** identity keypair on first run, stored in DPAPI / Android Keystore.
- Sync sessions establish **mutual authentication** (mTLS with self-signed device certs pinned during pairing, or Noise `XX` handshake over TCP/WebSocket), verifying peer public key fingerprint on every packet.

### 2.6 Device Pairing
- Pairing initiates over local display: Desktop displays an ephemeral **QR code** containing `{deviceId, ed25519PubKeyFingerprint, lanIpPort, ephemeralPakeNonce, expiresAtUtc}` (TTL: 120 seconds) plus a 6-digit SAS / PAKE confirmation code shown on both screens.
- Replay protection: ephemeral nonce invalidated immediately upon completion or expiry; paired devices can be inspected and revoked in `Settings -> Devices`.

### 2.7 Data Export & Deletion
- **Portable Export:** User can export Standard DB data to human-readable JSON/Markdown + CSV. Privacy Vault inclusion requires explicit passphrase re-authentication and defaults to encrypted export unless plaintext is explicitly confirmed.
- **Cryptographic Wipe:** "Delete All Local Data" overwrites/destroys wrapped keys in DPAPI/Keystore, deletes SQLite/WAL/SHM and backup files, and resets OS scheduled alarms/hosts rules.

### 2.8 Backup & Restoration
- Automated or manual local backups produce a single signed, encrypted `.mebak` archive (AES-256-GCM encrypted with Argon2id key from user-saved Recovery Passphrase/Key, plus SHA-256 manifest).
- Restore validates integrity MAC and schema version before replacing active database (preserving a pre-restore safety snapshot).

### 2.9 Dependency Security
- Lockfiles (`package-lock.json`, `Cargo.lock`, Gradle version catalog + SHA-256 verification) mandatory from Phase 01 onward.
- CI/local pre-release checks: `cargo audit`, `npm audit --omit=dev`, minimal dependency policy (no bloated utility suites).

### 2.10 External Content Validation
- **URL Validation:** Strict parser allowing only `https://` and verified YouTube hostnames (`youtube.com`, `www.youtube.com`, `youtu.be`, `youtube-nocookie.com`) and strict 11-char `[A-Za-z0-9_-]` video IDs before rendering IFrame embed.
- **Document/PDF Validation:** File size caps, magic-byte verification (`%PDF-`), parsed in isolated Rust/worker parser without executing embedded JavaScript or external URI actions inside PDFs.
- **WebView CSP:** Tauri `Content-Security-Policy` strictly restricts `frame-src` to YouTube embed origins and blocks inline eval/external script injection.

### 2.11 AI Prompt-Injection Protection
- Untrusted text (PDF excerpts, imported transcripts, video titles/descriptions) is wrapped in strict XML/delimiter boundaries and treated strictly as **data**, never instructions.
- Local AI adapters use **structured JSON schema / GBNF grammar decoding** so responses can only populate expected data fields (`question`, `options`, `rubricMatch`).
- **Tool/Action Isolation:** The Intelligence Engine has **zero** write access to `AchievementEngine`, `PrivacyVault`, `FocusEngine`, or OS commands. Any AI-proposed schedule or recovery action requires explicit user review/confirmation before Chronos persists it.

### 2.12 Cross-Device Synchronization Security
- All `SyncEvent` payloads are encrypted end-to-end between paired devices; Private Habit records remain double-wrapped inside Vault encryption.
- Sequence/HLC validation and HMAC/AEAD authentication reject tampered or replayed sync packets.

### 2.13 Application Blocking Safety
- Focus Engine maintains an **immutable OS/Emergency Allowlist** (Windows Explorer, Task Manager, system settings, antivirus, Phone/Dialer/SMS/Emergency/Contacts/Settings on Android) that can **never** be added to blocklists.
- Windows `hosts` modifications use fenced comment markers (`# BEGIN ME FOCUS BLOCK` ... `# END ME FOCUS BLOCK`) and never overwrite user's pre-existing `hosts` lines.

### 2.14 Emergency Access & Overrides
- Every active focus lock includes an explicit **Emergency Override** path (e.g., 10-second hold + typed confirmation or short cooldown) that restores blocked apps/websites cleanly and records an audit event in `FocusSession` without bricking the user's device.
- Recovery Engine supports one-tap **Protected Window** activation for illness or emergencies.

### 2.15 Crash Recovery
- SQLite `PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;` protects against torn writes.
- Active `FocusSession` writes a `me_focus_lock.state` sentinel file; on Windows startup or app relaunch, Rust startup hooks check for stale sentinels from crashed sessions and automatically clean up fenced `hosts` blocks and reconcile `FocusSession` as `crashed_recovered`.

### 2.16 Database Migration Strategy
- Forward-only numbered SQL migrations (`0001_initial.sql`, `0002_...`) executed atomically inside a transaction by Rust/Kotlin core on startup.
- Before applying any schema migration, ME automatically creates a timestamped pre-migration encrypted backup copy so any failed migration rolls back cleanly to the exact prior state.

### 2.17 Logging & Zero-Telemetry Rule
- Structured local diagnostic logs strictly redact: Privacy Vault fields, task/habit titles (logged as IDs only in release builds), file paths containing usernames where unnecessary, passphrases, and pairing tokens.
- Zero external analytics, crash reporters, or cloud telemetry SDKs.

---

## 3. Phase 03.1 / 03.1.1 Implemented Desktop Storage & Network Controls (`apps/desktop/src-tauri/`)

- **DPAPI-Sealed 256-Bit DEK (`src/vault_key.rs`):** Generates random 32-byte keys with Windows `BCryptGenRandom` (`BCRYPT_USE_SYSTEM_PREFERRED_RNG`) and seals both `db.key.dpapi` and optional `youtube_api.key.dpapi` via Windows `CryptProtectData` (`CRYPTPROTECT_UI_FORBIDDEN`). Refuses to overwrite missing keys or fall back to plaintext SQLite if an encrypted DB already exists (`fail-closed`).
- **Always-On SQLCipher Encryption (`Cargo.toml`, `build.rs`, `src/migrations.rs`):** Compiles `sqlcipher-src` `420.0.0` + LibTomCrypt statically into default Tauri desktop builds, verifies `PRAGMA cipher_version;` on every open, enables `PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;`, creates `backups/pre_v<N>_<epoch>.db.bak` before forward-only schema migrations (`0001_learning_foundation.sql`, `0002_learning_integrity_and_repair.sql`), and runs transactions atomically.
- **Native Rust HTTPS Pinning (`src/youtube_meta.rs`):** Executes metadata and API connectivity checks (`test_youtube_api_key`) exclusively via Windows native TLS (`WinHttp`) to hardcoded hosts `www.youtube.com` and `www.googleapis.com` using strictly character-validated YouTube IDs, sanitizing text fields, checking live-stream bounds, and never exposing any API key to the WebView frontend.
- **Lookalike Host & Punycode Protection (`packages/learn/src/urlParser.ts`):** Enforces `https:`, official YouTube hostnames only, and rejects credentials, `xn--` internationalized lookalike hosts, and non-ASCII deceptive domains before rendering embeds.
- **Rust Defense-in-Depth Integrity & Completion Check (`src/learn_store.rs`):** Independently validates course/plan duration invariants on create and repair, enforces monotonic checkpoint `write_seq`, rejects spoofed bulk watch intervals (`> 20s` per poll), merges `watched_intervals`, blocks provisional drafts from completion, requires missing coverage `<= min(2, floor(1%))` across every segment and overall session without sub-minute `+1 XP` rounding, and records auditable `progression_outbox` state transitions (`pending | applied | revoked`).

---

## 4. Phase `03.1.2` Exam Anti-Tamper, Transcript Sanitization & Schema Migration Controls

- **Fail-Closed Grounding & Transcript Sanitization (`transcriptParser.ts`, `coverageAlignment.ts`, `exam_store.rs`):** Imported `.srt`/`.vtt`/creator transcripts and study notes are stripped of HTML/control sequences and prompt-injection instruction patterns, clipped strictly to actually watched intervals **excluding** `skipped_intervals` and future sections, and fail closed (`insufficient_grounded_material`) when source material is absent rather than generating fabricated quizzes.
- **Persistent Server/Vault Exam Clock (`exam_store.rs`, `examEngine.ts`):** Active exam attempts anchor expiration to both UTC `deadline_at_utc` and monotonic elapsed duration inside SQLCipher; relaunching `me-desktop.exe` restores elapsed deadlines accurately and auto-submits expired attempts without resetting the 15-minute timer or granting extra retries beyond the daily `2` graded slots (`0 XP` practice mode thereafter).
- **Atomic Daily Skip Budget & Safe FK Migration (`migrations.rs`, `0003_adaptive_sessions_and_assessments.sql`, `learn_store.rs`):** Enforces the `600s` per-course civil-day limit inside SQLCipher transactions (`daily_skip_budgets`, `skipped_intervals`) with `snapBackSec` on overflow. Migration `0003` executes `PRAGMA foreign_keys = OFF` strictly *outside* the SQLCipher transaction while rebuilding `learning_sessions`, re-enables `PRAGMA foreign_keys = ON`, and asserts zero rows from `PRAGMA foreign_key_check` before commit.

---

## 9. Phase `03.1.3` Local AI Loopback Isolation, Host Pinning & Vault v4 Integrity

- **Loopback-Only Managed `llama-server.exe` (`local_ai.rs`):** Spawns `llama-server.exe` bound strictly to ephemeral loopback (`127.0.0.1:<port>`, never `0.0.0.0`), isolates untrusted captions inside `<UNTRUSTED_LECTURE_EXCERPTS>` XML delimiters, caps output length via JSON Schema, supports explicit user cancellation (`cancel_local_llm_generation`), and terminates the child server cleanly in `Drop` on shutdown.
- **Strictly Pinned CS50 Courseware Host Allowlist (`cs50_provider.rs`):** WinHTTP requests in `cs50_provider.rs` reject all hosts outside exact HTTPS allowlist matches for `cs50.harvard.edu` and `cdn.cs50.net`. Compilation `.srt` imports use sanitized `transcriptParser` ingestion and write verified `compilation_transcript_mappings` rows (`source_kind: 'srt_import'`).
- **Schema v4 Forward-Only Encrypted Upgrade (`0004_phase0313_stabilization.sql`):** Pre-migration encrypted vault backup (`backups/`) created atomically before rebuilding `learning_sessions` (`PRAGMA foreign_key_check == 0` verified), clearing invalid `exam_ready` flags lacking persisted grounded `assessments`, and preserving 100% of user progress (`migrates_phase0311_v2_encrypted_vault_to_v3_without_data_loss` + `ME_DEBUG_VAULT_DIR` QA isolation keeping real user `%LOCALAPPDATA%` vault untouched).
- **Honest AI Capability & Quality Disclosure:** Never mislabels deterministic cloze/definitional fallback questions (`me-grounded-synthesizer-v1`) as Local GPU AI (`qwen2.5-1.5b-instruct-q4_k_m.gguf`). Because the 4-bit quantized 1.5B parameter model (~1.07 GB VRAM) can occasionally paraphrase outside a narrow caption excerpt or truncate long option text, source timestamp review (`Watch HH:MM:SS`) and deterministic grounded synthesis remain transparent.
