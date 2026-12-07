import type {
  AssetProvenanceEntry,
  CharacterDefinition,
  CharacterThemePackManifest,
} from '@me/contracts';
import { CHARACTER_CATALOGUE, PROTOTYPE_CHARACTER_IDS } from './catalogue.ts';

export const CHARACTER_THEME_PACK_MANIFEST: CharacterThemePackManifest = {
  packId: 'marvel-progression-universe-v1',
  packName: 'Marvel Character Progression Universe (Prototype Pack)',
  packVersion: '0.2.2-alpha',
  totalCharacters: CHARACTER_CATALOGUE.length,
  isCommercialDistributionAuthorized: false,
  ipAttributionNotice:
    'Curated Marvel Comics (Earth-616) / MCU progression catalogue for internal personal desktop development only. All six interactive 3D cartoon prototypes use freshly authored procedural Three.js spline/lathe meshes and CanvasTexture maps in-repo; no third-party game rips, film stills, or scraped assets are bundled. Commercial distribution requires formal IP licensing or pack replacement via @me/contracts.',
};

const provenanceEntries: [string, AssetProvenanceEntry][] = CHARACTER_CATALOGUE.map((character) => {
  const isInteractive = character.assetRef.hasInteractive3dPrototype;
  return [
    character.provenanceId,
    {
      assetId: character.assetRef.assetId,
      characterId: character.id,
      creatorOrSource: isInteractive
        ? 'ME Internal Procedural Studio (Three.js Sculpt & Motion Engine)'
        : 'ME Catalogue Specification (Metadata + Procedural Tier Emblem Fallback)',
      creationMethod: isInteractive ? 'hybrid_procedural_canvas' : 'procedural_threejs_rig',
      licenseOrPermissionStatus: 'procedural_prototype_only_unlicensed_ip',
      copyrightHolderNotice:
        'Character identity references Marvel Entertainment, LLC intellectual property; geometry/animations in this repository are original procedural prototypes.',
      redistributionRestrictions:
        'Unlicensed personal prototype only. Do not redistribute commercially or publish binary bundles containing trademarked Marvel character names/likenesses without written license approval.',
      fileFormat: isInteractive ? 'procedural-ts-mesh' : 'png-procedural-map',
      associatedAnimationAssets: [
        character.animationProfile.entranceKey,
        character.animationProfile.idleKey,
        character.animationProfile.demotionKey,
        character.animationProfile.recoveryKey,
      ],
    },
  ];
});

export const ASSET_PROVENANCE_REGISTRY: ReadonlyMap<string, AssetProvenanceEntry> = new Map(
  provenanceEntries
);

export function getAssetProvenance(provenanceId: string): AssetProvenanceEntry | undefined {
  return ASSET_PROVENANCE_REGISTRY.get(provenanceId);
}

export function resolveRenderAssetMode(
  character: CharacterDefinition,
  availablePrototypeKeys: ReadonlySet<string> = new Set(PROTOTYPE_CHARACTER_IDS)
): 'interactive_3d' | 'tier_sculpt_fallback' {
  if (
    character.assetRef.hasInteractive3dPrototype &&
    character.assetRef.prototypeKey &&
    availablePrototypeKeys.has(character.assetRef.prototypeKey)
  ) {
    return 'interactive_3d';
  }
  return 'tier_sculpt_fallback';
}

export function verifyCharacterAssetIntegrity(character: CharacterDefinition): {
  valid: boolean;
  issues: string[];
} {
  const issues: string[] = [];
  const prov = getAssetProvenance(character.provenanceId);
  if (!prov) {
    issues.push(`Missing provenance entry for ${character.id} (${character.provenanceId})`);
  } else {
    if (prov.characterId !== character.id) {
      issues.push(`Provenance characterId mismatch: expected ${character.id}, got ${prov.characterId}`);
    }
    if (prov.assetId !== character.assetRef.assetId) {
      issues.push(`Provenance assetId mismatch for ${character.id}`);
    }
    if (prov.licenseOrPermissionStatus !== 'procedural_prototype_only_unlicensed_ip') {
      issues.push(`Unexpected license status ${prov.licenseOrPermissionStatus} for ${character.id}`);
    }
  }

  if (character.assetRef.hasInteractive3dPrototype && !character.assetRef.prototypeKey) {
    issues.push(`Prototype flag enabled without prototypeKey on ${character.id}`);
  }

  return {
    valid: issues.length === 0,
    issues,
  };
}

export interface OfflineStorageBudgetBreakdown {
  readonly phase022aInteractivePrototypeCount: number;
  readonly sharedTierFallbackCount: number;
  readonly sharedThreeRuntimeOverheadNote: string;
  readonly projectedPerCharacterGltfKb: Readonly<Record<'lightweight' | 'standard' | 'cinematic_heavy', number>>;
  readonly projectedFull100PackRangeMb: { readonly minMb: number; readonly maxMb: number };
  readonly activeCacheBudgetCapMb: number;
}

/**
 * Provides explicit architectural budget estimates while distinguishing projected Phase 02.2B
 * asset targets from measured runtime build artifacts (measured sizes are recorded separately
 * from Vite build telemetry).
 */
export function getProjectedOfflineStorageBudget(): OfflineStorageBudgetBreakdown {
  const counts = CHARACTER_CATALOGUE.reduce(
    (acc, item) => {
      acc[item.performanceClass] += 1;
      return acc;
    },
    { lightweight: 0, standard: 0, cinematic_heavy: 0 }
  );

  // Projected Draco-compressed GLB + KTX2/WebP texture targets for Phase 02.2B desktop offline pack.
  const projectedPerCharacterGltfKb = {
    lightweight: 420,
    standard: 780,
    cinematic_heavy: 1450,
  } as const;

  const nominalTotalKb =
    counts.lightweight * projectedPerCharacterGltfKb.lightweight +
    counts.standard * projectedPerCharacterGltfKb.standard +
    counts.cinematic_heavy * projectedPerCharacterGltfKb.cinematic_heavy;

  const nominalMb = Number((nominalTotalKb / 1024).toFixed(1));

  return {
    phase022aInteractivePrototypeCount: PROTOTYPE_CHARACTER_IDS.length,
    sharedTierFallbackCount: CHARACTER_CATALOGUE.length - PROTOTYPE_CHARACTER_IDS.length,
    sharedThreeRuntimeOverheadNote:
      'Isolated in lazy-loaded Vite chunk; adds 0 KB to initial Today workspace startup bundle.',
    projectedPerCharacterGltfKb,
    projectedFull100PackRangeMb: {
      minMb: Number((nominalMb * 0.85).toFixed(1)),
      maxMb: Number((nominalMb * 1.25).toFixed(1)),
    },
    activeCacheBudgetCapMb: 120,
  };
}
