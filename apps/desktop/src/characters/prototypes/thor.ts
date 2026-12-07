import * as THREE from 'three';
import {
  buildArticulatedHeroRig,
  type CharacterPrototypeController,
  createVertexAnimatedCape,
  disposePrototypeHierarchy,
} from '../sculptHelpers.ts';
import { createChestEmblemTexture, createHeroFaceTexture } from '../textures.ts';

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

function buildLightningBranch(points: THREE.Vector3[], radius: number, mat: THREE.Material): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, 24, radius, 6, false);
  return new THREE.Mesh(geo, mat);
}

/**
 * Prototype 4 — Thor Odinson (God of Thunder) — Level 72 Mastery Sentinel.
 * Signature visual identity: heavy Asgardian armor + 6 glowing silver chest discs, sweeping golden locks,
 * vertex-billowing crimson cape, carved Mjölnir warhammer with cyan lightning inlays, overhead Bifrost
 * storm vortex ring, non-strobing branched 3D lightning arcs, and heroic thunder-slam shockwave.
 */
export function createThorPrototype(): CharacterPrototypeController {
  const root = new THREE.Group();

  const faceTex = createHeroFaceTexture('thor');
  const chestTex = createChestEmblemTexture('thor');

  const asgardPlateMat = new THREE.MeshPhysicalMaterial({
    color: '#1E2A3F',
    roughness: 0.34,
    metalness: 0.68,
    clearcoat: 0.35,
  });
  const chestArmorMat = new THREE.MeshPhysicalMaterial({
    map: chestTex,
    roughness: 0.34,
    metalness: 0.65,
  });
  const silverDiscMat = new THREE.MeshPhysicalMaterial({
    color: '#DCE4F0',
    emissive: '#40C9FF',
    emissiveIntensity: 0.15,
    roughness: 0.2,
    metalness: 0.92,
  });
  const uruMetalMat = new THREE.MeshPhysicalMaterial({
    color: '#768396',
    roughness: 0.26,
    metalness: 0.86,
    clearcoat: 0.5,
  });
  const capeMat = new THREE.MeshPhysicalMaterial({
    color: '#A91722',
    roughness: 0.62,
    metalness: 0.06,
    sheen: 0.7,
    sheenColor: '#FF4B5C',
    side: THREE.DoubleSide,
  });
  const blondeHairMat = new THREE.MeshStandardMaterial({
    color: '#DFB054',
    roughness: 0.48,
    metalness: 0.12,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: '#4D2B1A',
    roughness: 0.68,
    metalness: 0.08,
  });
  const lightningMat = new THREE.MeshBasicMaterial({
    color: '#9CF0FF',
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const shockwaveMat = new THREE.MeshBasicMaterial({
    color: '#6CE5FF',
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const faceMat = new THREE.MeshStandardMaterial({
    map: faceTex,
    roughness: 0.82,
    metalness: 0.0,
  });

  const rig = buildArticulatedHeroRig({
    scale: 1.06,
    chestWidthScale: 1.15,
    waistWidthScale: 0.96,
    limbThickness: 1.1,
    headScale: 0.98,
    primaryMat: asgardPlateMat,
    secondaryMat: asgardPlateMat,
    gloveMat: leatherMat,
    bootMat: leatherMat,
    beltMat: uruMetalMat,
    faceMat,
    torsoFrontMat: chestArmorMat,
  });
  root.add(rig.root);

  // Six Asgardian Silver Chest Armor Discs
  for (const rowY of [0.18, 0.04, -0.1]) {
    for (const dir of [-1, 1]) {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.025, 20), silverDiscMat);
      disc.rotation.x = Math.PI / 2;
      disc.position.set(dir * 0.135, rowY, 0.182);
      disc.rotation.z = dir * -0.12;
      rig.chest.add(disc);
    }
  }

  // Crimson Shoulder Clasps & Flowing Vertex-Animated Asgardian Cape
  for (const dir of [-1, 1]) {
    const clasp = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.032, 18), silverDiscMat);
    clasp.rotation.x = Math.PI / 2.2;
    clasp.position.set(dir * 0.24, 0.27, -0.04);
    rig.chest.add(clasp);
  }

  const cape = createVertexAnimatedCape(0.68, 1.24, 1.5, capeMat);
  cape.mesh.position.set(0, 0.28, -0.15);
  rig.chest.add(cape.mesh);

  // Rich sculpted Norse golden mane + silver brow circlet framing Thor's hero silhouette
  const hairCrown = new THREE.Mesh(
    new THREE.SphereGeometry(0.166, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.54),
    blondeHairMat
  );
  hairCrown.position.set(0, 0.035, -0.02);
  hairCrown.rotation.x = -0.34;
  rig.head.add(hairCrown);

  const browCirclet = new THREE.Mesh(new THREE.TorusGeometry(0.152, 0.015, 8, 28), uruMetalMat);
  browCirclet.rotation.x = Math.PI / 2 - 0.14;
  browCirclet.position.set(0, 0.075, 0.008);
  rig.head.add(browCirclet);

  for (const dir of [-1, 1]) {
    for (const [offsetZ, spreadX, len] of [
      [-0.04, 0.14, 0.28],
      [-0.09, 0.12, 0.34],
      [-0.13, 0.06, 0.36],
    ]) {
      const lock = new THREE.Mesh(new THREE.ConeGeometry(0.064, len, 10), blondeHairMat);
      lock.position.set(dir * spreadX, -0.055, offsetZ);
      lock.rotation.z = dir * 0.18;
      lock.rotation.x = -0.22;
      rig.head.add(lock);
    }
  }

  // Mjölnir Warhammer anchored cleanly in Right Wrist
  const mjolnir = new THREE.Group();
  mjolnir.position.set(0, -0.055, 0.05);
  mjolnir.rotation.x = Math.PI / 2;
  rig.rightWrist.add(mjolnir);

  const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 0.48, 12), leatherMat);
  haft.position.y = -0.16;
  const pommel = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.01, 8, 16), leatherMat);
  pommel.position.y = -0.41;

  const hammerHead = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.17), uruMetalMat);
  hammerHead.position.y = 0.08;
  hammerHead.castShadow = true;

  const runeBand = new THREE.Mesh(
    new THREE.TorusGeometry(0.11, 0.01, 8, 24),
    new THREE.MeshBasicMaterial({ color: '#70E8FF' })
  );
  runeBand.rotation.y = Math.PI / 2;
  runeBand.position.y = 0.08;
  mjolnir.add(haft, pommel, hammerHead, runeBand);

  // Overhead Storm Vortex Halo + Smooth Non-Strobing 3D Lightning Bolts
  const stormGroup = new THREE.Group();
  root.add(stormGroup);

  const skyVortex = new THREE.Mesh(
    new THREE.TorusGeometry(1.15, 0.04, 12, 48),
    new THREE.MeshBasicMaterial({ color: '#4589FF', transparent: true, opacity: 0.25, depthWrite: false })
  );
  skyVortex.rotation.x = Math.PI / 2;
  skyVortex.position.y = 3.1;
  stormGroup.add(skyVortex);

  const bolts: THREE.Mesh[] = [
    buildLightningBranch(
      [
        new THREE.Vector3(-0.7, 3.05, -0.2),
        new THREE.Vector3(-0.42, 2.45, 0.1),
        new THREE.Vector3(-0.58, 1.9, -0.08),
        new THREE.Vector3(0.28, 1.55, 0.22),
      ],
      0.018,
      lightningMat
    ),
    buildLightningBranch(
      [
        new THREE.Vector3(0.85, 3.05, 0.1),
        new THREE.Vector3(0.55, 2.35, -0.15),
        new THREE.Vector3(0.64, 1.75, 0.18),
        new THREE.Vector3(0.32, 1.52, 0.25),
      ],
      0.015,
      lightningMat
    ),
  ];
  bolts.forEach((b) => stormGroup.add(b));

  const shockwave = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.5, 48), shockwaveMat);
  shockwave.rotation.x = -Math.PI / 2;
  shockwave.position.y = 0.04;
  root.add(shockwave);

  const applyProudAsgardStance = (breath: number) => {
    rig.root.position.set(0, 0, 0);
    rig.root.rotation.set(0, 0.22, 0);
    rig.pelvis.position.set(0, 0.99 + breath * 0.018, 0);
    rig.pelvis.rotation.set(-0.04, -0.12, 0);
    rig.torso.rotation.set(-0.04, -0.04, 0);
    rig.chest.rotation.set(-0.07 + breath * 0.025, -0.05, 0);
    rig.head.rotation.set(-0.04, -0.08, 0);

    // Mjölnir raised powerfully out to Thor's right side so torso discs + face read unobscured!
    rig.rightShoulder.rotation.set(-0.72, -0.22, -0.68);
    rig.rightElbow.rotation.set(-0.55, 0, 0.15);
    rig.rightWrist.rotation.set(-0.25, 0, -0.22);

    rig.leftShoulder.rotation.set(0.14, 0.14, 0.34);
    rig.leftElbow.rotation.set(-0.42, 0, -0.15);

    rig.leftHip.rotation.set(-0.16, 0.14, 0.16);
    rig.leftKnee.rotation.set(0.24, 0, 0);
    rig.leftAnkle.rotation.set(-0.08, 0, -0.1);

    rig.rightHip.rotation.set(0.14, -0.14, -0.18);
    rig.rightKnee.rotation.set(0.16, 0, 0);
    rig.rightAnkle.rotation.set(-0.22, 0, 0.12);
  };

  return {
    root,
    update(elapsedSec, mode, progress01, reducedMotion) {
      if (reducedMotion || mode === 'static') {
        applyProudAsgardStance(0);
        cape.updateWave(0.6, 0.35, 0.25);
        lightningMat.opacity = 0.18;
        shockwaveMat.opacity = 0.22;
        shockwave.scale.setScalar(2.4);
        silverDiscMat.emissiveIntensity = 0.45;
        return;
      }

      if (mode === 'demotion') {
        const t = clamp01(progress01);
        applyProudAsgardStance(0);
        rig.rightShoulder.rotation.x = THREE.MathUtils.lerp(-0.85, -0.25, t);
        cape.updateWave(elapsedSec, THREE.MathUtils.lerp(0.35, 0.12, t), 0.2);
        lightningMat.opacity = 0;
        shockwaveMat.opacity = 0;
        silverDiscMat.emissiveIntensity = 0.1;
        return;
      }

      if (mode === 'entrance' || mode === 'reclaim') {
        const p = clamp01(progress01);
        if (p < 0.48) {
          // Thunderous aerial descent from Bifrost vortex
          const dp = p / 0.48;
          const descEase = Math.pow(dp, 1.45);
          rig.root.position.set(0, THREE.MathUtils.lerp(2.15, 0.08, descEase), 0);
          rig.root.rotation.set(THREE.MathUtils.lerp(0.28, 0.15, descEase), -0.18, 0);
          rig.pelvis.position.set(0, 0.96, 0);
          // Overhead two-fisted/hammer plunge windup
          rig.rightShoulder.rotation.set(-2.3, -0.15, -0.25);
          rig.rightElbow.rotation.set(-0.35, 0, 0);
          rig.leftShoulder.rotation.set(-0.6, 0.15, 0.45);
          rig.leftKnee.rotation.set(0.45, 0, 0);
          cape.updateWave(elapsedSec * 2.2, 0.95, 1.8);
          lightningMat.opacity = 0.45 + Math.sin(p * Math.PI * 3) * 0.25;
          shockwaveMat.opacity = 0;
        } else {
          // Ground impact hammer slam -> glowing cyan shockwave -> rising proud pose
          const sp = (p - 0.48) / 0.52;
          const settle = Math.min(1, sp * 1.35);
          applyProudAsgardStance(0);
          if (sp < 0.3) {
            const crouch = Math.sin((sp / 0.3) * Math.PI);
            rig.pelvis.position.y = 0.99 - crouch * 0.26;
            rig.torso.rotation.x = crouch * 0.35;
          }
          cape.updateWave(elapsedSec * 1.4, THREE.MathUtils.lerp(0.85, 0.38, settle), 1.35);
          const waveExpand = Math.min(1, sp * 1.25);
          shockwave.scale.setScalar(1 + waveExpand * 4.8);
          shockwaveMat.opacity = Math.sin(waveExpand * Math.PI) * 0.72;
          lightningMat.opacity = (1 - sp) * 0.55;
        }
        silverDiscMat.emissiveIntensity = 0.2 + Math.sin(p * Math.PI) * 0.85;
        skyVortex.rotation.z = elapsedSec * 1.4;
        return;
      }

      // Idle: dignified Norse breath, smooth swirling wind cape, occasional subtle hammer glow spark
      const breath = Math.sin(elapsedSec * 1.7);
      applyProudAsgardStance(breath);
      cape.updateWave(elapsedSec, 0.36 + Math.sin(elapsedSec * 1.1) * 0.08, 0.85);
      skyVortex.rotation.z = elapsedSec * 0.65;
      lightningMat.opacity = 0.08 + Math.pow(Math.max(0, Math.sin(elapsedSec * 1.3)), 6) * 0.35;
      shockwaveMat.opacity = 0;
      silverDiscMat.emissiveIntensity = 0.32 + Math.sin(elapsedSec * 2.2) * 0.14;
    },
    dispose() {
      disposePrototypeHierarchy(root);
    },
  };
}
