import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { paletteMetadata, visiblePaletteResults } from '../src/lib/paletteSearch.js';
import { scanPaletteFileNames, readPaletteFile, attachedPaletteRoot } from '../server/paletteFiles.js';

test('metadata matches project and uploaded reference names, not private text or connection secrets', () => {
  const projects = [
    { id: 'private', name: 'Finch studio', instructions: 'private instruction', localOnly: true, sources: [{ name: 'Brief.pdf', text: 'opaque source body' }] },
    { id: 'duplicate', name: 'Ambiguous A', instructions: '' },
    { id: 'duplicate', name: 'Ambiguous B', instructions: '' },
  ];
  const connectors = [
    { id: 'enabled', name: 'Team GitHub', enabled: true, createdAt: 0, url: 'https://example.invalid/secret-route', command: 'secret-command' },
    { id: 'disabled', name: 'Other GitHub', enabled: false, createdAt: 0 },
  ];
  const matches = (q: string) => paletteMetadata(q, projects, connectors);
  assert.deepEqual(matches('finch').map(i => i.kind), ['project', 'source']);
  assert.equal(matches('brief')[0].title, 'Brief.pdf');
  assert.equal(matches('brief')[0].localOnly, true);
  assert.deepEqual(matches('private instruction'), []);
  assert.deepEqual(matches('opaque source body'), []);
  assert.deepEqual(matches('ambiguous'), []);
  assert.equal(matches('github').length, 1);
  assert.equal(matches('github')[0].title, 'Team GitHub');
  assert.deepEqual(matches('secret-command'), []);
  assert.doesNotMatch(JSON.stringify(matches('github')), /secret|example.invalid/);
});

test('old async query, workspace or conversation results never remain selectable', () => {
  const response = { key: 'old', hits: [1] };
  assert.deepEqual(visiblePaletteResults('new', response), []);
  assert.deepEqual(visiblePaletteResults('old', response), [1]);
  assert.deepEqual(visiblePaletteResults('old', null), []);
});

test('attached folder authority is exact to the selected conversation, never another chat or arbitrary path', () => {
  assert.equal(attachedPaletteRoot('/chosen', '/chosen', undefined, undefined), '/chosen');
  assert.equal(attachedPaletteRoot('/one', '/other', 'one', { id: 'one', workspacePath: '/one' }), '/one');
  assert.throws(() => attachedPaletteRoot('/other', '/other', 'one', { id: 'one', workspacePath: '/one' }));
  assert.throws(() => attachedPaletteRoot('/one', '/one', 'missing', undefined));
  assert.throws(() => attachedPaletteRoot('/one', '/one', 'one', { id: 'other', workspacePath: '/one' }));
});

test('bounded filename search ignores hidden, sensitive, generated, symlink and multiply-linked paths', t => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'u1-palette-files-')));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-palette-outside-'));
  t.after(() => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true }); });
  for (const dir of ['src', '.hidden', 'node_modules', '.aws']) fs.mkdirSync(path.join(root, dir));
  fs.writeFileSync(path.join(root, 'src', 'report.txt'), 'Safe fixture text');
  fs.writeFileSync(path.join(root, '.env.report'), 'SYNTHETIC_SECRET');
  fs.writeFileSync(path.join(root, '.hidden', 'report.txt'), 'SYNTHETIC_SECRET');
  fs.writeFileSync(path.join(root, '.aws', 'report.txt'), 'SYNTHETIC_SECRET');
  fs.writeFileSync(path.join(root, 'node_modules', 'report.txt'), 'SYNTHETIC_SECRET');
  fs.writeFileSync(path.join(root, 'report.key'), 'SYNTHETIC_SECRET');
  fs.writeFileSync(path.join(outside, 'report.txt'), 'SYNTHETIC_SECRET');
  fs.linkSync(path.join(root, '.env.report'), path.join(root, 'hard-report.txt'));
  fs.symlinkSync(path.join(outside, 'report.txt'), path.join(root, 'link-report.txt'));
  fs.symlinkSync(outside, path.join(root, 'dir-alias'));
  assert.deepEqual(scanPaletteFileNames(root, 'report').paths, [path.join('src', 'report.txt')]);
  assert.equal(readPaletteFile(root, path.join('src', 'report.txt')).text, 'Safe fixture text');
  for (const rel of ['../report.txt', '.env.report', '.hidden/report.txt', '.aws/report.txt', 'report.key', 'hard-report.txt', 'link-report.txt', 'dir-alias/report.txt', 'node_modules/report.txt']) {
    assert.throws(() => readPaletteFile(root, rel), undefined, rel);
  }
  for (let i = 0; i < 20; i++) fs.writeFileSync(path.join(root, 'src', 'extra-' + i + '.txt'), 'fixture');
  assert.equal(scanPaletteFileNames(root, 'extra', {maxEntries: 3}).incomplete, true);
  fs.writeFileSync(path.join(root, 'huge.txt'), 'x'.repeat(60_000));
  const preview = readPaletteFile(root, 'huge.txt');
  assert.equal(preview.truncated, true);
  assert.ok(preview.text.length < 60_000);
  fs.writeFileSync(path.join(root, 'binary.txt'), Buffer.from([1, 0, 2]));
  assert.throws(() => readPaletteFile(root, 'binary.txt'), /binary/i);
});
