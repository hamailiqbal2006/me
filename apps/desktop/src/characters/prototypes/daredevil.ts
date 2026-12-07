import * as THREE from 'three';
import {
  buildArticulatedHeroRig,
  type CharacterPrototypeController,
  createLatheLimb,
  disposePrototypeHierarchy,
} from '../sculptHelpers.ts';
import { createChestEmblemTexture, createHeroFaceTexture } from '../textures.ts';

function easeOutBack(x: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

/**
 * Prototype 1 — Matt Murdock (Daredevil) — Level 9 Origin Sentinel.
 * Signature visual identity: deep crimson sculpted tactical suit, curved swept cowl horns,
 * subtle radar-sense concentric waves, twin scarlet/titanium billy clubs with connecting line,
 * agile somersault/acrobatics entrance into grounded boxer combat guard.
 */
export function createDaredevilPrototype(): CharacterPrototypeController {
  const root = new THREE.Group();

  const faceTex = createHeroFaceTexture('daredevil');
  const chestTex = createChestEmblemTexture('daredevil');

  const crimsonSuit = new THREE.MeshPhysicalMaterial({
    color: '#A81820',
    roughness: 0.56,
    metalness: 0.06,
    clearcoat: 0.06,
    sheen: 0.45,
    sheenColor: '#E83842',
  });
  const chestSuit = new THREE.MeshPhysicalMaterial({
    map: chestTex,
    roughness: 0.54,
    metalness: 0.08,
    clearcoat: 0.08,
  });
  const darkSlateTrim = new THREE.MeshStandardMaterial({
    color: '#19222C',
    roughness: 0.55,
    metalness: 0.35,
  });
  const gloveWrap = new THREE.MeshStandardMaterial({
    color: '#91141B',
    roughness: 0.52,
    metalness: 0.1,
  });
  const faceMat = new THREE.MeshPhysicalMaterial({
    map: faceTex,
    roughness: 0.38,
    metalness: 0.08,
    clearcoat: 0.25,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: '#CBD5E1',
    roughness: 0.22,
    metalness: 0.85,
  });

  const rig = buildArticulatedHeroRig({
    scale: 1.0,
    chestWidthScale: 1.02,
    waistWidthScale: 0.94,
    limbThickness: 0.96,
    headScale: 1.0,
    primaryMat: crimsonSuit,
    secondaryMat: crimsonSuit,
    gloveMat: gloveWrap,
    bootMat: darkSlateTrim,
    beltMat: darkSlateTrim,
    faceMat,
    torsoFrontMat: chestSuit,
  });
  root.add(rig.root);

  // Tactical diagonal harness strap + raised sculpted DD sternum badge
  const harness = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.018, 8, 24), darkSlateTrim);
  harness.rotation.set(0.55, 0.2, 0.48);
  harness.position.set(0, 0.07, 0.02);
  rig.chest.add(harness);

  const ddPlaque = new THREE.Mesh(new THREE.CircleGeometry(0.085, 24), chestSuit);
  ddPlaque.position.set(0, 0.12, 0.195);
  rig.chest.add(ddPlaque);

  // Sculpted Daredevil twin swept cowl horns
  const hornGeo = createLatheLimb(
    [
      [0.028, 0.0],
      [0.022, 0.045],
      [0.011, 0.095],
      [0.002, 0.13],
    ],
    14
  );
  for (const dir of [-1, 1]) {
    const horn = new THREE.Mesh(hornGeo, crimsonSuit);
    horn.position.set(dir * 0.085, 0.14, 0.04);
    horn.rotation.z = dir * -0.28;
    horn.rotation.x = 0.22;
    horn.castShadow = true;
    rig.head.add(horn);
  }

  // Leg holster detail for billy clubs on left thigh
  const holster = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.05, 0.18, 12), darkSlateTrim);
  holster.position.set(-0.085, -0.21, 0.03);
  holster.rotation.z = 0.08;
  rig.leftHip.add(holster);

  // Twin Billy Clubs anchored in left & right wrists
  const buildBillyClub = () => {
    const club = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.44, 14), crimsonSuit);
    shaft.rotation.z = Math.PI / 2;
    const tipA = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.07, 14), steelMat);
    tipA.rotation.z = Math.PI / 2;
    tipA.position.x = 0.21;
    const tipB = tipA.clone();
    tipB.position.x = -0.21;
    club.add(shaft, tipA, tipB);
    return club;
  };

  const leftClub = buildBillyClub();
  leftClub.position.set(0, -0.05, 0.04);
  leftClub.rotation.y = Math.PI / 2;
  rig.leftWrist.add(leftClub);

  const rightClub = buildBillyClub();
  rightClub.position.set(0, -0.05, 0.04);
  rightClub.rotation.y = Math.PI / 2;
  rig.rightWrist.add(rightClub);

  // Concentric 3D Radar-Sense Perception Waves expanding around ground & cowl
  const radarRings: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phaseOffset: number }> = [];
  for (let i = 0; i < 3; i += 1) {
    const rMat = new THREE.MeshBasicMaterial({
      color: i === 1 ? '#40C9FF' : '#FF4D4D',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const rMesh = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.34, 48), rMat);
    rMesh.rotation.x = -Math.PI / 2;
    rMesh.position.y = 0.03;
    root.add(rMesh);
    radarRings.push({ mesh: rMesh, mat: rMat, phaseOffset: i * 0.28 });
  }

  // Head subtle sonar ping halo
  const headPulseMat = new THREE.MeshBasicMaterial({
    color: '#40C9FF',
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const headPulse = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.008, 8, 36), headPulseMat);
  headPulse.position.set(0, 0.06, 0);
  headPulse.rotation.x = Math.PI / 2;
  rig.head.add(headPulse);

  const applyGroundedBoxerPose = (breath: number, sway: number) => {
    rig.root.position.set(0, 0, 0);
    rig.root.rotation.set(0, 0.22, 0);

    // Coiled low boxer stance angled heroically toward viewer
    rig.pelvis.position.set(0, 0.85 + breath * 0.025, 0);
    rig.pelvis.rotation.set(0.08, -0.14 + sway * 0.05, 0);

    rig.torso.rotation.set(0.12 + breath * 0.03, 0.06, 0);
    rig.chest.rotation.set(0.06, -0.06 + sway * 0.04, 0);
    rig.head.rotation.set(-0.14 + breath * 0.04, -0.1 + Math.sin(sway * 1.4) * 0.07, -0.04);

    // Left guard slightly outward so DD crest + jawline read cleanly; right baton poised wide
    rig.leftShoulder.rotation.set(-0.78, 0.26, 0.42);
    rig.leftElbow.rotation.set(-1.22 + breath * 0.08, 0, -0.18);
    rig.leftWrist.rotation.set(0.2, 0.1, sway * 0.35);

    rig.rightShoulder.rotation.set(-0.56, -0.28, -0.52);
    rig.rightElbow.rotation.set(-1.1, 0, 0.24);
    rig.rightWrist.rotation.set(-0.15, 0, -sway * 0.45);

    // Wide athletic squat stance
    rig.leftHip.rotation.set(-0.44, 0.15, 0.22);
    rig.leftKnee.rotation.set(0.68, 0, 0);
    rig.leftAnkle.rotation.set(-0.24, 0, -0.14);

    rig.rightHip.rotation.set(0.26, -0.18, -0.24);
    rig.rightKnee.rotation.set(0.32, 0, 0);
    rig.rightAnkle.rotation.set(-0.42, 0, 0.14);
  };

  return {
    root,
    update(elapsedSec, mode, progress01, reducedMotion) {
      if (reducedMotion || mode === 'static') {
        applyGroundedBoxerPose(0, 0);
        headPulseMat.opacity = 0.22;
        headPulse.scale.setScalar(1.0);
        radarRings.forEach((r, idx) => {
          r.mesh.scale.setScalar(1.6 + idx * 0.85);
          r.mat.opacity = 0.2 - idx * 0.05;
        });
        return;
      }

      if (mode === 'demotion') {
        const t = Math.min(1, progress01);
        applyGroundedBoxerPose(0, 0);
        rig.pelvis.position.y = 0.85 - t * 0.06;
        rig.head.rotation.x = -0.18 + t * 0.22;
        radarRings.forEach((r) => {
          r.mat.opacity = 0.05 * (1 - t);
        });
        headPulseMat.opacity = 0.08 * (1 - t);
        return;
      }

      if (mode === 'entrance' || mode === 'reclaim') {
        const p = Math.min(1, Math.max(0, progress01));
        // Phase A (0..0.38): Emerge from shadow + airborne somersault flip
        if (p < 0.42) {
          const ap = p / 0.42;
          const arcY = Math.sin(ap * Math.PI) * 1.15;
          rig.root.position.set(0, arcY, THREE.MathUtils.lerp(-1.2, 0, ap));
          rig.root.rotation.set(ap * Math.PI * 2, -0.24, 0);
          rig.pelvis.position.set(0, 0.9, 0);
          // Tight mid-air tuck
          rig.leftHip.rotation.set(-1.35, 0, 0.15);
          rig.leftKnee.rotation.set(1.85, 0, 0);
          rig.rightHip.rotation.set(-1.35, 0, -0.15);
          rig.rightKnee.rotation.set(1.85, 0, 0);
          rig.leftShoulder.rotation.set(-1.1, 0, 0.35);
          rig.leftElbow.rotation.set(-1.5, 0, 0);
          rig.rightShoulder.rotation.set(-1.1, 0, -0.35);
          rig.rightElbow.rotation.set(-1.5, 0, 0);
        } else {
          // Phase B (0.42..1.0): Impact landing spring + billy club spin + radar echo sweep
          const lp = (p - 0.42) / 0.58;
          const settle = easeOutBack(Math.min(1, lp * 1.15));
          applyGroundedBoxerPose(0, Math.sin(lp * Math.PI));
          rig.pelvis.position.y = THREE.MathUtils.lerp(0.68, 0.85, settle);
          rightClub.rotation.x = lp * Math.PI * 4;
          leftClub.rotation.x = -lp * Math.PI * 2;
        }

        // Expanding sonar waves upon foot strike
        radarRings.forEach((ring) => {
          const waveP = Math.max(0, Math.min(1, (p - 0.36 - ring.phaseOffset * 0.4) * 1.8));
          ring.mesh.scale.setScalar(1 + waveP * 4.5);
          ring.mat.opacity = waveP > 0 && waveP < 1 ? Math.sin(waveP * Math.PI) * 0.55 : 0;
        });
        headPulseMat.opacity = Math.sin(p * Math.PI * 3) * 0.35 + 0.15;
        headPulse.scale.setScalar(1 + Math.sin(p * Math.PI * 2) * 0.25);
        return;
      }

      // Continuous grounded boxer idle with slow periodic sonar echo
      const breath = Math.sin(elapsedSec * 2.8);
      const sway = Math.sin(elapsedSec * 1.45);
      applyGroundedBoxerPose(breath, sway);
      rightClub.rotation.x = Math.sin(elapsedSec * 2.1) * 0.35;
      leftClub.rotation.x = Math.cos(elapsedSec * 1.7) * 0.18;

      const cycle = (elapsedSec * 0.42) % 1;
      radarRings.forEach((ring, idx) => {
        const rp = (cycle + idx * 0.33) % 1;
        ring.mesh.scale.setScalar(1.1 + rp * 3.8);
        ring.mat.opacity = (1 - rp) * 0.24;
      });
      headPulseMat.opacity = 0.14 + Math.sin(elapsedSec * 3.2) * 0.08;
      headPulse.scale.setScalar(1 + ((elapsedSec * 0.7) % 1) * 0.3);
    },
    dispose() {
      disposePrototypeHierarchy(root);
    },
  };
}
