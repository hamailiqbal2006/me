import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_ACTIVE_XP,
  MAX_LEVEL,
  MIN_ACTIVE_XP,
  MIN_LEVEL,
  PROGRESSION_POLICY_VERSION,
  RANK_TIER_SPECS,
  activeXpToLevel,
  clampActiveXp,
  computeAllLevelThresholds,
  getTierSpecById,
  levelToTier,
  runExhaustiveMathValidation,
  thresholdForLevel,
  xpToLevelSnapshot,
} from '../src/index.ts';

describe('Progression Mathematics & Rank Thresholds (Exhaustive)', () => {
  it('exposes exact locked constants and policy version', () => {
    assert.equal(PROGRESSION_POLICY_VERSION, '2026.02.1');
    assert.equal(MIN_LEVEL, 1);
    assert.equal(MAX_LEVEL, 100);
    assert.equal(MIN_ACTIVE_XP, 0);
    assert.equal(MAX_ACTIVE_XP, 205_920);
    assert.equal(RANK_TIER_SPECS.length, 6);
  });

  it('matches all 7 authoritative reference level thresholds T(L) = 100(L-1) + 20(L-1)^2', () => {
    const references: Array<[number, number, string]> = [
      [1, 0, 'origin'],
      [10, 2_520, 'motion'],
      [20, 9_120, 'discipline'],
      [35, 26_520, 'ascent'],
      [50, 52_920, 'mastery'],
      [75, 116_920, 'legacy'],
      [100, 205_920, 'legacy'],
    ];

    for (const [level, expectedXp, expectedTierId] of references) {
      assert.equal(thresholdForLevel(level), expectedXp, `Threshold mismatch at L${level}`);
      assert.equal(levelToTier(level).id, expectedTierId, `Tier mismatch at L${level}`);
    }
  });

  it('rejects out-of-range or non-integer levels in thresholdForLevel and levelToTier', () => {
    for (const bad of [0, -1, 101, 1.5, NaN, Infinity]) {
      assert.throws(() => thresholdForLevel(bad), RangeError);
      assert.throws(() => levelToTier(bad), RangeError);
    }
    assert.throws(() => getTierSpecById('unknown' as never), Error);
  });

  it('generates a strictly monotonically increasing 100-level progression table', () => {
    const table = computeAllLevelThresholds();
    assert.equal(table.length, 100);
    assert.equal(table[0].level, 1);
    assert.equal(table[0].cumulativeXp, 0);
    assert.equal(table[0].xpToNextLevel, 120);
    assert.equal(table[99].level, 100);
    assert.equal(table[99].cumulativeXp, 205_920);
    assert.equal(table[99].xpToNextLevel, 0);

    for (let i = 1; i < table.length; i++) {
      const prev = table[i - 1];
      const curr = table[i];
      assert.ok(curr.cumulativeXp > prev.cumulativeXp, `Level ${curr.level} not strictly greater than ${prev.level}`);
      assert.equal(prev.xpToNextLevel, curr.cumulativeXp - prev.cumulativeXp);
      assert.equal(
        curr.cumulativeXp,
        100 * (curr.level - 1) + 20 * (curr.level - 1) * (curr.level - 1)
      );
    }
  });

  it('tests exact -1, exact, and +1 XP boundary behavior across all 6 rank tiers', () => {
    for (let i = 1; i < RANK_TIER_SPECS.length; i++) {
      const prevTier = RANK_TIER_SPECS[i - 1];
      const currTier = RANK_TIER_SPECS[i];

      const beforeBoundary = xpToLevelSnapshot(currTier.minCumulativeXp - 1);
      assert.equal(beforeBoundary.tierId, prevTier.id);
      assert.equal(beforeBoundary.level, currTier.minLevel - 1);

      const atBoundary = xpToLevelSnapshot(currTier.minCumulativeXp);
      assert.equal(atBoundary.tierId, currTier.id);
      assert.equal(atBoundary.tierIndex, currTier.tierIndex);
      assert.equal(atBoundary.level, currTier.minLevel);
      assert.equal(atBoundary.xpIntoCurrentLevel, 0);
      assert.equal(atBoundary.progressPercent, 0);

      const afterBoundary = xpToLevelSnapshot(currTier.minCumulativeXp + 1);
      assert.equal(afterBoundary.tierId, currTier.id);
      assert.equal(afterBoundary.level, currTier.minLevel);
      assert.equal(afterBoundary.xpIntoCurrentLevel, 1);
    }
  });

  it('caps safely at Level 100 (205,920 XP) without next-level overflow, buffer XP, or division by zero', () => {
    const atMax = xpToLevelSnapshot(205_920);
    assert.equal(atMax.level, 100);
    assert.equal(atMax.activeXp, 205_920);
    assert.equal(atMax.tierId, 'legacy');
    assert.equal(atMax.nextLevelMinXp, null);
    assert.equal(atMax.xpIntoCurrentLevel, 0);
    assert.equal(atMax.xpRequiredForNextLevel, 0);
    assert.equal(atMax.progressPercent, 100);
    assert.equal(atMax.isMaxLevel, true);

    const overMax = xpToLevelSnapshot(999_999);
    assert.deepEqual(overMax, atMax);

    const underMin = xpToLevelSnapshot(-500);
    assert.equal(underMin.activeXp, 0);
    assert.equal(underMin.level, 1);
    assert.equal(underMin.tierId, 'origin');
    assert.equal(underMin.nextLevelMinXp, 120);
    assert.equal(underMin.isMaxLevel, false);

    assert.equal(clampActiveXp(NaN), 0);
    assert.equal(clampActiveXp(Infinity), 0);
    assert.equal(clampActiveXp(129.9), 129);
    assert.equal(activeXpToLevel(205_920), 100);
    assert.equal(activeXpToLevel(205_919), 99);
  });

  it('exhaustively validates all 205,921 integer active XP states (0 through 205,920)', () => {
    const report = runExhaustiveMathValidation();
    assert.equal(report.checkedXpCount, 205_921);
    assert.equal(report.levelsChecked, 100);
    assert.equal(report.referenceThresholdsVerified, true);
    assert.equal(report.allThresholdsStrictlyIncreasing, true);
    assert.equal(report.allTiersVerified, true);
    assert.equal(report.maxLevelSafe, true);
    assert.deepEqual(report.discrepancies, []);
  });
});
