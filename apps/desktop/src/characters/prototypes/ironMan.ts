import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CharacterPrototypeController } from '../sculptHelpers.ts';
import { disposePrototypeHierarchy } from '../sculptHelpers.ts';
import ironManChibiUrl from '../assets/iron_man_chibi.glb?url';

export interface IronManTelemetryInfo {
  readonly assetLoadMs: number;
  readonly assetUrl: string;
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Prototype — Tony Stark (Iron Man — Level 45 Ascent Chibi Collectible)
 * Loads the offline-compiled, Catmull-Clark subdivided, 19-bone rigged binary GLB asset
 * (`apps/desktop/src/characters/assets/iron_man_chibi.glb`) and animates skeletal bones
 * directly with smooth anticipation, repulsor levitation, landing compression, and hero idle.
 */
export function createIronManPrototype(
  onAssetLoaded?: (info: IronManTelemetryInfo) => void
): CharacterPrototypeController {
  const root = new THREE.Group();
  const modelHolder = new THREE.Group();
  root.add(modelHolder);

  // Clean subtle ground/repulsor ring effect rendered strictly during Stage 3–5 animation (opacity 0 in static views!)
  const repulsorHaloMat = new THREE.MeshBasicMaterial({
    color: '#63E5FF',
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const repulsorGroundRing = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.56, 48), repulsorHaloMat);
  repulsorGroundRing.rotation.x = -Math.PI / 2;
  repulsorGroundRing.position.y = 0.015;
  root.add(repulsorGroundRing);

  // Palm & boot propulsion cones (visible strictly during airborne Stage 3 repulsor flight)
  const jetMat = new THREE.MeshBasicMaterial({
    color: '#7CEEFF',
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const bootJetL = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.42, 16, 1, true), jetMat);
  const bootJetR = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.42, 16, 1, true), jetMat);
  bootJetL.position.set(0.16, -0.18, 0.03);
  bootJetR.position.set(-0.16, -0.18, 0.03);
  root.add(bootJetL, bootJetR);

  // Restrained palm charge sphere (Stage 5 & idle subtle pulse)
  const palmChargeMat = new THREE.MeshBasicMaterial({
    color: '#80F2FF',
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const palmChargeOrb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 16), palmChargeMat);
  palmChargeOrb.visible = false;

  const bones: Record<string, THREE.Bone> = {};
  const emissiveMaterials: THREE.MeshStandardMaterial[] = [];
  let skeletonLoaded = false;

  const tLoadStart = performance.now();
  const loader = new GLTFLoader();
  loader.load(
    ironManChibiUrl,
    (gltf) => {
      const assetRoot = gltf.scene;
      assetRoot.traverse((obj) => {
        if ((obj as THREE.Bone).isBone) {
          const b = obj as THREE.Bone;
          bones[b.name] = b;
        }
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          // Critical: prevent SkinnedMesh frustum culling pop during articulated poses
          mesh.frustumCulled = false;
          mesh.castShadow = true;
          mesh.receiveShadow = true;

          const rawMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          rawMats.forEach((m) => {
            if (m instanceof THREE.MeshStandardMaterial) {
              if (m.name === 'CrimsonArmorSatin') {
                m.roughness = 0.34;
                m.metalness = 0.42;
                m.envMapIntensity = 0.85;
              } else if (m.name === 'WarmGoldPlate') {
                m.roughness = 0.28;
                m.metalness = 0.68;
                m.envMapIntensity = 0.95;
              } else if (m.name === 'CyanRepulsorCore') {
                m.emissiveIntensity = 1.1;
                if (!emissiveMaterials.includes(m)) emissiveMaterials.push(m);
              }
            }
          });
        }
      });

      if (bones['HandR']) {
        palmChargeOrb.position.set(0, -0.04, 0.09);
        bones['HandR'].add(palmChargeOrb);
      }

      modelHolder.add(assetRoot);
      skeletonLoaded = true;
      onAssetLoaded?.({
        assetLoadMs: Number((performance.now() - tLoadStart).toFixed(2)),
        assetUrl: ironManChibiUrl,
      });
    },
    undefined,
    (err) => {
      console.error('Failed to load Iron Man Chibi GLB:', err);
    }
  );

  const setBoneRot = (name: string, x: number, y: number, z: number) => {
    const b = bones[name];
    if (b) b.rotation.set(x, y, z);
  };

  const applyNeutralInspectionPose = () => {
    modelHolder.position.set(0, 0, 0);
    modelHolder.rotation.set(0, 0, 0);
    modelHolder.scale.setScalar(1);
    for (const b of Object.values(bones)) {
      b.rotation.set(0, 0, 0);
    }
    if (bones['Pelvis']) bones['Pelvis'].position.set(0, 0.56, 0);
    // Keep neutral pose super crisp slightly open athletic stance so static front/side/rear read cleanly
    setBoneRot('ShoulderL', 0, 0, 0.06);
    setBoneRot('ShoulderR', 0, 0, -0.06);
    setBoneRot('ElbowL' in bones ? 'ArmL' : 'ArmL', 0, 0, 0.06);
    setBoneRot('ArmR', 0, 0, -0.06);
    palmChargeOrb.visible = false;
    jetMat.opacity = 0;
    repulsorHaloMat.opacity = 0;
    emissiveMaterials.forEach((m) => {
      m.emissiveIntensity = 1.45;
    });
  };

  /**
   * Authoritative Collectible Hero Pose (MONOPOLY GO! inspired asymmetric heroic crouch):
   * - Grounded wide bent-knee stance
   * - Rotated muscular chibi barrel torso toward viewer
   * - Extended right arm + open 5-finger palm repulsor aiming toward viewer
   * - Left arm pulled back with clenched gauntlet fist
   * - Massive sculpted helmet angled boldly looking at the viewer
   */
  const applyHeroCollectiblePose = (breath: number, extraRootY = 0, crouchCompress = 0, pulseBoost = 0) => {
    modelHolder.position.set(0, extraRootY - crouchCompress * 0.065, 0);
    modelHolder.rotation.set(0, 0.14, 0);
    modelHolder.scale.setScalar(1);

    if (bones['Pelvis']) {
      bones['Pelvis'].position.set(0, 0.525 - crouchCompress * 0.04 + breath * 0.012, 0);
      bones['Pelvis'].rotation.set(0.06, -0.22, 0);
    }

    setBoneRot('Spine', 0.08 + breath * 0.025, 0.12, 0);
    setBoneRot('Chest', -0.04 + breath * 0.02, 0.16, -0.03);
    // Huge chibi helmet faces camera cleanly with assertive slight downward tilt
    setBoneRot('Head', 0.07 - breath * 0.02, -0.14, -0.05);

    // Character's RIGHT arm (-X side -> Open 5-finger Repulsor Hand) projected boldly forward toward camera!
    setBoneRot('ShoulderR', -0.12, 0.08, -0.12);
    setBoneRot('ArmR', -1.28 + breath * 0.04, 0.12, -0.30);
    setBoneRot('ForearmR', -0.18, 0.08, 0.06);
    // Bend wrist UP (-0.98 rad) so viewer sees crisp round glowing Palm Repulsor + 5 splayed fingers!
    setBoneRot('HandR', -0.98, -0.14, 0.14);

    // Character's LEFT arm (+X side -> Clenched Hero Fist) pulled back dynamically in action guard!
    setBoneRot('ShoulderL', 0.12, -0.1, 0.14);
    setBoneRot('ArmL', 0.28 - breath * 0.03, -0.15, 0.36);
    setBoneRot('ForearmL', -1.12, -0.08, -0.14);
    setBoneRot('HandL', 0.12, -0.35, -0.1);

    // Wide Grounded Power Squat Legs with Firm Flat Foot Contact at y ≈ 0.0
    setBoneRot('ThighR', -0.44 - crouchCompress * 0.18, 0.16, -0.24);
    setBoneRot('ShinR', 0.56 + crouchCompress * 0.24, 0, 0);
    setBoneRot('FootR', -0.14 - crouchCompress * 0.06, 0.22, 0.16);

    setBoneRot('ThighL', 0.18 - crouchCompress * 0.12, -0.16, 0.22);
    setBoneRot('ShinL', 0.34 + crouchCompress * 0.2, 0, 0);
    setBoneRot('FootL', -0.48 - crouchCompress * 0.08, -0.18, -0.14);

    emissiveMaterials.forEach((m) => {
      m.emissiveIntensity = 1.1 + pulseBoost;
    });
  };

  return {
    root,
    update(elapsedSec, mode, progress01, reducedMotion) {
      if (!skeletonLoaded) return;

      // Clean un-animated neutral T/A inspect mode when `mode === 'neutral'` via cast or `static`
      if ((mode as string) === 'neutral_inspect') {
        applyNeutralInspectionPose();
        return;
      }

      if (reducedMotion || mode === 'static') {
        applyHeroCollectiblePose(0, 0, 0, 0);
        palmChargeOrb.visible = false;
        jetMat.opacity = 0;
        repulsorHaloMat.opacity = 0;
        return;
      }

      if (mode === 'demotion') {
        const t = clamp01(progress01);
        applyHeroCollectiblePose(0, 0, t * 0.18, -t * 0.9);
        palmChargeOrb.visible = false;
        jetMat.opacity = 0;
        repulsorHaloMat.opacity = 0;
        return;
      }

      // 5-Stage 4.4s Entrance Choreography (Arrival -> Armor/Reactor Ignition -> Repulsor Flight -> Hero Landing -> Palm Charge & Idle Reveal)
      if (mode === 'entrance' || mode === 'reclaim') {
        const p = clamp01(progress01);

        if (p < 0.16) {
          // Stage 1 (0.00..0.16): Grounded arrival settle + subtle power scan
          const sp = p / 0.16;
          applyNeutralInspectionPose();
          modelHolder.scale.setScalar(0.92 + sp * 0.08);
          emissiveMaterials.forEach((m) => {
            m.emissiveIntensity = 0.08;
          });
          repulsorHaloMat.opacity = sp * 0.24;
          repulsorGroundRing.scale.setScalar(0.75 + sp * 0.25);
        } else if (p < 0.36) {
          // Stage 2 (0.16..0.36): Armour lock & Arc Reactor + Visor eye illumination
          const ip = smoothstep(0.16, 0.36, p);
          applyNeutralInspectionPose();
          setBoneRot('Chest', -0.08 * Math.sin(ip * Math.PI), 0, 0);
          setBoneRot('Head', 0.06 * (1 - ip), 0, 0);
          setBoneRot('ArmL', 0, 0, 0.15 + ip * 0.18);
          setBoneRot('ArmR', 0, 0, -0.15 - ip * 0.18);
          emissiveMaterials.forEach((m) => {
            m.emissiveIntensity = 0.08 + ip * 1.9;
          });
          repulsorHaloMat.opacity = 0.24 + Math.sin(ip * Math.PI) * 0.22;
        } else if (p < 0.64) {
          // Stage 3 (0.36..0.64): Repulsor flight rise with articulated flight posture
          const fp = (p - 0.36) / 0.28;
          const arcY = Math.sin(fp * Math.PI) * 0.72;
          applyNeutralInspectionPose();
          modelHolder.position.y = arcY;
          modelHolder.rotation.y = THREE.MathUtils.lerp(0, 0.14, smoothstep(0, 1, fp));
          setBoneRot('Spine', -0.14, 0.06, 0);
          setBoneRot('Chest', -0.1, 0.08, 0);
          setBoneRot('Head', -0.18, -0.06, 0);
          setBoneRot('ArmL', 0.35, 0, 0.42);
          setBoneRot('ForearmL', -0.3, 0, 0);
          setBoneRot('ArmR', 0.35, 0, -0.42);
          setBoneRot('ForearmR', -0.3, 0, 0);
          setBoneRot('ThighL', 0.14, 0, 0.08);
          setBoneRot('ShinL', 0.28, 0, 0);
          setBoneRot('ThighR', -0.12, 0, -0.08);
          setBoneRot('ShinR', 0.16, 0, 0);

          jetMat.opacity = Math.sin(fp * Math.PI) * 0.78;
          bootJetL.position.y = arcY - 0.14;
          bootJetR.position.y = arcY - 0.14;
          bootJetL.scale.y = 0.8 + Math.sin(elapsedSec * 28) * 0.18;
          bootJetR.scale.y = 0.8 + Math.cos(elapsedSec * 28) * 0.18;
          repulsorHaloMat.opacity = 0.36;
          repulsorGroundRing.scale.setScalar(1 + Math.sin(fp * Math.PI) * 0.65);
        } else if (p < 0.82) {
          // Stage 4 (0.64..0.82): Grounded hero landing + knee/torso compression bounce
          const lp = (p - 0.64) / 0.18;
          const dropY = (1 - smoothstep(0, 0.45, lp)) * 0.18;
          const squash = Math.sin(clamp01((lp - 0.25) / 0.75) * Math.PI);
          jetMat.opacity = Math.max(0, (1 - lp * 3) * 0.5);
          applyHeroCollectiblePose(0, dropY, squash * 0.9, 0.2);
          repulsorHaloMat.opacity = Math.sin(lp * Math.PI) * 0.48;
          repulsorGroundRing.scale.setScalar(0.9 + lp * 1.15);
          palmChargeOrb.visible = false;
        } else {
          // Stage 5 (0.82..1.00): Extended repulsor charge + settle into heroic stance
          const rp = (p - 0.82) / 0.18;
          const charge = Math.sin(rp * Math.PI);
          jetMat.opacity = 0;
          repulsorHaloMat.opacity = (1 - rp) * 0.22;
          applyHeroCollectiblePose(0, 0, 0, charge * 0.95);
          setBoneRot('ArmR', -1.28 - charge * 0.14, 0.12, -0.30);
          palmChargeOrb.visible = true;
          palmChargeMat.opacity = charge * 0.75;
          palmChargeOrb.scale.setScalar(0.65 + charge * 0.55);
        }
        return;
      }

      // Idle Animation: subtle weight shift, helmet gaze, Arc Reactor soft breathing & periodic palm glint
      jetMat.opacity = 0;
      repulsorHaloMat.opacity = 0;
      const breath = Math.sin(elapsedSec * 2.1);
      const palmWindow = Math.pow(Math.max(0, Math.sin(elapsedSec * 0.78)), 6);
      applyHeroCollectiblePose(breath, 0, 0, breath * 0.16 + palmWindow * 0.75);
      // Subtle heroic head adjustment & fist tension
      if (bones['Head']) {
        bones['Head'].rotation.y = -0.14 + Math.sin(elapsedSec * 0.95) * 0.06;
      }
      if (bones['ArmR']) {
        bones['ArmR'].rotation.x = -1.28 + breath * 0.04 - palmWindow * 0.1;
      }
      palmChargeOrb.visible = palmWindow > 0.04;
      palmChargeMat.opacity = palmWindow * 0.55;
      palmChargeOrb.scale.setScalar(0.75 + palmWindow * 0.38);
    },
    dispose() {
      disposePrototypeHierarchy(root);
    },
  };
}
