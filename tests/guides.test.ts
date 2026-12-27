import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { guidesForModel, readGuides } from '../server/guides.js';

function project(t: test.TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'u1-guides-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(root, name, '..'), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

test('project instructions are read once, with the files they include', (t) => {
  const root = project(t, {
    'AGENTS.md': 'Use tabs.',
    'CLAUDE.md': 'Run the tests.\n@AGENTS.md\n- @docs/style.md\n```\n@docs/example.md\n```',
    'docs/style.md': 'Write short sentences.\n@../CLAUDE.md',
    'docs/example.md': 'Only an example.',
  });
  const guides = readGuides(root);
  assert.deepEqual(guides.map((guide) => guide.path), ['AGENTS.md', 'CLAUDE.md', join('docs', 'style.md')]);
  assert.match(guides[1].text, /^Run the tests\.\n```\n@docs\/example\.md/);
});

test('project instructions cannot bring in files from outside the folder, or keys', (t) => {
  const outside = project(t, { 'private.md': 'Private notes.' });
  const root = project(t, { 'CLAUDE.md': `Be brief.\n@../private.md\n@${join(outside, 'private.md')}\n@.env` });
  symlinkSync(join(outside, 'private.md'), join(root, 'AGENTS.md'));
  assert.deepEqual(readGuides(root).map((guide) => guide.path), ['CLAUDE.md']);
  assert.doesNotMatch(readGuides(root).map((guide) => guide.text).join(), /Private/);
});

test('long project instructions are cut fairly, and say so', () => {
  const text = guidesForModel(
    [
      { path: 'AGENTS.md', text: 'a'.repeat(9000) },
      { path: 'CLAUDE.md', text: 'Short.' },
    ],
    4000,
  );
  assert.match(text, /Short\./);
  assert.match(text, /The rest is not shown/);
  assert.ok(text.length < 4600);
  assert.equal(guidesForModel([], 4000), '');
});
