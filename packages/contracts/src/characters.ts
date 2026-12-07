import type { UtcIsoString } from './models.ts';
import type {
  ProgressionDomainEvent,
  ProgressionStandingSnapshot,
  RankTierId,
} from './progression.ts';

export type CharacterId = string;

export type CharacterCategory =
  | 'street_operative'
  | 'enhanced_human'
  | 'mutant'
  | 'tech_armored'
  | 'symbiote'
  | 'mystic_supernatural'
  | 'asgardian_deity'
  | 'cosmic_powerhouse'
  | 'cosmic_abstract';

export type CharacterAlignment = 'hero' | 'villain' | 'antihero' | 'cosmic_neutral';

export type PowerClassification =
  | 'peak_human_tactician'
  | 'enhanced_street_tier'
  | 'super_soldier_physical'
  | 'high_tech_exo_armor'
  | 'mutant_alpha_omega'
  | 'gamma_titan'
  | 'mystic_sorcerer'
  | 'asgardian_immortal'
  | 'herald_cosmic'
  | 'universal_abstract'
  | 'multiversal_sovereign';

export type AnimationFamily =
  | 'acrobatics'
  | 'web_movement'
  | 'mechanical_assembly'
  | 'propulsion'
  | 'lightning'
  | 'superhuman_strength'
  | 'regeneration'
  | 'teleportation'
  | 'magical_portals'
  | 'reality_manipulation'
  | 'psychic_energy'
  | 'cosmic_energy'
  | 'time_manipulation'
  | 'dimensional_transformation';

export type CeremonyIntensity = 'level_ordinary' | 'tier_major' | 'milestone_rare';

export type PerformanceTierClass = 'lightweight' | 'standard' | 'cinematic_heavy';

export type AssetLicenseStatus =
  | 'procedural_prototype_only_unlicensed_ip'
  | 'original_me_licensed'
  | 'third_party_authorized';

export interface AssetProvenanceEntry {
  readonly assetId: string;
  readonly characterId: CharacterId;
  readonly creatorOrSource: string;
  readonly creationMethod: 'procedural_threejs_rig' | 'author_authored_gltf' | 'hybrid_procedural_canvas';
  readonly licenseOrPermissionStatus: AssetLicenseStatus;
  readonly copyrightHolderNotice: string;
  readonly redistributionRestrictions: string;
  readonly fileFormat: 'procedural-ts-mesh' | 'glb' | 'png-procedural-map';
  readonly associatedAnimationAssets: readonly string[];
}

export interface CharacterAssetReference {
  readonly assetId: string;
  readonly prototypeKey?: 'daredevil' | 'spider_man' | 'iron_man' | 'thor' | 'scarlet_witch' | 'galactus';
  readonly hasInteractive3dPrototype: boolean;
  readonly fallbackMode: 'tier_sculpt_emblem' | 'procedural_rig';
  readonly lazyModulePath: string;
}

export interface CharacterAnimationProfile {
  readonly family: AnimationFamily;
  readonly secondaryFamily?: AnimationFamily;
  readonly entranceKey: string;
  readonly idleKey: string;
  readonly exitKey: string;
  readonly promotionKey: string;
  readonly demotionKey: string;
  readonly recoveryKey: string;
  readonly defaultCeremonyIntensity: CeremonyIntensity;
  readonly ordinaryEntranceDurationMs: number;
  readonly reducedMotionMode: 'static_pose_fade' | 'emissive_settle';
}

export interface CharacterAccentColors {
  readonly primaryHex: string;
  readonly secondaryHex: string;
  readonly energyHex: string;
}

export interface CharacterDefinition {
  readonly id: CharacterId;
  readonly displayName: string;
  readonly level: number;
  readonly tierId: RankTierId;
  readonly tierIndex: 1 | 2 | 3 | 4 | 5 | 6;
  readonly canonicalIncarnation: string;
  readonly continuitySource: string;
  readonly category: CharacterCategory;
  readonly alignment: CharacterAlignment;
  readonly powerClassification: PowerClassification;
  readonly description: string;
  readonly keyAbilities: readonly string[];
  readonly canonicalLimitations: string;
  readonly hierarchyRationale: string;
  readonly accentColors: CharacterAccentColors;
  readonly assetRef: CharacterAssetReference;
  readonly animationProfile: CharacterAnimationProfile;
  readonly provenanceId: string;
  readonly performanceClass: PerformanceTierClass;
}

export interface CharacterUnlockRecord {
  readonly characterId: CharacterId;
  readonly level: number;
  readonly firstUnlockedAtUtc: UtcIsoString;
  readonly unlockCount: number;
  readonly lastReclaimedAtUtc?: UtcIsoString;
}

export interface CharacterTransitionDirective {
  readonly kind: 'none' | 'first_unlock' | 'reclaim' | 'demotion_transition';
  readonly ceremonyIntensity: CeremonyIntensity;
  readonly skippable: true;
  readonly targetCharacter: CharacterDefinition;
  readonly previousCharacter: CharacterDefinition | null;
  readonly animationKey: string;
  readonly triggerEventType?: ProgressionDomainEvent['type'];
}

export interface CharacterProgressionProjection {
  readonly activeLevel: number;
  readonly activeCharacter: CharacterDefinition;
  readonly highestHistoricalLevel: number;
  readonly highestHistoricalCharacter: CharacterDefinition;
  readonly unlockedIds: ReadonlySet<CharacterId>;
  readonly reclaimedSinceLastPeakIds: ReadonlySet<CharacterId>;
  readonly unlockHistory: ReadonlyMap<CharacterId, CharacterUnlockRecord>;
  readonly nextLockedCharacter: CharacterDefinition | null;
  readonly isAtLegacyApex: boolean;
  readonly unlockedCount: number;
  readonly standingSnapshot: ProgressionStandingSnapshot;
}

export interface CharacterThemePackManifest {
  readonly packId: string;
  readonly packName: string;
  readonly packVersion: string;
  readonly totalCharacters: number;
  readonly isCommercialDistributionAuthorized: boolean;
  readonly ipAttributionNotice: string;
}
