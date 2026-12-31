import { useEffect, useRef, type RefObject } from 'react';
import { APPEARANCE_EVENT, reducedMotion } from '../../../lib/theme';

export type OrbMood = 'idle' | 'listening' | 'thinking' | 'speaking' | 'resting';

type Rgb = [number, number, number];

/** How each mood moves: how much the edge ripples, how fast the light turns, how bright it is. */
const MOTION: Record<OrbMood, { ripple: number; turn: number; glow: number; pull: number }> = {
  idle: { ripple: 0.018, turn: 0.12, glow: 0.55, pull: 0.1 },
  listening: { ripple: 0.03, turn: 0.18, glow: 0.7, pull: 0.16 },
  thinking: { ripple: 0.045, turn: 0.75, glow: 0.8, pull: 0.05 },
  speaking: { ripple: 0.035, turn: 0.32, glow: 0.9, pull: 0.22 },
  resting: { ripple: 0.008, turn: 0.04, glow: 0.35, pull: 0 },
};

function hex(value: string, fallback: Rgb): Rgb {
  const match = value.trim().match(/^#([0-9a-f]{6})/i);
  if (!match) return fallback;
  const n = parseInt(match[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const rgba = (c: Rgb, alpha: number) => `rgba(${c[0] | 0}, ${c[1] | 0}, ${c[2] | 0}, ${alpha})`;

/** The four colours each mood paints the orb with, read from the prism tokens. */
function palette(mood: OrbMood): Rgb[] {
  const css = getComputedStyle(document.documentElement);
  const iris = hex(css.getPropertyValue('--iris'), [143, 125, 255]);
  const blue = hex(css.getPropertyValue('--blue'), [91, 141, 255]);
  const aqua = hex(css.getPropertyValue('--aqua'), [47, 227, 196]);
  const ember = hex(css.getPropertyValue('--ember'), [255, 162, 94]);
  const grey: Rgb = [140, 146, 168];
  if (mood === 'listening') return [aqua, blue, mix(aqua, [255, 255, 255], 0.35), blue];
  if (mood === 'thinking') return [iris, blue, mix(iris, [255, 255, 255], 0.3), iris];
  if (mood === 'speaking') return [iris, blue, aqua, ember];
  if (mood === 'resting') return [mix(iris, grey, 0.7), mix(blue, grey, 0.7), mix(aqua, grey, 0.75), mix(iris, grey, 0.7)];
  return [iris, blue, aqua, iris];
}

/**
 * U1's voice, drawn as a living prism: a soft sphere whose light turns while it thinks,
 * whose edge ripples with your voice while it listens and with its own while it speaks.
 * `level` is the loudness now, 0 to 1, read on every frame.
 */
export function PrismOrb({ mood, level, className }: { mood: OrbMood; level: RefObject<number>; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const wanted = useRef(mood);
  wanted.current = mood;
  const repaint = useRef<() => void>(() => {});
  useEffect(() => repaint.current(), [mood]);

  useEffect(() => {
    const node = canvas.current;
    const ctx = node?.getContext('2d');
    if (!node || !ctx) return;
    let size = 0;
    let frame = 0;
    let light = document.documentElement.dataset.theme === 'light';
    const now = { ...MOTION[wanted.current], colors: palette(wanted.current), level: 0, angle: 0, time: 0 };
    let target = { ...MOTION[wanted.current], colors: palette(wanted.current) };
    let showing = wanted.current;

    const fit = () => {
      const box = node.getBoundingClientRect();
      const scale = Math.min(2, window.devicePixelRatio || 1);
      size = Math.max(1, Math.round(Math.min(box.width, box.height) * scale));
      node.width = size;
      node.height = size;
    };

    const draw = (still: boolean) => {
      const s = size;
      const c = s / 2;
      ctx.clearRect(0, 0, s, s);
      const loud = still ? 0 : now.level;
      const base = s * 0.3 * (1 + loud * 0.12);
      const [a, b, d, e] = now.colors;

      // The light it gives off
      ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';
      const halo = ctx.createRadialGradient(c, c, base * 0.6, c, c, s * 0.5);
      halo.addColorStop(0, rgba(b, (light ? 0.22 : 0.32) * now.glow + loud * 0.2));
      halo.addColorStop(0.45, rgba(a, (light ? 0.1 : 0.14) * now.glow));
      halo.addColorStop(1, rgba(a, 0));
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, s, s);

      // The sphere, its edge rippling
      ctx.globalCompositeOperation = 'source-over';
      const points = 120;
      const ripple = now.ripple + loud * now.pull;
      ctx.beginPath();
      for (let i = 0; i <= points; i += 1) {
        const t = (i / points) * Math.PI * 2;
        const wave =
          Math.sin(t * 3 + now.time * 1.3) * 0.5 +
          Math.sin(t * 5 - now.time * 1.9 + 1.7) * 0.3 +
          Math.sin(t * 2 + now.time * 0.7 + 4.1) * 0.45 +
          Math.sin(t * 7 + now.time * 2.6) * 0.18 * loud;
        const r = base * (1 + ripple * wave);
        const x = c + Math.cos(t) * r;
        const y = c + Math.sin(t) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      const turn = ctx.createConicGradient(now.angle, c, c);
      turn.addColorStop(0, rgba(a, 1));
      turn.addColorStop(0.3, rgba(b, 1));
      turn.addColorStop(0.55, rgba(d, 1));
      turn.addColorStop(0.78, rgba(e, 1));
      turn.addColorStop(1, rgba(a, 1));
      ctx.fillStyle = turn;
      ctx.shadowColor = rgba(b, light ? 0.35 : 0.6);
      ctx.shadowBlur = s * (0.05 + loud * 0.06);
      ctx.fill();
      ctx.shadowBlur = 0;

      // Depth: light from above, shade below
      ctx.save();
      ctx.clip();
      const shine = ctx.createRadialGradient(c - base * 0.35, c - base * 0.45, 0, c - base * 0.2, c - base * 0.3, base * 1.1);
      shine.addColorStop(0, 'rgba(255,255,255,0.62)');
      shine.addColorStop(0.35, 'rgba(255,255,255,0.12)');
      shine.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = shine;
      ctx.fillRect(0, 0, s, s);
      const shade = ctx.createRadialGradient(c, c + base * 0.9, base * 0.2, c, c + base * 0.4, base * 1.4);
      shade.addColorStop(0, light ? 'rgba(20,24,60,0.28)' : 'rgba(4,5,12,0.55)');
      shade.addColorStop(1, 'rgba(4,5,12,0)');
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, s, s);
      ctx.restore();

      // Thin rings of light around it
      ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';
      for (let ring = 0; ring < 3; ring += 1) {
        const r = base * (1.18 + ring * 0.17 + loud * (0.06 + ring * 0.05));
        ctx.beginPath();
        ctx.arc(c, c, r, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(ring === 1 ? d : b, (0.2 - ring * 0.055) * now.glow + loud * 0.08);
        ctx.lineWidth = Math.max(1, s * 0.0026);
        ctx.stroke();
      }
      // While it thinks, an arc runs round it
      if (showing === 'thinking') {
        const r = base * 1.24;
        const at = now.time * 2.2;
        const arc = ctx.createConicGradient(at, c, c);
        arc.addColorStop(0, rgba(a, 0));
        arc.addColorStop(0.18, rgba(b, 0.95));
        arc.addColorStop(0.24, rgba(a, 0));
        arc.addColorStop(1, rgba(a, 0));
        ctx.beginPath();
        ctx.arc(c, c, r, 0, Math.PI * 2);
        ctx.strokeStyle = arc;
        ctx.lineWidth = Math.max(1.5, s * 0.006);
        ctx.lineCap = 'round';
        ctx.stroke();
      }
      ctx.globalCompositeOperation = 'source-over';
    };

    let last = performance.now();
    const tick = (time: number) => {
      frame = requestAnimationFrame(tick);
      const passed = Math.min(0.05, (time - last) / 1000);
      last = time;
      const ease = 1 - Math.exp(-passed * 4);
      now.ripple += (target.ripple - now.ripple) * ease;
      now.turn += (target.turn - now.turn) * ease;
      now.glow += (target.glow - now.glow) * ease;
      now.pull += (target.pull - now.pull) * ease;
      now.colors = now.colors.map((color, i) => mix(color, target.colors[i], ease));
      const loud = Math.max(0, Math.min(1, level.current ?? 0));
      now.level += (loud - now.level) * (loud > now.level ? 0.45 : 0.12);
      now.angle += passed * now.turn * Math.PI * 2 * (1 + now.level * 0.6);
      now.time += passed * (1 + now.level * 1.4);
      draw(false);
    };

    const start = () => {
      cancelAnimationFrame(frame);
      showing = wanted.current;
      target = { ...MOTION[showing], colors: palette(showing) };
      if (reducedMotion()) {
        Object.assign(now, target, { level: 0 });
        draw(true);
        return;
      }
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };
    repaint.current = start;
    const onTheme = () => {
      light = document.documentElement.dataset.theme === 'light';
      now.colors = palette(wanted.current);
      start();
    };
    const resize = new ResizeObserver(() => {
      fit();
      draw(reducedMotion());
    });
    resize.observe(node);
    fit();
    start();
    window.addEventListener(APPEARANCE_EVENT, onTheme);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      window.removeEventListener(APPEARANCE_EVENT, onTheme);
      repaint.current = () => {};
    };
  }, [level]);

  return <canvas ref={canvas} className={['vc-orb', className].filter(Boolean).join(' ')} aria-hidden="true" />;
}
