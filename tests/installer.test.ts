import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('the Mac installer verifies the release checksum before it clears quarantine', () => {
  const script = read('scripts/install-release-app.sh');
  assert.match(script, /set -euo pipefail/);
  assert.match(script, /releases\/download\/\$\{TAG\}/);
  assert.match(script, /SHA256SUMS-\$\{ARCH\}\.txt/);
  const check = script.indexOf('does not match the release checksum');
  const clear = script.indexOf('xattr -dr com.apple.quarantine');
  assert.ok(check > 0 && clear > 0 && check < clear, 'quarantine is cleared only after the checksum matched');
  assert.doesNotMatch(script, /spctl\s+--master-disable/, 'never turns Gatekeeper off for the whole Mac');
  assert.match(script, /\$HOME\/Desktop\/U1 Ai/);
});

test('the double-click installer uses the release installer', () => {
  const command = read('Install U1 AI.command');
  assert.match(command, /scripts\/install-release-app\.sh/);
  assert.ok(fs.statSync(path.join(ROOT, 'Install U1 AI.command')).mode & 0o111, 'it stays executable');
});
