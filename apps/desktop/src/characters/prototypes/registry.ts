import * as THREE from 'three';
import type { CharacterDefinition } from '@me/contracts';
import {
  type CharacterPrototypeController,
  createLatheLimb,
  disposePrototypeHierarchy,
} from '../sculptHelpers.ts';
import { createDaredevilPrototype } from './daredevil.ts';
import { createGalactusPrototype } from './galactus.ts';
import { createIronManPrototype } from './ironMan.ts';
import { createScarletWitchPrototype } from './scarletWitch.ts';
import { createSpiderManPrototype } from './spiderMan.ts';
import { createThorPrototype } from './thor.ts';

/**
 * Clean fallback sculptural trophy emblem rendered when a character from levels 1..100
 * does not yet have a dedicated Phase 02.2B hero rig bundled, proving graceful
 * zero-crash missing-asset handling inside the shared 3D stage.
 */
export function createTierFallbackEmblem(character: CharacterDefinition): CharacterPrototypeController {
  const root = new THREE.Group();

  const primaryMat = new THREE.MeshPhysicalMaterial({
    color: character.accentColors.primaryHex,
    roughness: 0.28,
    metalness: 0.65,
    clearcoat: 0.75,
  });
  const energyMat = new THREE.MeshStandardMaterial({
    color: character.accentColors.energyHex,
    emissive: character.accentColors.energyHex,
    emissiveIntensity: 1.25,
    roughness: 0.2,
  });

  const coreGeo = createLatheLimb(
    [
      [0.01, 0],
      [0.34, 0.35],
      [0.48, 0.95],
      [0.3, 1.55],
      [0.01, 1.9],
    ],
    Math.max(5, character.tierIndex + 4)
  );
  const totem = new THREE.Mesh(coreGeo, primaryMat);
  totem.position.y = 0.25;
  totem.castShadow = true;
  root.add(totem);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.65, 0.025, 10, 48), energyMat);
  ring.position.y = 1.2;
  ring.rotation.x = Math.PI * 0.38;
  root.add(ring);

  return {
    root,
    update(elapsedSec, mode, progress01, reducedMotion) {
      if (reducedMotion || mode === 'static') {
        totem.position.y = 0.28;
        totem.rotation.y = 0.35;
        ring.rotation.z = 0.4;
        return;
      }
      if (mode === 'entrance' || mode === 'reclaim') {
        const s = 0.5 + Math.min(1, progress01) * 0.5;
        totem.scale.setScalar(s);
        totem.rotation.y = progress01 * Math.PI * 2;
        ring.rotation.z = progress01 * Math.PI * 2.5;
        return;
      }
      totem.scale.setScalar(1);
      totem.position.y = 0.28 + Math.sin(elapsedSec * 1.6) * 0.05;
      totem.rotation.y = elapsedSec * 0.45;
      ring.rotation.z = -elapsedSec * 0.7;
      ring.rotation.y = Math.sin(elapsedSec * 0.9) * 0.3;
    },
    dispose() {
      disposePrototypeHierarchy(root);
    },
  };
}

export function createCharacterController(
  character: CharacterDefinition,
  forceMissingAssetFallback = false
): { controller: CharacterPrototypeController; renderMode: 'interactive_3d' | 'tier_sculpt_fallback' } {
  if (!forceMissingAssetFallback && character.assetRef.hasInteractive3dPrototype) {
    switch (character.assetRef.prototypeKey) {
      case 'daredevil':
        return { controller: createDaredevilPrototype(), renderMode: 'interactive_3d' };
      case 'spider_man':
        return { controller: createSpiderManPrototype(), renderMode: 'interactive_3d' };
      case 'iron_man':
        return { controller: createIronManPrototype(), renderMode: 'interactive_3d' };
      case 'thor':
        return { controller: createThorPrototype(), renderMode: 'interactive_3d' };
      case 'scarlet_witch':
        return { controller: createScarletWitchPrototype(), renderMode: 'interactive_3d' };
      case 'galactus':
        return { controller: createGalactusPrototype(), renderMode: 'interactive_3d' };
    }
  }

  return {
    controller: createTierFallbackEmblem(character),
    renderMode: 'tier_sculpt_fallback',
  };
}
