import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { applyFileWrite, previewFileDelete, readWorkspaceFile, resolveSafePath } from '../server/workspace.js';

function fixture(t: test.TestContext) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'u1-canonical-root-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test('safe-looking symlink names cannot read or preview deleting protected files', (t) => {
  const root = fixture(t);
  fs.writeFileSync(path.join(root, '.env'), 'SYNTHETIC_SECRET=not-real');
  fs.mkdirSync(path.join(root, '.git'));
  fs.writeFileSync(path.join(root, '.git', 'config'), 'SYNTHETIC_GIT_CONFIG');
  fs.symlinkSync('.env', path.join(root, 'notes.md'));
  fs.symlinkSync('.git/config', path.join(root, 'settings.md'));
  assert.throws(() => readWorkspaceFile(root, 'notes.md'), /sensitive/i);
  assert.throws(() => previewFileDelete(root, 'settings.md'), /\.git/i);
});

test('safe-looking directory aliases cannot create missing files in protected destinations', (t) => {
  const root = fixture(t);
  fs.mkdirSync(path.join(root, '.aws'));
  fs.mkdirSync(path.join(root, '.git'));
  fs.symlinkSync('.aws', path.join(root, 'docs'));
  fs.symlinkSync('.git', path.join(root, 'meta'));
  assert.throws(() => resolveSafePath(root, 'docs/new.txt', { allowMissing: true }), /sensitive/i);
  assert.throws(() => resolveSafePath(root, 'meta/config', { allowMissing: true }), /\.git/i);
});

test('a dangling file alias cannot cause a write outside the workspace', (t) => {
  const root = fixture(t);
  const outside = fixture(t);
  const destination = path.join(outside, 'synthetic.txt');
  fs.symlinkSync(destination, path.join(root, 'draft.txt'));
  assert.throws(() => applyFileWrite(root, 'draft.txt', 'SYNTHETIC'), /symlink/i);
  assert.equal(fs.existsSync(destination), false);
});

test('legitimate canonical paths and explicit allowSensitive behavior remain valid', (t) => {
  const root = fixture(t);
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'hello.txt'), 'Hello');
  fs.writeFileSync(path.join(root, '.env'), 'SYNTHETIC');
  fs.mkdirSync(path.join(root, '.git'));
  fs.writeFileSync(path.join(root, '.git', 'config'), 'SYNTHETIC');
  fs.symlinkSync('src', path.join(root, 'alias'));
  fs.symlinkSync('.env', path.join(root, 'config.txt'));
  fs.symlinkSync('.git/config', path.join(root, 'meta.txt'));
  assert.equal(readWorkspaceFile(root, 'alias/hello.txt').content, 'Hello');
  assert.equal(resolveSafePath(root, 'alias/new.txt', { allowMissing: true }).absPath, path.join(root, 'src', 'new.txt'));
  assert.equal(resolveSafePath(root, 'config.txt', { allowSensitive: true }).absPath, path.join(root, '.env'));
  assert.throws(() => resolveSafePath(root, 'meta.txt', { allowSensitive: true }), /\.git/i);
});
