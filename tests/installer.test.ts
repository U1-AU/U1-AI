import { spawnSync } from 'node:child_process';
import os from 'node:os';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('the Mac installer verifies the staged bundle before replacing an app and preserves quarantine', () => {
  const script = read('scripts/install-release-app.sh');
  assert.match(script, /set -euo pipefail/);
  assert.match(script, /TAG="\$\{U1_RELEASE_TAG:-latest\}"/);
  assert.match(script, /releases\/download\/\$\{TAG\}/);
  assert.doesNotMatch(script, /releases\/latest\/download/);
  assert.match(script, /SHA256SUMS-\$\{ARCH\}\.txt/);
  const check = script.indexOf('does not match the release checksum');
  const verify = script.indexOf('codesign --verify --deep --strict');
  const replace = script.indexOf('mv "$DEST" "$OLD"');
  assert.ok(check > 0 && verify > check && replace > verify);
  assert.match(script, /trap restore EXIT/);
  assert.match(script, /mv "\$OLD" "\$DEST"/);
  assert.doesNotMatch(script, /xattr|rm -rf "\$DEST"/);
  assert.doesNotMatch(script, /spctl\s+--master-disable/, 'never turns Gatekeeper off for the whole Mac');
  assert.match(script, /\$HOME\/Desktop\/U1 Ai/);
});

test('the double-click installer uses the release installer', () => {
  const command = read('Install U1 AI.command');
  assert.match(command, /scripts\/install-release-app\.sh/);
  assert.ok(fs.statSync(path.join(ROOT, 'Install U1 AI.command')).mode & 0o111, 'it stays executable');
});

test('simulated Mac install preserves the current app across verification and replacement failures', { skip: process.platform === 'win32' }, (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-install-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const apps = path.join(home, 'Applications');
  const dest = path.join(apps, 'U1 Ai.app');
  const desktop = path.join(home, 'Desktop');
  fs.mkdirSync(dest, { recursive: true });
  fs.mkdirSync(desktop);
  const data = path.join(home, 'Library', 'Application Support', 'Aether', 'data');
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(path.join(data, 'settings.json'), 'synthetic original settings');
  fs.writeFileSync(path.join(dest, 'version'), 'old');
  fs.writeFileSync(path.join(desktop, 'U1 Ai'), 'user document');
  const stub = (name: string, script: string) => fs.writeFileSync(path.join(home, name), '#!/bin/bash\nset -eu\n' + script + '\n', { mode: 0o755 });
  stub('uname', 'if [[ "$1" == "-s" ]]; then echo Darwin; else echo x86_64; fi');
  stub('curl', 'matched=0; for arg in "$@"; do if [[ "$arg" == "https://github.com/U1-AU/U1-AI/releases/download/$EXPECTED_TAG/"* ]]; then matched=1; fi; done; [[ "$matched" == 1 ]]; echo "mock U1-Ai-macos-x64.zip" > "${!#}"');
  stub('shasum', 'echo "mock file"');
  stub('ditto', 'if [[ "$1" == "-x" ]]; then mkdir -p "$4/U1 Ai.app"; echo new > "$4/U1 Ai.app/version"; else cp -R "$1" "$2"; fi');
  stub('codesign', '[[ "$FAIL" != verify ]] && { [[ "$FAIL" != installed ]] || [[ "${!#}" == */.U1-install.*/* ]]; }');
  stub('plutil', 'echo local.aether.studio');
  stub('pgrep', 'exit 1');
  stub('open', 'exit 0');
  stub('mv', 'if [[ "$FAIL" == replace && "$1" == */.U1-install.*/U1* ]]; then exit 2; fi; exec /bin/mv "$@"');
  const run = (FAIL: string, U1_RELEASE_TAG = '') => spawnSync('bash', [path.join(ROOT, 'scripts/install-release-app.sh')], {
    env: { ...process.env, HOME: home, U1_INSTALL_DIR: apps, PATH: home + ':' + process.env.PATH, FAIL, U1_RELEASE_TAG, EXPECTED_TAG: U1_RELEASE_TAG || 'latest' },
    encoding: 'utf8',
  });
  for (const stage of ['verify', 'replace', 'installed']) {
    assert.notEqual(run(stage).status, 0);
    assert.equal(fs.readFileSync(path.join(dest, 'version'), 'utf8'), 'old');
  }
  const unsafe = path.join(data, 'external-link');
  fs.symlinkSync(path.join(desktop, 'U1 Ai'), unsafe);
  assert.notEqual(run('none').status, 0);
  assert.equal(fs.readFileSync(path.join(dest, 'version'), 'utf8'), 'old');
  assert.equal(fs.readFileSync(path.join(desktop, 'U1 Ai'), 'utf8'), 'user document');
  fs.unlinkSync(unsafe);
  const ok = run('none', 'v3.1.0');
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(fs.readFileSync(path.join(dest, 'version'), 'utf8').trim(), 'new');
  const backup = fs.readdirSync(apps).find(name => name.startsWith('U1 Ai previous '))!;
  assert.equal(fs.readFileSync(path.join(apps, backup, 'version'), 'utf8'), 'old');
  assert.equal(fs.readFileSync(path.join(desktop, 'U1 Ai'), 'utf8'), 'user document');
  assert.equal(fs.readFileSync(path.join(data, 'settings.json'), 'utf8'), 'synthetic original settings');
  const snapshots = path.join(home, 'Library', 'Application Support', 'Aether', 'Backups');
  const previous = fs.readdirSync(snapshots).filter(name => name.startsWith('release-install.'));
  assert.ok(previous.length > 0);
  for (const name of previous) assert.equal(fs.readFileSync(path.join(snapshots, name, 'data', 'settings.json'), 'utf8'), 'synthetic original settings');
});
