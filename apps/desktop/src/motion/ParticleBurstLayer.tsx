import React, { useCallback, useEffect, useImperativeHandle, useRef } from 'react';

interface Particle {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  startX: number;
  startY: number;
  targetX?: number;
  targetY?: number;
  vx: number;
  vy: number;
  ctrlX: number;
  ctrlY: number;
  size: number;
  color: string;
  shape: 'square' | 'spark';
  ageMs: number;
  lifeMs: number;
}

export interface ParticleBurstHandle {
  emitTaskToXp: (origin: { x: number; y: number }, target: { x: number; y: number }) => void;
  emitAllComplete: (origin: { x: number; y: number }) => void;
}

export interface ParticleBurstLayerProps {
  reducedMotion?: boolean;
  suppressed?: boolean; // True during active learning or focus sessions
}

const COLORS = ['#6F9D83', '#8BC4A3', '#F2EFE6', '#D9BD86'];
const MAX_PARTICLES = 48;

export const ParticleBurstLayer = React.forwardRef<ParticleBurstHandle, ParticleBurstLayerProps>(
  ({ reducedMotion = false, suppressed = false }, ref) => {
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
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) {
          rafRef.current = null;
          return;
        }

        const dt = Math.min(34, Math.max(8, now - (lastTimeRef.current || now)));
        lastTimeRef.current = now;

        const dpr = window.devicePixelRatio || 1;
        const targetW = Math.floor(window.innerWidth * dpr);
        const targetH = Math.floor(window.innerHeight * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        ctx.save();
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

        const alive: Particle[] = [];

        for (const p of particlesRef.current) {
          p.ageMs += dt;
          if (p.ageMs >= p.lifeMs) continue;

          const t = p.ageMs / p.lifeMs;
          const eased = 1 - Math.pow(1 - t, 3);
          p.prevX = p.x;
          p.prevY = p.y;

          if (p.targetX !== undefined && p.targetY !== undefined) {
            // Quadratic Bezier curve from task completion glyph to XP pill
            const inv = 1 - eased;
            p.x = inv * inv * p.startX + 2 * inv * eased * p.ctrlX + eased * eased * p.targetX;
            p.y = inv * inv * p.startY + 2 * inv * eased * p.ctrlY + eased * eased * p.targetY;
          } else {
            p.x += p.vx * (dt / 16);
            p.y += p.vy * (dt / 16);
            p.vx *= 0.94;
            p.vy *= 0.94;
          }

          const alpha = t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85;
          ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

          // Short directional trail
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.shape === 'spark' ? 1.5 : 2;
          ctx.beginPath();
          ctx.moveTo(p.prevX, p.prevY);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();

          ctx.fillStyle = p.color;
          if (p.shape === 'square') {
            const half = p.size / 2;
            ctx.beginPath();
            ctx.roundRect(p.x - half, p.y - half, p.size, p.size, 1.5);
            ctx.fill();
          } else {
            ctx.fillRect(p.x - 1, p.y - 1, 2.5, 2.5);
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
      if (reducedMotion || suppressed) {
        particlesRef.current = [];
        stopLoop();
      }
    }, [reducedMotion, suppressed, stopLoop]);

    useEffect(() => {
      return () => {
        particlesRef.current = [];
        stopLoop();
      };
    }, [stopLoop]);

    useImperativeHandle(
      ref,
      () => ({
        emitTaskToXp(origin, target) {
          if (reducedMotion || suppressed) return;
          const count = 9;
          const next: Particle[] = [];
          for (let i = 0; i < count; i++) {
            const spreadX = (Math.random() - 0.5) * 90;
            const spreadY = (Math.random() - 0.5) * 70 - 30;
            next.push({
              x: origin.x,
              y: origin.y,
              prevX: origin.x,
              prevY: origin.y,
              startX: origin.x + (Math.random() - 0.5) * 8,
              startY: origin.y + (Math.random() - 0.5) * 8,
              targetX: target.x + (Math.random() - 0.5) * 18,
              targetY: target.y + (Math.random() - 0.5) * 10,
              vx: 0,
              vy: 0,
              ctrlX: (origin.x + target.x) / 2 + spreadX,
              ctrlY: Math.min(origin.y, target.y) - 40 + spreadY,
              size: 4 + Math.random() * 2.5,
              color: COLORS[i % COLORS.length],
              shape: i % 3 === 0 ? 'spark' : 'square',
              ageMs: 0,
              lifeMs: 460 + Math.random() * 140,
            });
          }
          particlesRef.current = [...particlesRef.current, ...next].slice(-MAX_PARTICLES);
          startLoop();
        },
        emitAllComplete(origin) {
          if (reducedMotion || suppressed) return;
          const count = 14;
          const next: Particle[] = [];
          for (let i = 0; i < count; i++) {
            const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.25;
            const speed = 2.4 + Math.random() * 2.2;
            next.push({
              x: origin.x,
              y: origin.y,
              prevX: origin.x,
              prevY: origin.y,
              startX: origin.x,
              startY: origin.y,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed,
              ctrlX: 0,
              ctrlY: 0,
              size: 4.5 + Math.random() * 2,
              color: COLORS[i % COLORS.length],
              shape: i % 2 === 0 ? 'square' : 'spark',
              ageMs: 0,
              lifeMs: 520 + Math.random() * 140,
            });
          }
          particlesRef.current = [...particlesRef.current, ...next].slice(-MAX_PARTICLES);
          startLoop();
        },
      }),
      [reducedMotion, suppressed, startLoop]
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
          zIndex: 75,
        }}
      />
    );
  }
);

ParticleBurstLayer.displayName = 'ParticleBurstLayer';
