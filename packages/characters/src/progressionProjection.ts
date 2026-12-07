import type {
  CharacterDefinition,
  CharacterId,
  CharacterProgressionProjection,
  CharacterTransitionDirective,
  CharacterUnlockRecord,
  ProgressionDomainEvent,
  ProgressionStandingSnapshot,
  RankTierId,
} from '@me/contracts';
import { CHARACTER_CATALOGUE, getCharacterByLevel } from './catalogue.ts';

function clampValidLevel(level: number): number {
  if (!Number.isFinite(level)) return 1;
  return Math.max(1, Math.min(100, Math.floor(level)));
}

function tierCrossedBetween(previousLevel: number, nextLevel: number): boolean {
  return getCharacterByLevel(previousLevel).tierId !== getCharacterByLevel(nextLevel).tierId;
}

/**
 * Pure deterministic projection mapping the authoritative @me/progression standing and
 * immutable domain events onto the 100-character unlock state without duplicating XP or rank rules.
 */
export function resolveCharacterProgressionState(
  standing: ProgressionStandingSnapshot,
  events: readonly ProgressionDomainEvent[] = []
): CharacterProgressionProjection {
  const activeLevel = clampValidLevel(standing.level);
  const highestHistoricalLevel = Math.max(activeLevel, clampValidLevel(standing.highestLevelReached));

  const activeCharacter = getCharacterByLevel(activeLevel);
  const highestHistoricalCharacter = getCharacterByLevel(highestHistoricalLevel);

  const unlockedIds = new Set<CharacterId>();
  const reclaimedSinceLastPeakIds = new Set<CharacterId>();
  const unlockHistory = new Map<CharacterId, CharacterUnlockRecord>();

  // Always preserve baseline level 1 plus every level up to highestHistoricalLevel reached.
  for (let lvl = 1; lvl <= highestHistoricalLevel; lvl += 1) {
    const def = getCharacterByLevel(lvl);
    unlockedIds.add(def.id);
    unlockHistory.set(def.id, {
      characterId: def.id,
      level: lvl,
      firstUnlockedAtUtc: '1970-01-01T00:00:00.000Z',
      unlockCount: 1,
    });
  }

  const orderedEvents = [...events].sort((a, b) =>
    a.occurredAtUtc.localeCompare(b.occurredAtUtc)
  );

  for (const event of orderedEvents) {
    const crossedFirst = event.firstTimeLevelsCrossed ?? [];
    if (
      crossedFirst.length === 0 &&
      (event.type === 'LEVEL_PROMOTED' ||
        event.type === 'TIER_PROMOTED' ||
        event.type === 'MAX_LEVEL_REACHED') &&
      event.isFirstTimeStanding &&
      event.newLevel > event.previousLevel
    ) {
      for (let lvl = event.previousLevel + 1; lvl <= event.newLevel; lvl += 1) {
        crossedFirst.push(lvl);
      }
    }

    for (const lvl of crossedFirst) {
      const safeLvl = clampValidLevel(lvl);
      const def = getCharacterByLevel(safeLvl);
      unlockedIds.add(def.id);
      const existing = unlockHistory.get(def.id);
      if (!existing || existing.firstUnlockedAtUtc === '1970-01-01T00:00:00.000Z') {
        unlockHistory.set(def.id, {
          characterId: def.id,
          level: safeLvl,
          firstUnlockedAtUtc: event.occurredAtUtc,
          unlockCount: 1,
        });
      }
    }

    const crossedReclaimed = event.reclaimedLevelsCrossed ?? [];
    if (
      crossedReclaimed.length === 0 &&
      (event.type === 'LEVEL_RECLAIMED' || event.type === 'TIER_RECLAIMED') &&
      event.isReclaimedStanding &&
      event.newLevel > event.previousLevel
    ) {
      for (let lvl = event.previousLevel + 1; lvl <= event.newLevel; lvl += 1) {
        crossedReclaimed.push(lvl);
      }
    }

    for (const lvl of crossedReclaimed) {
      const safeLvl = clampValidLevel(lvl);
      const def = getCharacterByLevel(safeLvl);
      unlockedIds.add(def.id);
      reclaimedSinceLastPeakIds.add(def.id);
      const existing = unlockHistory.get(def.id);
      unlockHistory.set(def.id, {
        characterId: def.id,
        level: safeLvl,
        firstUnlockedAtUtc: existing?.firstUnlockedAtUtc ?? event.occurredAtUtc,
        unlockCount: (existing?.unlockCount ?? 1) + 1,
        lastReclaimedAtUtc: event.occurredAtUtc,
      });
    }
  }

  // If user rises back to a brand-new all-time peak after events, clear pending peak recovery set above current level.
  if (activeLevel >= highestHistoricalLevel && standing.promotionCount > 0 && standing.recoveryCount === 0) {
    reclaimedSinceLastPeakIds.clear();
  }

  const nextLockedCharacter = activeLevel < 100 ? getCharacterByLevel(activeLevel + 1) : null;

  return {
    activeLevel,
    activeCharacter,
    highestHistoricalLevel,
    highestHistoricalCharacter,
    unlockedIds,
    reclaimedSinceLastPeakIds,
    unlockHistory,
    nextLockedCharacter,
    isAtLegacyApex: activeLevel === 100 && standing.isMaxLevel,
    unlockedCount: unlockedIds.size,
    standingSnapshot: standing,
  };
}

/**
 * Resolves a single skippable visual transition directive for a progression step,
 * coalescing multi-level jumps directly onto the final destination character without
 * replaying intermediate level entrances.
 */
export function resolveCharacterTransitionDirective(
  previousStanding: ProgressionStandingSnapshot | null,
  currentStanding: ProgressionStandingSnapshot,
  latestEvents: readonly ProgressionDomainEvent[] = []
): CharacterTransitionDirective {
  const currentLevel = clampValidLevel(currentStanding.level);
  const targetCharacter = getCharacterByLevel(currentLevel);

  if (!previousStanding) {
    return {
      kind: 'none',
      ceremonyIntensity: targetCharacter.animationProfile.defaultCeremonyIntensity,
      skippable: true,
      targetCharacter,
      previousCharacter: null,
      animationKey: targetCharacter.animationProfile.idleKey,
    };
  }

  const previousLevel = clampValidLevel(previousStanding.level);
  const previousCharacter = getCharacterByLevel(previousLevel);

  if (currentLevel === previousLevel) {
    return {
      kind: 'none',
      ceremonyIntensity: targetCharacter.animationProfile.defaultCeremonyIntensity,
      skippable: true,
      targetCharacter,
      previousCharacter,
      animationKey: targetCharacter.animationProfile.idleKey,
    };
  }

  if (currentLevel < previousLevel) {
    const demotionEvent = latestEvents.find(
      (e) => e.type === 'TIER_DEMOTED' || e.type === 'LEVEL_DEMOTED'
    );
    return {
      kind: 'demotion_transition',
      ceremonyIntensity: tierCrossedBetween(previousLevel, currentLevel)
        ? 'tier_major'
        : 'level_ordinary',
      skippable: true,
      targetCharacter,
      previousCharacter,
      animationKey: targetCharacter.animationProfile.demotionKey,
      triggerEventType: demotionEvent?.type ?? 'LEVEL_DEMOTED',
    };
  }

  // Upward progression (coalesce multi-level jumps onto destination character)
  const hasFirstTimeEvent =
    latestEvents.some(
      (e) =>
        e.isFirstTimeStanding ||
        (e.firstTimeLevelsCrossed?.includes(currentLevel) ?? false) ||
        e.type === 'MAX_LEVEL_REACHED'
    ) || currentLevel > previousStanding.highestLevelReached;

  const hasReclaimEvent =
    latestEvents.some(
      (e) =>
        e.type === 'LEVEL_RECLAIMED' ||
        e.type === 'TIER_RECLAIMED' ||
        e.isReclaimedStanding ||
        (e.reclaimedLevelsCrossed?.includes(currentLevel) ?? false)
    ) ||
    (!hasFirstTimeEvent && currentLevel <= previousStanding.highestLevelReached);

  const crossedTier = tierCrossedBetween(previousLevel, currentLevel);
  const ceremonyIntensity =
    currentLevel === 75 || currentLevel === 100
      ? 'milestone_rare'
      : crossedTier || targetCharacter.animationProfile.defaultCeremonyIntensity === 'tier_major'
        ? 'tier_major'
        : 'level_ordinary';

  if (hasFirstTimeEvent) {
    const trigger = latestEvents.find(
      (e) =>
        e.type === 'MAX_LEVEL_REACHED' ||
        e.type === 'TIER_PROMOTED' ||
        e.type === 'LEVEL_PROMOTED'
    );
    return {
      kind: 'first_unlock',
      ceremonyIntensity,
      skippable: true,
      targetCharacter,
      previousCharacter,
      animationKey:
        ceremonyIntensity === 'level_ordinary'
          ? targetCharacter.animationProfile.entranceKey
          : targetCharacter.animationProfile.promotionKey,
      triggerEventType: trigger?.type ?? (crossedTier ? 'TIER_PROMOTED' : 'LEVEL_PROMOTED'),
    };
  }

  if (hasReclaimEvent) {
    const trigger = latestEvents.find(
      (e) => e.type === 'TIER_RECLAIMED' || e.type === 'LEVEL_RECLAIMED'
    );
    return {
      kind: 'reclaim',
      ceremonyIntensity,
      skippable: true,
      targetCharacter,
      previousCharacter,
      animationKey: targetCharacter.animationProfile.recoveryKey,
      triggerEventType: trigger?.type ?? (crossedTier ? 'TIER_RECLAIMED' : 'LEVEL_RECLAIMED'),
    };
  }

  return {
    kind: 'first_unlock',
    ceremonyIntensity,
    skippable: true,
    targetCharacter,
    previousCharacter,
    animationKey: targetCharacter.animationProfile.entranceKey,
    triggerEventType: 'LEVEL_PROMOTED',
  };
}

export function getCharactersByTier(tierId: RankTierId): readonly CharacterDefinition[] {
  return CHARACTER_CATALOGUE.filter((c) => c.tierId === tierId);
}

export function getLockedAndUnlockedCharacterLists(projection: CharacterProgressionProjection): {
  unlocked: readonly CharacterDefinition[];
  locked: readonly CharacterDefinition[];
} {
  const unlocked: CharacterDefinition[] = [];
  const locked: CharacterDefinition[] = [];

  for (const character of CHARACTER_CATALOGUE) {
    if (projection.unlockedIds.has(character.id)) {
      unlocked.push(character);
    } else {
      locked.push(character);
    }
  }

  return { unlocked, locked };
}

export function getAnimationConfigForMotionPreference(
  character: CharacterDefinition,
  reducedMotion: boolean
): {
  mode: 'animated' | 'reduced_motion';
  entranceDurationMs: number;
  idleEnabled: boolean;
  reducedMotionMode: CharacterDefinition['animationProfile']['reducedMotionMode'];
} {
  if (reducedMotion) {
    return {
      mode: 'reduced_motion',
      entranceDurationMs: 220,
      idleEnabled: false,
      reducedMotionMode: character.animationProfile.reducedMotionMode,
    };
  }

  return {
    mode: 'animated',
    entranceDurationMs: character.animationProfile.ordinaryEntranceDurationMs,
    idleEnabled: true,
    reducedMotionMode: character.animationProfile.reducedMotionMode,
  };
}
