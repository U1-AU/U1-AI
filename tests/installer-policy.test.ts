import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, realpath, rm, symlink, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../install-app.sh', import.meta.url));
const run = (...args: string[]) => spawnSync('/bin/bash', [script, ...args], { encoding: 'utf8' });
const refused = (args: string[], reason: RegExp) => {
  const result = run(...args);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, reason);
  assert.doesNotMatch(result.stdout, /Building latest|Downloading Electron/);
};

test('desktop staging is explicit and argument errors stop before packaging', () => {
  assert.equal(run('--help').status, 0);
  refused(['--stage'], /--stage requires --dest/);
  refused(['--dest'], /--dest requires a path/);
  refused(['--electron-zip'], /--electron-zip requires a file/);
  refused(['--not-a-real-option'], /Unknown argument/);
  refused(['--stage', '--dest', 'U1 Ai.app'], /absolute U1 Ai.app/);
});

test('destination symlinks and pre-existing staged apps are refused without changing the target', async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'u1-installer-policy-'));
  try {
    const sentinel = join(root, 'external');
    await mkdir(sentinel);
    const marker = join(sentinel, 'keep');
    await writeFile(marker, 'untouched');
    const linkedBundle = join(root, 'U1 Ai.app');
    await symlink(sentinel, linkedBundle);
    refused(['--stage', '--dest', linkedBundle], /must not be symlinks/);
    refused(['--dest', linkedBundle], /must not be symlinks/);
    await rm(linkedBundle);
    const linkedParent = join(root, 'linked-parent');
    await symlink(sentinel, linkedParent);
    refused(['--stage', '--dest', join(linkedParent, 'U1 Ai.app')], /must not be symlinks/);
    await mkdir(linkedBundle);
    refused(['--stage', '--dest', linkedBundle], /Stage destination already exists/);
    refused(['--dest', linkedBundle], /not a U1 AI bundle/);
    assert.equal(await readFile(marker, 'utf8'), 'untouched');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('destination checks reject unrelated names, missing parents and non-directories', async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'u1-installer-policy-'));
  try {
    refused(['--stage', '--dest', join(root, 'Another.app')], /absolute U1 Ai.app/);
    refused(['--stage', '--dest', join(root, 'missing', 'U1 Ai.app')], /parent must already exist/);
    const destination = join(root, 'U1 Ai.app');
    await writeFile(destination, 'keep me');
    refused(['--stage', '--dest', destination], /not an app directory/);
    assert.equal(await readFile(destination, 'utf8'), 'keep me');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
