# ME. — Product Requirements Document

**Wordmark:** ME.  
**Tagline:** Become who you intend to be.  
**Phase:** 00 — Architecture & Project Foundation  
**Status:** Draft for Phase 00 Review  

---

## 1. Product Vision & Core Objectives

**ME** is a local-first personal discipline and learning operating system engineered to help an individual convert long-term intention into verified daily execution. It is not a generic to-do list, SaaS productivity dashboard, or habit-streak toy.

The system is designed to enable the user to:
1. **Build sustainable discipline** through structured daily commitments and honest accountability.
2. **Complete scheduled commitments** with clear time-blocked ownership.
3. **Learn and retain knowledge** via active assessment and spaced repetition rather than passive consumption.
4. **Finish courses rather than abandoning them** by breaking long videos/playlists and books into scheduled, tracked segments.
5. **Reduce digital distractions** through intentional focus sessions and non-destructive system restrictions.
6. **Maintain personal routines** including faith obligations and private habits without intrusive social or punitive mechanics.
7. **Recover from missed commitments** using adaptive workload redistribution rather than guilt-driven failure spirals.
8. **Earn meaningful achievements through real-world effort** backed by auditable completion records and an editorial Hall of Fame.

### Guiding Product Principles
- **Calm Authority:** ME encourages execution without becoming a noisy distraction itself.
- **Honest Accounting:** Progress is tied to verifiable effort; missed unplanned commitments carry measured consequences, while rest, illness, emergencies, and faith obligations are protected.
- **Local-First Sovereignty:** Personal schedules, study notes, private habits, and faith records belong to the user on their own devices with zero mandatory cloud dependency.
- **Zero-Cost Baseline:** The personal-use system operates with zero required software subscriptions, paid AI APIs, or paid hosting infrastructure.

---

## 2. Approved Product Scope (17 Feature Groups)

All 17 feature groups below are mandatory parts of the approved product scope. None may be silently dropped or simplified.

### FG-01: Windows Desktop Application
- Native Windows desktop application serving as the primary deep-work, course-planning, PDF/video study, analytics, and Hall of Fame workstation.
- System tray integration, startup launch option, reliable background reminders, and offline-first persistence.

### FG-02: Android Mobile Companion
- Native Android companion application for on-the-go daily execution, prayer and Quran schedules, quick task capture, flashcard reviews, focus enforcement, and desktop-synced progress.
- Full offline capability with encrypted peer-to-peer synchronization to the Windows desktop.

### FG-03: Today Workspace and Daily Timeline
- Dedicated daily command surface showing today's active time blocks, next commitment, prayer windows, scheduled learning segments, and adaptive recovery adjustments.
- Asymmetric editorial composition emphasizing what requires action *now* rather than overwhelming backlog lists.

### FG-04: Intelligent Task Management and Calendar Scheduling
- Structured tasks, subtasks, priorities, effort estimates, deadlines, recurring commitments, and time-blocked calendar events.
- Conflict detection when scheduling overlapping commitments and automatic flagging of overcommitted days.
- Seamless rescheduling workflows that distinguish planned adjustments from unplanned abandonment.

### FG-05: YouTube Learning and Course Segmentation
Must support the complete compliant learning loop:
- Importing individual YouTube video links and playlists (where supported via official APIs/metadata).
- Automatic course segmentation into structured study units based on chapters, duration, or user-defined session length.
- User-defined course completion deadlines that drive daily session pacing.
- Scheduled daily study sessions placed onto the Chronos timeline.
- Configurable reminders defaulting to **10 minutes before** scheduled study sessions.
- One-action launch into a distraction-free **Learning Workspace**.
- Exact playback resume from the saved content timestamp.
- Active tracking of the scheduled content segment boundary.
- Automatic playback pause when reaching the scheduled segment boundary.
- Direct transition from segment completion into an **Assessment** (comprehension check / recall).
- Timestamped notes and bookmarks linked to exact video seconds.

**Strict Workspace & Compliance Constraints:**
- The Learning Workspace must contain **no recommendation feed, no related videos, no autoplay-next queue outside the course, and no comments**.
- Advertisements must **not** count toward required learning duration where reliable measurement is technically possible (see [FEASIBILITY.md](./FEASIBILITY.md) for IFrame Player API ad-detection limits and compliant measurement rules).
- No unauthorized ad blockers, no stream ripping, and no prohibited video downloading.

### FG-06: PDF, Document and Book Learning
- Import local PDFs, EPUB/text documents, and structured book reading plans (page/chapter/section ranges).
- Course-style pacing toward user deadlines, reading progress persistence (page/scroll/section), timestamped/page-anchored highlights and notes.
- Integration with Assessment Engine and Flashcards from highlighted/read sections.

### FG-07: AI-Powered Assessments
- Generate grounded comprehension questions (multiple-choice, short free-response, synthesis prompts) strictly derived from user study materials (PDF excerpts, user notes, imported/permitted transcripts, book sections).
- Automated grading and explanatory feedback for open responses via provider-independent local AI interfaces.
- Manual self-check fallback when local AI inference is unavailable or disabled on low-spec hardware.

### FG-08: Knowledge Retention, Flashcards and Spaced Repetition
- Flashcard creation manually, from timestamped video/book notes, or from missed assessment questions.
- Evidence-based spaced repetition scheduling (FSRS-compatible interval model) across desktop and mobile.
- Daily review queue integrated into Today without bloating primary deep-work blocks.

### FG-09: Focus Sessions and Distraction Blocking
- Timed focus sessions (Pomodoro, custom deep-work blocks, or bound to a scheduled task/learning session).
- Distraction restriction profiles: blocking distracting websites and applications during active focus blocks on Windows and Android within platform-supported permission boundaries.
- Safe crash-resilient cleanup and explicit emergency override with audit logging.

### FG-10: Prayer Management
- Daily prayer schedule calculation (offline astronomical calculation by user-configured coordinates/city and calculation method/madhhab, with manual minute offsets).
- Timely prayer notifications and non-intrusive Today timeline integration (blocking/protecting prayer windows against conflicting task scheduling).
- Logging completed/prayed status for personal reflection.
- **Strictly excluded from punitive XP deductions or rank demotions.**

### FG-11: Quran and Ramadan Scheduling
- Daily Quran reading/memorization/revision targets (pages, juz, surah/ayah ranges) scheduled onto the daily timeline.
- Seasonal Ramadan mode: Suhoor/Iftar time awareness, adjusted daily energy/study pacing, Taraweeh/Qiyam schedule blocks, and intensive Quran completion plans.
- **Strictly excluded from punitive XP deductions or rank demotions.**

### FG-12: Private Habit Management
- Personal routines and private self-regulation habits (including sensitive personal habits the user wishes to track discreetly).
- Stored inside the encrypted **Privacy Vault** with optional biometric/PIN lock and masked/redacted mode in normal views.
- **Strictly excluded from punitive XP scoring** unless the user explicitly opts in per non-sensitive habit; sensitive habits remain permanently shielded from punitive penalties.

### FG-13: Adaptive Recovery Engine
- Detects missed, partially completed, or overdue commitments without shaming.
- Distinguishes **Protected Reasons** (planned rest days, illness, family/personal emergencies, approved rescheduling) from **Unplanned Abandonment**.
- Generates concrete **Recovery Plans**: redistributing missed workload across upcoming capacity, downsizing non-critical tasks, or proposing a structured catch-up challenge.

### FG-14: Personal AI Intelligence
- Local-first, provider-independent AI assistant for:
  - Daily schedule triage and realistic capacity suggestions.
  - Course segmentation assistance and study summaries grounded strictly in verified watched/covered transcripts, `.srt`/`.vtt` imports, or user study notes.
  - Grounded 30-question comprehension assessment generation and answer evaluation (`Phase 03.1.2` `ExamSessionView` + `assessmentGenerator` / `examEngine`), failing closed (`insufficient_grounded_material`) whenever transcript or study notes do not support grounded questions.
  - Recovery plan drafting.
- Never silently sends private vault data or personal schedules to external cloud APIs.

### FG-15: Growth Analytics
- High-signal, low-clutter editorial metrics: commitment completion rate, deep-focus hours, course completion velocity, retention accuracy, recovery resilience, and XP/level trajectory over time.
- Weekly and monthly synthesis views focused on trend honesty rather than vanity charts.

### FG-16: Security, Privacy, Backups and Synchronization
- Local encrypted storage (SQLite + encryption for database/vault), OS credential store integration, strict permission boundaries.
- Encrypted desktop-to-mobile synchronization over local network without paid servers.
- User-controlled encrypted backups, portable data export, and complete deletion/wipe.

### FG-17: XP, Levels, Tier Progression, Achievements and Hall of Fame
Four interconnected progression layers:
1. **XP:** Earned from completed tasks, focus blocks, learning segments, assessments, flashcard reviews, and recovery challenges. Configurable capped deductions only for verified unplanned abandonment.
2. **Levels:** Long-term continuous numerical progression derived from net active XP.
3. **Active Tiers:** Six progressively challenging sculptural tiers reflecting current discipline standing. Active XP/level/tier may demote due to sustained unplanned inactivity or abandoned commitments; users earn demoted ranks back through real effort.
4. **Hall of Fame & Permanent Achievements:** Small, medium, major, and rare awards + original sculptural rank objects, animated level promotions, and cinematic major achievement reveals.

**Progression Integrity Rules:**
- Duplicate XP award prevention via idempotent event keys.
- Explicit, auditable progression transaction history.
- Historical earned achievements and completed learning records are **immutable** and never deleted upon tier demotion.
- Planned rest, illness, emergencies, approved rescheduling, religious commitments (FG-10, FG-11), and private/sensitive habits (FG-12) **never** trigger punitive XP loss.
- Exact XP formulas, deduction caps, tier names/thresholds, and final sculptural artwork require **separate explicit user approval** prior to implementation.

---

## 3. Explicit Non-Goals & Constraints

ME must **never** become or include:
- A generic SaaS dashboard, Kanban clone, or bloated multi-panel template.
- A social network, public leaderboard, or external comparison engine.
- A blog-like UI filled with explanatory paragraphs or coaching fluff.
- Childish gamification (confetti spam, cartoon mascots, loot-box mechanics).
- Any visual or architectural derivative of *Awaaz-e-Awam* or *MOMENT*.
- Mandatory cloud accounts, telemetry tracking, or paid AI API dependencies.
- Unauthorized YouTube video downloading or DRM/ad-circumvention tooling.

---

## 9. Phase `03.1.3` Hardened Learning Acceptance & UX Principles

- **Substantive Daily Study Floor:** Ordinary schedules require `>= 30` minutes/day (`+15m` exam = `45m` calendar reservation), eliminating micro-fragmented 1–2 minute sessions across hundreds of days while offering safe forward upgrade of legacy short plans.
- **Deterministic State Truth:** A session cannot enter `exam_ready` without a verified `assessments` record on disk; finished watching enters `content_complete` (`Prepare Exam` / `Add Lecture Material`), and `Today.` deduplicates completed + unstarted same-day sessions for the same course.
- **Zero Deadlock & Zero Fake Loading:** Player boundary gaps (`115/120`s) seek deterministically back to the missing internal timestamp, and exam preparation runs a single keyed lifecycle with real stage text, cancel support, and deterministic grounded synthesis fallback cleanly distinguished from local LLM attribution.
