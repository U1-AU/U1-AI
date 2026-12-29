import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const script = fileURLToPath(new URL('../apply-update.sh', import.meta.url));
test('Missing native quit evidence refuses installation before changing the source', () => {
  const root = mkdtempSync(join(tmpdir(), 'u1-update-handoff-'));
  try {
    const source = join(root, 'source'), app = join(root, 'U1 Ai.app'), result = join(root, 'result');
    mkdirSync(source); mkdirSync(app);
    const git = (...args: string[]) => execFileSync('/usr/bin/git', ['-c', 'user.name=Test', '-c', 'user.email=test@localhost', ...args], { cwd: source, encoding: 'utf8' }).trim();
    git('init', '-q'); writeFileSync(join(source, 'data.txt'), 'first'); git('add', '.'); git('commit', '-qm', 'first');
    const before = git('rev-parse', 'HEAD');
    const output = spawnSync('/bin/bash', [script, source, before, result, 'app', app], { encoding: 'utf8', env: { ...process.env, HOME: root } });
    assert.equal(output.status, 0);
    assert.match(readFileSync(result, 'utf8'), /No verified native shutdown/);
    assert.equal(git('rev-parse', 'HEAD'), before);
    assert.equal(readFileSync(join(source, 'data.txt'), 'utf8'), 'first');
  } finally { rmSync(root, { recursive: true, force: true }); }
});
