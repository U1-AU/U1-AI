import { useEffect, useRef, type RefObject } from 'react';
import { observeVisualActivity } from '../lib/visualActivity';
import type { VisualMode } from '../lib/appearancePolicy';

const { sin, cos, PI, exp } = Math;
const circle = PI * 2;
const samples = Array.from({ length: 161 }, (_, i) => {
  const a = (i * circle) / 160;
  return { a, x: cos(a), y: sin(a) };
});

export type HaloMood = 'idle' | 'listening' | 'thinking' | 'speaking';
/** Speed, and the two ends of the colour range */
const MOODS: Record<HaloMood, { speed: number; from: number[]; to: number[] }> = {
  idle: { speed: 1, from: [86, 44, 255], to: [70, 190, 255] },
  listening: { speed: 1.3, from: [16, 92, 255], to: [96, 226, 255] },
  thinking: { speed: 2.6, from: [110, 50, 255], to: [95, 232, 255] },
  speaking: { speed: 1.7, from: [170, 30, 255], to: [255, 160, 214] },
};

/** U1's living shape. It leans towards the pointer, stirs while you type, and moves with the loudness of a voice. */
export function Halo({ mood = 'idle', level }: { mood?: HaloMood; level?: RefObject<number> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const wanted = useRef(mood);
  const redraw = useRef<() => void>(() => {});
  useEffect(() => redraw.current(), [mood]);
  wanted.current = mood;
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let mode: VisualMode = 'hidden';
    const scale = Math.min(2, Math.max(1.5, window.devicePixelRatio));
    canvas.width = 960 * scale;
    canvas.height = 240 * scale;
    const glow = document.createElement('canvas');
    glow.width = glow.height = 176;
    const light = glow.getContext('2d');
    let seed = 827;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const dust = Array.from({ length: 690 }, () => {
      const x = (random() - 0.5) * 950,
        y = (random() - 0.5) * 220;
      return {
        x,
        y,
        opacity: random() ** 2 * exp(-((x / 315) ** 2 + (y / 100) ** 2)),
        size: 0.25 + random() ** 5,
        phase: random() * circle,
      };
    });
    const shape = { ...MOODS[wanted.current], energy: 0, x: 0, y: 0 };
    const aim = { x: 0, y: 0, typing: 0 };
    const onMove = (event: PointerEvent) => {
      if (mode !== 'animated') return;
      aim.x = event.clientX / window.innerWidth - 0.5;
      aim.y = event.clientY / window.innerHeight - 0.5;
    };
    const onInput = () => {
      if (mode !== 'animated') return;
      aim.typing = Math.min(0.5, aim.typing + 0.12);
    };
    /** Glides towards the wanted mood, so that nothing jumps. */
    function settle() {
      const target = MOODS[wanted.current];
      const ease = (from: number, to: number, by = 0.07) => from + (to - from) * by;
      shape.speed = ease(shape.speed, target.speed);
      shape.from = shape.from.map((value, i) => ease(value, target.from[i]));
      shape.to = shape.to.map((value, i) => ease(value, target.to[i]));
      shape.energy = ease(shape.energy, Math.max(level?.current ?? 0, aim.typing), 0.3);
      shape.x = ease(shape.x, aim.x);
      shape.y = ease(shape.y, aim.y);
      aim.typing *= 0.93;
    }
    function render(c: CanvasRenderingContext2D, time: number) {
      c.setTransform(scale, 0, 0, scale, 480 * scale, 120 * scale);
      c.globalCompositeOperation = 'lighter';
      c.clearRect(-480, -120, 960, 240);
      c.fillStyle = '#c1acff';
      for (const star of dust) {
        const phase = star.phase + time * 0.65;
        c.globalAlpha = star.opacity * (0.65 + 0.34 * sin(phase * 2));
        c.beginPath();
        c.arc(star.x + 5 * cos(phase), star.y + 4 * sin(phase), star.size, 0, circle);
        c.fill();
      }
      c.globalAlpha = 1;
      c.strokeStyle = 'rgba(135,99,255,.25)';
      c.lineWidth = 0.55;
      for (let j = 0; j < 34; j++) {
        const t = j / 34;
        c.beginPath();
        for (let x = -480; x <= 480; x += 5) {
          const y =
            (12 + 28 * t) * sin(x / 63 + t * 3.4 - time * 0.84) * cos(x / 117 + time * 0.22) +
            11 * sin(x / 94 - t * 5 - time * 0.58);
          c.lineTo(x, y + 4);
        }
        c.stroke();
      }
      // Project the cross sections of a moving, twisted ribbon. The twist,
      // profile and highlights advance at different speeds.
      const rotation = 0.32 + 0.16 * sin(time * 0.57) + shape.x * 0.5;
      const u = cos(rotation),
        v = sin(rotation);
      const profile = samples.map(({ a, x, y }) => ({
        x,
        y,
        twist: 2 * a + 0.44 * sin(3 * a - time * 0.71),
        radius: (1 + shape.energy * 0.16) * 68 + 8 * sin(3 * a + 0.3 - time * 0.71) + 3 * sin(time * 1.2) + shape.energy * 9 * sin(5 * a + time * 6),
        lift: 9 * cos(2 * a + time * 0.49) + 3 * sin(time * 0.8) + shape.y * 14 * sin(a),
      }));
      c.lineWidth = 0.75;
      for (let j = 0; j < 108; j++) {
        const t = (circle * j) / 108;
        c.beginPath();
        for (const p of profile) {
          const twist = p.twist + t;
          const r = p.radius + 17 * cos(twist);
          const x = r * p.x * 1.16;
          const y = r * p.y * 0.79 + 17 * sin(twist) + p.lift;
          c.lineTo(u * x + v * y, u * y - v * x);
        }
        const highlight = sin(t + time * 0.94);
        c.strokeStyle =
          'rgba(' +
          shape.from.map((value, i) => Math.round(value + ((shape.to[i] - value) * (highlight + 1)) / 2)).join() +
          ',' +
          (0.245 + 0.09 * cos(t - time * 0.85) + shape.energy * 0.12) +
          ')';
        c.stroke();
      }
      if (light) {
        light.clearRect(0, 0, 176, 176);
        light.drawImage(canvas, 360 * scale, 0, 240 * scale, 240 * scale, 0, 0, 176, 176);
        c.globalAlpha = 0.55;
        c.filter = 'blur(9px)';
        c.drawImage(glow, -120, -120, 240, 240);
        c.filter = 'none';
        c.globalAlpha = 1;
      }
    }
    let frame = 0,
      last = -Infinity;
    let time = 0;
    const tick = (now: number) => {
      if (mode !== 'animated') return;
      // Slower on battery, and while a model on this computer needs the processor.
      if (now - last >= (document.documentElement.dataset.calm === 'true' ? 80 : 1000 / 30 - 1)) {
        // Added up rather than read from the clock, so that a change of speed never jumps.
        time += (Math.min(100, now - last) / 1000) * shape.speed;
        settle();
        render(ctx, time);
        last = now;
      }
      frame = requestAnimationFrame(tick);
    };
    const renderStatic = () => {
      if (mode !== 'static') return;
      Object.assign(shape, MOODS[wanted.current], { energy: 0, x: 0, y: 0 });
      render(ctx, 0);
    };
    redraw.current = renderStatic;
    const stopObserver = observeVisualActivity(canvas, (next) => {
      mode = next;
      cancelAnimationFrame(frame);
      last = performance.now();
      if (mode === 'static') renderStatic();
      else if (mode === 'animated') frame = requestAnimationFrame(tick);
    });
    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('input', onInput);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('input', onInput);
      stopObserver();
      redraw.current = () => {};
    };
  }, [level]);
  return <canvas className="halo" ref={ref} width="1920" height="480" aria-hidden="true" />;
}
