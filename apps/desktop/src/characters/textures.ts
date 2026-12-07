import * as THREE from 'three';

export type FaceMaskVariant =
  | 'daredevil'
  | 'spider_man'
  | 'iron_man'
  | 'thor'
  | 'scarlet_witch'
  | 'galactus';

function makeCanvas(size = 512): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to create 2D Canvas context for procedural character texture');
  }
  return { canvas, ctx };
}

function finalizeTexture(canvas: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an expressive high-resolution comic-cartoon face/helmet wrap texture
 * calibrated for UV-mapped stylized lathe heads (center front faces +Z seam).
 */
export function createHeroFaceTexture(variant: FaceMaskVariant): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512);
  const w = canvas.width;
  const h = canvas.height;

  // LatheGeometry puts U = 0.25 or 0.5 depending on rotation; we map front cleanly at U = 0.5 (x = 256)
  const cx = w * 0.5;
  const eyeY = h * 0.45;

  if (variant === 'daredevil') {
    ctx.fillStyle = '#B81C24';
    ctx.fillRect(0, 0, w, h);

    // Darker crimson cowl brow shading
    const cowlGrad = ctx.createLinearGradient(0, h * 0.1, 0, h * 0.65);
    cowlGrad.addColorStop(0, '#8E131A');
    cowlGrad.addColorStop(0.7, '#C42129');
    cowlGrad.addColorStop(1, '#9E1820');
    ctx.fillStyle = cowlGrad;
    ctx.fillRect(0, 0, w, h * 0.62);

    // Lower jaw warm natural skin tone with sculpted chin shadow (calibrated against ACES Filmic glare)
    ctx.fillStyle = '#C98A68';
    ctx.beginPath();
    ctx.moveTo(cx - 72, h * 0.57);
    ctx.quadraticCurveTo(cx, h * 0.64, cx + 72, h * 0.57);
    ctx.lineTo(cx + 62, h * 0.92);
    ctx.lineTo(cx - 62, h * 0.92);
    ctx.closePath();
    ctx.fill();

    // Cheekbone contour & determined mouth
    ctx.fillStyle = '#AD6C4E';
    ctx.beginPath();
    ctx.ellipse(cx, h * 0.84, 30, 12, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#5E3325';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(cx - 22, h * 0.72);
    ctx.quadraticCurveTo(cx, h * 0.70, cx + 22, h * 0.72);
    ctx.stroke();

    // Angular crimson-rimmed stealth eye lenses
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.translate(cx + dir * 32, eyeY);
      ctx.rotate(dir * -0.18);
      ctx.fillStyle = '#3B080C';
      ctx.beginPath();
      ctx.moveTo(-22, -8);
      ctx.lineTo(22, -4);
      ctx.lineTo(14, 10);
      ctx.lineTo(-18, 6);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#FF5555';
      ctx.beginPath();
      ctx.moveTo(-16, -4);
      ctx.lineTo(16, -1);
      ctx.lineTo(10, 6);
      ctx.lineTo(-13, 3);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    return finalizeTexture(canvas);
  }

  if (variant === 'spider_man') {
    ctx.fillStyle = '#D92228';
    ctx.fillRect(0, 0, w, h);

    // Fine comic web pattern lines radiating from nose bridge
    ctx.strokeStyle = 'rgba(20, 12, 16, 0.72)';
    ctx.lineWidth = 2.4;
    const bridgeX = cx;
    const bridgeY = eyeY + 12;
    for (let i = 0; i < 16; i += 1) {
      const ang = (i / 16) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(bridgeX, bridgeY);
      ctx.lineTo(bridgeX + Math.cos(ang) * 260, bridgeY + Math.sin(ang) * 260);
      ctx.stroke();
    }
    for (let r = 28; r <= 230; r += 34) {
      ctx.beginPath();
      ctx.arc(bridgeX, bridgeY, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Iconic expressive white Spider-Man lenses with bold black frames
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.translate(cx + dir * 38, eyeY - 4);
      ctx.scale(dir, 1);

      ctx.fillStyle = '#111114';
      ctx.beginPath();
      ctx.moveTo(-20, 14);
      ctx.quadraticCurveTo(-24, -18, 28, -26);
      ctx.quadraticCurveTo(32, 12, 4, 22);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#F7F8FA';
      ctx.beginPath();
      ctx.moveTo(-12, 10);
      ctx.quadraticCurveTo(-15, -11, 20, -17);
      ctx.quadraticCurveTo(22, 8, 3, 15);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    return finalizeTexture(canvas);
  }

  if (variant === 'iron_man') {
    ctx.fillStyle = '#B91620';
    ctx.fillRect(0, 0, w, h);

    // Sculpted brushed titanium-gold faceplate
    const goldGrad = ctx.createLinearGradient(0, h * 0.2, 0, h * 0.85);
    goldGrad.addColorStop(0, '#F5C451');
    goldGrad.addColorStop(0.5, '#D9A032');
    goldGrad.addColorStop(1, '#A6721B');
    ctx.fillStyle = goldGrad;
    ctx.beginPath();
    ctx.moveTo(cx - 64, h * 0.22);
    ctx.lineTo(cx - 24, h * 0.27);
    ctx.lineTo(cx + 24, h * 0.27);
    ctx.lineTo(cx + 64, h * 0.22);
    ctx.lineTo(cx + 76, h * 0.56);
    ctx.lineTo(cx + 50, h * 0.86);
    ctx.lineTo(cx - 50, h * 0.86);
    ctx.lineTo(cx - 76, h * 0.56);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#4A1014';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Cheek panel seams & chin vent
    ctx.strokeStyle = '#6B4812';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 56, h * 0.58);
    ctx.lineTo(cx - 28, h * 0.66);
    ctx.lineTo(cx + 28, h * 0.66);
    ctx.lineTo(cx + 56, h * 0.58);
    ctx.stroke();

    // Cyan glowing Arc-powered visor eyes
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.translate(cx + dir * 34, eyeY + 2);
      ctx.rotate(dir * -0.14);
      ctx.fillStyle = '#18242D';
      ctx.fillRect(-20, -7, 40, 14);
      ctx.fillStyle = '#80E5FF';
      ctx.fillRect(-16, -4, 32, 8);
      ctx.restore();
    }
    return finalizeTexture(canvas);
  }

  if (variant === 'thor') {
    ctx.fillStyle = '#CFA07E';
    ctx.fillRect(0, 0, w, h);

    // Rich sculptural brow + cheekbone shading + golden beard tone
    ctx.fillStyle = '#B8845F';
    ctx.beginPath();
    ctx.ellipse(cx, h * 0.42, 74, 24, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#C98A4B';
    ctx.beginPath();
    ctx.moveTo(cx - 74, h * 0.62);
    ctx.quadraticCurveTo(cx, h * 0.94, cx + 74, h * 0.62);
    ctx.lineTo(cx + 80, h);
    ctx.lineTo(cx - 80, h);
    ctx.closePath();
    ctx.fill();

    // Strong mustache & determined brow
    ctx.fillStyle = '#A86E34';
    ctx.beginPath();
    ctx.ellipse(cx, h * 0.72, 34, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    // Lightning-charged eyes
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.translate(cx + dir * 32, eyeY);
      ctx.fillStyle = '#1F242D';
      ctx.beginPath();
      ctx.ellipse(0, 0, 16, 8, dir * -0.1, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#7CE8FF';
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
      ctx.fill();

      // Brow ridge
      ctx.strokeStyle = '#B87838';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(-18, -12);
      ctx.lineTo(18, -8);
      ctx.stroke();
      ctx.restore();
    }
    return finalizeTexture(canvas);
  }

  if (variant === 'scarlet_witch') {
    ctx.fillStyle = '#D6A187';
    ctx.fillRect(0, 0, w, h);

    // Soft cheekbone contour & nose bridge shadow
    ctx.fillStyle = '#BF846B';
    ctx.beginPath();
    ctx.ellipse(cx - 44, eyeY + 26, 22, 12, -0.2, 0, Math.PI * 2);
    ctx.ellipse(cx + 44, eyeY + 26, 22, 12, 0.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#A81834';
    ctx.beginPath();
    ctx.ellipse(cx, h * 0.71, 18, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Expressive Chaos-lit eyes
    for (const dir of [-1, 1]) {
      ctx.save();
      ctx.translate(cx + dir * 32, eyeY);
      ctx.fillStyle = '#240812';
      ctx.beginPath();
      ctx.ellipse(0, 0, 17, 9, dir * -0.14, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FF4D6A';
      ctx.beginPath();
      ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFD1D9';
      ctx.beginPath();
      ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#4A1824';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-19, -13);
      ctx.quadraticCurveTo(0, -18, 17, -11);
      ctx.stroke();
      ctx.restore();
    }
    return finalizeTexture(canvas);
  }

  // Galactus cosmic slate face + glowing Power Cosmic visor eyes
  const galGrad = ctx.createLinearGradient(0, 0, 0, h);
  galGrad.addColorStop(0, '#5A369C');
  galGrad.addColorStop(0.35, '#8B68B8');
  galGrad.addColorStop(0.75, '#735899');
  galGrad.addColorStop(1, '#3C2073');
  ctx.fillStyle = galGrad;
  ctx.fillRect(0, 0, w, h);

  // Cosmic circuit lines on cheeks & jaw
  ctx.strokeStyle = '#381B68';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(cx - 60, h * 0.52);
  ctx.lineTo(cx - 28, h * 0.65);
  ctx.lineTo(cx - 28, h * 0.9);
  ctx.moveTo(cx + 60, h * 0.52);
  ctx.lineTo(cx + 28, h * 0.65);
  ctx.lineTo(cx + 28, h * 0.9);
  ctx.stroke();

  // Stern cosmic brow & white-cyan glowing eyes
  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.translate(cx + dir * 35, eyeY);
    ctx.rotate(dir * -0.16);
    ctx.fillStyle = '#1E0E3B';
    ctx.fillRect(-20, -9, 40, 18);
    ctx.fillStyle = '#9CF0FF';
    ctx.fillRect(-15, -5, 30, 10);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-8, -3, 16, 6);
    ctx.restore();
  }
  return finalizeTexture(canvas);
}

/**
 * Generates crisp chest suit emblems (DD crest, Spider emblem, Iron Man chest shroud, etc.).
 */
export function createChestEmblemTexture(variant: FaceMaskVariant): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512);
  const cx = 256;
  const cy = 256;

  if (variant === 'daredevil') {
    ctx.fillStyle = '#B81C24';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = '#E82E38';
    ctx.lineWidth = 18;
    ctx.font = '900 132px "Archivo", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#730F14';
    ctx.fillText('DD', cx + 4, cy + 5);
    ctx.fillStyle = '#FF4D4D';
    ctx.fillText('DD', cx, cy);
    return finalizeTexture(canvas);
  }

  if (variant === 'spider_man') {
    ctx.fillStyle = '#D92228';
    ctx.fillRect(0, 0, 512, 512);

    // Web overlay
    ctx.strokeStyle = 'rgba(18, 12, 16, 0.72)';
    ctx.lineWidth = 2.5;
    for (let r = 34; r <= 240; r += 36) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * 260, cy + Math.sin(a) * 260);
      ctx.stroke();
    }

    // Crisp classic chest spider silhouette
    ctx.fillStyle = '#111116';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 16, 22, 34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx, cy - 22, 13, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#111116';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const dir of [-1, 1]) {
      const legs = [
        [
          [dir * 12, -16],
          [dir * 42, -52],
          [dir * 32, -88],
        ],
        [
          [dir * 16, -6],
          [dir * 62, -26],
          [dir * 58, -68],
        ],
        [
          [dir * 18, 6],
          [dir * 64, 24],
          [dir * 54, 72],
        ],
        [
          [dir * 14, 18],
          [dir * 46, 56],
          [dir * 34, 96],
        ],
      ];
      for (const pts of legs) {
        ctx.beginPath();
        ctx.moveTo(cx + pts[0][0], cy + pts[0][1]);
        ctx.lineTo(cx + pts[1][0], cy + pts[1][1]);
        ctx.lineTo(cx + pts[2][0], cy + pts[2][1]);
        ctx.stroke();
      }
    }
    return finalizeTexture(canvas);
  }

  if (variant === 'iron_man') {
    ctx.fillStyle = '#99121B';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = '#F5C451';
    ctx.lineWidth = 10;
    ctx.strokeRect(48, 48, 416, 416);
    // Glowing cyan radial arc texture center
    const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, 130);
    g.addColorStop(0, '#FFFFFF');
    g.addColorStop(0.3, '#5CE5FF');
    g.addColorStop(0.75, 'rgba(64, 201, 255, 0.2)');
    g.addColorStop(1, 'rgba(64, 201, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, 130, 0, Math.PI * 2);
    ctx.fill();
    return finalizeTexture(canvas);
  }

  if (variant === 'thor') {
    ctx.fillStyle = '#1B2230';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = '#33415C';
    ctx.lineWidth = 5;
    for (let y = 32; y < 512; y += 36) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }
    return finalizeTexture(canvas);
  }

  if (variant === 'scarlet_witch') {
    ctx.fillStyle = '#520B1C';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = '#C9184A';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(cx, 70);
    ctx.lineTo(cx - 95, 256);
    ctx.lineTo(cx, 442);
    ctx.lineTo(cx + 95, 256);
    ctx.closePath();
    ctx.stroke();
    return finalizeTexture(canvas);
  }

  // Galactus cosmic circuitry chest
  ctx.fillStyle = '#4B1E8A';
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = '#40C9FF';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, 110, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 170, cy);
  ctx.lineTo(cx + 170, cy);
  ctx.moveTo(cx, cy - 170);
  ctx.lineTo(cx, cy + 170);
  ctx.stroke();
  return finalizeTexture(canvas);
}

/**
 * Generates an intricate Scarlet Witch glowing Chaos Magic hex mandala texture.
 */
export function createHexMagicCircleTexture(hexColor = '#FF3355'): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512);
  const cx = 256;
  const cy = 256;

  ctx.clearRect(0, 0, 512, 512);
  ctx.strokeStyle = hexColor;
  ctx.shadowColor = hexColor;
  ctx.shadowBlur = 18;

  for (const [radius, lw] of [
    [220, 6],
    [192, 3],
    [136, 5],
    [82, 3],
  ] as const) {
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Twin overlapping equilateral triangles forming a sacred chaos hexagram
  ctx.lineWidth = 5;
  for (const offset of [0, Math.PI / 3]) {
    ctx.beginPath();
    for (let i = 0; i <= 3; i += 1) {
      const a = offset + (i * Math.PI * 2) / 3;
      const x = cx + Math.cos(a) * 188;
      const y = cy + Math.sin(a) * 188;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Outer tick glyphs
  ctx.lineWidth = 4;
  for (let i = 0; i < 18; i += 1) {
    const a = (i / 18) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 198, cy + Math.sin(a) * 198);
    ctx.lineTo(cx + Math.cos(a) * 214, cy + Math.sin(a) * 214);
    ctx.stroke();
  }

  return finalizeTexture(canvas);
}

/**
 * Generates a stylized painted-cartoon Earth globe texture for Galactus's scale cue.
 */
export function createEarthGlobeTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512);
  const oceanGrad = ctx.createLinearGradient(0, 0, 0, 512);
  oceanGrad.addColorStop(0, '#4688D9');
  oceanGrad.addColorStop(0.5, '#1D5FD6');
  oceanGrad.addColorStop(1, '#317AE0');
  ctx.fillStyle = oceanGrad;
  ctx.fillRect(0, 0, 512, 512);

  // Stylized landmass silhouettes
  ctx.fillStyle = '#5BB86F';
  const blobs = [
    [130, 175, 58, 42, 0.3],
    [168, 290, 38, 64, -0.2],
    [295, 165, 76, 46, 0.1],
    [325, 250, 44, 58, 0.25],
    [418, 305, 34, 28, -0.3],
  ];
  for (const [x, y, rx, ry, rot] of blobs) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
    ctx.fill();
  }

  // Polar caps
  ctx.fillStyle = '#EDF6FF';
  ctx.fillRect(0, 0, 512, 26);
  ctx.fillRect(0, 486, 512, 26);

  // Cloud swirls
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.beginPath();
  ctx.ellipse(190, 140, 80, 14, 0.15, 0, Math.PI * 2);
  ctx.ellipse(360, 220, 74, 12, -0.2, 0, Math.PI * 2);
  ctx.fill();

  return finalizeTexture(canvas);
}
