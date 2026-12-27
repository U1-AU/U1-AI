/** Writes the logo files for the web page, the icon and the README. Run it after a change to src/lib/logo.ts: npx tsx build-logo.ts */
import { writeFileSync } from 'node:fs';
import { MARK_LINES, MARK_WIDTH } from './src/lib/logo.ts';

const gradient = (id: string, stops: string[], box: string) =>
  `<linearGradient id="${id}" ${box} gradientUnits="userSpaceOnUse">${stops.map((stop, i) => `<stop offset="${+(i / (stops.length - 1)).toFixed(2)}" stop-color="${stop}"/>`).join('')}</linearGradient>`;
const ribbon = gradient('ribbon', ['#fff', '#d6c8ff', '#9d7bff', '#4f3bff'], 'x1="14" y1="6" x2="34" y2="60"');
const lines = (extra = () => '') => MARK_LINES.map((d) => `<path${extra()} d="${d}"/>`).join('');
const strokes = `fill="none" stroke-width="${MARK_WIDTH}" stroke-linejoin="round"`;
const open = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">';

writeFileSync('public/u1-mark.svg', `${open}<defs>${ribbon}</defs><g ${strokes} stroke="url(#ribbon)">${lines()}</g></svg>\n`);

const measured = () => ' pathLength="100"';
writeFileSync(
  'public/u1-logo.svg',
  `${open}<title>U1 AI</title><defs>${ribbon}${gradient('spark', ['#6fe3ff', '#fff', '#ff9df2'], 'x1="10" y1="58" x2="56" y2="6"')}
<filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.6"/></filter></defs>
<style>
.draw path{stroke-dasharray:100 100;animation:draw 1.5s cubic-bezier(.3,.1,.1,1) backwards}
.spark path{stroke-dasharray:9 141;stroke-dashoffset:9;animation:run 3.6s linear 1.2s infinite backwards}
:is(.draw,.spark) path:nth-child(2){animation-delay:.12s}:is(.draw,.spark) path:nth-child(3){animation-delay:.24s}:is(.draw,.spark) path:nth-child(4){animation-delay:.36s}
.spark path:nth-child(1){animation-delay:1.4s}.spark path:nth-child(2){animation-delay:3.1s}.spark path:nth-child(3){animation-delay:2.2s}.spark path:nth-child(4){animation-delay:4s}
@keyframes draw{from{stroke-dashoffset:100}}
@keyframes run{to{stroke-dashoffset:-141}}
@media (prefers-color-scheme:light){#ribbon stop:nth-child(1){stop-color:#a07bff}#ribbon stop:nth-child(2){stop-color:#8259f5}#ribbon stop:nth-child(3){stop-color:#6a45e6}}
@media (prefers-reduced-motion:reduce){.draw path{animation:none}.spark{display:none}}
</style>
<g class="draw" ${strokes} stroke="url(#ribbon)">${lines(measured)}</g>
<g class="spark" ${strokes} stroke="url(#spark)" filter="url(#glow)">${lines(measured)}</g>
<g class="spark" ${strokes} stroke="url(#spark)">${lines(measured)}</g>
</svg>\n`,
);
