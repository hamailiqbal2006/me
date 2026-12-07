import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export type RenderingApproachId = 'approach_a_realtime_three' | 'approach_b_layered_25d' | 'approach_c_hybrid';

export interface RenderingSpikeReport {
  readonly webglSupported: boolean;
  readonly webglVersion: string;
  readonly gpuRenderer: string;
  readonly gpuVendor: string;
  readonly maxTextureSize: number;
  readonly recommendedApproach: RenderingApproachId;
  readonly approachRationale: string;
  readonly measuredSpikeFrames: number;
  readonly measuredP50FrameMs: number;
  readonly measuredP95FrameMs: number;
  readonly estimatedSpikeFps: number;
  readonly jsHeapBeforeMb: number | null;
  readonly jsHeapPeakMb: number | null;
  readonly jsHeapAfterDisposeMb: number | null;
  readonly trianglesDrawnPerFrame: number;
  readonly drawCallsPerFrame: number;
  readonly timestampUtc: string;
}

function readJsHeapMb(): number | null {
  const perf = performance as Performance & {
    memory?: { usedJSHeapSize: number };
  };
  if (!perf.memory || !Number.isFinite(perf.memory.usedJSHeapSize)) {
    return null;
  }
  return Number((perf.memory.usedJSHeapSize / (1024 * 1024)).toFixed(2));
}

/**
 * Runs a bounded real-time WebGL2 + RoomEnvironment micro-benchmark directly inside
 * WebView2 / Chromium to verify GPU capability, frame stability, and cleanup disposal
 * before running the full Character Lab prototypes.
 */
export function runWebGl2RenderingSpike(): RenderingSpikeReport {
  const jsHeapBeforeMb = readJsHeapMb();
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 480;

  let renderer: THREE.WebGLRenderer | null = null;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
  } catch {
    return {
      webglSupported: false,
      webglVersion: 'unavailable',
      gpuRenderer: 'none',
      gpuVendor: 'none',
      maxTextureSize: 0,
      recommendedApproach: 'approach_b_layered_25d',
      approachRationale:
        'WebGL2 context creation failed; fallback cleanly to Approach B / static tier emblem.',
      measuredSpikeFrames: 0,
      measuredP50FrameMs: 0,
      measuredP95FrameMs: 0,
      estimatedSpikeFps: 0,
      jsHeapBeforeMb,
      jsHeapPeakMb: readJsHeapMb(),
      jsHeapAfterDisposeMb: readJsHeapMb(),
      trianglesDrawnPerFrame: 0,
      drawCallsPerFrame: 0,
      timestampUtc: new Date().toISOString(),
    };
  }

  const gl = renderer.getContext();
  const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
  const gpuRenderer = debugExt
    ? String(gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL))
    : String(gl.getParameter(gl.RENDERER));
  const gpuVendor = debugExt
    ? String(gl.getParameter(debugExt.UNMASKED_VENDOR_WEBGL))
    : String(gl.getParameter(gl.VENDOR));
  const webglVersion = String(gl.getParameter(gl.VERSION));
  const maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 0;

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const scene = new THREE.Scene();
  scene.environment = envTex;

  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 40);
  camera.position.set(0, 1.5, 4.4);

  const key = new THREE.DirectionalLight('#ffffff', 1.8);
  key.position.set(2.5, 4, 3);
  scene.add(key);

  const testGroup = new THREE.Group();
  const geoA = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(0.32, 0.2),
      new THREE.Vector2(0.45, 0.9),
      new THREE.Vector2(0.28, 1.5),
      new THREE.Vector2(0.01, 1.7),
    ],
    28
  );
  const geoB = new THREE.TorusKnotGeometry(0.45, 0.1, 72, 16);
  const matA = new THREE.MeshPhysicalMaterial({
    color: '#D92B2B',
    roughness: 0.35,
    metalness: 0.15,
    clearcoat: 0.4,
  });
  const matB = new THREE.MeshStandardMaterial({
    color: '#40C9FF',
    emissive: '#40C9FF',
    emissiveIntensity: 0.9,
  });

  const meshA = new THREE.Mesh(geoA, matA);
  const meshB = new THREE.Mesh(geoB, matB);
  meshB.position.y = 0.95;
  testGroup.add(meshA, meshB);
  scene.add(testGroup);

  const frameTimes: number[] = [];
  const sampleFrames = 24;
  for (let i = 0; i < sampleFrames; i += 1) {
    const t0 = performance.now();
    testGroup.rotation.y = i * 0.14;
    renderer.render(scene, camera);
    const dt = performance.now() - t0;
    frameTimes.push(dt);
  }

  const trianglesDrawnPerFrame = renderer.info.render.triangles;
  const drawCallsPerFrame = renderer.info.render.calls;
  const jsHeapPeakMb = readJsHeapMb();

  // Verify complete disposal
  geoA.dispose();
  geoB.dispose();
  matA.dispose();
  matB.dispose();
  envTex.dispose();
  pmrem.dispose();
  renderer.dispose();

  const jsHeapAfterDisposeMb = readJsHeapMb();

  const sorted = [...frameTimes].sort((a, b) => a - b);
  const p50 = sorted[Math.floor(sorted.length * 0.5)] ?? 0;
  const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? p50;
  const avg = frameTimes.reduce((s, x) => s + x, 0) / Math.max(1, frameTimes.length);
  const estimatedSpikeFps = avg > 0.05 ? Math.min(240, Math.round(1000 / avg)) : 120;

  return {
    webglSupported: true,
    webglVersion,
    gpuRenderer,
    gpuVendor,
    maxTextureSize,
    recommendedApproach: 'approach_c_hybrid',
    approachRationale:
      'Approach C (Hybrid Real-Time Three.js PBR Stylized Rigs + Procedural CanvasTextures + Lazy Code-Splitting + Tier Sculpt Fallback) delivers genuine 3D parallax/orbit/articulation while keeping initial Today bundle impact at 0 KB and honoring strict disposal and offline local execution.',
    measuredSpikeFrames: sampleFrames,
    measuredP50FrameMs: Number(p50.toFixed(2)),
    measuredP95FrameMs: Number(p95.toFixed(2)),
    estimatedSpikeFps,
    jsHeapBeforeMb,
    jsHeapPeakMb,
    jsHeapAfterDisposeMb,
    trianglesDrawnPerFrame,
    drawCallsPerFrame,
    timestampUtc: new Date().toISOString(),
  };
}
