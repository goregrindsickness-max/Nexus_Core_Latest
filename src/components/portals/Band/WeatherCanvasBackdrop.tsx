import React, { useEffect, useRef } from 'react';

export type WeatherAtmosphericKind =
  | 'clear'
  | 'cloudy'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'snow'
  | 'thunder';

export interface WeatherCanvasBackdropProps {
  condition: WeatherAtmosphericKind | string;
  isNight?: boolean;
  windMph?: number;
  className?: string;
}

interface StarParticle {
  x: number;
  y: number;
  r: number;
  baseAlpha: number;
  phase: number;
  speed: number;
  tint: string;
  sparkle: boolean;
}

interface ShootingStar {
  x: number;
  y: number;
  vx: number;
  vy: number;
  len: number;
  life: number;
  maxLife: number;
}

interface CirrusStreak {
  x: number;
  y: number;
  len: number;
  height: number;
  vx: number;
  alpha: number;
  curve: number;
}

interface CloudPuff {
  ox: number;
  oy: number;
  rx: number;
  ry: number;
}

interface VolumetricCloud {
  x: number;
  y: number;
  scale: number;
  vx: number;
  depth: number; // 0 = far, 1 = near
  puffs: CloudPuff[];
}

interface FogBand {
  yRatio: number;
  amp: number;
  freq: number;
  phase: number;
  speed: number;
  alpha: number;
  thickness: number;
}

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
  thickness: number;
  depth: number;
}

interface SplashRipple {
  x: number;
  y: number;
  r: number;
  maxR: number;
  alpha: number;
}

interface GlassDroplet {
  x: number;
  y: number;
  r: number;
  alpha: number;
  slideSpeed: number;
}

interface SnowFlake {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  swayPhase: number;
  swayFreq: number;
  swayAmp: number;
  layer: 0 | 1 | 2; // 0 = far powder, 1 = crisp mid, 2 = soft bokeh foreground
  alpha: number;
}

interface LightningSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  alpha: number;
}

function normalizeCondition(raw: string): WeatherAtmosphericKind {
  const s = (raw || '').toLowerCase();
  if (s.includes('thunder') || s.includes('storm') || s.includes('lightning')) return 'thunder';
  if (s.includes('snow') || s.includes('ice') || s.includes('sleet') || s.includes('blizzard') || s.includes('flurr')) return 'snow';
  if (s.includes('drizzle') || s.includes('mist')) return 'drizzle';
  if (s.includes('rain') || s.includes('shower')) return 'rain';
  if (s.includes('fog') || s.includes('haze') || s.includes('smoke')) return 'fog';
  if (s.includes('cloud') || s.includes('overcast') || s.includes('breezy')) return 'cloudy';
  return 'clear';
}

function buildVolumetricCloudPuffs(seed: number): CloudPuff[] {
  // Deterministic organic cumulus silhouette built from overlapping soft ellipses
  const base: CloudPuff[] = [
    { ox: -54, oy: 10, rx: 36, ry: 20 },
    { ox: -28, oy: -4, rx: 42, ry: 27 },
    { ox: 4, oy: -14, rx: 48, ry: 31 },
    { ox: 36, oy: -3, rx: 40, ry: 25 },
    { ox: 62, oy: 11, rx: 32, ry: 18 },
    { ox: -6, oy: 12, rx: 56, ry: 21 },
    { ox: 26, oy: 13, rx: 46, ry: 19 },
  ];
  return base.map((p, idx) => {
    const jitter = Math.sin(seed * 13.7 + idx * 4.3);
    return {
      ox: p.ox + jitter * 5,
      oy: p.oy + Math.cos(seed * 7.1 + idx * 2.9) * 3,
      rx: p.rx * (0.92 + Math.abs(jitter) * 0.16),
      ry: p.ry * (0.9 + Math.abs(Math.cos(seed + idx)) * 0.18),
    };
  });
}

function buildLightningBolt(width: number, height: number): LightningSegment[] {
  const segments: LightningSegment[] = [];
  let x = width * (0.48 + Math.random() * 0.36);
  let y = height * 0.08;
  const steps = 10;
  const stepY = (height * 0.86) / steps;

  for (let i = 0; i < steps; i++) {
    const nextX = x + (Math.random() - 0.5) * 34;
    const nextY = y + stepY * (0.78 + Math.random() * 0.44);
    segments.push({
      x1: x,
      y1: y,
      x2: nextX,
      y2: nextY,
      width: Math.max(1.1, 2.8 - i * 0.17),
      alpha: 0.98,
    });

    if (i > 1 && i < steps - 1 && Math.random() < 0.6) {
      let bx = nextX;
      let by = nextY;
      const branchDir = Math.random() < 0.5 ? -1 : 1;
      for (let b = 0; b < 3; b++) {
        const nbx = bx + branchDir * (12 + Math.random() * 18);
        const nby = by + stepY * (0.6 + Math.random() * 0.35);
        segments.push({
          x1: bx,
          y1: by,
          x2: nbx,
          y2: nby,
          width: Math.max(0.7, 1.3 - b * 0.25),
          alpha: 0.72 - b * 0.18,
        });
        bx = nbx;
        by = nby;
      }
    }

    x = nextX;
    y = nextY;
  }

  return segments;
}

export default function WeatherCanvasBackdrop({
  condition,
  isNight = false,
  windMph = 8,
  className = '',
}: WeatherCanvasBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const kind = normalizeCondition(String(condition));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId: number | null = null;
    let width = 520;
    let height = 190;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const mediaQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    let reducedMotion = Boolean(mediaQuery?.matches);

    let stars: StarParticle[] = [];
    let shootingStar: ShootingStar | null = null;
    let shootingStarTimerMs = 2600 + Math.random() * 3500;
    let cirrus: CirrusStreak[] = [];
    let clouds: VolumetricCloud[] = [];
    let fogBands: FogBand[] = [];
    let drops: RainDrop[] = [];
    let ripples: SplashRipple[] = [];
    let glassDroplets: GlassDroplet[] = [];
    let flakes: SnowFlake[] = [];

    let lightningTimerMs = 1500 + Math.random() * 2400;
    let lightningElapsedMs = 0;
    let activeBolt: LightningSegment[] | null = null;
    let boltStartTimeMs = -9999;

    const initParticles = () => {
      const windFactor = 1 + Math.min(Math.max(windMph, 2), 40) * 0.025;

      // Multi-magnitude starfield for night scenes
      const starTints = ['255, 255, 255', '219, 234, 254', '254, 243, 199', '199, 210, 254'];
      stars = Array.from({ length: 64 }, (_, idx) => {
        const bright = idx < 12;
        return {
          x: Math.random() * width,
          y: Math.random() * (height * 0.84),
          r: bright ? 1.35 + Math.random() * 0.7 : 0.55 + Math.random() * 0.75,
          baseAlpha: bright ? 0.65 + Math.random() * 0.35 : 0.25 + Math.random() * 0.45,
          phase: Math.random() * Math.PI * 2,
          speed: 0.014 + Math.random() * 0.026,
          tint: starTints[idx % starTints.length],
          sparkle: idx < 6,
        };
      });

      // High-altitude feathery cirrus wisps for clear day
      cirrus = Array.from({ length: 5 }, (_, idx) => ({
        x: (idx / 5) * width + (Math.random() - 0.5) * 70,
        y: height * (0.16 + idx * 0.14 + Math.random() * 0.05),
        len: 120 + Math.random() * 140,
        height: 10 + Math.random() * 14,
        vx: (0.09 + Math.random() * 0.12) * windFactor,
        alpha: 0.14 + Math.random() * 0.12,
        curve: (Math.random() - 0.5) * 14,
      }));

      // Volumetric 3D-lit cumulus / nimbus clouds
      const cloudCount =
        kind === 'thunder' || kind === 'rain' ? 7 : kind === 'cloudy' ? 6 : kind === 'snow' ? 5 : 4;
      clouds = Array.from({ length: cloudCount }, (_, idx) => {
        const depth = idx / Math.max(1, cloudCount - 1);
        return {
          x: (idx / cloudCount) * (width + 160) - 80,
          y:
            kind === 'rain' || kind === 'thunder'
              ? height * (0.1 + (idx % 3) * 0.13)
              : height * (0.18 + (idx % 3) * 0.22 + Math.random() * 0.06),
          scale: (0.72 + depth * 0.55) * (kind === 'thunder' || kind === 'rain' ? 1.15 : 0.95),
          vx: (0.1 + depth * 0.18) * windFactor,
          depth,
          puffs: buildVolumetricCloudPuffs(idx + 1.3),
        };
      });

      // Layered atmospheric fog waves
      fogBands = Array.from({ length: 5 }, (_, idx) => ({
        yRatio: 0.25 + idx * 0.16,
        amp: 10 + idx * 3,
        freq: 0.008 + idx * 0.002,
        phase: idx * 1.4,
        speed: (0.005 + idx * 0.0025) * windFactor,
        alpha: 0.14 + (idx % 2) * 0.07,
        thickness: 44 + idx * 12,
      }));

      // 3-depth rainfall streaks
      const dropCount = kind === 'drizzle' ? 48 : kind === 'thunder' ? 110 : 84;
      drops = Array.from({ length: dropCount }, () => {
        const depth = Math.random();
        const isDrizzle = kind === 'drizzle';
        return {
          x: Math.random() * (width + 120) - 60,
          y: Math.random() * height,
          len: isDrizzle
            ? 8 + depth * 8
            : 12 + depth * 18,
          speed: isDrizzle
            ? 4.0 + depth * 3.0
            : 6.5 + depth * 6.5,
          alpha: isDrizzle
            ? 0.16 + depth * 0.24
            : 0.18 + depth * 0.42,
          thickness: isDrizzle ? 0.7 + depth * 0.4 : 0.75 + depth * 0.85,
          depth,
        };
      });

      ripples = [];

      // Subtle glistening rain droplets on glass
      glassDroplets = Array.from({ length: kind === 'drizzle' ? 10 : 16 }, () => ({
        x: width * (0.52 + Math.random() * 0.46),
        y: Math.random() * height,
        r: 1.4 + Math.random() * 2.4,
        alpha: 0.22 + Math.random() * 0.24,
        slideSpeed: 0.04 + Math.random() * 0.14,
      }));

      // 3-layer depth-of-field snowfall
      flakes = Array.from({ length: 72 }, (_, idx) => {
        const layer: 0 | 1 | 2 = idx < 14 ? 2 : idx < 42 ? 1 : 0;
        return {
          x: Math.random() * width,
          y: Math.random() * height,
          r: layer === 2 ? 3.0 + Math.random() * 2.0 : layer === 1 ? 1.5 + Math.random() * 1.0 : 0.8 + Math.random() * 0.7,
          vy: layer === 2 ? 1.05 + Math.random() * 0.6 : layer === 1 ? 0.65 + Math.random() * 0.45 : 0.35 + Math.random() * 0.3,
          vx: (0.14 + Math.min(windMph, 30) * 0.025) * (layer === 2 ? 1.3 : layer === 1 ? 0.9 : 0.55),
          swayPhase: Math.random() * Math.PI * 2,
          swayFreq: 0.018 + Math.random() * 0.02,
          swayAmp: layer === 2 ? 0.55 : layer === 1 ? 0.32 : 0.16,
          layer,
          alpha: layer === 2 ? 0.52 + Math.random() * 0.26 : layer === 1 ? 0.7 + Math.random() * 0.25 : 0.42 + Math.random() * 0.25,
        };
      });
    };

    const resizeCanvas = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(260, Math.floor(rect.width || 520));
      height = Math.max(140, Math.floor(rect.height || 190));
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      initParticles();
    };

    resizeCanvas();

    const drawVolumetricCloud = (
      cloud: VolumetricCloud,
      litTopRgba: string,
      midRgba: string,
      shadowBaseRgba: string,
      innerLightningAlpha = 0
    ) => {
      ctx.save();
      ctx.translate(cloud.x, cloud.y);
      ctx.scale(cloud.scale, cloud.scale);

      // Soft shadowed underbelly first
      for (const p of cloud.puffs) {
        const bGrad = ctx.createRadialGradient(p.ox, p.oy + p.ry * 0.35, p.rx * 0.08, p.ox, p.oy + p.ry * 0.25, p.rx * 1.15);
        bGrad.addColorStop(0, shadowBaseRgba);
        bGrad.addColorStop(0.65, midRgba);
        bGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = bGrad;
        ctx.beginPath();
        ctx.ellipse(p.ox, p.oy + 5, p.rx * 1.12, p.ry * 0.95, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Sunlit / moonlit volumetric upper puffs
      for (const p of cloud.puffs) {
        const tGrad = ctx.createRadialGradient(
          p.ox + p.rx * 0.18,
          p.oy - p.ry * 0.38,
          p.rx * 0.06,
          p.ox,
          p.oy,
          p.rx
        );
        tGrad.addColorStop(0, litTopRgba);
        tGrad.addColorStop(0.55, midRgba);
        tGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = tGrad;
        ctx.beginPath();
        ctx.ellipse(p.ox, p.oy, p.rx, p.ry, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Internal sheet-lightning illumination inside storm clouds
      if (innerLightningAlpha > 0.02) {
        const flashGrad = ctx.createRadialGradient(0, 4, 6, 0, 4, 72);
        flashGrad.addColorStop(0, `rgba(224, 242, 254, ${innerLightningAlpha * 0.55})`);
        flashGrad.addColorStop(0.55, `rgba(147, 197, 253, ${innerLightningAlpha * 0.25})`);
        flashGrad.addColorStop(1, 'rgba(147, 197, 253, 0)');
        ctx.fillStyle = flashGrad;
        ctx.beginPath();
        ctx.ellipse(0, 4, 76, 36, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    };

    const drawCirrus = (c: CirrusStreak) => {
      ctx.save();
      ctx.translate(c.x, c.y);
      const grad = ctx.createLinearGradient(-c.len * 0.5, 0, c.len * 0.5, 0);
      grad.addColorStop(0, 'rgba(255, 255, 255, 0)');
      grad.addColorStop(0.28, `rgba(255, 255, 255, ${c.alpha * 0.85})`);
      grad.addColorStop(0.55, `rgba(240, 249, 255, ${c.alpha})`);
      grad.addColorStop(0.85, `rgba(255, 255, 255, ${c.alpha * 0.55})`);
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');

      ctx.strokeStyle = grad;
      ctx.lineCap = 'round';
      ctx.lineWidth = c.height;
      ctx.beginPath();
      ctx.moveTo(-c.len * 0.5, 0);
      ctx.quadraticCurveTo(0, c.curve, c.len * 0.5, -c.curve * 0.35);
      ctx.stroke();

      // Secondary finer sunlit filament
      ctx.lineWidth = Math.max(2, c.height * 0.38);
      ctx.beginPath();
      ctx.moveTo(-c.len * 0.35, -c.height * 0.32);
      ctx.quadraticCurveTo(c.len * 0.08, c.curve * 0.7 - c.height * 0.28, c.len * 0.45, -c.curve * 0.2);
      ctx.stroke();
      ctx.restore();
    };

    let lastTime = performance.now();

    const renderFrame = (now: number, advance: boolean) => {
      const dt = Math.min(48, Math.max(8, now - lastTime));
      lastTime = now;
      const tSec = now * 0.001;

      ctx.clearRect(0, 0, width, height);

      // 1. TRUE-TO-LIFE ATMOSPHERIC SKY GRADIENT
      const skyGrad = ctx.createLinearGradient(0, 0, width * 0.22, height);
      if (kind === 'thunder') {
        skyGrad.addColorStop(0, '#0f172a');
        skyGrad.addColorStop(0.48, '#1e2c4a');
        skyGrad.addColorStop(1, '#2b3e5e');
      } else if (kind === 'rain' || kind === 'drizzle') {
        if (isNight) {
          skyGrad.addColorStop(0, '#0c1829');
          skyGrad.addColorStop(0.52, '#182d47');
          skyGrad.addColorStop(1, '#243f5e');
        } else {
          skyGrad.addColorStop(0, '#1c3552');
          skyGrad.addColorStop(0.52, '#2d4f73');
          skyGrad.addColorStop(1, '#446b91');
        }
      } else if (kind === 'snow') {
        if (isNight) {
          skyGrad.addColorStop(0, '#0f1f3a');
          skyGrad.addColorStop(0.55, '#1e3960');
          skyGrad.addColorStop(1, '#315480');
        } else {
          skyGrad.addColorStop(0, '#244b78');
          skyGrad.addColorStop(0.52, '#4472a3');
          skyGrad.addColorStop(1, '#79a2c9');
        }
      } else if (kind === 'fog') {
        if (isNight) {
          skyGrad.addColorStop(0, '#162231');
          skyGrad.addColorStop(0.55, '#27384d');
          skyGrad.addColorStop(1, '#3b4f66');
        } else {
          skyGrad.addColorStop(0, '#324a63');
          skyGrad.addColorStop(0.52, '#536d87');
          skyGrad.addColorStop(1, '#849cb2');
        }
      } else if (kind === 'cloudy') {
        if (isNight) {
          skyGrad.addColorStop(0, '#0c1730');
          skyGrad.addColorStop(0.55, '#192c4e');
          skyGrad.addColorStop(1, '#284169');
        } else {
          skyGrad.addColorStop(0, '#184b87');
          skyGrad.addColorStop(0.52, '#3a74b0');
          skyGrad.addColorStop(1, '#75a5d4');
        }
      } else if (isNight) {
        // Clear Night: deep velvety sapphire twilight
        skyGrad.addColorStop(0, '#061029');
        skyGrad.addColorStop(0.52, '#0f224d');
        skyGrad.addColorStop(1, '#1b376d');
      } else {
        // Clear Day: luminous realistic cerulean-azure sky with warm sunlit horizon
        skyGrad.addColorStop(0, '#0f4c9c');
        skyGrad.addColorStop(0.46, '#2378cc');
        skyGrad.addColorStop(0.82, '#5aa7e6');
        skyGrad.addColorStop(1, '#93c8ee');
      }

      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, width, height);

      // 2. CLEAR DAY: RADIANT SOLAR DISK, CREPUSCULAR GOD RAYS & FEATHERY CIRRUS
      if (kind === 'clear' && !isNight) {
        const sunX = width * 0.84;
        const sunY = height * 0.22;

        // Wide atmospheric Mie-scattering golden-warm bloom
        const outerHalo = ctx.createRadialGradient(sunX, sunY, 6, sunX, sunY, width * 0.62);
        outerHalo.addColorStop(0, 'rgba(255, 250, 224, 0.88)');
        outerHalo.addColorStop(0.12, 'rgba(254, 240, 178, 0.56)');
        outerHalo.addColorStop(0.32, 'rgba(253, 214, 128, 0.24)');
        outerHalo.addColorStop(0.62, 'rgba(186, 230, 253, 0.08)');
        outerHalo.addColorStop(1, 'rgba(186, 230, 253, 0)');
        ctx.fillStyle = outerHalo;
        ctx.fillRect(0, 0, width, height);

        // Soft volumetric crepuscular sunbeams radiating diagonally from the sun
        ctx.save();
        ctx.translate(sunX, sunY);
        const rayAngles = [2.05, 2.32, 2.58, 2.86, 3.12];
        rayAngles.forEach((baseAngle, idx) => {
          const sway = Math.sin(tSec * 0.28 + idx * 1.3) * 0.035;
          const angle = baseAngle + sway;
          const rayLen = width * (0.52 + (idx % 2) * 0.16);
          const spread = 0.065 + (idx % 3) * 0.018;
          const rayAlpha = (0.075 + 0.03 * Math.sin(tSec * 0.6 + idx * 2.1));

          const rayGrad = ctx.createLinearGradient(0, 0, Math.cos(angle) * rayLen, Math.sin(angle) * rayLen);
          rayGrad.addColorStop(0, `rgba(255, 248, 214, ${rayAlpha * 1.4})`);
          rayGrad.addColorStop(0.45, `rgba(254, 243, 199, ${rayAlpha * 0.65})`);
          rayGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');

          ctx.fillStyle = rayGrad;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(angle - spread) * rayLen, Math.sin(angle - spread) * rayLen);
          ctx.lineTo(Math.cos(angle + spread) * rayLen, Math.sin(angle + spread) * rayLen);
          ctx.closePath();
          ctx.fill();
        });
        ctx.restore();

        // Crisp radiant sun orb core + warm rim
        const coreGrad = ctx.createRadialGradient(sunX, sunY, 2, sunX, sunY, 34);
        coreGrad.addColorStop(0, 'rgba(255, 255, 255, 1)');
        coreGrad.addColorStop(0.42, 'rgba(255, 251, 224, 0.96)');
        coreGrad.addColorStop(0.75, 'rgba(253, 224, 120, 0.45)');
        coreGrad.addColorStop(1, 'rgba(253, 224, 120, 0)');
        ctx.fillStyle = coreGrad;
        ctx.beginPath();
        ctx.arc(sunX, sunY, 34, 0, Math.PI * 2);
        ctx.fill();

        // Drifting high-altitude wispy cirrus clouds
        for (const c of cirrus) {
          if (advance) {
            c.x += c.vx;
            if (c.x - c.len * 0.6 > width + 30) {
              c.x = -c.len * 0.6;
            }
          }
          drawCirrus(c);
        }

        // Warm sunlit atmospheric horizon glow along bottom edge
        const horizonGlow = ctx.createLinearGradient(0, height * 0.68, 0, height);
        horizonGlow.addColorStop(0, 'rgba(255, 247, 230, 0)');
        horizonGlow.addColorStop(1, 'rgba(255, 242, 214, 0.22)');
        ctx.fillStyle = horizonGlow;
        ctx.fillRect(0, height * 0.68, width, height * 0.32);
      }

      // 3. CLEAR NIGHT: LUMINOUS CRESCENT MOON, MULTI-MAGNITUDE STARS & SHOOTING STAR
      if (kind === 'clear' && isNight) {
        const moonX = width * 0.84;
        const moonY = height * 0.26;

        // Soft silvery lunar atmospheric corona
        const moonHalo = ctx.createRadialGradient(moonX, moonY, 6, moonX, moonY, width * 0.42);
        moonHalo.addColorStop(0, 'rgba(224, 242, 254, 0.38)');
        moonHalo.addColorStop(0.28, 'rgba(147, 197, 253, 0.16)');
        moonHalo.addColorStop(0.65, 'rgba(99, 102, 241, 0.05)');
        moonHalo.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = moonHalo;
        ctx.fillRect(0, 0, width, height);

        // Twinkling multi-magnitude stars
        for (const s of stars) {
          if (advance) {
            s.phase += s.speed;
          }
          const twinkle = 0.58 + 0.42 * Math.sin(s.phase);
          const alpha = s.baseAlpha * twinkle;
          ctx.fillStyle = `rgba(${s.tint}, ${alpha})`;
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          ctx.fill();

          if (s.sparkle && twinkle > 0.78) {
            ctx.strokeStyle = `rgba(${s.tint}, ${alpha * 0.55})`;
            ctx.lineWidth = 0.7;
            const arm = s.r * 3.1;
            ctx.beginPath();
            ctx.moveTo(s.x - arm, s.y);
            ctx.lineTo(s.x + arm, s.y);
            ctx.moveTo(s.x, s.y - arm);
            ctx.lineTo(s.x, s.y + arm);
            ctx.stroke();
          }
        }

        // Authentic crescent moon using subtle off-center shadow bite
        const moonR = 17;
        ctx.save();
        ctx.shadowColor = 'rgba(224, 242, 254, 0.85)';
        ctx.shadowBlur = 16;
        const moonGrad = ctx.createRadialGradient(moonX - 4, moonY - 4, 2, moonX, moonY, moonR);
        moonGrad.addColorStop(0, '#ffffff');
        moonGrad.addColorStop(0.7, '#e0f2fe');
        moonGrad.addColorStop(1, '#bae6fd');
        ctx.fillStyle = moonGrad;
        ctx.beginPath();
        ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Crescent shadow disc matching the local night sky tone
        ctx.fillStyle = '#0c1c40';
        ctx.beginPath();
        ctx.arc(moonX - 7.5, moonY - 3.5, moonR * 0.88, 0, Math.PI * 2);
        ctx.fill();

        // Occasional graceful shooting star
        if (advance) {
          shootingStarTimerMs -= dt;
          if (!shootingStar && shootingStarTimerMs <= 0) {
            shootingStarTimerMs = 4200 + Math.random() * 5200;
            shootingStar = {
              x: width * (0.28 + Math.random() * 0.45),
              y: height * (0.08 + Math.random() * 0.25),
              vx: 4.8 + Math.random() * 2.2,
              vy: 1.5 + Math.random() * 1.1,
              len: 44 + Math.random() * 26,
              life: 0,
              maxLife: 420,
            };
          }
        }
        if (shootingStar) {
          if (advance) {
            shootingStar.x += shootingStar.vx;
            shootingStar.y += shootingStar.vy;
            shootingStar.life += dt;
          }
          const progress = shootingStar.life / shootingStar.maxLife;
          if (progress >= 1) {
            shootingStar = null;
          } else {
            const fade = Math.sin(progress * Math.PI);
            const norm = Math.hypot(shootingStar.vx, shootingStar.vy) || 1;
            const tailX = shootingStar.x - (shootingStar.vx / norm) * shootingStar.len;
            const tailY = shootingStar.y - (shootingStar.vy / norm) * shootingStar.len;
            const sg = ctx.createLinearGradient(shootingStar.x, shootingStar.y, tailX, tailY);
            sg.addColorStop(0, `rgba(255, 255, 255, ${0.9 * fade})`);
            sg.addColorStop(0.4, `rgba(186, 230, 253, ${0.45 * fade})`);
            sg.addColorStop(1, 'rgba(186, 230, 253, 0)');
            ctx.strokeStyle = sg;
            ctx.lineWidth = 1.5;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(shootingStar.x, shootingStar.y);
            ctx.lineTo(tailX, tailY);
            ctx.stroke();
          }
        }
      }

      // 4. CLOUDY DAY: SOFT SOLAR GLOW BEHIND CLOUDS
      if (kind === 'cloudy' && !isNight) {
        const sunX = width * 0.8;
        const sunY = height * 0.22;
        const peekGrad = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, width * 0.45);
        peekGrad.addColorStop(0, 'rgba(255, 248, 220, 0.58)');
        peekGrad.addColorStop(0.3, 'rgba(254, 240, 185, 0.22)');
        peekGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = peekGrad;
        ctx.fillRect(0, 0, width, height);
      } else if (kind === 'cloudy' && isNight) {
        const moonX = width * 0.82;
        const moonY = height * 0.22;
        const moonGlow = ctx.createRadialGradient(moonX, moonY, 4, moonX, moonY, width * 0.36);
        moonGlow.addColorStop(0, 'rgba(224, 242, 254, 0.26)');
        moonGlow.addColorStop(0.45, 'rgba(148, 163, 184, 0.08)');
        moonGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = moonGlow;
        ctx.fillRect(0, 0, width, height);
      }

      // Compute thunderstorm flash intensity BEFORE drawing storm clouds so clouds illuminate from within
      let flashIntensity = 0;
      if (kind === 'thunder') {
        if (advance) {
          lightningElapsedMs += dt;
          if (lightningElapsedMs >= lightningTimerMs) {
            lightningElapsedMs = 0;
            lightningTimerMs = 2600 + Math.random() * 3600;
            activeBolt = buildLightningBolt(width, height);
            boltStartTimeMs = now;
          }
        } else if (!activeBolt) {
          activeBolt = buildLightningBolt(width, height);
          boltStartTimeMs = now - 20;
        }

        const sinceBolt = now - boltStartTimeMs;
        if (sinceBolt >= 0 && sinceBolt <= 48) {
          flashIntensity = 0.95;
        } else if (sinceBolt > 48 && sinceBolt <= 70) {
          flashIntensity = 0.2;
        } else if (sinceBolt > 70 && sinceBolt <= 130) {
          flashIntensity = 1.0;
        } else if (sinceBolt > 130 && sinceBolt <= 280) {
          flashIntensity = Math.max(0, 1 - (sinceBolt - 130) / 150) * 0.45;
        }
      }

      // 5. VOLUMETRIC SCULPTED CLOUDS (CLOUDY, RAIN, DRIZZLE, THUNDER, SNOW)
      if (kind === 'cloudy' || kind === 'rain' || kind === 'drizzle' || kind === 'thunder' || kind === 'snow') {
        let litTop = 'rgba(255, 255, 255, 0.62)';
        let midTone = 'rgba(219, 234, 254, 0.34)';
        let shadowBase = 'rgba(100, 134, 173, 0.34)';

        if (kind === 'thunder') {
          litTop = 'rgba(148, 163, 184, 0.38)';
          midTone = 'rgba(71, 85, 105, 0.42)';
          shadowBase = 'rgba(15, 23, 42, 0.56)';
        } else if (kind === 'rain' || kind === 'drizzle') {
          litTop = isNight ? 'rgba(148, 163, 184, 0.32)' : 'rgba(203, 213, 225, 0.44)';
          midTone = isNight ? 'rgba(71, 85, 105, 0.35)' : 'rgba(125, 152, 182, 0.36)';
          shadowBase = isNight ? 'rgba(15, 23, 42, 0.46)' : 'rgba(51, 74, 102, 0.42)';
        } else if (kind === 'snow') {
          litTop = isNight ? 'rgba(186, 214, 240, 0.32)' : 'rgba(241, 245, 249, 0.55)';
          midTone = isNight ? 'rgba(100, 130, 168, 0.28)' : 'rgba(186, 210, 234, 0.32)';
          shadowBase = isNight ? 'rgba(30, 50, 82, 0.36)' : 'rgba(100, 135, 172, 0.28)';
        } else if (isNight) {
          litTop = 'rgba(203, 213, 225, 0.32)';
          midTone = 'rgba(100, 116, 139, 0.26)';
          shadowBase = 'rgba(15, 23, 42, 0.38)';
        }

        for (const cloud of clouds) {
          if (advance) {
            cloud.x += cloud.vx;
            if (cloud.x - 110 * cloud.scale > width + 40) {
              cloud.x = -110 * cloud.scale;
            }
          }
          drawVolumetricCloud(cloud, litTop, midTone, shadowBase, kind === 'thunder' ? flashIntensity : 0);
        }
      }

      // 6. LAYERED ATMOSPHERIC FOG WAVES
      if (kind === 'fog') {
        for (const band of fogBands) {
          if (advance) {
            band.phase += band.speed;
          }
          const baseY = height * band.yRatio;
          const fogGrad = ctx.createLinearGradient(0, baseY - band.thickness * 0.5, 0, baseY + band.thickness * 0.8);
          fogGrad.addColorStop(0, 'rgba(241, 245, 249, 0)');
          fogGrad.addColorStop(0.45, `rgba(226, 238, 248, ${band.alpha})`);
          fogGrad.addColorStop(1, 'rgba(226, 238, 248, 0)');

          ctx.fillStyle = fogGrad;
          ctx.beginPath();
          ctx.moveTo(0, baseY + band.thickness);
          for (let x = 0; x <= width; x += 24) {
            const y = baseY + Math.sin(x * band.freq + band.phase) * band.amp;
            ctx.lineTo(x, y);
          }
          ctx.lineTo(width, baseY + band.thickness);
          ctx.closePath();
          ctx.fill();
        }
      }

      // 7. THUNDERSTORM FORKED LIGHTNING BOLT + SHEET ILLUMINATION
      if (kind === 'thunder' && flashIntensity > 0 && activeBolt) {
        ctx.fillStyle = `rgba(224, 242, 254, ${flashIntensity * 0.2})`;
        ctx.fillRect(0, 0, width, height);

        ctx.save();
        ctx.shadowColor = 'rgba(147, 197, 253, 0.95)';
        ctx.shadowBlur = 14;
        ctx.lineCap = 'round';
        for (const seg of activeBolt) {
          ctx.strokeStyle = `rgba(255, 255, 255, ${seg.alpha * flashIntensity})`;
          ctx.lineWidth = seg.width;
          ctx.beginPath();
          ctx.moveTo(seg.x1, seg.y1);
          ctx.lineTo(seg.x2, seg.y2);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 8. 3-DEPTH WIND-TILTED RAINFALL + SPLASH MIST + SUBTLE GLASS DROPLETS
      if (kind === 'rain' || kind === 'drizzle' || kind === 'thunder') {
        const windTilt = Math.min(0.44, Math.max(0.08, (windMph || 8) * 0.012));
        ctx.lineCap = 'round';

        for (const d of drops) {
          const dx = d.len * windTilt;
          const dy = d.len;

          const dropGrad = ctx.createLinearGradient(d.x, d.y, d.x + dx, d.y + dy);
          dropGrad.addColorStop(0, 'rgba(224, 242, 254, 0)');
          dropGrad.addColorStop(1, `rgba(224, 242, 254, ${d.alpha})`);

          ctx.strokeStyle = dropGrad;
          ctx.lineWidth = d.thickness;
          ctx.beginPath();
          ctx.moveTo(d.x, d.y);
          ctx.lineTo(d.x + dx, d.y + dy);
          ctx.stroke();

          if (advance) {
            d.x += d.speed * windTilt;
            d.y += d.speed;

            if (d.y >= height - 4) {
              if (ripples.length < 24 && Math.random() < (kind === 'drizzle' ? 0.24 : 0.45)) {
                ripples.push({
                  x: d.x,
                  y: height - 3 - Math.random() * 5,
                  r: 0.8,
                  maxR: kind === 'drizzle' ? 5 : 8.5,
                  alpha: 0.45,
                });
              }
              d.y = -d.len - Math.random() * 24;
              d.x = Math.random() * (width + 100) - 60;
            }
          }
        }

        // Bottom mist bounce
        const rainMist = ctx.createLinearGradient(0, height * 0.78, 0, height);
        rainMist.addColorStop(0, 'rgba(186, 230, 253, 0)');
        rainMist.addColorStop(1, 'rgba(186, 230, 253, 0.14)');
        ctx.fillStyle = rainMist;
        ctx.fillRect(0, height * 0.78, width, height * 0.22);

        for (let i = ripples.length - 1; i >= 0; i--) {
          const rp = ripples[i];
          ctx.strokeStyle = `rgba(224, 242, 254, ${rp.alpha})`;
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.ellipse(rp.x, rp.y, rp.r, rp.r * 0.34, 0, 0, Math.PI * 2);
          ctx.stroke();

          if (advance) {
            rp.r += 0.34;
            rp.alpha *= 0.9;
            if (rp.r >= rp.maxR || rp.alpha < 0.04) {
              ripples.splice(i, 1);
            }
          }
        }

        // Subtle sunlit/sky-lit condensation beads on right side of glass
        for (const bead of glassDroplets) {
          if (advance) {
            bead.y += bead.slideSpeed;
            if (bead.y > height + 6) {
              bead.y = -6;
              bead.x = width * (0.52 + Math.random() * 0.46);
            }
          }
          const bGrad = ctx.createRadialGradient(
            bead.x - bead.r * 0.3,
            bead.y - bead.r * 0.3,
            0.2,
            bead.x,
            bead.y,
            bead.r
          );
          bGrad.addColorStop(0, `rgba(255, 255, 255, ${bead.alpha * 1.4})`);
          bGrad.addColorStop(0.65, `rgba(186, 230, 253, ${bead.alpha * 0.5})`);
          bGrad.addColorStop(1, 'rgba(186, 230, 253, 0)');
          ctx.fillStyle = bGrad;
          ctx.beginPath();
          ctx.arc(bead.x, bead.y, bead.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 9. 3-LAYER DEPTH-OF-FIELD SNOWFALL
      if (kind === 'snow') {
        for (const f of flakes) {
          if (advance) {
            f.swayPhase += f.swayFreq;
            f.x += f.vx + Math.sin(f.swayPhase) * f.swayAmp;
            f.y += f.vy;
            if (f.y > height + 8) {
              f.y = -8;
              f.x = Math.random() * width;
            }
            if (f.x > width + 8) f.x = -8;
            if (f.x < -8) f.x = width + 8;
          }

          if (f.layer === 2) {
            const fgGrad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 1.75);
            fgGrad.addColorStop(0, `rgba(255, 255, 255, ${f.alpha})`);
            fgGrad.addColorStop(0.5, `rgba(224, 242, 254, ${f.alpha * 0.55})`);
            fgGrad.addColorStop(1, 'rgba(224, 242, 254, 0)');
            ctx.fillStyle = fgGrad;
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.r * 1.75, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillStyle = `rgba(248, 250, 252, ${f.alpha})`;
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    };

    const tick = (now: number) => {
      renderFrame(now, true);
      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    renderFrame(performance.now(), false);
    if (!reducedMotion) {
      rafId = window.requestAnimationFrame(tick);
    }

    const handleMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      if (reducedMotion && rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
        renderFrame(performance.now(), false);
      } else if (!reducedMotion && rafId === null) {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };

    if (mediaQuery && typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleMotionChange);
    }

    const resizeObserver = new ResizeObserver(() => {
      resizeCanvas();
      renderFrame(performance.now(), false);
    });
    resizeObserver.observe(canvas);

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      if (mediaQuery && typeof mediaQuery.removeEventListener === 'function') {
        mediaQuery.removeEventListener('change', handleMotionChange);
      }
      resizeObserver.disconnect();
    };
  }, [kind, isNight, windMph]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 w-full h-full block ${className}`}
    />
  );
}
