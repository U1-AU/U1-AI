import { useEffect, useRef, type CSSProperties } from 'react';
import { observeVisualActivity } from '../lib/visualActivity';
import type { VisualMode } from '../lib/appearancePolicy';
import { APPEARANCE_EVENT } from '../lib/theme';

export interface Body {
  id: string;
  label: string;
  detail: string;
  /** 0 is nearest to the middle: in memory. 1 is on this computer, and 2 is online */
  ring: 0 | 1 | 2;
  /** From 0 to 1, how large it is drawn */
  size: number;
  /** A colour for a company. Others use the accent */
  color?: string;
  /** It is answering now */
  working?: boolean;
  /** Set while it is being downloaded, from 0 to 100 */
  percent?: number;
}

const { sin, cos, PI, hypot } = Math;
const TILT = -0.13;
const REACH = [0.24, 0.355, 0.465];
/** Room for the labels, which hang below the bodies */
const LIFT = 16;
const SPEED = [0.1, 0.055, 0.035];

/** Every model as a body around U1. It comes closer when it is in memory, and sends light to the middle while it works. */
export function Orbit({ bodies, onPick, animationMs }: { bodies: Body[]; onPick: (body: Body) => void; animationMs?: number }) {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef(new Map<string, HTMLButtonElement>());
  const latest = useRef(bodies);
  const redraw = useRef<() => void>(() => {});
  useEffect(() => redraw.current(), [bodies]);
  latest.current = bodies;

  useEffect(() => {
    const box = stage.current!;
    const surface = canvas.current!;
    const draw = surface.getContext('2d');
    if (!draw) return;
    let mode: VisualMode = 'hidden';
    let resting = false;
    let elapsed = 0;
    const placed = new Map<string, { reach: number; size: number }>();
    let width = 0;
    let height = 0;
    /** How far the outer ring reaches down, so that the whole picture fits */
    let depth = 0;
    const widths = new Map<string, number>();
    let time = 0;
    let pace = 1;
    let hover = false;
    let accent = '#6cb6ff';
    let line = '#ffffff24';
    let frame = 0;
    let last = 0;
    let coloursAt = -1e9;

    const resize = () => {
      const scale = Math.min(2, window.devicePixelRatio || 1);
      width = box.clientWidth;
      height = box.clientHeight;
      depth = Math.min(width * 0.2, Math.sqrt(Math.max(900, (height / 2 - 48) ** 2 - (width * REACH[2] * sin(TILT)) ** 2)));
      widths.clear();
      surface.width = width * scale;
      surface.height = height * scale;
      draw.setTransform(scale, 0, 0, scale, 0, 0);
      render();
    };
    const at = (angle: number, reach: number) => {
      const rx = width * reach;
      const ry = depth * (reach / REACH[2]);
      const x = cos(angle) * rx;
      const y = sin(angle) * ry;
      return { x: width / 2 + x * cos(TILT) - y * sin(TILT), y: height / 2 - LIFT + x * sin(TILT) + y * cos(TILT), near: (sin(angle) + 1) / 2 };
    };
    const path = (from: number, to: number, reach: number, steps: number) => {
      draw.beginPath();
      for (let step = 0; step <= steps; step += 1) {
        const point = at(from + ((to - from) * step) / steps, reach);
        draw.lineTo(point.x, point.y);
      }
      draw.stroke();
    };

    function render() {
      if (!draw || !width || mode === 'hidden') return;
      if (performance.now() - coloursAt > 1000) {
        const style = getComputedStyle(box);
        accent = style.getPropertyValue('--accent-a').trim() || accent;
        line = style.getPropertyValue('--line-strong').trim() || line;
        coloursAt = performance.now();
      }
      draw.clearRect(0, 0, width, height);
      draw.lineWidth = 1;
      draw.strokeStyle = line;
      for (const reach of REACH) {
        // The far half is fainter, which gives the picture its depth.
        draw.globalAlpha = 0.45;
        path(PI, PI * 2, reach, 40);
        draw.globalAlpha = 1;
        path(0, PI, reach, 40);
      }
      const list = latest.current;
      const rings = [0, 1, 2].map((ring) => list.filter((body) => body.ring === ring));
      const drawn = list.map((body) => {
        const mates = rings[body.ring];
        const angle = (mates.indexOf(body) / mates.length) * PI * 2 + body.ring * 1.1 + 0.5 + time * SPEED[body.ring];
        const now = placed.get(body.id) ?? { reach: 0.6, size: 0 };
        // A download arrives from outside, and reaches its place when it is complete.
        const goal = body.percent === undefined ? REACH[body.ring] : REACH[2] + 0.03 - (REACH[2] + 0.03 - REACH[1]) * (body.percent / 100);
        const ease = mode === 'static' || resting ? 1 : 0.06;
        now.reach += (goal - now.reach) * ease;
        now.size += (5 + body.size * 13 - now.size) * ease;
        placed.set(body.id, now);
        return { body, angle, ...now, ...at(angle, now.reach) };
      });
      for (const id of placed.keys()) if (!list.some((body) => body.id === id)) placed.delete(id);
      drawn.sort((a, b) => a.near - b.near);
      for (const { body, angle, reach, size, x, y, near } of drawn) {
        const color = body.color ?? accent;
        const radius = size * (0.72 + near * 0.42);
        const strength = 0.45 + near * 0.55;
        draw.strokeStyle = color;
        draw.lineWidth = 1.6;
        for (let part = 0; part < 9; part += 1) {
          draw.globalAlpha = strength * 0.5 * (1 - part / 9);
          path(angle - part * 0.045, angle - (part + 1) * 0.045, reach, 2);
        }
        if (body.working) {
          const cx = width / 2;
          const cy = height / 2 - LIFT;
          draw.fillStyle = color;
          for (let dot = 0; dot < 7; dot += 1) {
            const way = (time * 0.55 + dot / 7) % 1;
            draw.globalAlpha = sin(way * PI) * 0.9;
            draw.beginPath();
            draw.arc(x + (cx - x) * way, y + (cy - y) * way - sin(way * PI) * hypot(cx - x, cy - y) * 0.12, 2.1, 0, PI * 2);
            draw.fill();
          }
        }
        const pulse = body.working ? 1 + sin(time * 5) * 0.12 : 1;
        const glow = draw.createRadialGradient(x, y, 0, x, y, radius * 3.4 * pulse);
        glow.addColorStop(0, color);
        glow.addColorStop(1, `${color}00`);
        draw.fillStyle = glow;
        draw.globalAlpha = strength * (body.ring === 0 || body.working ? 0.42 : 0.16);
        draw.beginPath();
        draw.arc(x, y, radius * 3.4 * pulse, 0, PI * 2);
        draw.fill();
        draw.globalAlpha = strength;
        const face = draw.createRadialGradient(x - radius * 0.35, y - radius * 0.4, 0, x, y, radius);
        face.addColorStop(0, '#ffffff');
        face.addColorStop(0.35, color);
        face.addColorStop(1, color);
        draw.fillStyle = face;
        draw.beginPath();
        draw.arc(x, y, radius, 0, PI * 2);
        draw.fill();
        if (body.percent !== undefined) {
          draw.lineWidth = 2.5;
          draw.beginPath();
          draw.arc(x, y, radius + 5, -PI / 2, -PI / 2 + (PI * 2 * body.percent) / 100);
          draw.stroke();
        }
        const label = labels.current.get(body.id);
        if (label) {
          const half = (widths.get(body.id) ?? label.offsetWidth) / 2;
          label.style.transform = `translate(${Math.max(half, Math.min(width - half, x))}px, ${y}px) translate(-50%, ${-radius - 6}px)`;
          label.style.paddingTop = `${radius * 2 + 10}px`;
        }
      }
      draw.globalAlpha = 1;
      // Where two labels would cover each other, only one shows: the busy one, or else the nearer one.
      const busy = (body: Body) => Number(Boolean(body.working || body.percent !== undefined));
      drawn.sort((a, b) => busy(b.body) - busy(a.body) || b.near - a.near);
      const taken: Array<{ x: number; y: number; half: number }> = [];
      for (const { body, x, y, size, near } of drawn) {
        const label = labels.current.get(body.id);
        if (!label) continue;
        const half = (widths.get(body.id) ?? label.offsetWidth) / 2;
        widths.set(body.id, half * 2);
        const low = y + size;
        const covered = taken.some((other) => Math.abs(other.x - x) < other.half + half - 8 && Math.abs(other.y - low) < 36);
        if (!covered) taken.push({ x, y: low, half });
        label.style.opacity = covered ? '0' : String(0.55 + near * 0.45);
        label.toggleAttribute('data-overlap', covered);
      }
    }
    const tick = (now: number) => {
      if (mode !== 'animated' || resting) return;
      if (animationMs !== undefined && (elapsed >= animationMs || document.documentElement.dataset.calm === 'true')) {
        resting = true;
        box.dataset.orbitState = 'resting';
        render();
        return;
      }
      // Slower on battery, and while a model on this computer needs the processor.
      const wait = document.documentElement.dataset.calm === 'true' ? 80 : 1000 / 40;
      if (now - last >= wait - 1) {
        const passed = Math.min(120, now - last) / 1000;
        // It nearly stops under the pointer, so that a body can be pressed.
        pace += ((hover ? 0.06 : 1) - pace) * 0.12;
        time += passed * pace;
        elapsed += now - last;
        last = now;
        render();
      }
      frame = requestAnimationFrame(tick);
    };
    const renderStatic = () => {
      if (mode === 'static' || (mode === 'animated' && resting)) render();
    };
    const refreshColours = () => {
      coloursAt = -1e9;
      renderStatic();
    };
    redraw.current = renderStatic;
    const stopObserver = observeVisualActivity(box, (next) => {
      mode = next;
      cancelAnimationFrame(frame);
      last = performance.now();
      box.dataset.orbitState = next;
      if (mode === 'static') { time = 0; renderStatic(); }
      else if (mode === 'animated') {
        if (resting || (animationMs !== undefined && document.documentElement.dataset.calm === 'true')) {
          resting = true;
          box.dataset.orbitState = 'resting';
          renderStatic();
        } else frame = requestAnimationFrame(tick);
      }
    });
    const enter = () => (hover = true);
    const leave = () => (hover = false);
    const watch = new ResizeObserver(resize);
    watch.observe(box);
    box.addEventListener('pointerenter', enter);
    box.addEventListener('pointerleave', leave);
    box.addEventListener('focusin', enter);
    box.addEventListener('focusout', leave);
    window.addEventListener(APPEARANCE_EVENT, refreshColours);
    return () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
      box.removeEventListener('pointerenter', enter);
      box.removeEventListener('pointerleave', leave);
      box.removeEventListener('focusin', enter);
      box.removeEventListener('focusout', leave);
      stopObserver();
      window.removeEventListener(APPEARANCE_EVENT, refreshColours);
      redraw.current = () => {};
    };
  }, [animationMs]);

  return (
    <div className="orbit" ref={stage}>
      <canvas ref={canvas} aria-hidden="true" />
      {bodies.map((body) => (
        <button
          key={body.id}
          type="button"
          ref={(node) => {
            if (node) labels.current.set(body.id, node);
            else labels.current.delete(body.id);
          }}
          data-working={body.working}
          title={`${body.label}, ${body.detail}`}
          aria-label={`${body.label}, ${body.detail}`}
          style={{ '--tone': body.color } as CSSProperties}
          onClick={() => onPick(body)}
        >
          {body.label}
          <small>{body.percent === undefined ? body.detail : `${Math.round(body.percent)}%`}</small>
        </button>
      ))}
    </div>
  );
}
