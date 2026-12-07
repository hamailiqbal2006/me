import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { CharacterDefinition } from '@me/contracts';
import { createCharacterController } from './prototypes/registry.ts';

export type StagePlaybackMode = 'entrance' | 'idle' | 'static' | 'demotion' | 'reclaim' | 'neutral_inspect';

export type InspectionViewPreset =
  | 'default'
  | 'front'
  | 'three_quarter'
  | 'side'
  | 'rear'
  | 'closeup_helmet'
  | 'closeup_hands'
  | 'hero_pose';

export interface StageTelemetrySnapshot {
  readonly fps: number;
  readonly frameMs: number;
  readonly triangles: number;
  readonly drawCalls: number;
  readonly geometries: number;
  readonly textures: number;
  readonly jsHeapMb: number | null;
  readonly renderMode: 'interactive_3d' | 'tier_sculpt_fallback';
  readonly playbackMode: StagePlaybackMode;
  readonly entranceProgress: number;
}

interface CharacterStageCanvasProps {
  readonly character: CharacterDefinition;
  readonly theme: 'carbon' | 'ivory';
  readonly playbackMode: StagePlaybackMode;
  readonly playbackNonce: number;
  readonly reducedMotion: boolean;
  readonly isLocked: boolean;
  readonly forceFallback: boolean;
  readonly paused: boolean;
  readonly viewPreset?: InspectionViewPreset;
  readonly onPlaybackComplete?: (mode: StagePlaybackMode) => void;
  readonly onTelemetryUpdate?: (snapshot: StageTelemetrySnapshot) => void;
}

export const CharacterStageCanvas: React.FC<CharacterStageCanvasProps> = ({
  character,
  theme,
  playbackMode,
  playbackNonce,
  reducedMotion,
  isLocked,
  forceFallback,
  paused,
  viewPreset = 'default',
  onPlaybackComplete,
  onTelemetryUpdate,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [renderMode, setRenderMode] = useState<'interactive_3d' | 'tier_sculpt_fallback'>('interactive_3d');

  // Mutable animation ref state so changing mode/nonce/theme doesn't thrash WebGL context unnecessarily
  const propsRef = useRef({
    playbackMode,
    reducedMotion,
    isLocked,
    paused,
    theme,
    character,
    viewPreset,
    onPlaybackComplete,
    onTelemetryUpdate,
  });
  propsRef.current = {
    playbackMode,
    reducedMotion,
    isLocked,
    paused,
    theme,
    character,
    viewPreset,
    onPlaybackComplete,
    onTelemetryUpdate,
  };

  const orbitRef = useRef({ yaw: 0, pitch: 0.08, isDragging: false, lastX: 0, lastY: 0 });
  const modeStartRef = useRef(performance.now());
  const modeCompleteNotifiedRef = useRef(false);

  useEffect(() => {
    modeStartRef.current = performance.now();
    modeCompleteNotifiedRef.current = false;
  }, [playbackMode, playbackNonce, character.id]);

  useEffect(() => {
    orbitRef.current.yaw = 0;
    orbitRef.current.pitch = 0.06;
  }, [character.id, viewPreset]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const width = Math.max(320, container.clientWidth);
    const height = Math.max(280, container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);

    const scene = new THREE.Scene();
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.72;

    const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 45);
    camera.position.set(0, 1.45, 4.65);

    // Three-point editorial lighting + hero energy rim light
    const hemiLight = new THREE.HemisphereLight('#ffffff', '#1B2230', 0.45);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#fff8ee', 2.05);
    keyLight.position.set(2.8, 4.8, 3.6);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 14;
    keyLight.shadow.camera.left = -2.4;
    keyLight.shadow.camera.right = 2.4;
    keyLight.shadow.camera.top = 3.6;
    keyLight.shadow.camera.bottom = -0.5;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(character.accentColors.energyHex, 1.45);
    rimLight.position.set(-2.6, 2.8, -3.2);
    scene.add(rimLight);

    // Sculpted Minimalist Collectible Plinth (Iron Man bespoke crimson & gold beveled plinth with cyan inner surface!)
    const isIronMan = character.assetRef.prototypeKey === 'iron_man';
    const plinthGroup = new THREE.Group();
    const plinthBaseGeo = new THREE.CylinderGeometry(isIronMan ? 1.02 : 1.18, isIronMan ? 1.12 : 1.28, 0.11, 56);
    const plinthBaseMat = new THREE.MeshPhysicalMaterial({
      color: isIronMan ? '#9E141E' : theme === 'ivory' ? '#DFDAD0' : '#18181C',
      roughness: 0.34,
      metalness: isIronMan ? 0.45 : 0.32,
      clearcoat: 0.32,
    });
    const plinthMesh = new THREE.Mesh(plinthBaseGeo, plinthBaseMat);
    plinthMesh.position.y = -0.055;
    plinthMesh.receiveShadow = true;
    plinthGroup.add(plinthMesh);

    const accentRingGeo = new THREE.TorusGeometry(isIronMan ? 1.03 : 1.19, isIronMan ? 0.022 : 0.014, 12, 64);
    const accentRingMat = new THREE.MeshStandardMaterial({
      color: isIronMan ? '#EBB53B' : character.accentColors.energyHex,
      emissive: isIronMan ? '#4A3106' : character.accentColors.energyHex,
      emissiveIntensity: isIronMan ? 0.25 : 0.85,
      metalness: isIronMan ? 0.78 : 0.2,
      roughness: isIronMan ? 0.26 : 0.4,
    });
    const accentRing = new THREE.Mesh(accentRingGeo, accentRingMat);
    accentRing.rotation.x = Math.PI / 2;
    accentRing.position.y = 0.002;
    plinthGroup.add(accentRing);

    const innerCyanGeo = new THREE.RingGeometry(isIronMan ? 0.62 : 0.01, isIronMan ? 0.86 : 0.02, 56);
    const innerCyanMat = new THREE.MeshBasicMaterial({
      color: '#5CE8FF',
      transparent: true,
      opacity: isIronMan ? 0.22 : 0,
      side: THREE.DoubleSide,
    });
    const innerCyan = new THREE.Mesh(innerCyanGeo, innerCyanMat);
    innerCyan.rotation.x = -Math.PI / 2;
    innerCyan.position.y = 0.003;
    plinthGroup.add(innerCyan);

    const shadowPlaneGeo = new THREE.CircleGeometry(3.4, 48);
    const shadowPlaneMat = new THREE.ShadowMaterial({ opacity: 0.28 });
    const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.001;
    shadowPlane.receiveShadow = true;
    plinthGroup.add(shadowPlane);

    scene.add(plinthGroup);

    const { controller, renderMode: resolvedMode } = createCharacterController(character, forceFallback);
    setRenderMode(resolvedMode);
    scene.add(controller.root);

    // Preserve original materials so Locked silhouette veil can toggle cleanly without asset reload
    const originalMaterialMap = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
    const silhouetteMat = new THREE.MeshStandardMaterial({
      color: '#1A1C22',
      roughness: 0.72,
      metalness: 0.2,
      emissive: '#000000',
    });
    controller.root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        originalMaterialMap.set(mesh, mesh.material);
      }
    });

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(320, Math.floor(entry.contentRect.width));
        const h = Math.max(260, Math.floor(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    let isVisibleInViewport = true;
    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        isVisibleInViewport = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.05 }
    );
    intersectionObserver.observe(container);

    let animFrameId = 0;
    let lastFrameAt = performance.now();
    let fpsAccumulator = 0;
    let fpsFrames = 0;
    let lastFpsReported = 60;
    let lastLockedApplied = false;

    const applyLockMaterials = (locked: boolean) => {
      if (locked === lastLockedApplied) return;
      lastLockedApplied = locked;
      originalMaterialMap.forEach((origMat, mesh) => {
        mesh.material = locked ? silhouetteMat : origMat;
      });
      rimLight.intensity = locked ? 0.45 : 1.45;
      keyLight.intensity = locked ? 0.55 : 2.05;
      accentRingMat.emissiveIntensity = locked ? 0.12 : 0.85;
    };

    const renderLoop = (now: number) => {
      animFrameId = window.requestAnimationFrame(renderLoop);

      const {
        playbackMode: curMode,
        reducedMotion: curReduced,
        isLocked: curLocked,
        paused: curPaused,
        theme: curTheme,
        character: curChar,
        viewPreset: curViewPreset,
        onPlaybackComplete: completeCb,
        onTelemetryUpdate: telemCb,
      } = propsRef.current;

      if (document.hidden || !isVisibleInViewport) {
        lastFrameAt = now;
        return;
      }

      const isIronManCur = curChar.assetRef.prototypeKey === 'iron_man';
      plinthBaseMat.color.set(isIronManCur ? '#9E141E' : curTheme === 'ivory' ? '#DFDAD0' : '#18181C');
      applyLockMaterials(curLocked);

      const dtMs = Math.max(1, now - lastFrameAt);
      lastFrameAt = now;
      fpsAccumulator += dtMs;
      fpsFrames += 1;

      const entranceMs =
        curChar.assetRef.prototypeKey === 'galactus' || curChar.assetRef.prototypeKey === 'scarlet_witch'
          ? 3400
          : curChar.assetRef.prototypeKey === 'thor'
            ? 2900
            : curChar.assetRef.prototypeKey === 'iron_man'
              ? 4400
              : 1850;

      const modeElapsedMs = curPaused ? 0 : now - modeStartRef.current;
      const elapsedSec = now * 0.001;

      let progress01 = 1;
      if (curMode === 'entrance' || curMode === 'reclaim' || curMode === 'demotion') {
        const dur = curMode === 'demotion' ? 1100 : entranceMs;
        progress01 = curReduced ? 1 : Math.min(1, modeElapsedMs / dur);
        if (progress01 >= 1 && !modeCompleteNotifiedRef.current) {
          modeCompleteNotifiedRef.current = true;
          completeCb?.(curMode);
        }
      }

      const activeMode = curPaused && curMode !== 'neutral_inspect' ? 'static' : curMode;
      controller.update(elapsedSec, activeMode as StagePlaybackMode, progress01, curReduced);

      // Camera framing & Model Approval Inspection Presets
      const orbit = orbitRef.current;
      const isGalactus = curChar.assetRef.prototypeKey === 'galactus';

      let baseDist = isGalactus ? 5.95 : isIronManCur ? 4.45 : 4.65;
      let targetLookY = isGalactus ? 1.32 : isIronManCur ? 0.84 : 1.06;
      let presetYaw = 0;
      let presetCamY = isGalactus ? 1.54 : isIronManCur ? 1.24 : 1.36;

      if (curViewPreset === 'front') {
        presetYaw = 0;
        baseDist = 4.35;
        presetCamY = 1.04;
        targetLookY = 0.84;
      } else if (curViewPreset === 'three_quarter') {
        presetYaw = -0.62;
        baseDist = 4.35;
        presetCamY = 1.16;
        targetLookY = 0.84;
      } else if (curViewPreset === 'side') {
        presetYaw = Math.PI * 0.5;
        baseDist = 4.35;
        presetCamY = 1.04;
        targetLookY = 0.84;
      } else if (curViewPreset === 'rear') {
        presetYaw = Math.PI;
        baseDist = 4.35;
        presetCamY = 1.08;
        targetLookY = 0.84;
      } else if (curViewPreset === 'closeup_helmet') {
        presetYaw = -0.22;
        baseDist = 2.05;
        presetCamY = 1.58;
        targetLookY = 1.52;
      } else if (curViewPreset === 'closeup_hands') {
        presetYaw = -0.32;
        baseDist = 2.35;
        presetCamY = 0.92;
        targetLookY = 0.78;
      } else if (curViewPreset === 'hero_pose') {
        presetYaw = 0;
        baseDist = 4.45;
        presetCamY = 1.22;
        targetLookY = 0.84;
      }

      const finalYaw = presetYaw + orbit.yaw;
      let camY = presetCamY + orbit.pitch * 1.4;
      let camDist = baseDist;
      if (!curReduced && isGalactus && (activeMode === 'entrance' || activeMode === 'reclaim')) {
        const sweep = Math.min(1, progress01 / 0.75);
        camY = THREE.MathUtils.lerp(0.45, 1.54, sweep) + orbit.pitch * 1.4;
        camDist = THREE.MathUtils.lerp(4.4, 5.95, sweep);
      }

      camera.position.set(
        Math.sin(finalYaw) * camDist,
        camY,
        Math.cos(finalYaw) * camDist
      );
      camera.lookAt(0, targetLookY, 0);

      renderer.render(scene, camera);

      if (fpsAccumulator >= 450) {
        lastFpsReported = Math.round((fpsFrames * 1000) / fpsAccumulator);
        fpsAccumulator = 0;
        fpsFrames = 0;

        const perfMem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
        const jsHeapMb =
          perfMem && Number.isFinite(perfMem.usedJSHeapSize)
            ? Number((perfMem.usedJSHeapSize / (1024 * 1024)).toFixed(2))
            : null;

        telemCb?.({
          fps: lastFpsReported,
          frameMs: Number(dtMs.toFixed(1)),
          triangles: renderer.info.render.triangles,
          drawCalls: renderer.info.render.calls,
          geometries: renderer.info.memory.geometries,
          textures: renderer.info.memory.textures,
          jsHeapMb,
          renderMode: resolvedMode,
          playbackMode: curMode,
          entranceProgress: progress01,
        });
      }
    };

    animFrameId = window.requestAnimationFrame(renderLoop);

    return () => {
      window.cancelAnimationFrame(animFrameId);
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      controller.dispose();
      plinthBaseGeo.dispose();
      plinthBaseMat.dispose();
      accentRingGeo.dispose();
      accentRingMat.dispose();
      innerCyanGeo.dispose();
      innerCyanMat.dispose();
      shadowPlaneGeo.dispose();
      shadowPlaneMat.dispose();
      silhouetteMat.dispose();
      envTarget.dispose();
      pmrem.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [character, forceFallback]);

  return (
    <div
      ref={containerRef}
      data-testid="character-stage-canvas"
      onPointerDown={(e) => {
        orbitRef.current.isDragging = true;
        orbitRef.current.lastX = e.clientX;
        orbitRef.current.lastY = e.clientY;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!orbitRef.current.isDragging) return;
        const dx = e.clientX - orbitRef.current.lastX;
        const dy = e.clientY - orbitRef.current.lastY;
        orbitRef.current.lastX = e.clientX;
        orbitRef.current.lastY = e.clientY;
        orbitRef.current.yaw = THREE.MathUtils.clamp(orbitRef.current.yaw + dx * 0.0085, -1.25, 1.25);
        orbitRef.current.pitch = THREE.MathUtils.clamp(orbitRef.current.pitch + dy * 0.0045, -0.35, 0.55);
      }}
      onPointerUp={(e) => {
        orbitRef.current.isDragging = false;
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      }}
      onDoubleClick={() => {
        orbitRef.current.yaw = 0;
        orbitRef.current.pitch = 0.08;
      }}
      aria-label={`Interactive 3D character showcase stage for ${character.displayName}`}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        minHeight: '420px',
        cursor: 'grab',
        userSelect: 'none',
        touchAction: 'none',
      }}
    >
      {renderMode === 'tier_sculpt_fallback' && (
        <div
          style={{
            position: 'absolute',
            bottom: 16,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '6px 12px',
            borderRadius: '9999px',
            background: 'var(--surface-sunken)',
            border: '1px solid var(--border-strong)',
            fontFamily: 'var(--font-mono)',
            fontSize: '0.68rem',
            color: 'var(--ink-secondary)',
            pointerEvents: 'none',
          }}
        >
          Tier Sculpt Fallback Active · Full Rig Scheduled Phase 02.2B
        </div>
      )}
    </div>
  );
};
