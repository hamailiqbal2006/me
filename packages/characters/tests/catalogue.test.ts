import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ProgressionDomainEvent, ProgressionStandingSnapshot, RankTierId } from '@me/contracts';
import {
  ASSET_PROVENANCE_REGISTRY,
  CHARACTER_CATALOGUE,
  CHARACTER_THEME_PACK_MANIFEST,
  PROTOTYPE_CHARACTER_IDS,
  getAnimationConfigForMotionPreference,
  getAssetProvenance,
  getCharacterById,
  getCharacterByLevel,
  getCharactersByTier,
  getLockedAndUnlockedCharacterLists,
  getProjectedOfflineStorageBudget,
  resolveCharacterProgressionState,
  resolveCharacterTransitionDirective,
  resolveRenderAssetMode,
  verifyCharacterAssetIntegrity,
} from '../src/index.ts';

function makeStanding(overrides: Partial<ProgressionStandingSnapshot> = {}): ProgressionStandingSnapshot {
  const level = overrides.level ?? 1;
  const tierFor = (lvl: number): { id: RankTierId; idx: 1 | 2 | 3 | 4 | 5 | 6 } => {
    if (lvl <= 9) return { id: 'origin', idx: 1 };
    if (lvl <= 19) return { id: 'motion', idx: 2 };
    if (lvl <= 34) return { id: 'discipline', idx: 3 };
    if (lvl <= 49) return { id: 'ascent', idx: 4 };
    if (lvl <= 74) return { id: 'mastery', idx: 5 };
    return { id: 'legacy', idx: 6 };
  };
  const tier = tierFor(level);
  const highestLevelReached = overrides.highestLevelReached ?? level;
  const highestTier = tierFor(highestLevelReached);

  return {
    activeXp: overrides.activeXp ?? 0,
    level,
    tierId: overrides.tierId ?? tier.id,
    tierIndex: overrides.tierIndex ?? tier.idx,
    xpIntoCurrentLevel: overrides.xpIntoCurrentLevel ?? 0,
    xpRequiredForNextLevel: overrides.xpRequiredForNextLevel ?? 120,
    progressPercent: overrides.progressPercent ?? 0,
    isMaxLevel: overrides.isMaxLevel ?? level === 100,
    highestLevelReached,
    highestTierId: overrides.highestTierId ?? highestTier.id,
    highestTierIndex: overrides.highestTierIndex ?? highestTier.idx,
    highestActiveXpReached: overrides.highestActiveXpReached ?? (overrides.activeXp ?? 0),
    totalHistoricalEarnedXp: overrides.totalHistoricalEarnedXp ?? (overrides.activeXp ?? 0),
    totalHistoricalPenaltyXp: overrides.totalHistoricalPenaltyXp ?? 0,
    promotionCount: overrides.promotionCount ?? 0,
    demotionCount: overrides.demotionCount ?? 0,
    recoveryCount: overrides.recoveryCount ?? 0,
    maxLevelReachedOnce: overrides.maxLevelReachedOnce ?? highestLevelReached === 100,
    policyVersion: '2026.02.1',
  };
}

describe('@me/characters 100-Character Progression Catalogue', () => {
  it('defines exactly 100 unique characters aligned strictly to levels 1..100', () => {
    assert.equal(CHARACTER_CATALOGUE.length, 100);
    assert.equal(CHARACTER_THEME_PACK_MANIFEST.totalCharacters, 100);

    const seenIds = new Set<string>();
    const seenLevels = new Set<number>();

    for (let level = 1; level <= 100; level += 1) {
      const char = getCharacterByLevel(level);
      assert.equal(char.level, level);
      assert.equal(seenIds.has(char.id), false, `Duplicate character id ${char.id}`);
      assert.equal(seenLevels.has(char.level), false, `Duplicate level ${char.level}`);
      seenIds.add(char.id);
      seenLevels.add(char.level);
      assert.ok(char.displayName.length > 0);
      assert.ok(char.canonicalIncarnation.length > 0);
      assert.ok(char.continuitySource.length > 0);
      assert.ok(char.description.length > 20);
      assert.ok(char.keyAbilities.length >= 2);
      assert.ok(char.canonicalLimitations.length > 10);
      assert.ok(char.hierarchyRationale.length > 10);
    }

    assert.throws(() => getCharacterByLevel(0));
    assert.throws(() => getCharacterByLevel(101));
  });

  it('aligns every character strictly to the six approved rank tier boundaries', () => {
    const tierRanges: Array<[RankTierId, 1 | 2 | 3 | 4 | 5 | 6, number, number]> = [
      ['origin', 1, 1, 9],
      ['motion', 2, 10, 19],
      ['discipline', 3, 20, 34],
      ['ascent', 4, 35, 49],
      ['mastery', 5, 50, 74],
      ['legacy', 6, 75, 100],
    ];

    for (const [tierId, tierIndex, minLvl, maxLvl] of tierRanges) {
      const list = getCharactersByTier(tierId);
      assert.equal(list.length, maxLvl - minLvl + 1);
      for (const item of list) {
        assert.ok(item.level >= minLvl && item.level <= maxLvl);
        assert.equal(item.tierId, tierId);
        assert.equal(item.tierIndex, tierIndex);
      }
    }
  });

  it('registers all 6 representative interactive prototypes across tiers with complete provenance', () => {
    assert.deepEqual(PROTOTYPE_CHARACTER_IDS, [
      'daredevil',
      'spider_man',
      'iron_man',
      'thor',
      'scarlet_witch',
      'galactus',
    ]);

    const expectedTiers: Record<(typeof PROTOTYPE_CHARACTER_IDS)[number], RankTierId> = {
      daredevil: 'origin',
      spider_man: 'discipline',
      iron_man: 'ascent',
      thor: 'mastery',
      scarlet_witch: 'legacy',
      galactus: 'legacy',
    };

    for (const id of PROTOTYPE_CHARACTER_IDS) {
      const char = getCharacterById(id);
      assert.ok(char, `Prototype ${id} missing from catalogue`);
      assert.equal(char.tierId, expectedTiers[id]);
      assert.equal(char.assetRef.hasInteractive3dPrototype, true);
      assert.equal(char.assetRef.prototypeKey, id);
      assert.equal(resolveRenderAssetMode(char), 'interactive_3d');
    }

    assert.equal(ASSET_PROVENANCE_REGISTRY.size, 100);
    for (const char of CHARACTER_CATALOGUE) {
      const check = verifyCharacterAssetIntegrity(char);
      assert.equal(check.valid, true, check.issues.join('; '));
      const prov = getAssetProvenance(char.provenanceId);
      assert.ok(prov);
      assert.equal(prov.licenseOrPermissionStatus, 'procedural_prototype_only_unlicensed_ip');
    }
    assert.equal(CHARACTER_THEME_PACK_MANIFEST.isCommercialDistributionAuthorized, false);
  });

  it('gracefully falls back when an interactive prototype asset key is absent', () => {
    const spiderMan = getCharacterById('spider_man');
    assert.ok(spiderMan);
    const modeWithoutBundle = resolveRenderAssetMode(spiderMan, new Set(['daredevil']));
    assert.equal(modeWithoutBundle, 'tier_sculpt_fallback');

    const jimmy = getCharacterByLevel(1);
    assert.equal(resolveRenderAssetMode(jimmy), 'tier_sculpt_fallback');
  });

  it('projects unlock history, multi-level skips, demotion preservation, reclamation distinction, and apex level 100', () => {
    const standing1 = makeStanding({ level: 1, highestLevelReached: 1 });
    const proj1 = resolveCharacterProgressionState(standing1, []);
    assert.equal(proj1.activeCharacter.level, 1);
    assert.equal(proj1.unlockedCount, 1);
    assert.equal(proj1.nextLockedCharacter?.level, 2);
    assert.equal(proj1.isAtLegacyApex, false);

    // Multi-level promotion jump from 19 -> 32 (crosses Motion -> Discipline to Spider-Man)
    const standing19 = makeStanding({
      level: 19,
      highestLevelReached: 19,
    });
    const standing32 = makeStanding({
      level: 32,
      highestLevelReached: 32,
      promotionCount: 1,
    });
    const promoEvent: ProgressionDomainEvent = {
      eventId: 'evt-1',
      type: 'TIER_PROMOTED',
      transactionId: 'tx-1',
      idempotencyKey: 'idem-1',
      occurredAtUtc: '2026-12-01T10:00:00.000Z',
      localDate: '2026-12-01',
      previousLevel: 19,
      newLevel: 32,
      previousTierId: 'motion',
      newTierId: 'discipline',
      previousTierIndex: 2,
      newTierIndex: 3,
      appliedDeltaXp: 12000,
      isFirstTimeStanding: true,
      isReclaimedStanding: false,
      firstTimeLevelsCrossed: [20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32],
      policyVersion: '2026.02.1',
    };

    const jumpDirective = resolveCharacterTransitionDirective(standing19, standing32, [promoEvent]);
    assert.equal(jumpDirective.kind, 'first_unlock');
    assert.equal(jumpDirective.ceremonyIntensity, 'tier_major');
    assert.equal(jumpDirective.targetCharacter.id, 'spider_man');
    assert.equal(jumpDirective.skippable, true);

    // Demote back to level 18 (crossing Discipline -> Motion) — historical unlock of 19..32 MUST remain intact
    const standing18Demoted = makeStanding({
      level: 18,
      highestLevelReached: 32,
      promotionCount: 1,
      demotionCount: 1,
    });
    const demoteEvent: ProgressionDomainEvent = {
      eventId: 'evt-2',
      type: 'TIER_DEMOTED',
      transactionId: 'tx-2',
      idempotencyKey: 'idem-2',
      occurredAtUtc: '2026-12-02T10:00:00.000Z',
      localDate: '2026-12-02',
      previousLevel: 32,
      newLevel: 18,
      previousTierId: 'discipline',
      newTierId: 'motion',
      previousTierIndex: 3,
      newTierIndex: 2,
      appliedDeltaXp: -12000,
      isFirstTimeStanding: false,
      isReclaimedStanding: false,
      policyVersion: '2026.02.1',
    };

    const projDemoted = resolveCharacterProgressionState(standing18Demoted, [promoEvent, demoteEvent]);
    assert.equal(projDemoted.activeCharacter.level, 18);
    assert.equal(projDemoted.highestHistoricalCharacter.id, 'spider_man');
    assert.equal(projDemoted.unlockedIds.has('spider_man'), true);
    assert.equal(projDemoted.unlockedCount, 32);

    const demoteDirective = resolveCharacterTransitionDirective(standing32, standing18Demoted, [demoteEvent]);
    assert.equal(demoteDirective.kind, 'demotion_transition');
    assert.equal(demoteDirective.targetCharacter.level, 18);
    assert.match(demoteDirective.animationKey, /:demote:/);

    // Reclaim back up to level 32 — recognized distinctly as reclaim, NOT first_unlock
    const standing32Reclaimed = makeStanding({
      level: 32,
      highestLevelReached: 32,
      promotionCount: 1,
      demotionCount: 1,
      recoveryCount: 1,
    });
    const reclaimEvent: ProgressionDomainEvent = {
      eventId: 'evt-3',
      type: 'TIER_RECLAIMED',
      transactionId: 'tx-3',
      idempotencyKey: 'idem-3',
      occurredAtUtc: '2026-12-03T10:00:00.000Z',
      localDate: '2026-12-03',
      previousLevel: 18,
      newLevel: 32,
      previousTierId: 'motion',
      newTierId: 'discipline',
      previousTierIndex: 2,
      newTierIndex: 3,
      appliedDeltaXp: 12000,
      isFirstTimeStanding: false,
      isReclaimedStanding: true,
      reclaimedLevelsCrossed: [19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32],
      policyVersion: '2026.02.1',
    };

    const reclaimDirective = resolveCharacterTransitionDirective(standing18Demoted, standing32Reclaimed, [
      reclaimEvent,
    ]);
    assert.equal(reclaimDirective.kind, 'reclaim');
    assert.equal(reclaimDirective.targetCharacter.id, 'spider_man');
    assert.match(reclaimDirective.animationKey, /:reclaim:/);

    const projReclaimed = resolveCharacterProgressionState(standing32Reclaimed, [
      promoEvent,
      demoteEvent,
      reclaimEvent,
    ]);
    assert.equal(projReclaimed.reclaimedSinceLastPeakIds.has('spider_man'), true);
    assert.equal(projReclaimed.unlockHistory.get('spider_man')?.unlockCount, 2);

    // Locked / unlocked partitioning
    const partitioned = getLockedAndUnlockedCharacterLists(projReclaimed);
    assert.equal(partitioned.unlocked.length, 32);
    assert.equal(partitioned.locked.length, 68);

    // Max Level 100 edge case
    const standing100 = makeStanding({
      level: 100,
      highestLevelReached: 100,
      isMaxLevel: true,
    });
    const proj100 = resolveCharacterProgressionState(standing100, []);
    assert.equal(proj100.isAtLegacyApex, true);
    assert.equal(proj100.nextLockedCharacter, null);
    assert.equal(proj100.activeCharacter.id, 'one_above_all');
  });

  it('respects reduced-motion configuration and exposes honest offline storage budget metrics', () => {
    const thor = getCharacterById('thor');
    assert.ok(thor);
    const full = getAnimationConfigForMotionPreference(thor, false);
    const reduced = getAnimationConfigForMotionPreference(thor, true);
    assert.equal(full.mode, 'animated');
    assert.equal(full.idleEnabled, true);
    assert.equal(reduced.mode, 'reduced_motion');
    assert.equal(reduced.idleEnabled, false);
    assert.equal(reduced.entranceDurationMs, 220);

    const budget = getProjectedOfflineStorageBudget();
    assert.equal(budget.phase022aInteractivePrototypeCount, 6);
    assert.equal(budget.sharedTierFallbackCount, 94);
    assert.ok(budget.projectedFull100PackRangeMb.minMb > 30);
    assert.ok(budget.projectedFull100PackRangeMb.maxMb <= budget.activeCacheBudgetCapMb);
  });
});
