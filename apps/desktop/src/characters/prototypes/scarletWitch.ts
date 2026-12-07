import * as THREE from 'three';
import {
  buildArticulatedHeroRig,
  type CharacterPrototypeController,
  createVertexAnimatedCape,
  disposePrototypeHierarchy,
} from '../sculptHelpers.ts';
import {
  createChestEmblemTexture,
  createHeroFaceTexture,
  createHexMagicCircleTexture,
} from '../textures.ts';

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

function buildChaosRibbon(radius: number, turns: number, height: number, mat: THREE.Material): THREE.Mesh {
  const pts: THREE.Vector3[] = [];
  const steps = 42;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const angle = t * Math.PI * 2 * turns;
    const r = radius * (0.45 + Math.sin(t * Math.PI) * 0.72);
    pts.push(new THREE.Vector3(Math.cos(angle) * r, t * height + 0.12, Math.sin(angle) * r));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.Mesh(new THREE.TubeGeometry(curve, 54, 0.022, 8, false), mat);
}

/**
 * Prototype 5 — Wanda Maximoff (Scarlet Witch) — Level 88 Legacy Mystic.
 * Signature visual identity: iconic sculpted horned Scarlet Tiara crown, sheer flowing two-tail
 * Chaos coat, double helical crimson energy ribbons, iridescent rotating Reality-Shaping Hex Prisms,
 * glowing geometric mandala runes on both palms, and poised mystic levitation.
 */
export function createScarletWitchPrototype(): CharacterPrototypeController {
  const root = new THREE.Group();

  const faceTex = createHeroFaceTexture('scarlet_witch');
  const chestTex = createChestEmblemTexture('scarlet_witch');
  const hexCircleTex = createHexMagicCircleTexture('#FF3355');

  const scarletCorsetMat = new THREE.MeshPhysicalMaterial({
    map: chestTex,
    roughness: 0.36,
    metalness: 0.16,
    clearcoat: 0.35,
  });
  const burgundyCloth = new THREE.MeshPhysicalMaterial({
    color: '#690D24',
    roughness: 0.5,
    metalness: 0.08,
    sheen: 0.75,
    sheenColor: '#FF4D6A',
  });
  const crimsonCrownMat = new THREE.MeshPhysicalMaterial({
    color: '#D91A3C',
    emissive: '#FF2A55',
    emissiveIntensity: 0.45,
    roughness: 0.24,
    metalness: 0.65,
    clearcoat: 0.8,
  });
  const sheerCoatMat = new THREE.MeshPhysicalMaterial({
    color: '#B81332',
    roughness: 0.42,
    transparent: true,
    opacity: 0.84,
    sheen: 0.9,
    sheenColor: '#FF5C7A',
    side: THREE.DoubleSide,
  });
  const darkBootsMat = new THREE.MeshStandardMaterial({
    color: '#260812',
    roughness: 0.45,
    metalness: 0.25,
  });
  const auburnHairMat = new THREE.MeshStandardMaterial({
    color: '#6B2A1E',
    roughness: 0.52,
    metalness: 0.05,
  });
  const faceMat = new THREE.MeshStandardMaterial({
    map: faceTex,
    roughness: 0.82,
    metalness: 0.0,
  });

  const rig = buildArticulatedHeroRig({
    scale: 0.95,
    chestWidthScale: 0.86,
    waistWidthScale: 0.78,
    limbThickness: 0.82,
    headScale: 0.98,
    primaryMat: burgundyCloth,
    secondaryMat: darkBootsMat,
    gloveMat: burgundyCloth,
    bootMat: darkBootsMat,
    beltMat: crimsonCrownMat,
    faceMat,
    torsoFrontMat: scarletCorsetMat,
  });
  root.add(rig.root);

  // Iconic Scarlet Witch Twin-Pointed Headpiece Crown
  const crownShape = new THREE.Shape();
  crownShape.moveTo(-0.15, 0);
  crownShape.lineTo(-0.12, 0.16);
  crownShape.lineTo(-0.045, 0.06);
  crownShape.lineTo(0, 0.14);
  crownShape.lineTo(0.045, 0.06);
  crownShape.lineTo(0.12, 0.16);
  crownShape.lineTo(0.15, 0);
  crownShape.lineTo(0.075, -0.025);
  crownShape.lineTo(0, 0.025);
  crownShape.lineTo(-0.075, -0.025);
  crownShape.closePath();

  const crownMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(crownShape, {
      depth: 0.02,
      bevelEnabled: true,
      bevelSize: 0.008,
      bevelThickness: 0.008,
    }),
    crimsonCrownMat
  );
  crownMesh.position.set(0, 0.085, 0.145);
  crownMesh.rotation.x = -0.14;
  rig.head.add(crownMesh);

  // Sculpted flowing wavy Auburn Hair framing cheeks & sweeping over shoulders
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.168, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56),
    auburnHairMat
  );
  hairCap.position.set(0, 0.025, -0.025);
  hairCap.rotation.x = -0.35;
  rig.head.add(hairCap);
  for (const dir of [-1, 1]) {
    for (const [ox, oz, len] of [
      [0.145, -0.03, 0.36],
      [0.125, -0.09, 0.44],
      [0.06, -0.13, 0.46],
    ]) {
      const tress = new THREE.Mesh(new THREE.ConeGeometry(0.072, len, 12), auburnHairMat);
      tress.position.set(dir * ox, -0.14, oz);
      tress.rotation.z = dir * 0.14;
      tress.rotation.x = -0.18;
      rig.head.add(tress);
    }
  }

  // Sheer Vertex-Animated Chaos Coat Tails trailing cleanly from hips
  const chaosCoat = createVertexAnimatedCape(0.46, 1.18, 1.32, sheerCoatMat);
  chaosCoat.mesh.position.set(0, 0.08, -0.15);
  rig.torso.add(chaosCoat.mesh);

  // Twin Helical Chaos Ribbons + Translucent Iridescent Reality-Distortion Hex Shards
  const ribbonMat = new THREE.MeshStandardMaterial({
    color: '#FF3355',
    emissive: '#FF1F4B',
    emissiveIntensity: 1.5,
    transparent: true,
    opacity: 0.85,
    roughness: 0.2,
  });
  const ribbonA = buildChaosRibbon(0.95, 1.8, 2.25, ribbonMat);
  const ribbonB = buildChaosRibbon(0.95, 1.8, 2.25, ribbonMat);
  ribbonB.rotation.y = Math.PI;
  const chaosVortexGroup = new THREE.Group();
  chaosVortexGroup.add(ribbonA, ribbonB);
  root.add(chaosVortexGroup);

  const hexPrismMat = new THREE.MeshPhysicalMaterial({
    color: '#FF4D6A',
    emissive: '#CC1438',
    emissiveIntensity: 0.45,
    roughness: 0.08,
    metalness: 0.1,
    transmission: 0.55,
    transparent: true,
    opacity: 0.65,
    iridescence: 0.85,
  });
  const hexShards: Array<{ mesh: THREE.Mesh; baseAngle: number; radius: number; yOffset: number }> = [];
  for (let i = 0; i < 6; i += 1) {
    const shard = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.025, 6), hexPrismMat);
    const angle = (i / 6) * Math.PI * 2;
    const rad = 0.88 + (i % 2) * 0.22;
    const yOff = 0.72 + (i % 3) * 0.46;
    shard.position.set(Math.cos(angle) * rad, yOff, Math.sin(angle) * rad);
    shard.rotation.set(0.4, angle, 0.2);
    root.add(shard);
    hexShards.push({ mesh: shard, baseAngle: angle, radius: rad, yOffset: yOff });
  }

  // Glowing Hex Mandala Cast Discs hovering symmetrically at each wrist
  const mandalaMat = new THREE.MeshBasicMaterial({
    map: hexCircleTex,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const leftMandala = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.46), mandalaMat);
  leftMandala.position.set(0.04, -0.1, 0.22);
  leftMandala.rotation.y = 0.22;
  rig.leftWrist.add(leftMandala);

  const rightMandala = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.46), mandalaMat);
  rightMandala.position.set(-0.04, -0.1, 0.22);
  rightMandala.rotation.y = -0.22;
  rig.rightWrist.add(rightMandala);

  const applyLevitationCastPose = (hoverY: number, handWave: number) => {
    rig.root.position.set(0, hoverY, 0);
    rig.root.rotation.set(0.04, -0.14, 0);

    rig.pelvis.position.set(0, 0.98, 0);
    rig.pelvis.rotation.set(-0.06, 0.08, 0);
    rig.torso.rotation.set(0.05, 0.04, 0);
    rig.chest.rotation.set(-0.04, 0.04, 0);
    rig.head.rotation.set(-0.05, 0.08, 0.03);

    // Wide symmetrical front spell-cast stance so both glowing Hex Mandalas frame Wanda clearly!
    rig.leftShoulder.rotation.set(-0.78 + handWave * 0.12, 0.28, 0.58);
    rig.leftElbow.rotation.set(-0.62, 0, -0.18);
    rig.leftWrist.rotation.set(0.42, 0, 0.2);

    rig.rightShoulder.rotation.set(-1.02 - handWave * 0.12, -0.28, -0.52);
    rig.rightElbow.rotation.set(-0.58, 0, 0.18);
    rig.rightWrist.rotation.set(0.48, 0, -0.2);

    // Graceful aerial leg drift
    rig.leftHip.rotation.set(-0.22, 0.08, 0.08);
    rig.leftKnee.rotation.set(0.36, 0, 0);
    rig.leftAnkle.rotation.set(0.35, 0, 0);

    rig.rightHip.rotation.set(0.14, -0.06, -0.08);
    rig.rightKnee.rotation.set(0.18, 0, 0);
    rig.rightAnkle.rotation.set(0.42, 0, 0);
  };

  return {
    root,
    update(elapsedSec, mode, progress01, reducedMotion) {
      if (reducedMotion || mode === 'static') {
        applyLevitationCastPose(0.24, 0);
        chaosCoat.updateWave(0.8, 0.32, 0.2);
        mandalaMat.opacity = 0.85;
        ribbonMat.opacity = 0.5;
        hexPrismMat.opacity = 0.55;
        return;
      }

      if (mode === 'demotion') {
        const t = clamp01(progress01);
        applyLevitationCastPose(THREE.MathUtils.lerp(0.24, 0.02, t), 0);
        mandalaMat.opacity = THREE.MathUtils.lerp(0.85, 0.15, t);
        ribbonMat.opacity = THREE.MathUtils.lerp(0.5, 0.08, t);
        hexPrismMat.opacity = THREE.MathUtils.lerp(0.55, 0.1, t);
        chaosCoat.updateWave(elapsedSec, 0.15, 0.25);
        return;
      }

      if (mode === 'entrance' || mode === 'reclaim') {
        const p = clamp01(progress01);
        const swell = Math.sin(p * Math.PI);
        const rise = THREE.MathUtils.smoothstep(p, 0.12, 0.86);
        applyLevitationCastPose(rise * 0.28, Math.sin(p * Math.PI * 2));
        chaosVortexGroup.rotation.y = p * Math.PI * 3.5;
        chaosVortexGroup.scale.setScalar(0.55 + swell * 0.65 + rise * 0.35);
        ribbonMat.opacity = 0.25 + swell * 0.72;

        hexShards.forEach((shard, idx) => {
          const a = shard.baseAngle + p * Math.PI * 1.8;
          const r = shard.radius * (0.65 + rise * 0.4);
          shard.mesh.position.set(
            Math.cos(a) * r,
            shard.yOffset + Math.sin(p * Math.PI * 2 + idx) * 0.18,
            Math.sin(a) * r
          );
          shard.mesh.rotation.y = a * 2;
        });
        hexPrismMat.opacity = 0.2 + rise * 0.52;
        mandalaMat.opacity = THREE.MathUtils.smoothstep(p, 0.45, 0.92);
        leftMandala.rotation.z = p * Math.PI * 3;
        rightMandala.rotation.z = -p * Math.PI * 3;
        chaosCoat.updateWave(elapsedSec * 1.4, 0.45, 1.1);
        crimsonCrownMat.emissiveIntensity = 0.45 + swell * 1.3;
        return;
      }

      // Idle: serene mystic float, counter-rotating runes & prisms
      const hover = 0.24 + Math.sin(elapsedSec * 1.55) * 0.07;
      const handWave = Math.sin(elapsedSec * 1.9);
      applyLevitationCastPose(hover, handWave);
      chaosVortexGroup.rotation.y = elapsedSec * 0.55;
      chaosVortexGroup.scale.setScalar(1);
      ribbonMat.opacity = 0.58 + Math.sin(elapsedSec * 2.1) * 0.14;

      hexShards.forEach((shard, idx) => {
        const a = shard.baseAngle + elapsedSec * 0.38;
        shard.mesh.position.set(
          Math.cos(a) * shard.radius,
          shard.yOffset + Math.sin(elapsedSec * 1.4 + idx) * 0.1,
          Math.sin(a) * shard.radius
        );
        shard.mesh.rotation.x = 0.4 + Math.sin(elapsedSec + idx) * 0.2;
        shard.mesh.rotation.y = a;
      });
      hexPrismMat.opacity = 0.55;
      mandalaMat.opacity = 0.88;
      leftMandala.rotation.z = elapsedSec * 1.4;
      rightMandala.rotation.z = -elapsedSec * 1.4;
      chaosCoat.updateWave(elapsedSec, 0.34, 0.8);
      crimsonCrownMat.emissiveIntensity = 0.55 + Math.sin(elapsedSec * 2.4) * 0.25;
    },
    dispose() {
      disposePrototypeHierarchy(root);
    },
  };
}
