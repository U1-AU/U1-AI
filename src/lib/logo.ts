/**
 * The shape of the U1 logo: one ribbon that runs down, round and up as a U, and folds over at the top into a 1.
 * Every version of it (the app, the icon, the web page) is drawn from here. It fits a square of 64 by 64.
 */

export type Point = [x: number, y: number];

const CENTRE = 30.5;
const RADIUS = 15.5;
const TURN = 38;
const TOP = 13;
/** Half the width of the ribbon */
export const HALF = 7;
/** The fold goes left and down from the top of the 1. Its lines lie closer together, as if it turns away. */
const FOLD: Point = [-0.85, 0.53];
const CLOSER = 0.78;
const FOLD_END = CENTRE + RADIUS - 14.5;

/** The parts of the ribbon, as shares of its length */
const PARTS = [0.25, 0.65, 0.9];

/** The 2027 mark stands nearly upright; it leans just enough to look in motion. */
const lean = ([x, y]: Point): Point => [x + (32 - y) * 0.09, y];

/** The height of the fold at `x`, on a line `d` away from the middle of the ribbon */
function foldAt(x: number, d: number): number {
  const [fx, fy] = FOLD;
  const [fromX, fromY] = [CENTRE + RADIUS - fy * d * CLOSER, TOP + fx * d * CLOSER];
  return fromY + ((x - fromX) / fx) * fy;
}

/** The point at `s` (0 at the start of the U, 1 at the end of the fold) on a line `d` outside the middle. */
export function pointAt(s: number, d: number): Point {
  const [down, round, up] = PARTS;
  if (s <= down) {
    const top = TOP - 3 + d * 0.38;
    return lean([CENTRE - RADIUS - d, top + (TURN - top) * (s / down)]);
  }
  if (s <= round) {
    const angle = Math.PI * (1 - (s - down) / (round - down));
    return lean([CENTRE + (RADIUS + d) * Math.cos(angle), TURN + (RADIUS + d) * Math.sin(angle)]);
  }
  const x = CENTRE + RADIUS + d;
  if (s <= up) return lean([x, TURN + (foldAt(x, d) - TURN) * ((s - round) / (up - round))]);
  const along = x + (FOLD_END - x) * ((s - up) / (1 - up));
  return lean([along, foldAt(along, d)]);
}

/** One line of the ribbon as the path of an SVG */
export function linePath(d: number): string {
  const [down, round, up] = PARTS;
  const at = (s: number) => pointAt(s, d).map((value) => value.toFixed(2)).join(' ');
  // A leaning arc is no longer a circle, so it is drawn through close points.
  const bend = Array.from({ length: 24 }, (_, i) => at(down + ((round - down) * (i + 1)) / 24));
  return `M${at(0)}L${at(down)}L${bend.join('L')}L${at(up)}L${at(1)}`;
}

const { sin, cos, PI, max, min, round } = Math;
const LINES = 72;
const STEPS = 150;
const clamp = (value: number) => max(0, min(1, value));

export interface LogoLook {
  /** Runs from 0 to 1 while the logo draws itself */
  drawn?: number;
  /** 0 when it rests, up to 1 when it works hard */
  energy?: number;
  light?: boolean;
}

/**
 * The living logo: a twisted tube of light lines along the ribbon, with sparks that run through it.
 * It only depends on its arguments, so a film of it is the same each time.
 */
export function drawLogo(ctx: CanvasRenderingContext2D, size: number, time: number, { drawn = 1, energy = 0, light = false }: LogoLook = {}): void {
  const unit = size / 64;
  const end = 1 - (1 - clamp(drawn)) ** 3;
  ctx.save();
  ctx.scale(unit, unit);
  ctx.lineJoin = 'round';
  ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';

  const colour = ctx.createLinearGradient(14, 4, 38, 60);
  const stops = light ? ['#6a47ff', '#4f5cff', '#2f74ff', '#12b8e0'] : ['#f3eeff', '#9d7bff', '#3d8bff', '#4fe0ff'];
  stops.forEach((stop, i) => colour.addColorStop(i / 3, stop));
  const glint = ctx.createLinearGradient(10, 58, 56, 6);
  (light ? ['#0b8fd6', '#a42fe0'] : ['#6fe3ff', '#ff9df2']).forEach((stop, i) => glint.addColorStop(i, stop));

  // The ribbon opens where light passes, and closes to a clean edge at both ends.
  const line = (turn: number, from: number, to: number, spread: number) => {
    ctx.beginPath();
    const first = max(0, from) * STEPS;
    const last = min(end, to) * STEPS;
    for (let i = first; ; i = min(last, Math.floor(i) + 1)) {
      const s = i / STEPS;
      const twist = turn + s * PI * 2.2 - time * (0.5 + energy * 0.7);
      const wave = 0.35 * sin(s * 13 - time * 2.1 + turn * 2) * sin(PI * s) * (1 + energy * 1.6);
      ctx.lineTo(...pointAt(s, (HALF * cos(twist) + wave) * spread));
      if (i >= last) break;
    }
  };

  for (let j = 0; j < LINES; j += 1) {
    const turn = (j / LINES) * PI * 2;
    line(turn, 0, 1, 1);
    ctx.strokeStyle = colour;
    ctx.lineWidth = 0.2;
    ctx.globalAlpha = (light ? 0.5 : 0.42) + 0.2 * sin(turn - time);
    ctx.stroke();
  }

  // Sparks
  ctx.lineCap = 'round';
  for (let j = 0; j < 9; j += 1) {
    const speed = 0.16 + 0.05 * ((j * 7) % 5) + energy * 0.25;
    const head = ((time * speed + j * 0.37) % 1.35) - 0.05;
    if (head - 0.16 >= end || head <= 0) continue;
    const turn = (j / 9) * PI * 2 + 0.3;
    for (const [length, width, alpha] of [[0.16, 0.34, 0.5], [0.07, 0.5, 0.85]] as const) {
      line(turn, head - length, head, 1);
      ctx.strokeStyle = glint;
      ctx.lineWidth = width;
      ctx.globalAlpha = alpha * clamp((1.05 - head) * 6);
      ctx.stroke();
    }
  }

  // The bright tip while it draws itself
  if (end < 1) {
    ctx.globalAlpha = clamp((1 - end) * 12);
    const [x, y] = pointAt(end, 0);
    const flare = ctx.createRadialGradient(x, y, 0, x, y, 11);
    [light ? '#7a4dffcc' : '#ffffffee', '#8f6bff66', '#8f6bff00'].forEach((stop, i) => flare.addColorStop([0, 0.25, 1][i], stop));
    ctx.fillStyle = flare;
    ctx.fillRect(x - 11, y - 11, 22, 22);
  }
  ctx.restore();
}

/** How many device pixels wide the picture should be */
export const logoPixels = (width: number) => round(width * min(2, max(1.5, globalThis.devicePixelRatio ?? 1)));

/** The lines of the small logo. Fewer and thicker than in the living one, so that it stays clear at 16 pixels. */
export const MARK_LINES = [-5.75, -1.92, 1.92, 5.75].map(linePath);
export const MARK_WIDTH = 2.5;

/** The same outer and inner ribbon edges, joined as a solid mark for small surfaces. */
export const MARK_SILHOUETTE = linePath(HALF - 0.75) + 'L' +
  linePath(-HALF + 0.75).slice(1).split('L').reverse().join('L') + 'Z';
