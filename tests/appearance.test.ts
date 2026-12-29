import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contrastRatio, effectiveContrast, effectiveMotion, visualMode } from '../src/lib/appearancePolicy.ts';

test('System accessibility preferences are never overridden by app defaults', () => {
  assert.equal(effectiveMotion(false, true), true);
  assert.equal(effectiveMotion(true, false), true);
  assert.equal(effectiveMotion(undefined, false), false);
  assert.equal(effectiveContrast(false, true), true);
  assert.equal(effectiveContrast(true, false), true);
});
test('Only a visible intersecting animated visual has a recurring frame loop', () => {
  for (const reduced of [false, true]) {
    assert.equal(visualMode(false, true, reduced), 'hidden');
    assert.equal(visualMode(true, false, reduced), 'hidden');
  }
  assert.equal(visualMode(true, true, true), 'static');
  assert.equal(visualMode(true, true, false), 'animated');
});
test('High contrast tokens meet 4.5:1 on each semantic surface and boundaries meet 3:1', () => {
  const css = readFileSync(new URL('../src/shell.css', import.meta.url), 'utf8');
  const dark = css.match(/:root\[data-high-contrast='true'\]\s*\{([^}]+)\}/)?.[1] ?? '';
  const light = css.match(/:root\[data-theme='light'\]\[data-high-contrast='true'\]\s*\{([^}]+)\}/)?.[1] ?? '';
  for (const [declaration, surfaces] of [[dark, ['#181818', '#1f1f1f', '#262626']], [light, ['#ffffff', '#f6f6f6', '#ebebeb']]] as const) {
    for (const token of ['text', 'text-2', 'text-3', 'muted', 'good', 'bad', 'warn', 'line', 'line-strong']) {
      const color = declaration.match(new RegExp('--' + token + ': (#[0-9a-f]{6});'))?.[1];
      assert.ok(color, token);
      for (const surface of surfaces) assert.ok(contrastRatio(color, surface) >= (token.startsWith('line') ? 3 : 4.5), token + ' on ' + surface);
    }
  }
});
