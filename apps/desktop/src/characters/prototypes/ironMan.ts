import * as THREE from 'three';
import {
  buildArticulatedHeroRig,
  type CharacterPrototypeController,
  disposePrototypeHierarchy,
} from '../sculptHelpers.ts';
import { createChestEmblemTexture, createHeroFaceTexture } from '../textures.ts';

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Prototype 3 — Tony Stark (Iron Man — Bleeding Edge) — Level 45 Ascent Armor.
 * Signature visual identity: metallic crimson & brushed-gold nanotech plates locking onto a dark
 * undersuit chassis in clean sequence, radiant cyan triangular Arc Reactor + visor ignition,
 * rotating holographic HUD wrist rings, and dual palm + boot repulsor propulsion hover.
 */
export function createIronManPrototype(): CharacterPrototypeController {
  const root = new THREE.Group();

  const faceTex = createHeroFaceTexture('iron_man');
  const chestTex = createChestEmblemTexture('iron_man');

  const undersuitMat = new THREE.MeshStandardMaterial({
    color: '#1E242E',
    roughness: 0.42,
    metalness: 0.72,
  });
  const crimsonArmor = new THREE.MeshPhysicalMaterial({
    color: '#B51622',
    roughness: 0.22,
    metalness: 0.82,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
  });
  const goldArmor = new THREE.MeshPhysicalMaterial({
    color: '#F2BC46',
    roughness: 0.24,
    metalness: 0.88,
    clearcoat: 0.85,
  });
  const chestPlateMat = new THREE.MeshPhysicalMaterial({
    map: chestTex,
    roughness: 0.2,
    metalness: 0.82,
    clearcoat: 0.85,
  });
  const helmetFaceMat = new THREE.MeshPhysicalMaterial({
    map: faceTex,
    roughness: 0.2,
    metalness: 0.82,
    clearcoat: 0.88,
  });
  const cyanReactorMat = new THREE.MeshStandardMaterial({
    color: '#8CF0FF',
    emissive: '#40C9FF',
    emissiveIntensity: 2.2,
    roughness: 0.1,
    metalness: 0.2,
  });
  const repulsorJetMat = new THREE.MeshBasicMaterial({
    color: '#7CE8FF',
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const rig = buildArticulatedHeroRig({
    scale: 1.01,
    chestWidthScale: 1.07,
    waistWidthScale: 0.92,
    limbThickness: 1.0,
    headScale: 1.0,
    primaryMat: crimsonArmor,
    secondaryMat: crimsonArmor,
    gloveMat: crimsonArmor,
    bootMat: crimsonArmor,
    beltMat: goldArmor,
    faceMat: helmetFaceMat,
    torsoFrontMat: chestPlateMat,
  });
  root.add(rig.root);

  // Snap-on armor plate overlays that start disengaged during entrance and lock onto joints cleanly
  const armorPlates: Array<{
    mesh: THREE.Mesh;
    targetPos: THREE.Vector3;
    startPos: THREE.Vector3;
    startP: number;
    endP: number;
  }> = [];

  const registerPlate = (
    mesh: THREE.Mesh,
    parent: THREE.Object3D,
    targetPos: THREE.Vector3,
    flyOffset: THREE.Vector3,
    startP: number,
    endP: number
  ) => {
    mesh.position.copy(targetPos);
    mesh.castShadow = true;
    parent.add(mesh);
    armorPlates.push({
      mesh,
      targetPos: targetPos.clone(),
      startPos: targetPos.clone().add(flyOffset),
      startP,
      endP,
    });
  };

  // Sculpted Gold Shoulder Pauldrons
  for (const [dir, shoulder] of [
    [-1, rig.leftShoulder],
    [1, rig.rightShoulder],
  ] as const) {
    const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.118, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.58), goldArmor);
    pauldron.scale.set(1.15, 0.85, 1.05);
    pauldron.rotation.z = dir * -0.3;
    registerPlate(pauldron, shoulder, new THREE.Vector3(dir * 0.02, 0.055, 0), new THREE.Vector3(dir * 0.5, 0.4, 0), 0.18, 0.34);
  }

  // Chest Armor Shroud (sleek wide hexagonal sternum framing the glowing Arc Reactor!) + Gauntlets + Thighs
  const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.22, 0.06), crimsonArmor);
  registerPlate(chestPlate, rig.chest, new THREE.Vector3(0, 0.11, 0.125), new THREE.Vector3(0, 0.2, 0.55), 0.08, 0.24);

  for (const [dir, elbow, hip] of [
    [-1, rig.leftElbow, rig.leftHip],
    [1, rig.rightElbow, rig.rightHip],
  ] as const) {
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.078, 0.18, 12), goldArmor);
    registerPlate(cuff, elbow, new THREE.Vector3(0, -0.14, 0), new THREE.Vector3(dir * 0.45, -0.1, 0.3), 0.28, 0.44);

    const thighGold = new THREE.Mesh(new THREE.CylinderGeometry(0.108, 0.09, 0.22, 12), goldArmor);
    registerPlate(thighGold, hip, new THREE.Vector3(0, -0.18, 0.01), new THREE.Vector3(dir * 0.4, 0, 0.45), 0.36, 0.52);
  }

  // Helmet Gold Faceplate Snap Guard
  const helmetCrest = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.24), crimsonArmor);
  registerPlate(helmetCrest, rig.head, new THREE.Vector3(0, 0.16, 0.01), new THREE.Vector3(0, 0.55, -0.35), 0.44, 0.60);

  // Triangular Glowing Cyan Arc Reactor sitting prominently in front of chest armor plate
  const arcGroup = new THREE.Group();
  arcGroup.position.set(0, 0.11, 0.175);
  rig.chest.add(arcGroup);

  const arcCore = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.048, 0.024, 3), cyanReactorMat);
  arcCore.rotation.x = Math.PI / 2;
  arcCore.rotation.z = Math.PI;
  const arcBezel = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.012, 8, 24), goldArmor);
  arcGroup.add(arcCore, arcBezel);

  // Holographic Cyan Telemetry Rings floating outside forearm / chest
  const holoMat = new THREE.MeshBasicMaterial({
    color: '#40C9FF',
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const holoRingA = new THREE.Mesh(new THREE.RingGeometry(0.11, 0.126, 32), holoMat);
  holoRingA.position.set(0, -0.12, 0.09);
  holoRingA.rotation.x = Math.PI * 0.45;
  rig.rightElbow.add(holoRingA);

  const holoRingB = new THREE.Mesh(new THREE.RingGeometry(0.38, 0.395, 48, 1, 0, Math.PI * 1.4), holoMat);
  holoRingB.position.set(0, 0.1, 0.05);
  rig.chest.add(holoRingB);

  // Palm & Boot Repulsor Exhaust Cones
  const repulsorCones: THREE.Mesh[] = [];
  for (const parent of [rig.leftWrist, rig.rightWrist, rig.leftAnkle, rig.rightAnkle]) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.46, 16, 1, true), repulsorJetMat);
    cone.position.y = -0.24;
    parent.add(cone);
    repulsorCones.push(cone);
  }

  // Keep undersuit darker look on neck & abdomen
  rig.torsoMesh.material = chestPlateMat;

  const applyFlightHoverPose = (hoverY: number, pulse: number) => {
    rig.root.position.set(0, hoverY, 0);
    // Heroic 3/4 forward-facing levitation so gold faceplate, cyan visor & Arc Reactor shine toward user
    rig.root.rotation.set(-0.05, 0.26, 0);

    rig.pelvis.position.set(0, 0.94, 0);
    rig.pelvis.rotation.set(0.04, -0.14, 0);
    rig.torso.rotation.set(0.02, 0, 0);
    rig.chest.rotation.set(-0.04 + pulse * 0.02, -0.04, 0);
    rig.head.rotation.set(0.04, -0.1, 0);

    // Left forearm poised open toward camera showing Holographic HUD ring; right hand charging repulsor
    rig.leftShoulder.rotation.set(-0.35, 0.22, 0.36);
    rig.leftElbow.rotation.set(-0.78, 0, -0.12);
    rig.leftWrist.rotation.set(0.25, 0, 0);

    rig.rightShoulder.rotation.set(-0.48, -0.18, -0.45);
    rig.rightElbow.rotation.set(-0.55, 0, 0.15);
    rig.rightWrist.rotation.set(0.62, 0, 0);

    rig.leftHip.rotation.set(-0.18, 0.1, 0.14);
    rig.leftKnee.rotation.set(0.32, 0, 0);
    rig.leftAnkle.rotation.set(0.28, 0, 0);

    rig.rightHip.rotation.set(0.06, -0.08, -0.1);
    rig.rightKnee.rotation.set(0.14, 0, 0);
    rig.rightAnkle.rotation.set(0.35, 0, 0);
  };

  return {
    root,
    update(elapsedSec, mode, progress01, reducedMotion) {
      if (reducedMotion || mode === 'static') {
        armorPlates.forEach((ap) => {
          ap.mesh.position.copy(ap.targetPos);
          ap.mesh.scale.setScalar(1);
        });
        cyanReactorMat.emissiveIntensity = 1.9;
        repulsorJetMat.opacity = 0.22;
        holoMat.opacity = 0.45;
        applyFlightHoverPose(0.22, 0);
        rig.torsoMesh.material = chestPlateMat;
        return;
      }

      if (mode === 'demotion') {
        const t = clamp01(progress01);
        armorPlates.forEach((ap) => {
          ap.mesh.position.copy(ap.targetPos);
          ap.mesh.scale.setScalar(1);
        });
        applyFlightHoverPose(THREE.MathUtils.lerp(0.22, 0, t), 0);
        cyanReactorMat.emissiveIntensity = THREE.MathUtils.lerp(1.9, 0.35, t);
        repulsorJetMat.opacity = THREE.MathUtils.lerp(0.22, 0, t);
        holoMat.opacity = THREE.MathUtils.lerp(0.45, 0.1, t);
        return;
      }

      if (mode === 'entrance' || mode === 'reclaim') {
        const p = clamp01(progress01);
        // Phase 1: armor plates magnetically lock in sequence onto undersuit
        const armorLockDone = smoothstep(0.08, 0.62, p);
        rig.torsoMesh.material = armorLockDone > 0.35 ? chestPlateMat : undersuitMat;

        armorPlates.forEach((ap) => {
          const apProgress = smoothstep(ap.startP, ap.endP, p);
          const snap = 1 - Math.pow(1 - apProgress, 3);
          ap.mesh.position.lerpVectors(ap.startPos, ap.targetPos, snap);
          const impactPop = apProgress > 0.88 && apProgress < 1 ? 1.07 : 1;
          ap.mesh.scale.setScalar((0.35 + snap * 0.65) * impactPop);
        });

        // Phase 2: Cyan Arc Reactor + Visor power surge + Holo HUD ignition
        const powerSurge = smoothstep(0.54, 0.74, p);
        cyanReactorMat.emissiveIntensity = 0.25 + powerSurge * 2.5;
        holoMat.opacity = powerSurge * 0.72;
        holoRingA.rotation.z = elapsedSec * 2.4;
        holoRingB.rotation.z = -elapsedSec * 1.1;

        // Phase 3: Repulsor ignition lifts Mark suit off plinth into confident hover
        const lift = smoothstep(0.66, 0.98, p);
        repulsorJetMat.opacity = lift * 0.68;
        applyFlightHoverPose(lift * 0.28, Math.sin(p * Math.PI * 3) * (1 - p));
        repulsorCones.forEach((cone, idx) => {
          cone.scale.y = 0.65 + Math.sin(elapsedSec * 24 + idx) * 0.15;
        });
        return;
      }

      // Idle: poised propulsion levitation + reactor harmonic + counter-rotating HUD holo ring
      armorPlates.forEach((ap) => {
        ap.mesh.position.copy(ap.targetPos);
        ap.mesh.scale.setScalar(1);
      });
      rig.torsoMesh.material = chestPlateMat;

      const hover = 0.24 + Math.sin(elapsedSec * 1.8) * 0.055;
      const pulse = Math.sin(elapsedSec * 3.1);
      applyFlightHoverPose(hover, pulse);
      cyanReactorMat.emissiveIntensity = 1.8 + pulse * 0.45;
      holoMat.opacity = 0.56 + Math.sin(elapsedSec * 2.2) * 0.14;
      holoRingA.rotation.z = elapsedSec * 1.9;
      holoRingB.rotation.z = -elapsedSec * 0.85;
      repulsorJetMat.opacity = 0.42 + Math.sin(elapsedSec * 16) * 0.1;
      repulsorCones.forEach((cone, idx) => {
        cone.scale.y = 0.7 + Math.sin(elapsedSec * 18 + idx) * 0.12;
      });
    },
    dispose() {
      disposePrototypeHierarchy(root);
    },
  };
}
