import type {
  AuthoritativeLevelSnapshot,
  LevelThresholdEntry,
  ProgressionPolicyVersion,
  RankTierId,
  RankTierSpec,
} from '@me/contracts';

export const PROGRESSION_POLICY_VERSION: ProgressionPolicyVersion = '2026.02.1';

export const MIN_LEVEL = 1;
export const MAX_LEVEL = 100;
export const MIN_ACTIVE_XP = 0;
export const MAX_ACTIVE_XP = 205_920; // T(100) = 100*(99) + 20*(99^2)

/**
 * Six authoritative rank tiers mapped strictly to level ranges and minimum cumulative XP.
 * Presentation colours remain strictly separated inside the presentation token layer.
 */
export const RANK_TIER_SPECS: readonly RankTierSpec[] = [
  { tierIndex: 1, id: 'origin', name: 'Origin', minLevel: 1, maxLevel: 9, minCumulativeXp: 0 },
  { tierIndex: 2, id: 'motion', name: 'Motion', minLevel: 10, maxLevel: 19, minCumulativeXp: 2_520 },
  { tierIndex: 3, id: 'discipline', name: 'Discipline', minLevel: 20, maxLevel: 34, minCumulativeXp: 9_120 },
  { tierIndex: 4, id: 'ascent', name: 'Ascent', minLevel: 35, maxLevel: 49, minCumulativeXp: 26_520 },
  { tierIndex: 5, id: 'mastery', name: 'Mastery', minLevel: 50, maxLevel: 74, minCumulativeXp: 52_920 },
  { tierIndex: 6, id: 'legacy', name: 'Legacy', minLevel: 75, maxLevel: 100, minCumulativeXp: 116_920 },
] as const;

/**
 * Authoritative cumulative XP threshold formula:
 * T(L) = 100 * (L - 1) + 20 * (L - 1)^2
 * Uses strict integer arithmetic for L in [1..100].
 */
export function thresholdForLevel(level: number): number {
  if (!Number.isInteger(level) || level < MIN_LEVEL || level > MAX_LEVEL) {
    throw new RangeError(`Level must be an integer between ${MIN_LEVEL} and ${MAX_LEVEL}; got ${level}`);
  }
  const offset = level - 1;
  return 100 * offset + 20 * offset * offset;
}

/**
 * Clamp any numeric value to valid integer active XP bounds [0, 205920].
 */
export function clampActiveXp(xp: number): number {
  if (!Number.isFinite(xp)) return MIN_ACTIVE_XP;
  const truncated = Math.trunc(xp);
  if (truncated < MIN_ACTIVE_XP) return MIN_ACTIVE_XP;
  if (truncated > MAX_ACTIVE_XP) return MAX_ACTIVE_XP;
  return truncated;
}

/**
 * Derive authoritative RankTierSpec from an integer level in [1..100].
 */
export function levelToTier(level: number): RankTierSpec {
  if (!Number.isInteger(level) || level < MIN_LEVEL || level > MAX_LEVEL) {
    throw new RangeError(`Level must be an integer between ${MIN_LEVEL} and ${MAX_LEVEL}; got ${level}`);
  }
  for (let i = RANK_TIER_SPECS.length - 1; i >= 0; i--) {
    const tier = RANK_TIER_SPECS[i];
    if (level >= tier.minLevel && level <= tier.maxLevel) {
      return tier;
    }
  }
  return RANK_TIER_SPECS[0];
}

export function getTierSpecById(tierId: RankTierId): RankTierSpec {
  const found = RANK_TIER_SPECS.find((t) => t.id === tierId);
  if (!found) {
    throw new Error(`Unknown RankTierId: ${tierId}`);
  }
  return found;
}

/**
 * Generate the authoritative 100-level threshold table directly from thresholdForLevel().
 */
export function computeAllLevelThresholds(): LevelThresholdEntry[] {
  const table: LevelThresholdEntry[] = [];
  for (let level = MIN_LEVEL; level <= MAX_LEVEL; level++) {
    const cumulativeXp = thresholdForLevel(level);
    const nextXp = level < MAX_LEVEL ? thresholdForLevel(level + 1) : cumulativeXp;
    const tier = levelToTier(level);
    table.push({
      level,
      cumulativeXp,
      xpToNextLevel: level < MAX_LEVEL ? nextXp - cumulativeXp : 0,
      tierId: tier.id,
      tierIndex: tier.tierIndex,
    });
  }
  return table;
}

/**
 * Authoritative active level lookup for any active XP value.
 * Uses exact integer binary search against thresholdForLevel() with zero float drift.
 */
export function activeXpToLevel(rawXp: number): number {
  const xp = clampActiveXp(rawXp);
  let low = MIN_LEVEL;
  let high = MAX_LEVEL;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (thresholdForLevel(mid) <= xp) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return low;
}

/**
 * Full deterministic level, tier, and next-level progress snapshot from active XP.
 * Prevents division-by-zero and invalid next-level targets at Level 100.
 */
export function xpToLevelSnapshot(rawXp: number): AuthoritativeLevelSnapshot {
  const activeXp = clampActiveXp(rawXp);
  const level = activeXpToLevel(activeXp);
  const tier = levelToTier(level);
  const currentLevelMinXp = thresholdForLevel(level);
  const isMaxLevel = level === MAX_LEVEL;

  if (isMaxLevel) {
    return {
      level: MAX_LEVEL,
      activeXp,
      tierId: tier.id,
      tierIndex: tier.tierIndex,
      currentLevelMinXp,
      nextLevelMinXp: null,
      xpIntoCurrentLevel: 0,
      xpRequiredForNextLevel: 0,
      progressPercent: 100,
      isMaxLevel: true,
    };
  }

  const nextLevelMinXp = thresholdForLevel(level + 1);
  const xpRequiredForNextLevel = nextLevelMinXp - currentLevelMinXp;
  const xpIntoCurrentLevel = activeXp - currentLevelMinXp;
  const rawPct = Math.floor((xpIntoCurrentLevel * 100) / xpRequiredForNextLevel);
  const progressPercent = Math.max(0, Math.min(100, rawPct));

  return {
    level,
    activeXp,
    tierId: tier.id,
    tierIndex: tier.tierIndex,
    currentLevelMinXp,
    nextLevelMinXp,
    xpIntoCurrentLevel,
    xpRequiredForNextLevel,
    progressPercent,
    isMaxLevel: false,
  };
}

export interface ExhaustiveValidationReport {
  checkedXpCount: number;
  levelsChecked: number;
  referenceThresholdsVerified: boolean;
  allThresholdsStrictlyIncreasing: boolean;
  allTiersVerified: boolean;
  maxLevelSafe: boolean;
  discrepancies: string[];
}

/**
 * Exhaustively verifies every integer active XP from 0 through 205,920 (205,921 values)
 * and all 100 level + 6 tier invariants against the authoritative formula.
 */
export function runExhaustiveMathValidation(): ExhaustiveValidationReport {
  const discrepancies: string[] = [];
  const table = computeAllLevelThresholds();

  const expectedRefs: Array<[number, number]> = [
    [1, 0],
    [10, 2_520],
    [20, 9_120],
    [35, 26_520],
    [50, 52_920],
    [75, 116_920],
    [100, 205_920],
  ];

  let referenceThresholdsVerified = true;
  for (const [lvl, exp] of expectedRefs) {
    const actual = thresholdForLevel(lvl);
    if (actual !== exp) {
      referenceThresholdsVerified = false;
      discrepancies.push(`Reference threshold mismatch at L${lvl}: expected ${exp}, got ${actual}`);
    }
  }

  let allThresholdsStrictlyIncreasing = table.length === MAX_LEVEL;
  for (let i = 0; i < table.length; i++) {
    const entry = table[i];
    if (!Number.isInteger(entry.cumulativeXp)) {
      allThresholdsStrictlyIncreasing = false;
      discrepancies.push(`Non-integer threshold at L${entry.level}`);
    }
    if (i > 0 && entry.cumulativeXp <= table[i - 1].cumulativeXp) {
      allThresholdsStrictlyIncreasing = false;
      discrepancies.push(`Non-increasing threshold at L${entry.level}`);
    }
    if (i > 1) {
      const prevGap = table[i - 1].cumulativeXp - table[i - 2].cumulativeXp;
      const curGap = entry.cumulativeXp - table[i - 1].cumulativeXp;
      if (curGap <= prevGap) {
        allThresholdsStrictlyIncreasing = false;
        discrepancies.push(`Level gap did not increase progressively at L${entry.level}`);
      }
    }
  }

  let allTiersVerified = true;
  for (const tier of RANK_TIER_SPECS) {
    if (thresholdForLevel(tier.minLevel) !== tier.minCumulativeXp) {
      allTiersVerified = false;
      discrepancies.push(`Tier ${tier.id} minCumulativeXp mismatch`);
    }
    for (let l = tier.minLevel; l <= tier.maxLevel; l++) {
      if (levelToTier(l).id !== tier.id) {
        allTiersVerified = false;
        discrepancies.push(`Level ${l} mapped to wrong tier`);
      }
    }
  }

  let checkedXpCount = 0;
  for (let xp = MIN_ACTIVE_XP; xp <= MAX_ACTIVE_XP; xp++) {
    checkedXpCount++;
    const snap = xpToLevelSnapshot(xp);
    if (snap.activeXp !== xp) {
      discrepancies.push(`Active XP mismatch at ${xp}`);
      break;
    }
    if (snap.level < MIN_LEVEL || snap.level > MAX_LEVEL) {
      discrepancies.push(`Out-of-range level ${snap.level} at XP ${xp}`);
      break;
    }
    const minForLevel = thresholdForLevel(snap.level);
    if (xp < minForLevel) {
      discrepancies.push(`XP ${xp} < T(${snap.level})=${minForLevel}`);
      break;
    }
    if (snap.level < MAX_LEVEL) {
      const minForNext = thresholdForLevel(snap.level + 1);
      if (xp >= minForNext) {
        discrepancies.push(`XP ${xp} >= T(${snap.level + 1})=${minForNext}`);
        break;
      }
      if (snap.progressPercent < 0 || snap.progressPercent >= 100) {
        discrepancies.push(`Invalid progressPercent ${snap.progressPercent} at XP ${xp}`);
        break;
      }
    } else if (snap.xpRequiredForNextLevel !== 0 || snap.progressPercent !== 100 || !snap.isMaxLevel) {
      discrepancies.push(`Invalid Level 100 snapshot at XP ${xp}`);
      break;
    }
  }

  const maxSnap = xpToLevelSnapshot(MAX_ACTIVE_XP);
  const maxLevelSafe =
    maxSnap.level === MAX_LEVEL &&
    maxSnap.isMaxLevel &&
    maxSnap.xpRequiredForNextLevel === 0 &&
    maxSnap.nextLevelMinXp === null &&
    maxSnap.progressPercent === 100;

  return {
    checkedXpCount,
    levelsChecked: table.length,
    referenceThresholdsVerified,
    allThresholdsStrictlyIncreasing,
    allTiersVerified,
    maxLevelSafe,
    discrepancies,
  };
}
