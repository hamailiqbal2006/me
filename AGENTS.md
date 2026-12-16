# ME. repository instructions

ME. is a local-first personal operating system for discipline, learning, recovery and measurable growth. Brand: ME. — Become who you intend to be. Canonical Windows root: D:\ME. Work in the existing repository, not a second project.

## Context and source precedence
- Read docs/CODEX_HANDOVER.md for the current feature inventory, newer user decisions, known gaps and next work. Read the relevant existing specification when working on that feature; do not ingest every historical document for small changes.
- Latest explicit user requirements override outdated implementation descriptions. Treat old screenshots, mock services, QA reports and phase claims as historical evidence, not current proof.
- docs/PRODUCT_REQUIREMENTS.md is the full product scope; docs/DESIGN_GUIDELINES.md is the design baseline; docs/ARCHITECTURE.md, docs/DATA_CONTRACTS.md and docs/SECURITY.md govern architecture, storage and privacy; docs/LEARNING_SPEC.md and progression/character specs govern those domains.
- Inspect git status, current branch and local changes before editing. Never discard user work, reset/wipe the database, overwrite unrelated files, force-push, or merge an unverified branch. Use existing files and abstractions; justify genuinely necessary new files.

## Product and UX constraints
- Tauri v2, Rust, React/TypeScript, shared packages, SQLCipher + Windows DPAPI; no mandatory cloud, telemetry, paid API or hosting.
- Preserve Kinetic Editorial design, Carbon/Warm Ivory theme parity, ME Glyphs, existing typography/tokens, native frameless shell, minimal copy and clear primary actions. No generic dashboards, gratuitous cards, gradients, glass, neon, decoration or horizontal overflow. Inspect both themes and small windows. Preserve approved TIMEFLOW Plan UI; Gregorian dates only, no dots, completed green and missed red, discreet suggestions. Do not silently shift commitments.
- Coursera is a daily-goal companion, not a clone: open the official course externally, no module/lecture management in primary UI, no manual timer in normal use, no scraping or credentials. Distinguish estimated study from verified playback; do not treat missing tracking as proof of failure. Preserve historic curriculum/session data.
- YouTube is separate: official embed, verified coverage, adaptive sessions, grounded exams and recovery. Never weaken the learning integrity contract to make UI appear functional.
- Private habits, faith obligations and protected rest/emergency reasons must not trigger punitive XP. Preserve immutable earned history, prevent duplicate XP, and do not invent new penalties or undisclosed tracking.

## Working and verification
Run targeted tests as needed and final applicable regression commands from root:
- npm ci (if dependencies missing or lockfile changed)
- npm run typecheck
- npm run test:learn; npm run test:desktop; npm run test:progression; npm run test:characters
- npm run desktop:build
- cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml
- cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --features spike-s01-sqlcipher
- npm run desktop:dev for local Windows visual/runtime QA

Disposable test vaults are permitted; never test destructive actions on the real vault. Validate migrations and restart recovery. For UI work inspect actual rendered behavior (not only CSS or screenshots). For native features verify real Windows integration, not only mocks. If external access, installation, credentials or user approval are required, document the exact blocker rather than simulating success.

Complete work in dependency order; keep small reviewable commits and update docs/PROJECT_STATE.md or the handover checkpoint with changed files, validation evidence, unresolved issues and next action. Ordinary local implementation and safe tests do not require per-step approval. Preserve existing explicit approval gates for new visual directions, high-risk permissions, penalties, releases and irreversible operations. Stop at those boundaries; otherwise continue through the assigned scope. Never mark the entire project complete solely because tests pass.
