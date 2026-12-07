import * as THREE from 'three';
import {
  buildArticulatedHeroRig,
  type CharacterPrototypeController,
  disposePrototypeHierarchy,
} from '../sculptHelpers.ts';
import { createChestEmblemTexture, createHeroFaceTexture } from '../textures.ts';

/**
 * Prototype 2 — Peter Parker (Spider-Man) — Level 32 Discipline Icon.
 * Signature visual identity: vibrant crimson & cobalt webbed suit, crisp white comic eye lenses,
 * raised chest emblem, flexible silk web pendulum line anchored overhead, explosive 3-point crouched landing,
 * spring settle, and subtle wrist `thwip` / Spider-Sense idle gesture.
 */
export function createSpiderManPrototype(): CharacterPrototypeController {
  const root = new THREE.Group();

  const faceTex = createHeroFaceTexture('spider_man');
  const chestTex = createChestEmblemTexture('spider_man');

  const spiderRed = new THREE.MeshPhysicalMaterial({
    color: '#D42228',
    roughness: 0.6,
    metalness: 0.04,
    clearcoat: 0.04,
    sheen: 0.35,
    sheenColor: '#FF6B6B',
  });
  const spiderChestMat = new THREE.MeshPhysicalMaterial({
    map: chestTex,
    roughness: 0.58,
    metalness: 0.05,
    clearcoat: 0.04,
  });
  const spiderBlue = new THREE.MeshPhysicalMaterial({
    color: '#1A388F',
    roughness: 0.62,
    metalness: 0.06,
    sheen: 0.25,
    sheenColor: '#4D7FFF',
  });
  const faceMat = new THREE.MeshPhysicalMaterial({
    map: faceTex,
    roughness: 0.54,
    metalness: 0.04,
    clearcoat: 0.05,
  });
  const shooterMat = new THREE.MeshStandardMaterial({
    color: '#1A1C24',
    roughness: 0.3,
    metalness: 0.75,
  });

  const rig = buildArticulatedHeroRig({
    scale: 0.98,
    chestWidthScale: 0.96,
    waistWidthScale: 0.88,
    limbThickness: 0.9,
    headScale: 1.02,
    primaryMat: spiderRed,
    secondaryMat: spiderBlue,
    gloveMat: spiderRed,
    bootMat: spiderRed,
    beltMat: spiderRed,
    faceMat,
    torsoFrontMat: spiderChestMat,
  });
  root.add(rig.root);

  // Sculpted Wrist Web-Shooters on both wrists
  const shooterGeo = new THREE.TorusGeometry(0.055, 0.013, 8, 18);
  for (const wrist of [rig.leftWrist, rig.rightWrist]) {
    const shooter = new THREE.Mesh(shooterGeo, shooterMat);
    shooter.rotation.x = Math.PI / 2;
    shooter.position.y = 0.03;
    wrist.add(shooter);
  }

  // Dynamic Silk Web Line connecting overhead anchor to swinging right wrist
  const webMat = new THREE.LineBasicMaterial({
    color: '#F5F7FF',
    transparent: true,
    opacity: 0.85,
  });
  const webPoints = [new THREE.Vector3(0, 3.8, 0), new THREE.Vector3(0, 1.8, 0)];
  const webGeo = new THREE.BufferGeometry().setFromPoints(webPoints);
  const webLine = new THREE.Line(webGeo, webMat);
  root.add(webLine);

  // Subtle Spider-Sense wavy arc behind head during thwip / sense alerts
  const senseArcs: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }> = [];
  for (let i = 0; i < 3; i += 1) {
    const sMat = new THREE.MeshBasicMaterial({
      color: '#FF3355',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const arc = new THREE.Mesh(
      new THREE.RingGeometry(0.24 + i * 0.055, 0.255 + i * 0.055, 24, 1, Math.PI * 0.18, Math.PI * 0.64),
      sMat
    );
    arc.position.set(0, 0.08, -0.02);
    rig.head.add(arc);
    senseArcs.push({ mesh: arc, mat: sMat });
  }

  const worldWristPos = new THREE.Vector3();

  const applyIconicThreePointCrouch = (compression: number, breath: number, thwipPhase: number) => {
    rig.root.position.set(0, 0, 0);
    rig.root.rotation.set(0, 0.16, 0);

    // Low coiled crouched silhouette facing cleanly toward camera
    rig.pelvis.position.set(0, 0.56 - compression * 0.1 + breath * 0.02, -0.04);
    rig.pelvis.rotation.set(0.3, -0.22, 0);

    rig.torso.rotation.set(0.42 + compression * 0.12, 0.08, 0);
    rig.chest.rotation.set(0.22, 0.12, 0);
    rig.neck.rotation.set(-0.28, 0, 0);
    rig.head.rotation.set(-0.4 + breath * 0.04, 0.02, 0.04);

    // Left arm planted near ground/pedestal
    rig.leftShoulder.rotation.set(-1.18 - compression * 0.12, 0.12, 0.26);
    rig.leftElbow.rotation.set(-0.22, 0, 0.05);
    rig.leftWrist.rotation.set(0.7, 0, 0);

    // Right arm tucked alertly / ready to `thwip`
    const thwipLift = Math.max(0, Math.sin(thwipPhase));
    rig.rightShoulder.rotation.set(-0.85 - thwipLift * 0.45, -0.35, -0.58);
    rig.rightElbow.rotation.set(-1.32 + thwipLift * 0.52, 0, 0.15);
    rig.rightWrist.rotation.set(-0.35 - thwipLift * 0.35, 0, 0);

    // Left knee deeply tucked forward, right leg braced out diagonally
    rig.leftHip.rotation.set(-1.52 - compression * 0.1, 0.28, 0.26);
    rig.leftKnee.rotation.set(1.96, 0, 0);
    rig.leftAnkle.rotation.set(-0.42, 0, -0.12);

    rig.rightHip.rotation.set(-0.75, -0.52, -0.55);
    rig.rightKnee.rotation.set(1.22, 0, 0);
    rig.rightAnkle.rotation.set(-0.45, 0, 0.2);
  };

  return {
    root,
    update(elapsedSec, mode, progress01, reducedMotion) {
      if (reducedMotion || mode === 'static') {
        applyIconicThreePointCrouch(0, 0, 0);
        webMat.opacity = 0;
        senseArcs.forEach((s) => {
          s.mat.opacity = 0.22;
        });
        return;
      }

      if (mode === 'demotion') {
        const t = Math.min(1, progress01);
        applyIconicThreePointCrouch(t * 0.2, 0, 0);
        webMat.opacity = 0;
        senseArcs.forEach((s) => {
          s.mat.opacity = 0;
        });
        return;
      }

      if (mode === 'entrance' || mode === 'reclaim') {
        const p = Math.min(1, Math.max(0, progress01));
        if (p < 0.56) {
          // Overhead pendulum web-swing arc from (-1.7, 1.55) through arc down toward release point
          const sp = p / 0.56;
          const swingAngle = THREE.MathUtils.lerp(-0.95, 0.38, sp);
          const pivotY = 3.6;
          const ropeLen = 2.65;
          const sx = Math.sin(swingAngle) * ropeLen;
          const sy = pivotY - Math.cos(swingAngle) * ropeLen;
          const sz = THREE.MathUtils.lerp(-1.15, 0.15, sp);

          rig.root.position.set(sx, sy - 0.9, sz);
          rig.root.rotation.set(0.32, 0.55 - sp * 0.3, -swingAngle * 0.55);
          rig.pelvis.position.set(0, 0.95, 0);
          rig.pelvis.rotation.set(0.25, 0, 0);
          rig.torso.rotation.set(0.2, 0, 0);
          rig.head.rotation.set(-0.3, 0, 0);

          // Right hand gripping overhead web strand; knees tucked acrobatically
          rig.rightShoulder.rotation.set(-2.55, 0, -0.15);
          rig.rightElbow.rotation.set(-0.22, 0, 0);
          rig.leftShoulder.rotation.set(-0.4, 0, 0.55);
          rig.leftElbow.rotation.set(-0.9, 0, 0);
          rig.leftHip.rotation.set(-1.1, 0, 0.2);
          rig.leftKnee.rotation.set(1.55, 0, 0);
          rig.rightHip.rotation.set(-0.8, 0, -0.2);
          rig.rightKnee.rotation.set(1.25, 0, 0);

          rig.root.updateMatrixWorld(true);
          rig.rightWrist.getWorldPosition(worldWristPos);
          root.worldToLocal(worldWristPos);
          const posAttr = webGeo.attributes.position as THREE.BufferAttribute;
          posAttr.setXYZ(0, 0.1, 3.85, -0.1);
          posAttr.setXYZ(1, worldWristPos.x, worldWristPos.y, worldWristPos.z);
          posAttr.needsUpdate = true;
          webMat.opacity = 0.92;
        } else if (p < 0.78) {
          // Web release + aerial tuck into 3-point smash landing
          const fp = (p - 0.56) / 0.22;
          webMat.opacity = Math.max(0, 0.92 * (1 - fp * 2.5));
          const easeDrop = 1 - Math.pow(1 - fp, 2);
          rig.root.position.set(
            THREE.MathUtils.lerp(0.95, 0, easeDrop),
            THREE.MathUtils.lerp(0.45, 0, easeDrop),
            THREE.MathUtils.lerp(0.15, 0, easeDrop)
          );
          rig.root.rotation.set(THREE.MathUtils.lerp(Math.PI * 1.15, 0, easeDrop), 0.25, 0);
          rig.pelvis.position.set(0, THREE.MathUtils.lerp(0.8, 0.44, easeDrop), 0);
          rig.leftHip.rotation.set(-1.55, 0.25, 0.25);
          rig.leftKnee.rotation.set(1.95, 0, 0);
          rig.rightHip.rotation.set(-0.95, -0.4, -0.45);
          rig.rightKnee.rotation.set(1.35, 0, 0);
        } else {
          // 3-point impact rebound spring settle
          const sp = (p - 0.78) / 0.22;
          webMat.opacity = 0;
          const compression = Math.sin(sp * Math.PI) * -0.45 + (1 - sp) * 0.85;
          applyIconicThreePointCrouch(compression, 0, 0);
        }

        const senseFlash = p > 0.76 ? Math.sin(((p - 0.76) / 0.24) * Math.PI) : 0;
        senseArcs.forEach((s, idx) => {
          s.mat.opacity = senseFlash * (0.65 - idx * 0.16);
        });
        return;
      }

      // Idle: poised spring crouch + periodic subtle wrist `thwip` + Spider-Sense pulse
      webMat.opacity = 0;
      const breath = Math.sin(elapsedSec * 2.2);
      const thwipWindow = Math.max(0, Math.sin(elapsedSec * 0.9 - 1.2));
      applyIconicThreePointCrouch(0, breath, thwipWindow * Math.PI);
      const headLook = Math.sin(elapsedSec * 0.85) * 0.14;
      rig.head.rotation.y = 0.12 + headLook;

      const sensePulse = Math.pow(Math.max(0, Math.sin(elapsedSec * 1.4)), 4);
      senseArcs.forEach((s, idx) => {
        s.mat.opacity = sensePulse * (0.5 - idx * 0.12);
      });
    },
    dispose() {
      disposePrototypeHierarchy(root);
    },
  };
}
