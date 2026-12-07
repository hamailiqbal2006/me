# ME. — Project State

**Last Updated:** 2026-12-07  
**Canonical Project Root:** `d:\ME`  
**Current Phase:** `Phase 00 — Architecture & Project Foundation`  
**Next Permitted Phase:** `Phase 01 — Contracts & Kinetic Editorial Design System` *(BLOCKED until explicit user approval)*  

---

## 1. Approved Product Decisions

- **Identity:** Wordmark `ME.` and tagline `Become who you intend to be.` are locked.
- **Single Project Root Policy:** `d:\ME` is the sole canonical root for all future phases (desktop, mobile, shared contracts, docs). Zero parallel roots or duplicate projects allowed.
- **Visual Direction:** **Kinetic Editorial** using the 7 approved colour tokens (`#111111`, `#151515`, `#F2EFE6`, `#FF5934`, `#4263EB`, `#6F9D83`, `#D9BD86`), oversized tabular numbers, minimal text, asymmetric layouts, zero SaaS/Shadcn/Awaaz-e-Awam styling.
- **Scope:** All 17 feature groups remain mandatory in scope.
- **Methodology:** Contract-first, frontend-led modular monolith (Mock Adapters in Phase 03 before Real Services in Phase 05–06).
- **Non-Punitive Boundaries:** Prayer, Quran/Ramadan, sensitive Private Habits, planned rest, illness, emergencies, and approved rescheduling never trigger punitive XP loss.
- **Zero-Cost Local-First Baseline:** Zero mandatory cloud hosting, zero mandatory paid AI APIs, zero prohibited YouTube downloading or ad-circumvention.

---

## 2. Completed Work (Phase 00)

- Inspected `d:\ME` (clean empty root; no conflicting repositories or prior code) and verified local host tools (`git 2.55.0`, `node v24.15.0`, `npm 11.12.1`, `rustc 1.95.0`, `cargo 1.95.0`, `java 17`, `adb`, Android SDK `platforms` folder; `ollama` not installed).
- Evaluated proposed technology stack licensing, compatibility, and constraints.
- Audited YouTube IFrame Player API, Data API v3, Windows Win32/Tauri v2, Android 14+/2026 permission/sideloading, SQLCipher, Motion, and local LLM feasibility.
- Authored all 9 authoritative architectural documents in `d:\ME\docs\` plus root `d:\ME\README.md`.

---

## 3. Pending Work

- **User Review & Approval of Phase 00** (including recommended stack, open decisions, and Phase 01 authorization).
- **Phase 01:** Create `packages/contracts` and `apps/desktop` scaffolding, Kinetic Editorial tokens, and run Spikes **S01** (Windows SQLCipher/OpenSSL build) & **S02** (Tauri WebView2 YouTube IFrame embed).
- **Phase 02:** Present XP thresholds, deduction caps, 6 tier names/sculptural designs, and award balancing for separate explicit approval.
- **Phases 03–09:** Mock-backed UI, interaction validation, real backends, sync, security audit, and personal trial.

---

## 4. Known Limitations

1. **YouTube Ad Detection:** YouTube IFrame Player API provides no `onAdStart`/`onAdEnd` events; ad exclusion relies on tracking verified content playhead progression rather than guaranteed ad-hook callbacks.
2. **YouTube Transcripts:** IFrame API does not expose caption text cross-origin; grounded AI assessments rely on user notes, imported `.srt`/`.vtt`/transcript text, or official creator-owned captions—never stream scraping/downloading.
3. **YouTube Background Playback & Embed-Blocked Videos:** Background audio playback violates YouTube Developer Policies; creator-disabled embeds (Error `101`/`150`) require an external-browser study fallback.
4. **Windows `hosts` Blocking Requires UAC Elevation:** Hard website blocking via `hosts` introduces UAC prompts and UIPI side effects; default Focus mode uses non-admin `GetForegroundWindow` + overlay enforcement unless the user opts into elevated blocking.
5. **Android Background & App-Blocking Permissions:** `SCHEDULE_EXACT_ALARM`, `PACKAGE_USAGE_STATS`, and `SYSTEM_ALERT_WINDOW` require manual user settings grants and OEM battery-saver exemptions. `AccessibilityService` cannot be used for Play-compliant app blocking.
6. **Local AI Hardware Variance:** `ollama` is not currently installed on this host; smooth 7B–8B local LLM inference requires ~8–16 GB RAM or dedicated GPU VRAM, so manual/self-check fallback is mandatory.
7. **Windows Toast Callbacks:** Reliable Windows notification callbacks require packaged MSI/NSIS installation context rather than loose `.exe` execution.

---

## 5. Unresolved Technical Decisions (Requiring Spikes or Approval)

1. **Full-DB SQLCipher vs Standard SQLite + Envelope Vault on Windows (Spike S01):** Needs Windows OpenSSL/MSVC build test.
2. **Tauri WebView2 Origin Behaviour with YouTube IFrame Embeds (Spike S02):** Verify no Error `153`/`150` under `tauri://` / `http://tauri.localhost` origin.
3. **Windows Focus Enforcement Tier (Spike S04):** Confirm whether non-admin `GetForegroundWindow` + UIA + topmost intervention overlay is sufficient for v1 or whether an optional elevated `hosts` helper is warranted.
4. **LAN Sync Network Isolation Fallback (Spike S03):** Confirm mDNS + mTLS works on user's home Wi-Fi/hotspot or if Tailscale/manual IP fallback is needed daily.
5. **XP Thresholds, Deduction Caps, 6 Tier Concepts & Award Balancing:** Explicit user approval required before Phase 02/03 implementation of exact numbers/artwork.
6. **Optional YouTube Data API v3 Key:** Confirm whether user wants to supply a personal free Google Cloud YouTube Data API key for automatic playlist import (10,000 units/day free tier) or rely on single-video oEmbed + manual playlist list import.
