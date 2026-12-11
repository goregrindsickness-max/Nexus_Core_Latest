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
}

interface HazeMote {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  alpha: number;
}

interface CloudWisp {
  x: number;
  y: number;
  rx: number;
  ry: number;
  vx: number;
  alpha: number;
  tint: string;
}

interface RainDrop {
  x: number;
  y: number;
  len: number;
  speed: number;
  alpha: number;
  thickness: number;
}

interface SplashRipple {
  x: number;
  y: number;
  r: number;
  maxR: number;
  alpha: number;
}

interface SnowFlake {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  swayPhase: number;
  swayAmp: number;
  foreground: boolean;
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

function buildLightningBolt(width: number, height: number): LightningSegment[] {
  const segments: LightningSegment[] = [];
  let x = width * (0.25 + Math.random() * 0.55);
  let y = 0;
  const steps = 9;
  const stepY = (height * 0.88) / steps;

  for (let i = 0; i < steps; i++) {
    const nextX = x + (Math.random() - 0.48) * 32;
    const nextY = y + stepY * (0.8 + Math.random() * 0.4);
    segments.push({
      x1: x,
      y1: y,
      x2: nextX,
      y2: nextY,
      width: Math.max(1, 2.4 - i * 0.16),
      alpha: 0.95,
    });

    // Branching sub-bolts
    if (i > 1 && i < steps - 1 && Math.random() < 0.55) {
      let bx = nextX;
      let by = nextY;
      const branchDir = Math.random() < 0.5 ? -1 : 1;
      for (let b = 0; b < 3; b++) {
        const nbx = bx + branchDir * (10 + Math.random() * 18);
        const nby = by + stepY * (0.65 + Math.random() * 0.35);
        segments.push({
          x1: bx,
          y1: by,
          x2: nbx,
          y2: nby,
          width: 1.0,
          alpha: 0.65 - b * 0.15,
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
    let width = 480;
    let height = 165;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const mediaQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    let reducedMotion = Boolean(mediaQuery?.matches);

    // Particle pools
    let stars: StarParticle[] = [];
    let motes: HazeMote[] = [];
    let clouds: CloudWisp[] = [];
    let drops: RainDrop[] = [];
    let ripples: SplashRipple[] = [];
    let flakes: SnowFlake[] = [];

    // Lightning state (120ms double-pulse)
    let lightningTimerMs = 1400 + Math.random() * 2400;
    let lightningElapsedMs = 0;
    let activeBolt: LightningSegment[] | null = null;
    let boltStartTimeMs = -9999;

    const initParticles = () => {
      // Stars for Clear Night
      stars = Array.from({ length: 42 }, () => ({
        x: Math.random() * width,
        y: Math.random() * (height * 0.78),
        r: Math.random() < 0.2 ? 1.45 : 0.85,
        baseAlpha: 0.25 + Math.random() * 0.55,
        phase: Math.random() * Math.PI * 2,
        speed: 0.015 + Math.random() * 0.025,
      }));

      // Solar Haze Motes for Clear Day
      motes = Array.from({ length: 24 }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        r: 1.2 + Math.random() * 2.8,
        vx: 0.14 + Math.random() * 0.22,
        vy: (Math.random() - 0.5) * 0.08,
        alpha: 0.12 + Math.random() * 0.22,
      }));

      // Volumetric Mist / Cloud Wisps
      const cloudCount = kind === 'fog' ? 9 : 6;
      clouds = Array.from({ length: cloudCount }, (_, idx) => ({
        x: (idx / cloudCount) * width + (Math.random() - 0.5) * 60,
        y: height * (0.15 + (idx % 3) * 0.28 + Math.random() * 0.12),
        rx: 95 + Math.random() * 110,
        ry: 28 + Math.random() * 28,
        vx: (0.16 + Math.random() * 0.22) * (1 + Math.min(windMph, 35) * 0.025),
        alpha: kind === 'fog' ? 0.13 + Math.random() * 0.1 : 0.09 + Math.random() * 0.08,
        tint:
          kind === 'thunder'
            ? '148, 163, 184'
            : kind === 'fog'
            ? '203, 213, 225'
            : '180, 198, 218',
      }));

      // Rain / Drizzle Streaks
      const dropCount = kind === 'drizzle' ? 38 : kind === 'thunder' ? 78 : 62;
      drops = Array.from({ length: dropCount }, () => ({
        x: Math.random() * (width + 80) - 40,
        y: Math.random() * height,
        len: kind === 'drizzle' ? 9 + Math.random() * 7 : 15 + Math.random() * 14,
        speed: kind === 'drizzle' ? 4.2 + Math.random() * 2.2 : 7.5 + Math.random() * 4.5,
        alpha: kind === 'drizzle' ? 0.22 + Math.random() * 0.18 : 0.28 + Math.random() * 0.28,
        thickness: kind === 'drizzle' ? 0.9 : 1.15,
      }));

      ripples = [];

      // Dual-depth Snowflakes
      flakes = Array.from({ length: 48 }, (_, i) => {
        const foreground = i < 14;
        return {
          x: Math.random() * width,
          y: Math.random() * height,
          r: foreground ? 2.6 + Math.random() * 1.8 : 1.1 + Math.random() * 1.1,
          vy: foreground ? 0.9 + Math.random() * 0.65 : 0.45 + Math.random() * 0.45,
          vx: (0.15 + Math.min(windMph, 30) * 0.025) * (foreground ? 1.2 : 0.75),
          swayPhase: Math.random() * Math.PI * 2,
          swayAmp: foreground ? 0.45 : 0.22,
          foreground,
          alpha: foreground ? 0.45 + Math.random() * 0.25 : 0.55 + Math.random() * 0.3,
        };
      });
    };

    const resizeCanvas = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(260, Math.floor(rect.width || 480));
      height = Math.max(120, Math.floor(rect.height || 165));
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      initParticles();
    };

    resizeCanvas();

    const drawCloudWisp = (wisp: CloudWisp) => {
      ctx.save();
      ctx.translate(wisp.x, wisp.y);
      ctx.scale(1, wisp.ry / wisp.rx);
      const grad = ctx.createRadialGradient(0, 0, wisp.rx * 0.08, 0, 0, wisp.rx);
      grad.addColorStop(0, `rgba(${wisp.tint}, ${wisp.alpha})`);
      grad.addColorStop(0.55, `rgba(${wisp.tint}, ${wisp.alpha * 0.45})`);
      grad.addColorStop(1, `rgba(${wisp.tint}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, wisp.rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    let lastTime = performance.now();

    const renderFrame = (now: number, advance: boolean) => {
      const dt = Math.min(48, Math.max(8, now - lastTime));
      lastTime = now;

      ctx.clearRect(0, 0, width, height);

      // 1. Base Atmospheric Sky Gradient
      const skyGrad = ctx.createLinearGradient(0, 0, width * 0.35, height);
      if (kind === 'thunder') {
        skyGrad.addColorStop(0, '#090b12');
        skyGrad.addColorStop(0.55, '#111322');
        skyGrad.addColorStop(1, '#07080d');
      } else if (kind === 'rain' || kind === 'drizzle') {
        skyGrad.addColorStop(0, '#070c14');
        skyGrad.addColorStop(0.6, '#0c1522');
        skyGrad.addColorStop(1, '#06090e');
      } else if (kind === 'snow') {
        skyGrad.addColorStop(0, '#0b121c');
        skyGrad.addColorStop(0.6, '#111c29');
        skyGrad.addColorStop(1, '#080c12');
      } else if (kind === 'cloudy' || kind === 'fog') {
        skyGrad.addColorStop(0, '#0a0e14');
        skyGrad.addColorStop(0.6, '#121821');
        skyGrad.addColorStop(1, '#080a0e');
      } else if (isNight) {
        // Clear Night: deep obsidian sky
        skyGrad.addColorStop(0, '#04060c');
        skyGrad.addColorStop(0.6, '#080d1a');
        skyGrad.addColorStop(1, '#05070b');
      } else {
        // Clear Day: dark obsidian with warm upper atmospheric tone
        skyGrad.addColorStop(0, '#12100c');
        skyGrad.addColorStop(0.55, '#0d1318');
        skyGrad.addColorStop(1, '#07090d');
      }
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, width, height);

      // 2. Condition-Specific Atmospheric Layers
      if (kind === 'clear' && !isNight) {
        // Warm radial solar atmospheric glow (top-right horizon)
        const sunX = width * 0.82;
        const sunY = height * 0.18;
        const sunGrad = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, width * 0.55);
        sunGrad.addColorStop(0, 'rgba(251, 191, 36, 0.26)');
        sunGrad.addColorStop(0.32, 'rgba(245, 158, 11, 0.12)');
        sunGrad.addColorStop(0.7, 'rgba(16, 185, 129, 0.04)');
        sunGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = sunGrad;
        ctx.fillRect(0, 0, width, height);

        // Drifting high-altitude solar haze motes
        for (const m of motes) {
          if (advance) {
            m.x += m.vx;
            m.y += m.vy;
            if (m.x > width + 10) m.x = -10;
            if (m.y < -10) m.y = height + 10;
            if (m.y > height + 10) m.y = -10;
          }
          const moteGrad = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, m.r * 2.4);
          moteGrad.addColorStop(0, `rgba(253, 224, 71, ${m.alpha})`);
          moteGrad.addColorStop(1, 'rgba(253, 224, 71, 0)');
          ctx.fillStyle = moteGrad;
          ctx.beginPath();
          ctx.arc(m.x, m.y, m.r * 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (kind === 'clear' && isNight) {
        // Moonlit upper-right ambient mist
        const moonX = width * 0.84;
        const moonY = height * 0.22;
        const moonGrad = ctx.createRadialGradient(moonX, moonY, 2, moonX, moonY, width * 0.42);
        moonGrad.addColorStop(0, 'rgba(186, 230, 253, 0.16)');
        moonGrad.addColorStop(0.45, 'rgba(125, 211, 252, 0.06)');
        moonGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = moonGrad;
        ctx.fillRect(0, 0, width, height);

        // Twinkling stars
        for (const s of stars) {
          if (advance) {
            s.phase += s.speed;
          }
          const twinkle = 0.65 + 0.35 * Math.sin(s.phase);
          ctx.fillStyle = `rgba(226, 232, 240, ${s.baseAlpha * twinkle})`;
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          ctx.fill();
        }

        // Faint low moonlit mist ribbon
        const mistGrad = ctx.createLinearGradient(0, height * 0.62, 0, height);
        mistGrad.addColorStop(0, 'rgba(148, 163, 184, 0)');
        mistGrad.addColorStop(1, 'rgba(148, 163, 184, 0.07)');
        ctx.fillStyle = mistGrad;
        ctx.fillRect(0, height * 0.62, width, height * 0.38);
      }

      // Volumetric drifting clouds / fog wisps for cloudy, fog, rain, drizzle, thunder
      if (kind === 'cloudy' || kind === 'fog' || kind === 'rain' || kind === 'drizzle' || kind === 'thunder') {
        for (const wisp of clouds) {
          if (advance) {
            wisp.x += wisp.vx;
            if (wisp.x - wisp.rx > width + 20) {
              wisp.x = -wisp.rx - 10;
            }
          }
          drawCloudWisp(wisp);
        }
      }

      // Rain / Drizzle / Thunderstorm Rain Streaks + Bottom Splash Ripples
      if (kind === 'rain' || kind === 'drizzle' || kind === 'thunder') {
        const windTilt = Math.min(0.45, Math.max(0.06, (windMph || 8) * 0.011));
        ctx.lineCap = 'round';

        for (const d of drops) {
          const dx = d.len * windTilt;
          const dy = d.len;

          ctx.strokeStyle =
            kind === 'thunder'
              ? `rgba(186, 230, 253, ${d.alpha})`
              : `rgba(125, 211, 252, ${d.alpha})`;
          ctx.lineWidth = d.thickness;
          ctx.beginPath();
          ctx.moveTo(d.x, d.y);
          ctx.lineTo(d.x + dx, d.y + dy);
          ctx.stroke();

          if (advance) {
            d.x += d.speed * windTilt;
            d.y += d.speed;

            if (d.y >= height - 4) {
              if (ripples.length < 22 && Math.random() < (kind === 'drizzle' ? 0.25 : 0.45)) {
                ripples.push({
                  x: d.x,
                  y: height - 2 - Math.random() * 4,
                  r: 0.6,
                  maxR: kind === 'drizzle' ? 4.5 : 7.5,
                  alpha: 0.42,
                });
              }
              d.y = -d.len - Math.random() * 20;
              d.x = Math.random() * (width + 60) - 40;
            }
          }
        }

        // Render & advance bottom-edge splash ripples
        for (let i = ripples.length - 1; i >= 0; i--) {
          const rp = ripples[i];
          ctx.strokeStyle = `rgba(186, 230, 253, ${rp.alpha})`;
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.ellipse(rp.x, rp.y, rp.r, rp.r * 0.35, 0, 0, Math.PI * 2);
          ctx.stroke();

          if (advance) {
            rp.r += 0.32;
            rp.alpha *= 0.91;
            if (rp.r >= rp.maxR || rp.alpha < 0.04) {
              ripples.splice(i, 1);
            }
          }
        }
      }

      // Thunderstorm 120ms Double-Pulse Branching Lightning + Crimson/Amber Border Glow
      if (kind === 'thunder') {
        if (advance) {
          lightningElapsedMs += dt;
          if (lightningElapsedMs >= lightningTimerMs) {
            lightningElapsedMs = 0;
            lightningTimerMs = 2400 + Math.random() * 3400;
            activeBolt = buildLightningBolt(width, height);
            boltStartTimeMs = now;
          }
        } else if (!activeBolt) {
          // Static reduced-motion preview bolt
          activeBolt = buildLightningBolt(width, height);
          boltStartTimeMs = now - 20;
        }

        const sinceBolt = now - boltStartTimeMs;
        // 120ms double-pulse profile: pulse 1 [0..48ms], dip [48..68ms], pulse 2 [68..120ms], afterglow [120..220ms]
        let flashIntensity = 0;
        if (sinceBolt >= 0 && sinceBolt <= 48) {
          flashIntensity = 0.95;
        } else if (sinceBolt > 48 && sinceBolt <= 68) {
          flashIntensity = 0.18;
        } else if (sinceBolt > 68 && sinceBolt <= 120) {
          flashIntensity = 1.0;
        } else if (sinceBolt > 120 && sinceBolt <= 240) {
          flashIntensity = Math.max(0, 1 - (sinceBolt - 120) / 120) * 0.45;
        }

        if (flashIntensity > 0 && activeBolt) {
          // Sheet illumination across storm clouds
          ctx.fillStyle = `rgba(224, 242, 254, ${flashIntensity * 0.16})`;
          ctx.fillRect(0, 0, width, height);

          // Branching lightning bolt segments
          ctx.save();
          ctx.shadowColor = 'rgba(251, 191, 36, 0.85)';
          ctx.shadowBlur = 10;
          for (const seg of activeBolt) {
            ctx.strokeStyle = `rgba(248, 250, 252, ${seg.alpha * flashIntensity})`;
            ctx.lineWidth = seg.width;
            ctx.beginPath();
            ctx.moveTo(seg.x1, seg.y1);
            ctx.lineTo(seg.x2, seg.y2);
            ctx.stroke();
          }
          ctx.restore();
        }

        // Subtle crimson/amber storm border glow
        const borderAlpha = 0.22 + flashIntensity * 0.45;
        const borderGrad = ctx.createLinearGradient(0, 0, width, height);
        borderGrad.addColorStop(0, `rgba(245, 158, 11, ${borderAlpha})`);
        borderGrad.addColorStop(0.5, `rgba(244, 63, 94, ${borderAlpha * 0.85})`);
        borderGrad.addColorStop(1, `rgba(245, 158, 11, ${borderAlpha})`);
        ctx.strokeStyle = borderGrad;
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, width - 2, height - 2);
      }

      // Snow / Ice Dual-Depth Drifting Snowflakes
      if (kind === 'snow') {
        for (const f of flakes) {
          if (advance) {
            f.swayPhase += 0.025;
            f.x += f.vx + Math.sin(f.swayPhase) * f.swayAmp;
            f.y += f.vy;
            if (f.y > height + 6) {
              f.y = -6;
              f.x = Math.random() * width;
            }
            if (f.x > width + 6) f.x = -6;
            if (f.x < -6) f.x = width + 6;
          }

          if (f.foreground) {
            // Soft blurred foreground flake
            const fgGrad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 1.7);
            fgGrad.addColorStop(0, `rgba(241, 245, 249, ${f.alpha})`);
            fgGrad.addColorStop(0.55, `rgba(203, 213, 225, ${f.alpha * 0.45})`);
            fgGrad.addColorStop(1, 'rgba(203, 213, 225, 0)');
            ctx.fillStyle = fgGrad;
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.r * 1.7, 0, Math.PI * 2);
            ctx.fill();
          } else {
            // Crisp background flake
            ctx.fillStyle = `rgba(226, 232, 240, ${f.alpha})`;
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

    // Draw initial frame; only run continuous RAF loop when prefers-reduced-motion is not enabled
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
