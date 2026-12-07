import * as THREE from 'three';

export interface CharacterPrototypeController {
  readonly root: THREE.Group;
  update(
    elapsedSec: number,
    mode: 'entrance' | 'idle' | 'static' | 'demotion' | 'reclaim' | 'neutral_inspect',
    progress01: number,
    reducedMotion: boolean
  ): void;
  dispose(): void;
}

export interface ArticulatedHeroRig {
  readonly root: THREE.Group;
  readonly pelvis: THREE.Group;
  readonly torso: THREE.Group;
  readonly chest: THREE.Group;
  readonly neck: THREE.Group;
  readonly head: THREE.Group;
  readonly leftShoulder: THREE.Group;
  readonly leftElbow: THREE.Group;
  readonly leftWrist: THREE.Group;
  readonly rightShoulder: THREE.Group;
  readonly rightElbow: THREE.Group;
  readonly rightWrist: THREE.Group;
  readonly leftHip: THREE.Group;
  readonly leftKnee: THREE.Group;
  readonly leftAnkle: THREE.Group;
  readonly rightHip: THREE.Group;
  readonly rightKnee: THREE.Group;
  readonly rightAnkle: THREE.Group;
  readonly faceMesh: THREE.Mesh;
  readonly torsoMesh: THREE.Mesh;
}

export interface HeroRigDimensions {
  readonly scale?: number;
  readonly chestWidthScale?: number;
  readonly waistWidthScale?: number;
  readonly limbThickness?: number;
  readonly headScale?: number;
  readonly primaryMat: THREE.Material;
  readonly secondaryMat: THREE.Material;
  readonly gloveMat: THREE.Material;
  readonly bootMat: THREE.Material;
  readonly beltMat: THREE.Material;
  readonly faceMat: THREE.Material;
  readonly torsoFrontMat?: THREE.Material;
}

/**
 * Generates smooth radial Lathe geometry from normalized curve control points (radius, y),
 * giving cartoon characters genuinely sculpted muscle taper rather than cylinders/boxes.
 */
export function createLatheLimb(
  profile: Array<[number, number]>,
  segments = 24
): THREE.LatheGeometry {
  const points = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.001, r), y));
  const curve = new THREE.SplineCurve(points);
  const sampled = curve.getPoints(Math.max(12, profile.length * 4));
  const geo = new THREE.LatheGeometry(sampled, segments);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a complete hierarchical articulated cartoon-proportioned hero skeleton
 * with sculpted anatomy, beveled emblems, rounded joints, and shadow-casting enabled.
 */
export function buildArticulatedHeroRig(dims: HeroRigDimensions): ArticulatedHeroRig {
  const root = new THREE.Group();
  const s = dims.scale ?? 1;
  root.scale.setScalar(s);

  const chestW = dims.chestWidthScale ?? 1;
  const waistW = dims.waistWidthScale ?? 1;
  const limbW = dims.limbThickness ?? 1;
  const headS = dims.headScale ?? 1;

  // Pelvis anchor (center of hip rotation) at y ~ 0.94 in rig space
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.94, 0);
  root.add(pelvis);

  const pelvisGeo = createLatheLimb(
    [
      [0.01, -0.14],
      [0.14 * waistW, -0.09],
      [0.185 * waistW, 0.02],
      [0.16 * waistW, 0.13],
      [0.01, 0.14],
    ],
    24
  );
  const pelvisMesh = new THREE.Mesh(pelvisGeo, dims.secondaryMat);
  pelvisMesh.scale.set(1.06, 1, 0.78);
  pelvisMesh.castShadow = true;
  pelvis.add(pelvisMesh);

  // Stylized belt cuff
  const beltGeo = new THREE.TorusGeometry(0.175 * waistW, 0.032, 12, 28);
  const beltMesh = new THREE.Mesh(beltGeo, dims.beltMat);
  beltMesh.rotation.x = Math.PI / 2;
  beltMesh.scale.set(1.08, 0.82, 1);
  beltMesh.position.y = 0.09;
  beltMesh.castShadow = true;
  pelvis.add(beltMesh);

  // Lower abdomen -> upper chest hierarchy
  const torso = new THREE.Group();
  torso.position.set(0, 0.12, 0);
  pelvis.add(torso);

  const chest = new THREE.Group();
  chest.position.set(0, 0.24, 0);
  torso.add(chest);

  const torsoGeo = createLatheLimb(
    [
      [0.01, -0.26],
      [0.16 * waistW, -0.22],
      [0.195 * waistW, -0.04],
      [0.265 * chestW, 0.16],
      [0.24 * chestW, 0.28],
      [0.105, 0.34],
      [0.01, 0.35],
    ],
    28
  );
  const torsoMesh = new THREE.Mesh(torsoGeo, dims.torsoFrontMat ?? dims.primaryMat);
  torsoMesh.scale.set(1.12, 1, 0.72);
  torsoMesh.rotation.y = Math.PI; // LatheGeometry u=0.5 (-Z) rotated PI faces +Z camera cleanly
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  chest.add(torsoMesh);

  // Sculpted pectoral shelf slightly recessed/tapered so chest textures & emblems remain prominent
  const pecGeo = new THREE.SphereGeometry(0.125 * chestW, 20, 16);
  for (const dir of [-1, 1]) {
    const pec = new THREE.Mesh(pecGeo, dims.primaryMat);
    pec.position.set(dir * 0.11 * chestW, 0.145, 0.085);
    pec.scale.set(1.0, 0.72, 0.52);
    pec.castShadow = true;
    chest.add(pec);
  }

  // Neck + sculpted cartoon head
  const neck = new THREE.Group();
  neck.position.set(0, 0.33, 0.01);
  chest.add(neck);

  const neckMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.068, 0.084, 0.14, 16),
    dims.primaryMat
  );
  neckMesh.position.y = 0.05;
  neck.add(neckMesh);

  const head = new THREE.Group();
  head.position.set(0, 0.22, 0.015);
  neck.add(head);

  const headGeo = createLatheLimb(
    [
      [0.01, -0.17 * headS],
      [0.092 * headS, -0.14 * headS],
      [0.142 * headS, -0.02 * headS],
      [0.156 * headS, 0.08 * headS],
      [0.126 * headS, 0.17 * headS],
      [0.01, 0.195 * headS],
    ],
    32
  );
  const faceMesh = new THREE.Mesh(headGeo, dims.faceMat);
  faceMesh.scale.set(0.92, 1, 1.06);
  // Three.js LatheGeometry maps U=0.5 to -Z; rotating by Math.PI puts U=0.5 (eyes/emblem) square on +Z!
  faceMesh.rotation.y = Math.PI;
  faceMesh.castShadow = true;
  head.add(faceMesh);

  // Sculpted 3D nose bridge + brow relief giving stylized animated depth
  const noseMesh = new THREE.Mesh(new THREE.ConeGeometry(0.022 * headS, 0.068 * headS, 8), dims.faceMat);
  noseMesh.position.set(0, -0.012 * headS, 0.148 * headS);
  noseMesh.rotation.x = 0.25;
  head.add(noseMesh);

  // Arms builder helper
  const buildArm = (dir: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(dir * 0.285 * chestW, 0.23, 0);
    chest.add(shoulder);

    // Sculpted deltoid cap
    const delt = new THREE.Mesh(
      new THREE.SphereGeometry(0.092 * limbW, 18, 16),
      dims.primaryMat
    );
    delt.scale.set(1.05, 1.05, 0.96);
    delt.castShadow = true;
    shoulder.add(delt);

    // Upper bicep tapering toward elbow
    const upperArmGeo = createLatheLimb(
      [
        [0.01, -0.29],
        [0.058 * limbW, -0.27],
        [0.082 * limbW, -0.14],
        [0.075 * limbW, -0.02],
        [0.01, 0.0],
      ],
      18
    );
    const upperArm = new THREE.Mesh(upperArmGeo, dims.primaryMat);
    upperArm.castShadow = true;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.28, 0);
    shoulder.add(elbow);

    const forearmGeo = createLatheLimb(
      [
        [0.01, -0.26],
        [0.048 * limbW, -0.25],
        [0.068 * limbW, -0.10],
        [0.062 * limbW, 0.01],
        [0.01, 0.02],
      ],
      18
    );
    const forearm = new THREE.Mesh(forearmGeo, dims.gloveMat);
    forearm.castShadow = true;
    elbow.add(forearm);

    const wrist = new THREE.Group();
    wrist.position.set(0, -0.26, 0);
    elbow.add(wrist);

    // Sculpted stylized clenched fist / palm
    const hand = new THREE.Mesh(
      new THREE.SphereGeometry(0.062 * limbW, 14, 14),
      dims.gloveMat
    );
    hand.scale.set(0.85, 1.15, 0.95);
    hand.position.y = -0.04;
    hand.castShadow = true;
    wrist.add(hand);

    return { shoulder, elbow, wrist };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Legs builder helper
  const buildLeg = (dir: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(dir * 0.118 * waistW, -0.05, 0);
    pelvis.add(hip);

    const thighGeo = createLatheLimb(
      [
        [0.01, -0.42],
        [0.078 * limbW, -0.4],
        [0.112 * limbW, -0.18],
        [0.105 * limbW, -0.02],
        [0.01, 0.02],
      ],
      20
    );
    const thigh = new THREE.Mesh(thighGeo, dims.secondaryMat);
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.42, 0);
    hip.add(knee);

    const kneeCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.072 * limbW, 14, 12),
      dims.bootMat
    );
    kneeCap.position.set(0, 0, 0.02);
    knee.add(kneeCap);

    // Calf + Boot cuff sculpt
    const shinGeo = createLatheLimb(
      [
        [0.01, -0.43],
        [0.062 * limbW, -0.41],
        [0.074 * limbW, -0.28],
        [0.092 * limbW, -0.13],
        [0.074 * limbW, -0.01],
        [0.01, 0.02],
      ],
      20
    );
    const shin = new THREE.Mesh(shinGeo, dims.bootMat);
    shin.castShadow = true;
    knee.add(shin);

    // Stylized boot top rim
    const cuff = new THREE.Mesh(
      new THREE.TorusGeometry(0.082 * limbW, 0.014, 10, 20),
      dims.bootMat
    );
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = -0.12;
    knee.add(cuff);

    const ankle = new THREE.Group();
    ankle.position.set(0, -0.43, 0.02);
    knee.add(ankle);

    const bootFoot = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.056 * limbW, 0.13, 8, 12),
      dims.bootMat
    );
    bootFoot.rotation.x = Math.PI / 2;
    bootFoot.position.set(0, -0.03, 0.055);
    bootFoot.scale.set(1.0, 1.0, 0.72);
    bootFoot.castShadow = true;
    ankle.add(bootFoot);

    return { hip, knee, ankle };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  return {
    root,
    pelvis,
    torso,
    chest,
    neck,
    head,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    leftWrist: leftArm.wrist,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    rightWrist: rightArm.wrist,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    leftAnkle: leftLeg.ankle,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    rightAnkle: rightLeg.ankle,
    faceMesh,
    torsoMesh,
  };
}

/**
 * Builds a subdivided 3D cloth cape whose vertices deform smoothly with traveling waves
 * and velocity billow so capes move organically rather than sticking like cardboard slabs.
 */
export function createVertexAnimatedCape(
  widthTop: number,
  widthBottom: number,
  length: number,
  material: THREE.Material
): {
  mesh: THREE.Mesh;
  updateWave: (timeSec: number, billowAmount: number, windStrength?: number) => void;
} {
  const segX = 12;
  const segY = 18;
  const geo = new THREE.PlaneGeometry(1, length, segX, segY);
  // Shift pivot to top shoulder clasp edge (y = 0 down to y = -length)
  geo.translate(0, -length * 0.5, 0);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const baseCoords = new Float32Array(pos.array.length);

  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i); // [-0.5, 0.5]
    const y = pos.getY(i); // [0, -length]
    const t = Math.min(1, Math.max(0, -y / length));
    const currentWidth = THREE.MathUtils.lerp(widthTop, widthBottom, t);
    const shapedX = x * currentWidth;
    const slightDrapeZ = -Math.pow(t, 1.35) * 0.24;
    pos.setXYZ(i, shapedX, y, slightDrapeZ);
  }
  baseCoords.set(pos.array as Float32Array);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;

  const updateWave = (timeSec: number, billowAmount: number, windStrength = 1) => {
    for (let i = 0; i < pos.count; i += 1) {
      const bx = baseCoords[i * 3];
      const by = baseCoords[i * 3 + 1];
      const bz = baseCoords[i * 3 + 2];
      const t = Math.min(1, Math.max(0, -by / length));

      const waveA = Math.sin(t * 4.5 - timeSec * 4.2 + bx * 3.1) * 0.08 * t * windStrength;
      const waveB = Math.cos(t * 2.8 - timeSec * 2.6 - bx * 2.4) * 0.045 * t;
      const sweepBack = -Math.pow(t, 1.2) * billowAmount;

      pos.setXYZ(i, bx * (1 + t * 0.05 * billowAmount), by + t * billowAmount * 0.08, bz + sweepBack + waveA + waveB);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  };

  return { mesh, updateWave };
}

/**
 * Recursively disposes every geometry, material, and CanvasTexture owned by a prototype root
 * without leaving GPU buffers allocated across character switches.
 */
export function disposePrototypeHierarchy(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const maybeMesh = obj as THREE.Mesh & THREE.Line & THREE.Points;
    if (maybeMesh.geometry) {
      geometries.add(maybeMesh.geometry);
    }
    const mat = maybeMesh.material;
    if (mat) {
      const matArray = Array.isArray(mat) ? mat : [mat];
      for (const m of matArray) {
        materials.add(m);
        for (const value of Object.values(m)) {
          if (value && typeof value === 'object' && 'isTexture' in value && (value as THREE.Texture).isTexture) {
            textures.add(value as THREE.Texture);
          }
        }
      }
    }
  });

  geometries.forEach((g) => g.dispose());
  textures.forEach((t) => t.dispose());
  materials.forEach((m) => m.dispose());
}
