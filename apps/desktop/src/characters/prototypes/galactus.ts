import * as THREE from 'three';
import {
  buildArticulatedHeroRig,
  type CharacterPrototypeController,
  createLatheLimb,
  disposePrototypeHierarchy,
} from '../sculptHelpers.ts';
import {
  createChestEmblemTexture,
  createEarthGlobeTexture,
  createHeroFaceTexture,
} from '../textures.ts';

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

/**
 * Prototype 6 — Galan (Galactus — Well-Fed) — Level 92 Legacy Cosmic Entity.
 * Signature visual identity: towering purple & cobalt cosmic armor, massive iconic tuning-fork
 * horned helmet, hovering miniature painted Earth planetoid + moonlet orbiting near his feet
 * for immediate colossal planetary scale contrast, swirling violet stardust cloud, and glowing
 * Power Cosmic sphere held above an open palm.
 */
export function createGalactusPrototype(): CharacterPrototypeController {
  const root = new THREE.Group();

  const faceTex = createHeroFaceTexture('galactus');
  const chestTex = createChestEmblemTexture('galactus');
  const earthTex = createEarthGlobeTexture();

  const cosmicVioletArmor = new THREE.MeshPhysicalMaterial({
    color: '#6A2AD6',
    roughness: 0.26,
    metalness: 0.78,
    clearcoat: 0.8,
  });
  const cosmicCobalt = new THREE.MeshPhysicalMaterial({
    color: '#28368C',
    roughness: 0.32,
    metalness: 0.75,
    clearcoat: 0.55,
  });
  const chestCircuitMat = new THREE.MeshPhysicalMaterial({
    map: chestTex,
    roughness: 0.28,
    metalness: 0.75,
    emissive: '#40C9FF',
    emissiveIntensity: 0.18,
  });
  const faceMat = new THREE.MeshPhysicalMaterial({
    map: faceTex,
    roughness: 0.34,
    metalness: 0.45,
  });
  const cosmicEnergyMat = new THREE.MeshStandardMaterial({
    color: '#B8F2FF',
    emissive: '#7E57FF',
    emissiveIntensity: 2.0,
    roughness: 0.1,
  });

  // Monumental broader silhouette calibrated so full horned helmet fits generously inside viewport
  const rig = buildArticulatedHeroRig({
    scale: 1.0,
    chestWidthScale: 1.24,
    waistWidthScale: 1.05,
    limbThickness: 1.18,
    headScale: 0.94,
    primaryMat: cosmicVioletArmor,
    secondaryMat: cosmicCobalt,
    gloveMat: cosmicVioletArmor,
    bootMat: cosmicVioletArmor,
    beltMat: cosmicCobalt,
    faceMat,
    torsoFrontMat: chestCircuitMat,
  });
  root.add(rig.root);

  // Iconic Massive Twin Tuning-Fork Helmet Horns proportioned cleanly for full viewport framing
  const hornShape = new THREE.Shape();
  hornShape.moveTo(0, 0);
  hornShape.quadraticCurveTo(0.2, 0.03, 0.28, 0.19);
  hornShape.lineTo(0.31, 0.45);
  hornShape.lineTo(0.22, 0.45);
  hornShape.lineTo(0.17, 0.21);
  hornShape.quadraticCurveTo(0.1, 0.11, 0.04, 0.12);
  hornShape.closePath();

  const hornGeo = new THREE.ExtrudeGeometry(hornShape, {
    depth: 0.055,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
  });
  for (const dir of [-1, 1]) {
    const horn = new THREE.Mesh(hornGeo, cosmicVioletArmor);
    horn.position.set(dir * 0.12, 0.06, -0.025);
    horn.scale.x = dir;
    horn.castShadow = true;
    rig.head.add(horn);
  }

  // Helmet Crest & Massive Sculpted Trapezoid Shoulder Flanges
  const helmCrest = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.22), cosmicVioletArmor);
  helmCrest.position.set(0, 0.15, -0.01);
  rig.head.add(helmCrest);

  for (const dir of [-1, 1]) {
    const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.11, 0.12, 6), cosmicVioletArmor);
    flange.rotation.z = dir * -0.45;
    flange.position.set(dir * 0.36, 0.28, 0);
    rig.chest.add(flange);
  }

  // Stylized Cosmic Armor Tasset Skirt around pelvis
  const tassetGeo = createLatheLimb(
    [
      [0.24, -0.24],
      [0.22, -0.04],
      [0.19, 0.12],
    ],
    8
  );
  const tasset = new THREE.Mesh(
    tassetGeo,
    new THREE.MeshPhysicalMaterial({
      color: '#5B22C2',
      roughness: 0.3,
      metalness: 0.72,
      side: THREE.DoubleSide,
    })
  );
  tasset.position.y = -0.02;
  tasset.scale.set(1.12, 1, 0.85);
  rig.pelvis.add(tasset);

  // Power Cosmic Glowing Sphere + Orbital Gyroscope above raised right palm
  const palmOrbGroup = new THREE.Group();
  palmOrbGroup.position.set(0, -0.14, 0.16);
  rig.rightWrist.add(palmOrbGroup);

  const orbCore = new THREE.Mesh(new THREE.SphereGeometry(0.135, 24, 24), cosmicEnergyMat);
  const orbRingMat = new THREE.MeshBasicMaterial({
    color: '#40C9FF',
    transparent: true,
    opacity: 0.78,
  });
  const orbRingA = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.01, 8, 32), orbRingMat);
  const orbRingB = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.008, 8, 32), orbRingMat);
  orbRingB.rotation.x = Math.PI / 2.2;
  palmOrbGroup.add(orbCore, orbRingA, orbRingB);

  // SCALE CONTRAST ANCHOR: Miniature Painted Earth Planetoid + Orbiting Moonlet at Base
  const planetOrbitPivot = new THREE.Group();
  planetOrbitPivot.position.set(0, 0.42, 0);
  root.add(planetOrbitPivot);

  const earthMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 28, 28),
    new THREE.MeshPhysicalMaterial({
      map: earthTex,
      roughness: 0.42,
      metalness: 0.05,
      clearcoat: 0.25,
    })
  );
  earthMesh.position.set(-0.92, 0.06, 0.62);
  earthMesh.castShadow = true;

  const atmoRim = new THREE.Mesh(
    new THREE.SphereGeometry(0.238, 24, 24),
    new THREE.MeshBasicMaterial({
      color: '#63D2FF',
      transparent: true,
      opacity: 0.24,
      side: THREE.BackSide,
    })
  );
  earthMesh.add(atmoRim);

  const moonlet = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 16, 16),
    new THREE.MeshStandardMaterial({ color: '#CBD5E1', roughness: 0.85 })
  );
  moonlet.position.set(0.36, 0.12, 0.12);
  earthMesh.add(moonlet);
  planetOrbitPivot.add(earthMesh);

  // Stardust Cosmic Particle Cloud framing Galactus
  const starCount = 120;
  const starPositions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i += 1) {
    const a = (i / starCount) * Math.PI * 2 * 5;
    const rad = 0.75 + ((i * 19) % 100) * 0.011;
    const y = 0.2 + ((i * 37) % 100) * 0.025;
    starPositions[i * 3] = Math.cos(a) * rad;
    starPositions[i * 3 + 1] = y;
    starPositions[i * 3 + 2] = Math.sin(a) * rad;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  const starMat = new THREE.PointsMaterial({
    color: '#FFF2CE',
    size: 0.036,
    transparent: true,
    opacity: 0.75,
  });
  const starCloud = new THREE.Points(starGeo, starMat);
  root.add(starCloud);

  const applyMonumentalStance = (breath: number) => {
    rig.root.position.set(0, 0, 0);
    rig.root.rotation.set(0, -0.16, 0);

    rig.pelvis.position.set(0, 1.0 + breath * 0.015, 0);
    rig.pelvis.rotation.set(-0.04, 0.1, 0);
    rig.torso.rotation.set(-0.03, -0.04, 0);
    rig.chest.rotation.set(-0.06 + breath * 0.02, -0.04, 0);
    rig.head.rotation.set(0.06, 0.12, 0);

    // Right arm extended cleanly outward/forward cradling Power Cosmic orb beside chest!
    rig.rightShoulder.rotation.set(-0.78, -0.18, -0.58);
    rig.rightElbow.rotation.set(-0.55, 0, 0.15);
    rig.rightWrist.rotation.set(0.65, 0, 0);

    rig.leftShoulder.rotation.set(-0.22, 0.12, 0.42);
    rig.leftElbow.rotation.set(-0.35, 0, -0.1);

    rig.leftHip.rotation.set(-0.08, 0.1, 0.14);
    rig.leftKnee.rotation.set(0.12, 0, 0);
    rig.leftAnkle.rotation.set(-0.04, 0, -0.08);

    rig.rightHip.rotation.set(0.06, -0.1, -0.14);
    rig.rightKnee.rotation.set(0.1, 0, 0);
    rig.rightAnkle.rotation.set(-0.08, 0, 0.08);
  };

  return {
    root,
    update(elapsedSec, mode, progress01, reducedMotion) {
      if (reducedMotion || mode === 'static') {
        applyMonumentalStance(0);
        palmOrbGroup.scale.setScalar(1);
        earthMesh.rotation.y = 0.6;
        starMat.opacity = 0.6;
        return;
      }

      if (mode === 'demotion') {
        const t = clamp01(progress01);
        applyMonumentalStance(0);
        palmOrbGroup.scale.setScalar(THREE.MathUtils.lerp(1, 0.25, t));
        starMat.opacity = THREE.MathUtils.lerp(0.6, 0.12, t);
        return;
      }

      if (mode === 'entrance' || mode === 'reclaim') {
        const p = clamp01(progress01);
        // Monumental emergence up from dark cosmic abyss while camera sweeps low -> hero framing
        const loom = THREE.MathUtils.smoothstep(p, 0, 0.72);
        applyMonumentalStance(0);
        rig.root.position.y = THREE.MathUtils.lerp(-0.55, 0, loom);
        rig.root.scale.setScalar(THREE.MathUtils.lerp(0.84, 1.0, loom));
        // Raise Power Cosmic orb progressively as arm settles
        const orbIgnite = THREE.MathUtils.smoothstep(p, 0.35, 0.88);
        palmOrbGroup.scale.setScalar(0.15 + orbIgnite * 0.92);
        orbRingA.rotation.z = elapsedSec * 1.8;
        orbRingB.rotation.y = -elapsedSec * 1.5;
        earthMesh.rotation.y = elapsedSec * 0.4;
        planetOrbitPivot.rotation.y = (1 - loom) * -0.45 + Math.sin(elapsedSec * 0.25) * 0.08;
        starCloud.rotation.y = elapsedSec * 0.18;
        starMat.opacity = 0.25 + loom * 0.55;
        return;
      }

      // Idle: colossal slow breath, spinning Earth planetoid & orb rings, cosmic stardust drift
      const breath = Math.sin(elapsedSec * 1.1);
      applyMonumentalStance(breath);
      rig.root.scale.setScalar(1.0);
      palmOrbGroup.scale.setScalar(1);
      orbRingA.rotation.z = elapsedSec * 1.25;
      orbRingB.rotation.y = -elapsedSec * 1.05;
      cosmicEnergyMat.emissiveIntensity = 1.7 + Math.sin(elapsedSec * 2.2) * 0.35;
      earthMesh.rotation.y = elapsedSec * 0.32;
      planetOrbitPivot.rotation.y = Math.sin(elapsedSec * 0.22) * 0.12;
      starCloud.rotation.y = elapsedSec * 0.12;
    },
    dispose() {
      disposePrototypeHierarchy(root);
    },
  };
}
