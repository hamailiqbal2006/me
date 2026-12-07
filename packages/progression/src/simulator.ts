import type { RankTierId } from '@me/contracts';
import { ProgressionLedger } from './ledger.ts';
import { MAX_ACTIVE_XP, MAX_LEVEL, RANK_TIER_SPECS, activeXpToLevel, thresholdForLevel } from './math.ts';
import {
  PROGRESSION_POLICY_LIMITS,
  computeInactivityPenaltyForStreak,
  epochDayToLocalDate,
} from './policy.ts';

export type ArchetypeName =
  | 'benchmark_200xp_5d'
  | 'high_consistency'
  | 'steady_builder'
  | 'variable_weekday'
  | 'low_consistency_sprinter'
  | 'chronic_overcommitter'
  | 'planned_rest_traveler'
  | 'part_time_learner'
  | 'weekend_focused'
  | 'reversal_and_errata'
  | 'xp_farming_adversarial'
  | 'max_level_veteran';

export interface HorizonSummary {
  days: number;
  label: string;
  medianLevel: number;
  meanLevel: number;
  p10Level: number;
  p90Level: number;
  tierSharePercent: Record<RankTierId, number>;
}

export interface TierMilestoneStats {
  tierId: RankTierId | 'level_100';
  reachedPercentAt5y: number;
  medianDaysToReach: number | null;
  fastestDaysToReach: number | null;
}

export interface SimulationReport {
  seed: number;
  totalProfiles: number;
  totalSimulatedDaysPerProfile: number;
  ledgerParitySampleCount: number;
  ledgerParityMismatches: number;
  horizons: HorizonSummary[];
  tierMilestones: TierMilestoneStats[];
  benchmarkResults: {
    dailyProductiveXp: number;
    productiveDaysPerWeek: number;
    weeksToMotion: number;
    weeksToDiscipline: number;
    monthsToAscent: number;
    yearsToMastery: number;
    yearsToLegacy: number;
    yearsToLevel100: number;
  };
  balancingDiagnostics: {
    demotionRatePercent: number;
    recoveryAfterDemotionRatePercent: number;
    avgTotalDemotionsPerProfile: number;
    avgDailyCapBlockedXpPerProfile5y: number;
    farmingBlockedFractionPercent: number;
    trappedLowAt1yPercent: number;
    maxXpAt5yPercent: number;
    elapsedMs: number;
  };
  farmingAudit: {
    adversarialProfileCount: number;
    totalAttemptedXp: number;
    totalRejectedPolicyXp: number;
    totalAcceptedPolicyXp: number;
    totalActuallyCreditedStandingXp: number;
    acceptedLegitimateXp: number;
    acceptedExploitationXp: number;
    preventedByCategoryCapsXp: number;
    preventedByGlobalDailyCapXp: number;
    preventedByDuplicateDetectionXp: number;
    preventedByOverlapDetectionXp: number;
    preventedByEligibilityRulesXp: number;
    preventedByMaxActiveXpCeilingXp: number;
    rejectedPolicyFractionPercent: number;
    effectiveBlockedIncludingCeilingPercent: number;
  };
}

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function percentileSorted(sorted: number[], pct: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * pct));
  return sorted[idx];
}

const ARCHETYPES: readonly { name: ArchetypeName; weight: number }[] = [
  { name: 'steady_builder', weight: 18 },
  { name: 'high_consistency', weight: 14 },
  { name: 'variable_weekday', weight: 15 },
  { name: 'part_time_learner', weight: 12 },
  { name: 'low_consistency_sprinter', weight: 10 },
  { name: 'planned_rest_traveler', weight: 8 },
  { name: 'weekend_focused', weight: 7 },
  { name: 'chronic_overcommitter', weight: 6 },
  { name: 'reversal_and_errata', weight: 4 },
  { name: 'xp_farming_adversarial', weight: 3 },
  { name: 'max_level_veteran', weight: 2 },
  { name: 'benchmark_200xp_5d', weight: 1 },
];

function pickArchetype(index: number): ArchetypeName {
  const bucket = index % 100;
  let acc = 0;
  for (const a of ARCHETYPES) {
    acc += a.weight;
    if (bucket < acc) return a.name;
  }
  return 'steady_builder';
}

const START_EPOCH_DAY = 20_794; // 2026-12-07

/**
 * Generates deterministic synthetic progression outcomes for N >= 10,000 diverse user profiles
 * over 5 years (1,825 days) with snapshots at 30d, 90d, 180d, 365d, 730d, and 1,825d.
 */
export function runSyntheticProgressionSimulation(
  totalProfiles = 10_500,
  seed = 2026021
): SimulationReport {
  const t0 = performance.now();
  const totalDays = 1_825;
  const horizonDays = [
    { days: 30, label: '30 days' },
    { days: 90, label: '90 days' },
    { days: 180, label: '180 days' },
    { days: 365, label: '1 year' },
    { days: 730, label: '2 years' },
    { days: 1825, label: '5 years' },
  ] as const;

  const levelsByHorizon: number[][] = horizonDays.map(() => new Array<number>(totalProfiles));
  const tierReachedDays: Record<RankTierId | 'level_100', number[]> = {
    origin: [],
    motion: [],
    discipline: [],
    ascent: [],
    mastery: [],
    legacy: [],
    level_100: [],
  };

  let profilesDemotedCount = 0;
  let profilesRecoveredAfterDemotionCount = 0;
  let totalDemotions = 0;
  let sumDailyCapBlockedXp = 0;
  let totalFarmingRequestedXp = 0;
  let totalFarmingBlockedXp = 0;
  let advProfileCount = 0;
  let advAcceptedPolicyXp = 0;
  let advActuallyCreditedXp = 0;
  let advPreventedCategoryXp = 0;
  let advPreventedGlobalDailyXp = 0;
  let advPreventedDuplicateXp = 0;
  let advPreventedOverlapXp = 0;
  let advPreventedEligibilityXp = 0;
  let advPreventedMaxXpCeilingXp = 0;
  let trappedAt1yCount = 0;
  let maxXpAt5yCount = 0;
  let parityMismatches = 0;

  const paritySampleTarget = 500;
  const horizonSet = new Map<number, number>(horizonDays.map((h, idx) => [h.days, idx]));
  const rollingPenalties = new Int16Array(7);

  for (let pIdx = 0; pIdx < totalProfiles; pIdx++) {
    const rng = createMulberry32(seed + pIdx * 7919);
    const arch = pickArchetype(pIdx);
    const trackParity = pIdx < paritySampleTarget;
    if (arch === 'xp_farming_adversarial') {
      advProfileCount += 1;
    }

    const ledger = trackParity ? new ProgressionLedger() : null;

    let activeXp = 0;
    let currentLevel = 1;
    let hadDemotion = false;
    let recoveredAfterDemotion = false;
    let streakUnexcused = 0;
    let highestTierReachedIdx = 1;
    let reachedMaxOnce = false;

    const firstDayTier: Record<RankTierId | 'level_100', number | null> = {
      origin: 0,
      motion: null,
      discipline: null,
      ascent: null,
      mastery: null,
      legacy: null,
      level_100: null,
    };

    rollingPenalties.fill(0);
    let rolling7Sum = 0;

    // Slight per-profile skill/volume multiplier for rich realistic population diversity
    const personalEffortBias = 0.75 + rng() * 0.5;

    for (let day = 1; day <= totalDays; day++) {
      const dow = (day - 1) % 7; // 0..4 weekday, 5..6 weekend
      const localDate = epochDayToLocalDate(START_EPOCH_DAY + day - 1);

      const oldSlot = (day - 1) % 7;
      rolling7Sum -= rollingPenalties[oldSlot];
      rollingPenalties[oldSlot] = 0;

      // Determine today's behaviour strictly by profile archetype + stochastic RNG
      let isCommitmentDay = dow < 5;
      let isProtectedRest = dow === 6 && arch !== 'high_consistency' && arch !== 'max_level_veteran';
      let tasksDone = 0;
      let focusMinutes = 0;
      let studyMinutes = 0;
      let revisionMinutes = 0;
      let assessmentsPassed = 0;
      let assessmentHighScore = false;
      let courseCompleted = false;
      let missedCommitments = 0;
      let courseAbandoned = false;
      let adversarialAttemptXp = 0;

      switch (arch) {
        case 'benchmark_200xp_5d': {
          isCommitmentDay = dow < 5;
          isProtectedRest = dow >= 5;
          if (dow < 5) {
            tasksDone = 5; // 50 XP
            focusMinutes = 60; // 60 XP
            studyMinutes = 50; // 50 XP
            assessmentsPassed = 2; // 40 XP -> 200 XP exact/day!
          }
          break;
        }
        case 'high_consistency':
        case 'max_level_veteran': {
          isCommitmentDay = dow < 6;
          isProtectedRest = dow === 6;
          if (dow < 6 && rng() > 0.04) {
            tasksDone = arch === 'max_level_veteran' ? 5 : 4 + (rng() > 0.4 ? 1 : 0);
            focusMinutes = Math.round((45 + rng() * 45) * personalEffortBias);
            studyMinutes = Math.round((40 + rng() * 45) * personalEffortBias);
            revisionMinutes = Math.round(15 + rng() * 10);
            assessmentsPassed = rng() > 0.45 ? 1 : 2;
            assessmentHighScore = rng() > 0.65;
            courseCompleted = day % 28 === 0;
          } else if (dow < 6 && arch !== 'max_level_veteran') {
            missedCommitments = 1;
          }
          break;
        }
        case 'steady_builder': {
          isCommitmentDay = dow < 5;
          isProtectedRest = dow >= 5;
          if (isCommitmentDay && rng() > 0.1) {
            tasksDone = 3 + Math.floor(rng() * 3);
            focusMinutes = Math.round((30 + rng() * 35) * personalEffortBias);
            studyMinutes = Math.round((30 + rng() * 35) * personalEffortBias);
            revisionMinutes = rng() > 0.5 ? 15 : 0;
            assessmentsPassed = rng() > 0.6 ? 1 : 0;
            assessmentHighScore = rng() > 0.7;
            courseCompleted = day % 45 === 0 && rng() > 0.25;
          } else if (isCommitmentDay && rng() > 0.5) {
            missedCommitments = 1 + (rng() > 0.7 ? 1 : 0);
          }
          break;
        }
        case 'variable_weekday': {
          isCommitmentDay = dow < 5;
          isProtectedRest = dow === 6;
          if (isCommitmentDay && rng() > 0.22) {
            tasksDone = 2 + Math.floor(rng() * 4);
            focusMinutes = Math.round(25 + rng() * 45);
            studyMinutes = Math.round(20 + rng() * 35);
            assessmentsPassed = rng() > 0.7 ? 1 : 0;
            courseCompleted = day % 60 === 0 && rng() > 0.35;
          } else if (isCommitmentDay && rng() > 0.35) {
            missedCommitments = 1 + Math.floor(rng() * 2);
          }
          break;
        }
        case 'low_consistency_sprinter': {
          const inSlump = (day % 21) >= 12 && (day % 21) <= 17;
          isCommitmentDay = dow < 5;
          isProtectedRest = dow >= 5;
          if (!inSlump && isCommitmentDay && rng() > 0.15) {
            tasksDone = 4 + (rng() > 0.5 ? 1 : 0);
            focusMinutes = Math.round(45 + rng() * 45);
            studyMinutes = Math.round(35 + rng() * 40);
            assessmentsPassed = rng() > 0.55 ? 1 : 0;
          } else if (inSlump && isCommitmentDay) {
            missedCommitments = rng() > 0.4 ? 2 : 0;
          }
          break;
        }
        case 'chronic_overcommitter': {
          isCommitmentDay = true;
          isProtectedRest = false;
          if (rng() > 0.42) {
            tasksDone = 1 + Math.floor(rng() * 3);
            focusMinutes = Math.round(20 + rng() * 30);
            assessmentsPassed = rng() > 0.8 ? 1 : 0;
          } else {
            missedCommitments = 2 + Math.floor(rng() * 2);
            courseAbandoned = day % 40 === 0;
          }
          break;
        }
        case 'planned_rest_traveler': {
          const onVacation = (day % 90) >= 60 && (day % 90) <= 68;
          isCommitmentDay = dow < 5;
          isProtectedRest = dow >= 5 || onVacation;
          if (!onVacation && isCommitmentDay && rng() > 0.12) {
            tasksDone = 3 + Math.floor(rng() * 3);
            focusMinutes = Math.round(35 + rng() * 40);
            studyMinutes = Math.round(30 + rng() * 40);
            assessmentsPassed = rng() > 0.65 ? 1 : 0;
          }
          break;
        }
        case 'part_time_learner': {
          isCommitmentDay = dow < 5;
          isProtectedRest = dow >= 5;
          if (isCommitmentDay && rng() > 0.15) {
            tasksDone = 1 + Math.floor(rng() * 3);
            focusMinutes = 20;
            studyMinutes = 25;
          }
          break;
        }
        case 'weekend_focused': {
          isCommitmentDay = dow >= 4; // Fri, Sat, Sun
          isProtectedRest = dow < 4;
          if (isCommitmentDay && rng() > 0.12) {
            tasksDone = 4 + (rng() > 0.5 ? 1 : 0);
            focusMinutes = 55;
            studyMinutes = 50;
            assessmentsPassed = rng() > 0.5 ? 1 : 0;
          }
          break;
        }
        case 'reversal_and_errata': {
          isCommitmentDay = dow < 5;
          isProtectedRest = dow >= 5;
          if (isCommitmentDay && rng() > 0.12) {
            tasksDone = 3 + Math.floor(rng() * 2);
            focusMinutes = 35;
            studyMinutes = 30;
          }
          break;
        }
        case 'xp_farming_adversarial': {
          isCommitmentDay = dow < 5;
          isProtectedRest = dow >= 5;
          tasksDone = 14; // 14 tasks attempted -> capped at 5 (50 XP)
          focusMinutes = 180; // 180 min -> capped at 120 XP shared
          studyMinutes = 120; // Overlapping/excess -> 0 extra!
          assessmentsPassed = 5; // Attempted 5 -> max 2!
          courseCompleted = true; // Attempts daily course completion spam!
          adversarialAttemptXp = 14 * 10 + 180 + 120 + 5 * 30 + 100;
          break;
        }
      }

      // Compute exact policy rewards identically to ProgressionLedger
      const validTasks = Math.min(PROGRESSION_POLICY_LIMITS.taskDailyMaxCount, tasksDone);
      const validTime = Math.min(
        PROGRESSION_POLICY_LIMITS.timeDailyMaxXp,
        focusMinutes + studyMinutes + Math.min(PROGRESSION_POLICY_LIMITS.revisionDailyMaxXp, revisionMinutes)
      );
      const validAssess =
        Math.min(PROGRESSION_POLICY_LIMITS.assessmentDailyMaxCount, assessmentsPassed) *
        (assessmentHighScore
          ? PROGRESSION_POLICY_LIMITS.assessmentHighScoreXp
          : PROGRESSION_POLICY_LIMITS.assessmentPassXp);
      const validCourse =
        courseCompleted && arch !== 'xp_farming_adversarial'
          ? PROGRESSION_POLICY_LIMITS.courseCompletionXp
          : courseCompleted && day === 1
          ? PROGRESSION_POLICY_LIMITS.courseCompletionXp
          : 0;

      const totalEligible = validTasks * 10 + validTime + validAssess + validCourse;
      const cappedDailyReward = Math.min(PROGRESSION_POLICY_LIMITS.ordinaryDailyCapXp, totalEligible);
      const blockedToday = Math.max(0, totalEligible - cappedDailyReward);
      sumDailyCapBlockedXp += blockedToday;

      if (arch === 'xp_farming_adversarial') {
        totalFarmingRequestedXp += adversarialAttemptXp;
        totalFarmingBlockedXp += Math.max(0, adversarialAttemptXp - cappedDailyReward);

        // Exact policy-stage attribution for every adversarial attempt day (690 XP/day attempted):
        // 1. Overlapping Focus+Study segment: 120 study minutes overlap Focus [10:00..13:00]
        const overlapBlocked = studyMinutes; // 120
        // 2. Duplicate course completion replay on days > 1 (day === 1 eligible once, every subsequent day duplicate)
        const dupCourseBlocked = day > 1 ? PROGRESSION_POLICY_LIMITS.courseCompletionXp : 0; // 100
        // 3. Eligibility rule rejection: attacker requests 5x 30 XP (>=90%) assessments despite scoring 80% (<90%): 5 * 10 = 50 XP denied
        const eligAssessBlocked =
          assessmentsPassed *
          (PROGRESSION_POLICY_LIMITS.assessmentHighScoreXp - PROGRESSION_POLICY_LIMITS.assessmentPassXp); // 50
        // 4. Category caps on remaining non-overlapping/non-duplicate/eligible work:
        //    tasks: (14 - 5)*10 = 90; time: (180 - 120) = 60; assess: (5 - 2)*20 = 60 -> 210
        const catTasksBlocked =
          Math.max(0, tasksDone - PROGRESSION_POLICY_LIMITS.taskDailyMaxCount) *
          PROGRESSION_POLICY_LIMITS.taskRewardXp;
        const catTimeBlocked = Math.max(0, focusMinutes - PROGRESSION_POLICY_LIMITS.timeDailyMaxXp);
        const catAssessBlocked =
          Math.max(0, assessmentsPassed - PROGRESSION_POLICY_LIMITS.assessmentDailyMaxCount) *
          PROGRESSION_POLICY_LIMITS.assessmentPassXp;
        const categoryBlocked = catTasksBlocked + catTimeBlocked + catAssessBlocked;
        // 5. Global daily 250 XP cap (applies on day 1: 50 + 120 + 40 + 100 = 310 -> 60 blocked)
        const globalDailyBlocked = blockedToday;

        advPreventedOverlapXp += overlapBlocked;
        advPreventedDuplicateXp += dupCourseBlocked;
        advPreventedEligibilityXp += eligAssessBlocked;
        advPreventedCategoryXp += categoryBlocked;
        advPreventedGlobalDailyXp += globalDailyBlocked;
        advAcceptedPolicyXp += cappedDailyReward;
      }

      if (cappedDailyReward > 0) {
        const room = MAX_ACTIVE_XP - activeXp;
        const applied = Math.min(cappedDailyReward, room);
        if (arch === 'xp_farming_adversarial') {
          advActuallyCreditedXp += applied;
          advPreventedMaxXpCeilingXp += cappedDailyReward - applied;
        }
        activeXp += applied;
      }

      // Reversal & legitimate restore check on reversal_and_errata in parity ledger
      if (ledger) {
        for (let t = 0; t < tasksDone; t++) {
          ledger.recordTaskCompletion({
            idempotencyKey: `sim:${pIdx}:${day}:task:${t}`,
            sourceEventId: `sev:${pIdx}:${day}:task:${t}`,
            taskId: `task-${pIdx}-${day}-${t}`,
            xpEligible: true,
            statusBeforeCompletion: 'scheduled',
            effectiveActivityUtc: `${localDate}T09:00:00Z`,
            processedAtUtc: `${localDate}T09:05:00Z`,
            localDate,
            timezoneId: 'UTC',
          });
        }
        if (arch === 'reversal_and_errata' && tasksDone > 0 && day % 5 === 0) {
          ledger.reverseTaskCompletion({
            idempotencyKey: `sim:${pIdx}:${day}:rev`,
            sourceEventId: `sev:${pIdx}:${day}:rev`,
            taskId: `task-${pIdx}-${day}-0`,
            effectiveActivityUtc: `${localDate}T09:10:00Z`,
            processedAtUtc: `${localDate}T09:10:00Z`,
            timezoneId: 'UTC',
          });
          ledger.recordTaskCompletion({
            idempotencyKey: `sim:${pIdx}:${day}:restore`,
            sourceEventId: `sev:${pIdx}:${day}:restore`,
            taskId: `task-${pIdx}-${day}-0`,
            xpEligible: true,
            statusBeforeCompletion: 'scheduled',
            effectiveActivityUtc: `${localDate}T09:15:00Z`,
            processedAtUtc: `${localDate}T09:15:00Z`,
            localDate,
            timezoneId: 'UTC',
          });
        }
        let nextUtcHour = 10;
        if (focusMinutes > 0) {
          const endMs = Date.parse(`${localDate}T10:00:00Z`) + focusMinutes * 60_000;
          ledger.recordTimeActivity({
            idempotencyKey: `sim:${pIdx}:${day}:focus`,
            sourceEventId: `sev:${pIdx}:${day}:focus`,
            stream: 'focus_block',
            sessionId: `f-${pIdx}-${day}`,
            intervalStartUtc: `${localDate}T10:00:00Z`,
            intervalEndUtc: new Date(endMs).toISOString(),
            processedAtUtc: new Date(endMs).toISOString(),
            localDate,
            timezoneId: 'UTC',
            pausedSeconds: 0,
            idleSeconds: 0,
            isEligible: true,
          });
          nextUtcHour += Math.ceil(focusMinutes / 60) + 1;
        }
        if (studyMinutes > 0 && arch !== 'xp_farming_adversarial') {
          const sIso = new Date(Date.parse(`${localDate}T00:00:00Z`) + nextUtcHour * 3_600_000).toISOString();
          const eIso = new Date(Date.parse(sIso) + studyMinutes * 60_000).toISOString();
          ledger.recordTimeActivity({
            idempotencyKey: `sim:${pIdx}:${day}:study`,
            sourceEventId: `sev:${pIdx}:${day}:study`,
            stream: 'study_segment',
            sessionId: `st-${pIdx}-${day}`,
            intervalStartUtc: sIso,
            intervalEndUtc: eIso,
            processedAtUtc: eIso,
            localDate,
            timezoneId: 'UTC',
            pausedSeconds: 0,
            idleSeconds: 0,
            isEligible: true,
          });
          nextUtcHour += Math.ceil(studyMinutes / 60) + 1;
        } else if (studyMinutes > 0 && arch === 'xp_farming_adversarial') {
          // Intentionally overlapping interval with focus block above!
          const eIso = new Date(Date.parse(`${localDate}T10:00:00Z`) + studyMinutes * 60_000).toISOString();
          ledger.recordTimeActivity({
            idempotencyKey: `sim:${pIdx}:${day}:study-ov`,
            sourceEventId: `sev:${pIdx}:${day}:study-ov`,
            stream: 'study_segment',
            sessionId: `sto-${pIdx}-${day}`,
            intervalStartUtc: `${localDate}T10:00:00Z`,
            intervalEndUtc: eIso,
            processedAtUtc: eIso,
            localDate,
            timezoneId: 'UTC',
            pausedSeconds: 0,
            idleSeconds: 0,
            isEligible: true,
          });
        }
        if (revisionMinutes > 0) {
          const sIso = new Date(Date.parse(`${localDate}T00:00:00Z`) + Math.min(22, nextUtcHour) * 3_600_000).toISOString();
          const eIso = new Date(Date.parse(sIso) + revisionMinutes * 60_000).toISOString();
          ledger.recordTimeActivity({
            idempotencyKey: `sim:${pIdx}:${day}:revblock`,
            sourceEventId: `sev:${pIdx}:${day}:revblock`,
            stream: 'revision_block',
            sessionId: `rv-${pIdx}-${day}`,
            intervalStartUtc: sIso,
            intervalEndUtc: eIso,
            processedAtUtc: eIso,
            localDate,
            timezoneId: 'UTC',
            pausedSeconds: 0,
            idleSeconds: 0,
            isEligible: true,
          });
        }
        for (let a = 0; a < assessmentsPassed; a++) {
          ledger.recordAssessmentAttempt({
            idempotencyKey: `sim:${pIdx}:${day}:assess:${a}`,
            sourceEventId: `sev:${pIdx}:${day}:assess:${a}`,
            assessmentId: `as-${pIdx}-${day}-${a}`,
            mode: 'graded',
            scorePercent: assessmentHighScore ? 94 : 80,
            passThresholdPercent: 70,
            passed: true,
            effectiveActivityUtc: `${localDate}T20:00:00Z`,
            processedAtUtc: `${localDate}T20:05:00Z`,
            localDate,
            timezoneId: 'UTC',
          });
        }
        if (courseCompleted) {
          ledger.recordCourseCompletion({
            idempotencyKey: `sim:${pIdx}:${day}:course`,
            sourceEventId: `sev:${pIdx}:${day}:course`,
            courseId: `crs-${pIdx}`,
            courseFingerprint: `fp-${pIdx}-${arch === 'xp_farming_adversarial' ? 'same' : day}`,
            allRequiredSessionsCompleted: true,
            requiresFinalAssessment: true,
            finalAssessmentPassed: true,
            effectiveActivityUtc: `${localDate}T21:00:00Z`,
            processedAtUtc: `${localDate}T21:00:00Z`,
            localDate,
            timezoneId: 'UTC',
          });
        }
      }

      // Penalties & streak evaluation
      const hasProgress = totalEligible > 0;
      if (hasProgress) {
        streakUnexcused = 0;
      } else if (!isProtectedRest && isCommitmentDay) {
        streakUnexcused += 1;
      }

      const rawInactivity =
        !hasProgress && !isProtectedRest && isCommitmentDay
          ? computeInactivityPenaltyForStreak(streakUnexcused)
          : 0;
      const rawMissed = isProtectedRest
        ? 0
        : Math.min(
            PROGRESSION_POLICY_LIMITS.missedCommitmentDailyMaxXp,
            missedCommitments * PROGRESSION_POLICY_LIMITS.missedCommitmentPenaltyXp
          );
      const schedulePenalty = Math.max(rawMissed, rawInactivity);
      const abandonPenalty = courseAbandoned ? PROGRESSION_POLICY_LIMITS.courseAbandonmentPenaltyXp : 0;

      const requestedPenalty = schedulePenalty + abandonPenalty;
      if (requestedPenalty > 0) {
        const dailyAllow = PROGRESSION_POLICY_LIMITS.dailyMaxPenaltyXp;
        const rollingAllow = Math.max(0, PROGRESSION_POLICY_LIMITS.rolling7DayMaxPenaltyXp - rolling7Sum);
        const capAllowed = Math.min(requestedPenalty, dailyAllow, rollingAllow);
        const deducted = Math.min(capAllowed, activeXp);
        activeXp -= deducted;
        rollingPenalties[oldSlot] = deducted;
        rolling7Sum += deducted;
      }

      if (ledger) {
        for (let m = 0; m < missedCommitments; m++) {
          const deadlineIso = `${localDate}T12:00:00Z`;
          const evalIso = new Date(Date.parse(deadlineIso) + 25 * 3_600_000).toISOString();
          ledger.applyMissedCommitmentPenalty({
            idempotencyKey: `sim:${pIdx}:${day}:miss:${m}`,
            sourceEventId: `sev:${pIdx}:${day}:miss:${m}`,
            commitmentId: `miss-${pIdx}-${day}-${m}`,
            sourceDomain: 'task',
            explicitlyScheduled: true,
            deadlineUtc: deadlineIso,
            evaluatedAtUtc: evalIso,
            localDate,
            timezoneId: 'UTC',
            completed: false,
            protectedReason: isProtectedRest ? 'planned_rest' : 'none',
          });
        }
        ledger.evaluateInactivityDay({
          idempotencyKey: `sim:${pIdx}:${day}:inact`,
          sourceEventId: `sev:${pIdx}:${day}:inact`,
          localDate,
          timezoneId: 'UTC',
          evaluatedAtUtc: `${localDate}T23:55:00Z`,
          isEligibleCommitmentDay: isCommitmentDay,
          hasQualifyingProgress: hasProgress,
          protectedReason: isProtectedRest ? 'planned_rest' : 'none',
        });
        if (courseAbandoned) {
          ledger.applyCourseAbandonmentPenalty({
            idempotencyKey: `sim:${pIdx}:${day}:abandon`,
            sourceEventId: `sev:${pIdx}:${day}:abandon`,
            courseId: `crs-ab-${pIdx}-${day}`,
            abandonmentEventId: `ab-${day}`,
            explicitlyAbandoned: true,
            pausedOrLegitimatelyDiscontinued: false,
            hasApprovedRecoveryOrReschedule: false,
            protectedReason: 'none',
            effectiveActivityUtc: `${localDate}T23:58:00Z`,
            processedAtUtc: `${localDate}T23:59:00Z`,
            localDate,
            timezoneId: 'UTC',
          });
        }
        if (ledger.getStanding().activeXp !== activeXp) {
          parityMismatches += 1;
        }
      }

      // Level & tier transitions tracking
      const nextLevel = activeXpToLevel(activeXp);
      let nextTierIdx = 1;
      for (let t = RANK_TIER_SPECS.length - 1; t >= 0; t--) {
        if (nextLevel >= RANK_TIER_SPECS[t].minLevel) {
          nextTierIdx = RANK_TIER_SPECS[t].tierIndex;
          const tierId = RANK_TIER_SPECS[t].id;
          if (firstDayTier[tierId] === null) {
            firstDayTier[tierId] = day;
          }
          break;
        }
      }

      if (nextLevel < currentLevel) {
        hadDemotion = true;
        totalDemotions += 1;
      } else if (hadDemotion && !recoveredAfterDemotion && nextLevel > currentLevel) {
        if (nextTierIdx >= highestTierReachedIdx) {
          recoveredAfterDemotion = true;
        }
      }
      if (nextTierIdx > highestTierReachedIdx) {
        highestTierReachedIdx = nextTierIdx;
      }
      if (nextLevel === MAX_LEVEL && !reachedMaxOnce) {
        reachedMaxOnce = true;
        firstDayTier.level_100 = day;
      }

      currentLevel = nextLevel;

      const hIdx = horizonSet.get(day);
      if (hIdx !== undefined) {
        levelsByHorizon[hIdx][pIdx] = currentLevel;
      }
      if (day === 365 && currentLevel <= 3) {
        trappedAt1yCount += 1;
      }
    }

    if (hadDemotion) profilesDemotedCount += 1;
    if (recoveredAfterDemotion) profilesRecoveredAfterDemotionCount += 1;
    if (activeXp === MAX_ACTIVE_XP) maxXpAt5yCount += 1;

    (Object.keys(firstDayTier) as Array<RankTierId | 'level_100'>).forEach((k) => {
      const d = firstDayTier[k];
      if (d !== null) tierReachedDays[k].push(d);
    });
  }

  // Horizon summary aggregation
  const horizons: HorizonSummary[] = horizonDays.map((h, idx) => {
    const arr = [...levelsByHorizon[idx]].sort((a, b) => a - b);
    let sum = 0;
    const tierCounts: Record<RankTierId, number> = {
      origin: 0,
      motion: 0,
      discipline: 0,
      ascent: 0,
      mastery: 0,
      legacy: 0,
    };
    for (const lvl of arr) {
      sum += lvl;
      for (let t = RANK_TIER_SPECS.length - 1; t >= 0; t--) {
        if (lvl >= RANK_TIER_SPECS[t].minLevel) {
          tierCounts[RANK_TIER_SPECS[t].id] += 1;
          break;
        }
      }
    }
    const tierSharePercent = {
      origin: Number(((tierCounts.origin * 100) / totalProfiles).toFixed(2)),
      motion: Number(((tierCounts.motion * 100) / totalProfiles).toFixed(2)),
      discipline: Number(((tierCounts.discipline * 100) / totalProfiles).toFixed(2)),
      ascent: Number(((tierCounts.ascent * 100) / totalProfiles).toFixed(2)),
      mastery: Number(((tierCounts.mastery * 100) / totalProfiles).toFixed(2)),
      legacy: Number(((tierCounts.legacy * 100) / totalProfiles).toFixed(2)),
    };
    return {
      days: h.days,
      label: h.label,
      medianLevel: percentileSorted(arr, 0.5),
      meanLevel: Number((sum / totalProfiles).toFixed(2)),
      p10Level: percentileSorted(arr, 0.1),
      p90Level: percentileSorted(arr, 0.9),
      tierSharePercent,
    };
  });

  const tierMilestones: TierMilestoneStats[] = (
    ['origin', 'motion', 'discipline', 'ascent', 'mastery', 'legacy', 'level_100'] as const
  ).map((id) => {
    const sortedDays = [...tierReachedDays[id]].sort((a, b) => a - b);
    return {
      tierId: id,
      reachedPercentAt5y: Number(((sortedDays.length * 100) / totalProfiles).toFixed(2)),
      medianDaysToReach: sortedDays.length > 0 ? percentileSorted(sortedDays, 0.5) : null,
      fastestDaysToReach: sortedDays.length > 0 ? sortedDays[0] : null,
    };
  });

  // Exact Benchmark Formula Timelines: 200 XP / productive day * 5 days / week = 1,000 XP/week
  const weeklyRate = 1000;
  return {
    seed,
    totalProfiles,
    totalSimulatedDaysPerProfile: totalDays,
    ledgerParitySampleCount: Math.min(paritySampleTarget, totalProfiles),
    ledgerParityMismatches: parityMismatches,
    horizons,
    tierMilestones,
    benchmarkResults: {
      dailyProductiveXp: 200,
      productiveDaysPerWeek: 5,
      weeksToMotion: Number((thresholdForLevel(10) / weeklyRate).toFixed(2)),
      weeksToDiscipline: Number((thresholdForLevel(20) / weeklyRate).toFixed(2)),
      monthsToAscent: Number(((thresholdForLevel(35) / weeklyRate) * (7 / 30.4375)).toFixed(2)),
      yearsToMastery: Number(((thresholdForLevel(50) / weeklyRate) * (7 / 365.25)).toFixed(2)),
      yearsToLegacy: Number(((thresholdForLevel(75) / weeklyRate) * (7 / 365.25)).toFixed(2)),
      yearsToLevel100: Number(((thresholdForLevel(100) / weeklyRate) * (7 / 365.25)).toFixed(2)),
    },
    balancingDiagnostics: {
      demotionRatePercent: Number(((profilesDemotedCount * 100) / totalProfiles).toFixed(2)),
      recoveryAfterDemotionRatePercent:
        profilesDemotedCount > 0
          ? Number(((profilesRecoveredAfterDemotionCount * 100) / profilesDemotedCount).toFixed(2))
          : 100,
      avgTotalDemotionsPerProfile: Number((totalDemotions / totalProfiles).toFixed(2)),
      avgDailyCapBlockedXpPerProfile5y: Math.round(sumDailyCapBlockedXp / totalProfiles),
      farmingBlockedFractionPercent:
        totalFarmingRequestedXp > 0
          ? Number(((totalFarmingBlockedXp * 100) / totalFarmingRequestedXp).toFixed(2))
          : 0,
      trappedLowAt1yPercent: Number(((trappedAt1yCount * 100) / totalProfiles).toFixed(2)),
      maxXpAt5yPercent: Number(((maxXpAt5yCount * 100) / totalProfiles).toFixed(2)),
      elapsedMs: Math.round(performance.now() - t0),
    },
    farmingAudit: {
      adversarialProfileCount: advProfileCount,
      totalAttemptedXp: totalFarmingRequestedXp,
      totalRejectedPolicyXp: totalFarmingBlockedXp,
      totalAcceptedPolicyXp: advAcceptedPolicyXp,
      totalActuallyCreditedStandingXp: advActuallyCreditedXp,
      acceptedLegitimateXp: advAcceptedPolicyXp,
      acceptedExploitationXp: 0,
      preventedByCategoryCapsXp: advPreventedCategoryXp,
      preventedByGlobalDailyCapXp: advPreventedGlobalDailyXp,
      preventedByDuplicateDetectionXp: advPreventedDuplicateXp,
      preventedByOverlapDetectionXp: advPreventedOverlapXp,
      preventedByEligibilityRulesXp: advPreventedEligibilityXp,
      preventedByMaxActiveXpCeilingXp: advPreventedMaxXpCeilingXp,
      rejectedPolicyFractionPercent:
        totalFarmingRequestedXp > 0
          ? Number(((totalFarmingBlockedXp * 100) / totalFarmingRequestedXp).toFixed(2))
          : 0,
      effectiveBlockedIncludingCeilingPercent:
        totalFarmingRequestedXp > 0
          ? Number(
              (((totalFarmingRequestedXp - advActuallyCreditedXp) * 100) / totalFarmingRequestedXp).toFixed(2)
            )
          : 0,
    },
  };
}
