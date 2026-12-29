import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { MARK_SILHOUETTE, MARK_LINES } from '../src/lib/logo.ts';

const read = (path: string) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('Desktop loading, favicon and monochrome variants use the exact same solid ribbon', () => {
  const require = createRequire(import.meta.url);
  assert.equal(require('../electron/brand.cjs'), MARK_SILHOUETTE);
  assert.ok(read('public/u1-mark.svg').includes(`d="${MARK_SILHOUETTE}"`));
  assert.ok(read('public/u1-monochrome.svg').includes(`d="${MARK_SILHOUETTE}"`));
  for (const line of MARK_LINES) assert.ok(read('public/u1-logo.svg').includes(`d="${line}"`));
  assert.ok(MARK_SILHOUETTE.endsWith('Z'));
});
test('Native menu templates have correct standard and Retina dimensions', () => {
  for (const [name, size] of [['menubarTemplate.png', 18], ['menubarTemplate@2x.png', 36]] as const) {
    const png = readFileSync(new URL('../electron/' + name, import.meta.url));
    assert.equal(png.subarray(1, 4).toString(), 'PNG');
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
    assert.equal(png[25], 6); // RGBA
  }
});
test('The startup mark no longer overlays the usable app', () => {
  assert.ok(!read('src/main.tsx').includes('OpeningLogo'));
  assert.ok(!read('src/live.css').includes('.opening canvas'));
  assert.ok(read('src/live.css').includes('prefers-reduced-motion: reduce'));
});
