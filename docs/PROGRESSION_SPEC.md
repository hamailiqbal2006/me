# ME. — Progression Specification (Phase 02.1)

**Status:** Implemented as Pure Domain Engine (`@me/progression`) & Typed Contracts (`@me/contracts`)  
**Policy Version:** `2026.02.1`  
**Canonical Implementation:** `packages/contracts/src/progression.ts` & `packages/progression/src/`  
**Presentation Isolation:** `apps/desktop/src/tokens/rankIdentity.ts` (strictly decoupled from math)

---

## 1. Philosophy & Architectural Boundaries

`ME.` treats XP and standing as an honest reflection of deliberate effort, learning consistency, and sustained execution—not gamified slot-machine inflation or punitive shame spirals.

Phase 02.1 establishes the complete mathematical foundation and isolated TypeScript domain engine **before** visual emblem/UI integration in Phase 02.2 and Hall of Fame / persistence wiring in Phases 02.3 & 05:

- **Zero UI Coupling:** `packages/progression/` imports only `@me/contracts` types and pure deterministic JS/TS utilities. It contains zero React, DOM, Tailwind, CSS, Tauri, or UI strings/colour imports.
- **No Premature Today Modification:** `TodayWorkspace.tsx` and its Mineral Green `XpProgressionPill.tsx` (`--accent-complete`) remain unchanged throughout Phase 02.1.
- **Persistence Boundary:** `IProgressionLedgerRepository` defines the append-only repository interface implemented in Phase 05 (SQLCipher/SQLite). All Phase 02.1 state executes cleanly in memory with full audit history.

---

## 2. Authoritative Mathematical Curve (Levels 1–100)

For integer levels \(L \in [1, 100]\), cumulative Active XP threshold \(T(L)\) is strictly defined in integer arithmetic as:

$$
T(L) = 100(L - 1) + 20(L - 1)^2
$$

Wait/Increment to advance from level \(L\) to \(L+1\) for \(L < 100\):

$$
\Delta T(L) = T(L+1) - T(L) = 80 + 40L
$$

### Key Boundary Invariants

- **Minimum Active XP:** `0` (`Level 1`, `origin`). Negative balances are prohibited; no hidden XP debt accumulates below `0`.
- **Maximum Active XP:** `205,920` (`Level 100`, `legacy`, \(T(100) = 100(99) + 20(99^2)\)).
- **Max-Level Safety (`L = 100`):** `nextLevelMinXp` is `null`, `xpIntoCurrentLevel = 0`, `xpRequiredForNextLevel = 0`, `progressPercent = 100`, `isMaxLevel = true`. Ordinary rewards past `205,920` return `0` applied XP (`rejected_max_active_xp`) with zero buffer/overflow storage and zero division-by-zero edge cases.
- **Exact Reference Checkpoints:** `L1 = 0`, `L10 = 2,520`, `L20 = 9,120`, `L35 = 26,520`, `L50 = 52,920`, `L75 = 116,920`, `L100 = 205,920`.
- **Exhaustive Verification:** `runExhaustiveMathValidation()` deterministically checks all `205,921` integer active XP states (`0..205,920`) against `thresholdForLevel()` and `RANK_TIER_SPECS` with `0` discrepancies.

---

## 3. Six Active Rank Tiers & Vibrant Colour Identity

Tier boundaries are derived exclusively from active level (which itself is strictly derived from `activeXp`):

| Tier Index | Tier ID | Rank Name | Level Range | Cumulative XP Minimum | Identity Name | Primary Accent | Dark Supporting Surface | Highlight | Ceremonial Notes |
|---|---|---|---|---|---|---|---|---|---|
| `1` | `origin` | **Origin** | `01–09` | `0` | **Ion Cyan** | `#40C9FF` | `#142D38` | `#B5EEFF` | Cryo-Cut Ion Steel |
| `2` | `motion` | **Motion** | `10–19` | `2,520` | **Solar Orange** | `#FF783E` | `#37251C` | `#FFBA91` | Forged Solar Alloy |
| `3` | `discipline` | **Discipline** | `20–34` | `9,120` | **Emerald** | `#46E89A` | `#173429` | `#B2FFD5` | Tempered Emerald Glass |
| `4` | `ascent` | **Ascent** | `35–49` | `26,520` | **Radiant Gold** | `#FFD15C` | `#382F19` | `#FFF0B0` | Sovereign Cast Gold |
| `5` | `mastery` | **Mastery** | `50–74` | `52,920` | **Electric Amethyst** | `#9C8CFF` | `#28243D` | `#D9D0FF` | Amethyst Prism Core |
| `6` | `legacy` | **Legacy** | `75–100` | `116,920` | **Luminous Platinum** | `#FFF2CE` | `#353128` | `#FFFFFF` | Secondary `#FFD15C`, Additional `#40C9FF` |

**Workspace Restraint Invariant:** Ordinary application containers, buttons, nav pills, and active workspace XP progress bars keep the existing Mineral Green accent (`--accent-complete`). Rank presentation tokens in `apps/desktop/src/tokens/rankIdentity.ts` are reserved for rank badges, sculptural rank emblems (Phase 02.2), and tier celebration choreography.

---

## 4. Complete 100-Level Threshold Table

Generated verbatim from `computeAllLevelThresholds()`:

| Lvl | Cum. XP | Next Δ | Tier | Lvl | Cum. XP | Next Δ | Tier | Lvl | Cum. XP | Next Δ | Tier | Lvl | Cum. XP | Next Δ | Tier |
|---:|---:|---:|---|---:|---:|---:|---|---:|---:|---:|---|---:|---:|---:|---|
| 1 | 0 | 120 | Origin | 26 | 15,000 | 1,120 | Discipline | 51 | 55,000 | 2,120 | Mastery | 76 | 120,000 | 3,120 | Legacy |
| 2 | 120 | 160 | Origin | 27 | 16,120 | 1,160 | Discipline | 52 | 57,120 | 2,160 | Mastery | 77 | 123,120 | 3,160 | Legacy |
| 3 | 280 | 200 | Origin | 28 | 17,280 | 1,200 | Discipline | 53 | 59,280 | 2,200 | Mastery | 78 | 126,280 | 3,200 | Legacy |
| 4 | 480 | 240 | Origin | 29 | 18,480 | 1,240 | Discipline | 54 | 61,480 | 2,240 | Mastery | 79 | 129,480 | 3,240 | Legacy |
| 5 | 720 | 280 | Origin | 30 | 19,720 | 1,280 | Discipline | 55 | 63,720 | 2,280 | Mastery | 80 | 132,720 | 3,280 | Legacy |
| 6 | 1,000 | 320 | Origin | 31 | 21,000 | 1,320 | Discipline | 56 | 66,000 | 2,320 | Mastery | 81 | 136,000 | 3,320 | Legacy |
| 7 | 1,320 | 360 | Origin | 32 | 22,320 | 1,360 | Discipline | 57 | 68,320 | 2,360 | Mastery | 82 | 139,320 | 3,360 | Legacy |
| 8 | 1,680 | 400 | Origin | 33 | 23,680 | 1,400 | Discipline | 58 | 70,680 | 2,400 | Mastery | 83 | 142,680 | 3,400 | Legacy |
| 9 | 2,080 | 440 | Origin | 34 | 25,080 | 1,440 | Discipline | 59 | 73,080 | 2,440 | Mastery | 84 | 146,080 | 3,440 | Legacy |
| 10 | 2,520 | 480 | Motion | 35 | 26,520 | 1,480 | Ascent | 60 | 75,520 | 2,480 | Mastery | 85 | 149,520 | 3,480 | Legacy |
| 11 | 3,000 | 520 | Motion | 36 | 28,000 | 1,520 | Ascent | 61 | 78,000 | 2,520 | Mastery | 86 | 153,000 | 3,520 | Legacy |
| 12 | 3,520 | 560 | Motion | 37 | 29,520 | 1,560 | Ascent | 62 | 80,520 | 2,560 | Mastery | 87 | 156,520 | 3,560 | Legacy |
| 13 | 4,080 | 600 | Motion | 38 | 31,080 | 1,600 | Ascent | 63 | 83,080 | 2,600 | Mastery | 88 | 160,080 | 3,600 | Legacy |
| 14 | 4,680 | 640 | Motion | 39 | 32,680 | 1,640 | Ascent | 64 | 85,680 | 2,640 | Mastery | 89 | 163,680 | 3,640 | Legacy |
| 15 | 5,320 | 680 | Motion | 40 | 34,320 | 1,680 | Ascent | 65 | 88,320 | 2,680 | Mastery | 90 | 167,320 | 3,680 | Legacy |
| 16 | 6,000 | 720 | Motion | 41 | 36,000 | 1,720 | Ascent | 66 | 91,000 | 2,720 | Mastery | 91 | 171,000 | 3,720 | Legacy |
| 17 | 6,720 | 760 | Motion | 42 | 37,720 | 1,760 | Ascent | 67 | 93,720 | 2,760 | Mastery | 92 | 174,720 | 3,760 | Legacy |
| 18 | 7,480 | 800 | Motion | 43 | 39,480 | 1,800 | Ascent | 68 | 96,480 | 2,800 | Mastery | 93 | 178,480 | 3,800 | Legacy |
| 19 | 8,280 | 840 | Motion | 44 | 41,280 | 1,840 | Ascent | 69 | 99,280 | 2,840 | Mastery | 94 | 182,280 | 3,840 | Legacy |
| 20 | 9,120 | 880 | Discipline | 45 | 43,120 | 1,880 | Ascent | 70 | 102,120 | 2,880 | Mastery | 95 | 186,120 | 3,880 | Legacy |
| 21 | 10,000 | 920 | Discipline | 46 | 45,000 | 1,920 | Ascent | 71 | 105,000 | 2,920 | Mastery | 96 | 190,000 | 3,920 | Legacy |
| 22 | 10,920 | 960 | Discipline | 47 | 46,920 | 1,960 | Ascent | 72 | 107,920 | 2,960 | Mastery | 97 | 193,920 | 3,960 | Legacy |
| 23 | 11,880 | 1,000 | Discipline | 48 | 48,880 | 2,000 | Ascent | 73 | 110,880 | 3,000 | Mastery | 98 | 197,880 | 4,000 | Legacy |
| 24 | 12,880 | 1,040 | Discipline | 49 | 50,880 | 2,040 | Ascent | 74 | 113,880 | 3,040 | Mastery | 99 | 201,880 | 4,040 | Legacy |
| 25 | 13,920 | 1,080 | Discipline | 50 | 52,920 | 2,080 | Mastery | 75 | 116,920 | 3,080 | Legacy | 100 | 205,920 | 0 | Legacy |

---

## 5. Reward Policy, Caps & Anti-Farming Enforcement

**Global Ordinary Daily Cap:** **`250 XP / civil day`**. When a valid reward exceeds remaining daily headroom, only remaining headroom is applied (`partial_capped` + `REWARD_CAPPED`). Subsequent eligible rewards on the same day record `0 XP` (`rejected_daily_cap`) without failing the domain action itself.

| Category | Rate / Award | Category Cap | Key Eligibility & Anti-Farming Rules |
|---|---|---|---|
| **Standalone Tasks** (`task_complete`) | `10 XP` | Max `5` rewarded tasks/day (`50 XP/day`) | Subtasks (`parentTaskId` set), non-eligible, or already-completed/cancelled tasks earn `0 XP`. `accomplishmentFingerprint` blocks delete-and-recreate replay across days. |
| **Time-Based Productivity** (`focus_block`, `study_segment`, `revision_block`) | `1 XP / min` | Shared `120 XP/day` across all three streams; `revision_block` sub-cap `20 XP/day` | Exact UTC interval overlap against previously credited intervals is excluded (UTC-day indexed). `pausedSeconds`, `idleSeconds`, and `knownAdSeconds` are subtracted. `verifiedContentSeconds` caps skipped video jumps. `segmentIdentity` blocks duplicate replays. |
| **Graded Assessments** (`assessment_pass`) | `20 XP` pass (`< 90%`) / `30 XP` (`>= 90%`) | Max `2` distinct graded assessments/day (`60 XP/day`) | Practice mode (`mode: 'practice'`) awards `0 XP`. Non-stacking (`>= 90%` gives `30`, not `20 + 30`). Re-attempting the same `assessmentId` upgrades only the `+10` delta when rising from `<90%` to `>=90%` without burning another slot. |
| **Course Completion** (`course_complete`) | `100 XP` | `1×` per course / fingerprint lifetime | Requires `allRequiredSessionsCompleted === true` and `finalAssessmentPassed === true` when `requiresFinalAssessment === true`. `courseFingerprint` blocks delete/re-import replay. Subject to the 250 XP/day ordinary ceiling. |
| **Custom Challenge** (`custom_challenge`) | `proposedXp` | Governed by `250 XP/day` ordinary ceiling | Explicit extension hook for future user/system challenges. Rejects unapproved (`approvedByRule === false`) or non-positive proposals (`<= 0`). |

---

## 6. Penalty Policy, Caps, Immunity & Demotion Mechanics

Penalties adjust Active XP toward fairness and accountability without creating shame spirals, hidden XP debt, or runaway loss.

| Penalty Stream | Rule & Grace Window | Daily / Event Cap | Exclusions & Immunity |
|---|---|---|---|
| **Missed Commitment** (`missed_commitment`) | `-10 XP` after **`24h` grace window** past `deadlineUtc` | Max `3` events / `30 XP/day` | Completed commitments, pre-tracking dates (`trackingStartedAtUtc`), approved recovery plans, active protected windows, **all `faith` items**, and **unopted/sensitive `private_habit` items** are unconditionally immune (`rejected_protected`). |
| **Inactivity Streak** (`inactivity_streak`) | Unexcused consecutive commitment days: Days `1–2` = `0 XP`; Days `3–6` = `40 XP/day`; Day `7+` = `60 XP/day` | Evaluates once per `localDate` | Reset to `0` on qualifying progress. Protected rest / vacation / illness / emergency / recovery windows do **not** increment streak and apply `0 XP`. Pre-tracking dates excluded. |
| **Non-Stacking Schedule Rule** | Same-day missed commitment + inactivity cannot double-count | `schedulePenalty = max(missedDayTotal, inactivityDayPenalty)` | Implemented by crediting only the marginal excess when inactivity is evaluated after missed commitments (and suppressing extra missed deductions if inactivity already exceeds them). |
| **Course Abandonment** (`abandonment_penalty`) | `-50 XP` once per `courseId + abandonmentEventId` | Combined daily cap `60 XP` | Legitimately paused/discontinued courses, approved reschedules/recovery plans, and protected windows are immune. |
| **Hard Safety Ceilings** | Daily max deduction **`60 XP/day`**; Rolling 7-day max **`250 XP / 7 civil days`**; **`0 XP` floor** | Never drops below `0 XP`; **zero hidden XP debt** | Recovery from `0 XP` starts immediately with positive gains. |

### Demotion, Reclaim & Completion Reversal

- **Demotion Events:** When a penalty or reversal lowers active level or tier, `LEVEL_DEMOTED` / `TIER_DEMOTED` emit and permanent standing records (`highestLevelReached`, `highestTierId`, `highestActiveXpReached`, `maxLevelReachedOnce`) remain preserved cleanly.
- **Reclaim vs First-Time Standing:** Re-climbing previously held levels emits `LEVEL_RECLAIMED` (`isReclaimedStanding: true`, `reclaimedLevelsCrossed`) and `TIER_RECLAIMED` without falsely re-counting `promotionCount` or emitting duplicate `LEVEL_PROMOTED`. Crossing above `highestLevelReached` emits `LEVEL_PROMOTED` (`firstTimeLevelsCrossed`).
- **Completion Reversal & Capped Restoration (`reverseTaskCompletion`):** Reversing an active task deducts up to what was originally credited (bounded cleanly by `activeXp >= 0`), releases headroom on the **original** `localDate` bucket so same-day inflation cannot occur, and subsequent legitimate re-completion restores at most `lastReversedAppliedXp` bounded by original-day headroom and `MAX_ACTIVE_XP`.

---

## 7. Calendar, Timezone, Anti-Exploit Hardening & Honest Local-First Limitations

- **DST-Safe Civil Calendar Keys:** All daily caps (`250 XP/day`, `120 XP/day`, `60 XP/day` penalty) and the rolling 7-day penalty window use civil `YYYY-MM-DD` epoch-day arithmetic (`localDateToEpochDay`), completely immune to 23h/25h DST transitions.
- **Six Deterministic Vulnerability Fixes Implemented in Phase 02.1.1:**
  1. `recordCustomChallenge` deduplicates `challenge:${challengeId}` via `rewardedChallengeIds` so replaying the same challenge with new event keys yields `0 XP` (`rejected_duplicate`).
  2. `applyMissedCommitmentPenalty` and `applyCourseAbandonmentPenalty` deduplicate domain `sourceIdentity` (`penalty:missed:${commitmentId}` / `penalty:abandon:${courseId}:${abandonmentEventId}`) via `penalizedIdentities`.
  3. `restoreReversedRewardInternal` checks BOTH the original day bucket (`prior.localDate`) and restoration day bucket (`params.localDate`) so restoring a Day-1 reversal onto Day-10 can never exceed `250 XP/day` on either day; returns exact `rejected_max_active_xp` / `rejected_daily_cap` statuses at zero headroom.
  4. `recordAssessmentAttempt` records authoritative `elig.targetTotalXp` (`20` or `30`) instead of `appliedXp` when clipped by the global `250 XP/day` cap (preventing Day-2 overflow leaks) and enforces `!dayAssessments.has(sourceIdentity)` for cross-day score upgrades against the `2/day` slot limit.
  5. All five reward ingestion methods run `verifyRewardLocalDateMatchesUtc()` (via IANA `Intl.DateTimeFormat`) rejecting spoofed `localDate` shifting across dates while allowing continuous midnight-spanning `[intervalStartUtc, intervalEndUtc]` sessions; interval overlaps compute exact sorted union lengths (`computeIntervalOverlapSeconds`), numeric inputs reject `NaN`/`Infinity`, and fingerprints/identities `.trim()`.
  6. `commitPenalty` enforces `getMaxRolling7DayPenaltyAcrossContainingWindows(localDate)` across all 7 overlapping rolling windows so out-of-order delayed offline penalties can never push any 7-day civil span over `250 XP`.
- **Honest Local-First Security Boundaries (Phase 02.1.1):**
  - *Deterministically Preventable Duplicate/Cap/Math Exploits:* Duplicate transaction/source keys, deleted-and-recreated task/course/segment fingerprints, overlapping active time intervals, subtask proliferation, cross-day assessment overflow leaks, `localDate` bucket spoofing against valid UTC+IANA pairs, Level 100 buffering, negative XP debt, and duplicate/over-capped penalties.
  - *Detectable Inconsistencies:* Invalid non-finite telemetry, mismatched civil `localDate` vs `timezoneId`, out-of-order delayed events, and invalid reversal states (rejected & logged in append-only transactions).
  - *Heuristic Activity Verification:* Video skip bounds (`verifiedContentSeconds`), known ad omission (`knownAdSeconds`), and idle/paused telemetry depend on player/OS signals and cannot detect user inattention without intrusive monitoring (explicitly out of scope).
  - *Future Production Integrations (Phase 05+):* SQLCipher append-only persistence (`IProgressionLedgerRepository`), tamper-evident hash chaining/HMAC or hardware-backed secret storage, HLC clock-skew checks during LAN sync, and OS focus/YouTube player event adapters.
  - *Irreducible Local-First Threat Model:* Because the user controls the local PC/OS clock, SQLCipher key session, and open-source/local binary, no offline personal app can be infinitely immune against deliberate OS clock rolling or hex-editing local code without hostile DRM or surveillance. `ME.` optimizes honest friction, self-consistency, and anti-accidental farming—not adversarial server-side DRM.

---

## 8. 10,500-Profile Synthetic Simulation Report & Calibration Analysis

Executed via `runSyntheticProgressionSimulation(10_500, 2026021)` across `12` realistic behavioural archetypes over **`1,825` days (5 years)** per user (`19,162,500` user-days total, including `500` full `ProgressionLedger` parity audits).

### Cohort Parity & Integrity Diagnostics
- **Profiles Simulated:** `10,500` (seed `2026021`)
- **Full Ledger Parity Audited:** `500 / 500` profiles (`ledgerParityMismatches: 0`)
- **Zero-Floor / Ceiling Breaches:** `0` across all `19.16M` user-days (`trappedLowAt1yPercent: 0%`)
- **Adversarial Farming Blocked & 69.56% Explanation:** **`69.56%`** (`275,927,400 / 396,663,750` XP) of pre-ceiling requested XP across the `315` adversarial profiles (`574,875` total days) was rejected by policy rules. The remaining **`30.44%`** (`120,736,350` XP) is **100% legitimate completed activity** (`acceptedExploitationXp: 0` — earned from `5` unique daily tasks [`50` XP], `120` non-overlapping Focus minutes [`120` XP], `2` distinct graded passed assessments [`40` XP], and one-time Day-1 course completion within the `250` XP/day cap):
  - Prevented by **Category Caps** (tasks >5/d, time >120m/d, assessments >2/d): `120,723,750 XP`
  - Prevented by **Overlapping Activity Detection** (concurrent Focus + Study intervals): `68,985,000 XP`
  - Prevented by **Duplicate Detection** (repeated course completions post-Day-1): `57,456,000 XP`
  - Prevented by **Eligibility Rules** (requesting 30 XP >=90% tier despite 80% score): `28,743,750 XP`
  - Prevented by **Global Daily Cap** (Day-1 excess >`250 XP/day`): `18,900 XP`
  - Prevented post-Level-100 by **`205,920` Active XP Ceiling**: `55,871,550 XP` -> leaving `64,864,800 XP` (`315 × 205,920`) actually credited (`83.65%` effective total blocked including Level 100 ceiling).
- **Phase 02.1 Baseline vs Phase 02.1.1 Comparison (`seed = 2026021`):** Cohort medians (`L9/L17/L24/L34/L49/L78`), tier milestones (`31d/123d/367d/731d/1339d/1255d`), benchmark timelines (`2.52w/9.12w/6.10m/1.01y/2.24y/3.95y`), demotion/recovery rates (`52.11% / 99.98%`), and `0 / 500` ledger parity mismatches remain identical (formulas and seeds untouched).
- **Demotion & Recovery Health:** `52.11%` of profiles experienced at least one demotion (mean `4.98` over 5y); **`99.98%`** successfully recovered upward afterward

### Multi-Horizon Cohort Standing Distribution

| Horizon | Median Level | Mean Level | p10 Level | p90 Level | Origin | Motion | Discipline | Ascent | Mastery | Legacy |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **30 days** | `L9` | `9.6` | `L6` | `L14` | `50.44%` | `49.56%` | `0%` | `0%` | `0%` | `0%` |
| **90 days** | `L17` | `17.54` | `L11` | `L25` | `5.29%` | `68.71%` | `26%` | `0%` | `0%` | `0%` |
| **180 days** | `L24` | `25.49` | `L17` | `L37` | `0.02%` | `17.98%` | `63%` | `19%` | `0%` | `0%` |
| **1 year** | `L34` | `36.89` | `L25` | `L53` | `0%` | `5.19%` | `45.87%` | `29.94%` | `19%` | `0%` |
| **2 years** | `L49` | `52.93` | `L36` | `L75` | `0%` | `0%` | `6%` | `47.1%` | `29.27%` | `17.63%` |
| **5 years** | `L78` | `80.33` | `L58` | `L100` | `0%` | `0%` | `0%` | `6%` | `22.88%` | `71.12%` |

### Realistic Benchmark Calibration (`200 XP / day`, `5 days / week` = `1,000 XP / week`)

| Milestone | Threshold | Simulated Time |
|---|---|---|
| **Motion** (`L10`) | `2,520 XP` | **`2.52 weeks`** |
| **Discipline** (`L20`) | `9,120 XP` | **`9.12 weeks`** |
| **Ascent** (`L35`) | `26,520 XP` | **`6.10 months`** |
| **Mastery** (`L50`) | `52,920 XP` | **`1.01 years`** |
| **Legacy** (`L75`) | `116,920 XP` | **`2.24 years`** |
| **Level 100 Cap** (`L100`) | `205,920 XP` | **`3.95 years`** |

**Conclusion:** Early Origin–Motion velocity engages newcomers within ~2.5 weeks (`median 31 days` cohort-wide), Discipline anchors the first quarter (`median 123 days`), Mastery honors ~1+ year of serious sustained work, Legacy represents multi-year depth (`2.2+` years sustained), and Level 100 takes nearly 4 years of steady discipline—satisfying every fairness, challenge, and anti-farming criterion without excessive grind or inflation.

---

## 9. Verification & QA Scope (`Phase 02.1.1`)

- **Canonical Rank Colour Regression Suite (`apps/desktop/tests/rankIdentity.test.ts`):** `1/1` passing — asserts exact approved primary accents, dark supporting surfaces, highlights, Legacy ceremonial accents, Carbon & Warm Ivory emblem wells, particle palettes, and ceremonial gradients across all 6 tiers.
- **Adversarial Exploit Suite (`packages/progression/tests/adversarial.test.ts`):** `5/5` groups passing covering all 21 adversarial scenarios (rapid repeat, reverse/restore loops, duplicate IDs, fingerprint recreation, subtask splitting, course/YouTube/segment replay, merged interval union overlaps, invalid/replayed/overflow-leaking assessments, custom challenge replay, `localDate` spoofing, delayed cross-day restoration cap bypass, delayed rolling 7-day penalty breaches, L100 zero-buffering, duplicate penalties, penalty cap circumvention, and bogus recovery event suppression).
- **Exhaustive Math Suite (`packages/progression/tests/math.exhaustive.test.ts`):** `7/7` passing — reference thresholds, invalid level range errors, monotonic 100-level table, `-1 / exact / +1` tier boundaries, Level 100 clamping, and exhaustive `205,921` XP state sweep (`0` discrepancies).
- **Engine & Policy Suite (`packages/progression/tests/engine.test.ts`):** `9/9` passing — core reward/penalty/immunity/reversal rules plus `150` seeded 60-day randomized property checks.
- **Synthetic Cohort Suite (`packages/progression/tests/simulation.test.ts`):** `1/1` passing — `10,500` profiles × `1,825` days, `500` ledger parity audits (`0` mismatches), exact `farmingAudit` conservation (`acceptedExploitationXp = 0`).
- **Live Native Tauri App Verification (`docs/qa/phase-02.1.1/`):** Captured in running `me-desktop.exe` (`1360×880`, WebView2 CDP, `0` console/page errors, `overflowX: false`) across untouched `Today`, Carbon Rank Identity, and Warm Ivory Rank Identity.

---

## 10. Downstream Character Progression Projection (`Phase 02.2A`)

- Phase `02.2A` introduces `@me/characters` ([`CHARACTER_PROGRESSION_SPEC.md`](./CHARACTER_PROGRESSION_SPEC.md)) mapping Levels `1–100` cleanly onto a 100-character progression collectible roster strictly aligned to `Origin (1–9)`, `Motion (10–19)`, `Discipline (20–34)`, `Ascent (35–49)`, `Mastery (50–74)`, and `Legacy (75–100)`.
- `@me/characters` operates purely downstream of `ProgressionStandingSnapshot` and `ProgressionDomainEvent[]`: zero formulas, XP caps, penalty rules, or `RANK_TIERS` definitions were altered.
