import React, { useCallback, useEffect, useImperativeHandle, useRef } from 'react';

type ParticleKind = 'stream' | 'spark' | 'orbital' | 'formation' | 'period-accent';

interface Particle {
  kind: ParticleKind;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  startX: number;
  startY: number;
  targetX?: number;
  targetY?: number;
  getTargetCenter?: () => { x: number; y: number } | null;
  targetJitterX: number;
  targetJitterY: number;
  ctrlX: number;
  ctrlY: number;
  vx: number;
  vy: number;
  size: number;
  rotation: number;
  rotSpeed: number;
  color: string;
  shape?: 'square' | 'diamond' | 'trace';
  delayMs: number;
  ageMs: number;
  lifeMs: number;
}

export interface FormationAnchorBox {
  centerX: number;
  centerY: number;
  width: number;
  height: number;
  periodX: number;
  periodY: number;
}

export interface ParticleBurstHandle {
  emitTaskToXp: (
    origin: { x: number; y: number },
    getTarget: () => { x: number; y: number } | null
  ) => void;
  emitAllComplete: (origin: { x: number; y: number }) => void;
  emitFormationSequence: (anchor: FormationAnchorBox) => void;
  emitFormationPeriodAccent: (point: { x: number; y: number }) => void;
  clearAll: () => void;
}

export interface ParticleBurstLayerProps {
  reducedMotion?: boolean;
  enabled?: boolean;
  suppressed?: boolean; // True during active learning or focus sessions
  zIndex?: number;
}

// Restrained ME. particle palette (no rainbow/confetti)
const STREAM_COLORS = ['#6F9D83', '#8BC4A3', '#F2EFE6', '#D9BD86'] as const;
const FORMATION_COLORS = ['#F2EFE6', '#F2EFE6', '#D7D3C9', '#FF5934', '#9A968B'] as const;
const MAX_PARTICLES = 56;

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export const ParticleBurstLayer = React.forwardRef<ParticleBurstHandle, ParticleBurstLayerProps>(
  ({ reducedMotion = false, enabled = true, suppressed = false, zIndex = 75 }, ref) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const particlesRef = useRef<Particle[]>([]);
    const rafRef = useRef<number | null>(null);
    const lastTimeRef = useRef<number>(0);

    const stopLoop = useCallback(() => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }, []);

    const tick = useCallback(
      (now: number) => {
        if (document.hidden) {
          particlesRef.current = [];
          stopLoop();
          return;
        }

        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) {
          rafRef.current = null;
          return;
        }

        const dt = Math.min(34, Math.max(4, now - (lastTimeRef.current || now)));
        lastTimeRef.current = now;

        const dpr = window.devicePixelRatio || 1;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const targetW = Math.floor(vw * dpr);
        const targetH = Math.floor(vh * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, vw, vh);

        const alive: Particle[] = [];

        for (const p of particlesRef.current) {
          if (p.delayMs > 0) {
            p.delayMs -= dt;
            alive.push(p);
            continue;
          }

          p.ageMs += dt;
          if (p.ageMs >= p.lifeMs) continue;

          const t = p.ageMs / p.lifeMs;
          p.prevX = p.x;
          p.prevY = p.y;
          p.rotation += p.rotSpeed * (dt / 16);

          if (p.kind === 'formation') {
            // Two-phase controlled emergence (0..0.28) then curved Bézier convergence (0.28..1.0)
            const convergeT = t < 0.28 ? 0 : (t - 0.28) / 0.72;
            const eased = easeInOutCubic(convergeT);
            const inv = 1 - eased;
            const destX = p.targetX ?? p.startX;
            const destY = p.targetY ?? p.startY;

            p.x = inv * inv * p.startX + 2 * inv * eased * p.ctrlX + eased * eased * destX;
            p.y = inv * inv * p.startY + 2 * inv * eased * p.ctrlY + eased * eased * destY;

            // Gentle emergence from darkness, crisp peak through flight, clean absorption near typography
            const alpha =
              t < 0.22
                ? (t / 0.22) * 0.9
                : t > 0.84
                ? ((1 - t) / 0.16) * 0.9
                : 0.9;
            const scale =
              t < 0.22
                ? 0.4 + (t / 0.22) * 0.65
                : t > 0.78
                ? Math.max(0.18, 1.05 - ((t - 0.78) / 0.22) * 0.87)
                : 1.05;

            ctx.save();
            ctx.globalAlpha = Math.max(0, Math.min(0.92, alpha));

            // Short crisp directional trace while converging
            const dx = p.x - p.prevX;
            const dy = p.y - p.prevY;
            const dist = Math.hypot(dx, dy);
            if (dist > 0.6 && t >= 0.28) {
              const tailScale = Math.min(0.6, 16 / Math.max(1, dist));
              const tailX = p.x - dx * tailScale;
              const tailY = p.y - dy * tailScale;
              const grad = ctx.createLinearGradient(tailX, tailY, p.x, p.y);
              grad.addColorStop(0, 'transparent');
              grad.addColorStop(1, p.color);
              ctx.strokeStyle = grad;
              ctx.lineWidth = Math.max(1, p.size * 0.36 * scale);
              ctx.lineCap = 'round';
              ctx.beginPath();
              ctx.moveTo(tailX, tailY);
              ctx.lineTo(p.x, p.y);
              ctx.stroke();
            }

            ctx.translate(p.x, p.y);
            ctx.rotate(p.rotation);
            const s = p.size * scale;
            ctx.fillStyle = p.color;
            if (p.shape === 'trace') {
              ctx.beginPath();
              ctx.roundRect(-s * 0.8, -Math.max(1, s * 0.28), s * 1.6, Math.max(1.8, s * 0.56), 1);
              ctx.fill();
            } else if (p.shape === 'diamond') {
              ctx.rotate(Math.PI / 4);
              ctx.beginPath();
              ctx.roundRect(-s * 0.48, -s * 0.48, s * 0.96, s * 0.96, 1);
              ctx.fill();
            } else {
              ctx.beginPath();
              ctx.roundRect(-s / 2, -s / 2, s, s, Math.min(1.6, s * 0.28));
              ctx.fill();
            }
            ctx.restore();
          } else if (p.kind === 'stream') {
            const liveTarget = p.getTargetCenter?.();
            const destX = (liveTarget ? liveTarget.x : p.targetX ?? p.startX) + p.targetJitterX;
            const destY = (liveTarget ? liveTarget.y : p.targetY ?? p.startY) + p.targetJitterY;
            const eased = easeInOutCubic(t);
            const inv = 1 - eased;

            p.x = inv * inv * p.startX + 2 * inv * eased * p.ctrlX + eased * eased * destX;
            p.y = inv * inv * p.startY + 2 * inv * eased * p.ctrlY + eased * eased * destY;

            // Quick fade-in, clean merge into XP pill at end
            const alpha = t < 0.14 ? t / 0.14 : t > 0.78 ? (1 - t) / 0.22 : 1;
            const scale = t > 0.8 ? Math.max(0.25, 1 - (t - 0.8) / 0.25) : 1;

            ctx.save();
            ctx.globalAlpha = Math.max(0, Math.min(0.95, alpha));

            // Short tapered vector trail clamped to crisp length
            const dx = p.x - p.prevX;
            const dy = p.y - p.prevY;
            const dist = Math.hypot(dx, dy);
            if (dist > 0.5) {
              const tailScale = Math.min(0.65, 24 / Math.max(1, dist));
              const tailX = p.x - dx * tailScale;
              const tailY = p.y - dy * tailScale;
              const grad = ctx.createLinearGradient(tailX, tailY, p.x, p.y);
              grad.addColorStop(0, 'transparent');
              grad.addColorStop(1, p.color);
              ctx.strokeStyle = grad;
              ctx.lineWidth = Math.max(1.2, p.size * 0.42 * scale);
              ctx.lineCap = 'round';
              ctx.beginPath();
              ctx.moveTo(tailX, tailY);
              ctx.lineTo(p.x, p.y);
              ctx.stroke();
            }

            // Tumbling rounded geometric fragment
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rotation);
            const s = p.size * scale;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.roundRect(-s / 2, -s / 2, s, s, Math.min(2, s * 0.32));
            ctx.fill();
            ctx.restore();
          } else {
            // Directional micro-spark or daily completion orbital shard
            p.x += p.vx * (dt / 16);
            p.y += p.vy * (dt / 16);
            p.vx *= 0.92;
            p.vy *= 0.92;

            const alpha = t < 0.15 ? t / 0.15 : Math.pow(1 - (t - 0.15) / 0.85, 1.35);
            const scale = 1 - t * 0.45;
            ctx.save();
            ctx.globalAlpha = Math.max(0, Math.min(0.9, alpha));

            if (p.kind === 'spark') {
              ctx.strokeStyle = p.color;
              ctx.lineWidth = Math.max(1.2, p.size * 0.4);
              ctx.lineCap = 'round';
              ctx.beginPath();
              ctx.moveTo(p.prevX, p.prevY);
              ctx.lineTo(p.x, p.y);
              ctx.stroke();
            } else {
              ctx.translate(p.x, p.y);
              ctx.rotate(p.rotation);
              const s = p.size * scale;
              ctx.fillStyle = p.color;
              ctx.beginPath();
              ctx.roundRect(-s / 2, -s / 2, s, s, 1.5);
              ctx.fill();
            }
            ctx.restore();
          }

          alive.push(p);
        }

        ctx.restore();
        particlesRef.current = alive;

        if (alive.length > 0) {
          rafRef.current = requestAnimationFrame(tick);
        } else {
          stopLoop();
        }
      },
      [stopLoop]
    );

    const startLoop = useCallback(() => {
      if (rafRef.current === null && particlesRef.current.length > 0) {
        lastTimeRef.current = performance.now();
        rafRef.current = requestAnimationFrame(tick);
      }
    }, [tick]);

    useEffect(() => {
      if (reducedMotion || !enabled || suppressed) {
        particlesRef.current = [];
        stopLoop();
      }
    }, [reducedMotion, enabled, suppressed, stopLoop]);

    useEffect(() => {
      const onVisibilityChange = () => {
        if (document.hidden) {
          particlesRef.current = [];
          stopLoop();
        }
      };
      document.addEventListener('visibilitychange', onVisibilityChange);
      return () => {
        document.removeEventListener('visibilitychange', onVisibilityChange);
        particlesRef.current = [];
        stopLoop();
      };
    }, [stopLoop]);

    useImperativeHandle(
      ref,
      () => ({
        emitTaskToXp(origin, getTarget) {
          if (reducedMotion || !enabled || suppressed || document.hidden) return;
          const target = getTarget();
          if (!target) return;

          const next: Particle[] = [];

          // 1. Stage B local directional micro-sparks (0–240ms)
          for (let i = 0; i < 4; i++) {
            const angle = -Math.PI * 0.8 + (i * Math.PI * 1.1) / 3 + (Math.random() - 0.5) * 0.35;
            const speed = 2.6 + Math.random() * 1.8;
            next.push({
              kind: 'spark',
              x: origin.x,
              y: origin.y,
              prevX: origin.x,
              prevY: origin.y,
              startX: origin.x,
              startY: origin.y,
              targetJitterX: 0,
              targetJitterY: 0,
              ctrlX: 0,
              ctrlY: 0,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed,
              size: 3.2,
              rotation: 0,
              rotSpeed: 0,
              color: i === 2 ? '#F2EFE6' : '#8BC4A3',
              delayMs: 25 + i * 16,
              ageMs: 0,
              lifeMs: 220 + Math.random() * 80,
            });
          }

          // 2. Stage C curved energy-transfer shards staggered toward XP indicator (110–780ms)
          for (let i = 0; i < 8; i++) {
            const arcLift = 48 + Math.random() * 68;
            const arcDrift = (Math.random() - 0.35) * 110;
            next.push({
              kind: 'stream',
              x: origin.x,
              y: origin.y,
              prevX: origin.x,
              prevY: origin.y,
              startX: origin.x + (Math.random() - 0.5) * 8,
              startY: origin.y + (Math.random() - 0.5) * 8,
              targetX: target.x,
              targetY: target.y,
              getTargetCenter: getTarget,
              targetJitterX: (Math.random() - 0.5) * 20,
              targetJitterY: (Math.random() - 0.5) * 8,
              ctrlX: (origin.x + target.x) * 0.5 + arcDrift,
              ctrlY: Math.min(origin.y, target.y) - arcLift,
              vx: 0,
              vy: 0,
              size: 3.4 + (i % 3) * 1.15,
              rotation: Math.random() * Math.PI,
              rotSpeed: (Math.random() - 0.5) * 0.16,
              color: STREAM_COLORS[i % STREAM_COLORS.length],
              delayMs: 90 + i * 24,
              ageMs: 0,
              lifeMs: 520 + (i % 3) * 65,
            });
          }

          particlesRef.current = [...particlesRef.current, ...next].slice(-MAX_PARTICLES);
          startLoop();
        },

        emitAllComplete(origin) {
          if (reducedMotion || !enabled || suppressed || document.hidden) return;
          const next: Particle[] = [];
          const count = 14;
          for (let i = 0; i < count; i++) {
            const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.2;
            const speed = 2.6 + (i % 3) * 0.85;
            next.push({
              kind: i % 3 === 0 ? 'spark' : 'orbital',
              x: origin.x + Math.cos(angle) * 28,
              y: origin.y + Math.sin(angle) * 28,
              prevX: origin.x + Math.cos(angle) * 28,
              prevY: origin.y + Math.sin(angle) * 28,
              startX: origin.x,
              startY: origin.y,
              targetJitterX: 0,
              targetJitterY: 0,
              ctrlX: 0,
              ctrlY: 0,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed,
              size: 3.5 + (i % 3) * 1.2,
              rotation: angle,
              rotSpeed: (Math.random() - 0.5) * 0.14,
              color: STREAM_COLORS[i % STREAM_COLORS.length],
              delayMs: (i % 4) * 22,
              ageMs: 0,
              lifeMs: 460 + (i % 3) * 90,
            });
          }
          particlesRef.current = [...particlesRef.current, ...next].slice(-MAX_PARTICLES);
          startLoop();
        },

        emitFormationSequence(anchor) {
          if (reducedMotion || !enabled || document.hidden) return;
          const vw = window.innerWidth;
          const vh = window.innerHeight;
          // Clamp orbital dispersion proportionally for compact viewports (e.g., 480x520)
          const rx = Math.min(vw * 0.36, Math.max(115, anchor.width * 1.38));
          const ry = Math.min(vh * 0.28, Math.max(76, anchor.height * 1.65));

          const letterTargets = [
            { x: anchor.centerX - anchor.width * 0.28, y: anchor.centerY - anchor.height * 0.14 },
            { x: anchor.centerX - anchor.width * 0.24, y: anchor.centerY + anchor.height * 0.14 },
            { x: anchor.centerX + anchor.width * 0.04, y: anchor.centerY - anchor.height * 0.12 },
            { x: anchor.centerX + anchor.width * 0.06, y: anchor.centerY + anchor.height * 0.12 },
            { x: anchor.periodX, y: anchor.periodY },
          ];

          const next: Particle[] = [];
          const count = 32;
          for (let i = 0; i < count; i++) {
            const theta = (Math.PI * 2 * i) / count + ((i % 2 === 0 ? 1 : -1) * 0.11);
            const ringScale = 0.72 + (i % 4) * 0.12;
            const startX = anchor.centerX + Math.cos(theta) * rx * ringScale;
            const startY = anchor.centerY + Math.sin(theta) * ry * ringScale;
            const target = letterTargets[i % letterTargets.length];

            // Curved vortex sweep tangent vector before curving into wordmark glyph anchor
            const midX = (startX + target.x) * 0.5;
            const midY = (startY + target.y) * 0.5;
            const perpSign = i % 2 === 0 ? 1 : -1;
            const dx = target.x - startX;
            const dy = target.y - startY;
            const ctrlX = midX - dy * 0.32 * perpSign;
            const ctrlY = midY + dx * 0.32 * perpSign;

            const shapes: Array<'square' | 'diamond' | 'trace'> = ['square', 'diamond', 'trace'];
            next.push({
              kind: 'formation',
              x: startX,
              y: startY,
              prevX: startX,
              prevY: startY,
              startX,
              startY,
              targetX: target.x + ((i % 3) - 1) * 5,
              targetY: target.y + (((i + 1) % 3) - 1) * 4,
              targetJitterX: 0,
              targetJitterY: 0,
              ctrlX,
              ctrlY,
              vx: 0,
              vy: 0,
              size: i % 5 === 0 ? 4.4 : 2.3 + (i % 3) * 0.85,
              rotation: theta,
              rotSpeed: (i % 2 === 0 ? 1 : -1) * 0.06,
              color: FORMATION_COLORS[i % FORMATION_COLORS.length],
              shape: shapes[i % shapes.length],
              delayMs: (i % 8) * 34,
              ageMs: 0,
              lifeMs: 880 + (i % 4) * 55,
            });
          }

          particlesRef.current = [...particlesRef.current, ...next].slice(-MAX_PARTICLES);
          startLoop();
        },

        emitFormationPeriodAccent(point) {
          if (reducedMotion || !enabled || document.hidden) return;
          const next: Particle[] = [];
          const count = 6;
          for (let i = 0; i < count; i++) {
            const angle = (Math.PI * 2 * i) / count + 0.25;
            const speed = 1.65 + (i % 2) * 0.75;
            next.push({
              kind: 'spark',
              x: point.x,
              y: point.y,
              prevX: point.x,
              prevY: point.y,
              startX: point.x,
              startY: point.y,
              targetJitterX: 0,
              targetJitterY: 0,
              ctrlX: 0,
              ctrlY: 0,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed,
              size: 2.6,
              rotation: 0,
              rotSpeed: 0,
              color: i % 2 === 0 ? '#FF5934' : '#F2EFE6',
              delayMs: i * 14,
              ageMs: 0,
              lifeMs: 280 + (i % 2) * 50,
            });
          }
          particlesRef.current = [...particlesRef.current, ...next].slice(-MAX_PARTICLES);
          startLoop();
        },

        clearAll() {
          particlesRef.current = [];
          stopLoop();
        },
      }),
      [reducedMotion, enabled, suppressed, startLoop, stopLoop]
    );

    return (
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        data-particle-layer="true"
        style={{
          position: 'fixed',
          inset: 0,
          width: '100vw',
          height: '100vh',
          pointerEvents: 'none',
          zIndex,
        }}
      />
    );
  }
);

ParticleBurstLayer.displayName = 'ParticleBurstLayer';
