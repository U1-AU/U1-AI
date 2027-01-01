import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { installEmergencyHalt } from '../server/emergencyHalt.ts';
import { evaluateMediaPrivacyPolicy } from '../server/ecosystemResilience.ts';
import { seatbeltProfile } from '../server/sandbox.ts';
import { containIncident } from '../server/securitySuite.ts';
import { EmergencyStopController, getTrustCenterStatus } from '../server/trustCenter.ts';

// Wave 16: independent acceptance checks for more P0 requirements. Test names start with the IDs they verify.

const scratch = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'u1-p0-16-')));

test('U1-0123 the command sandbox only lets a command write inside its project and temp folder', () => {
  const root = scratch();
  const temp = scratch();
  const data = scratch();
  const home = scratch();
  const profile = seatbeltProfile({ root, tempDir: temp, dataDir: data, network: false, ownPort: 4321, home });
  assert.match(profile, /\(deny file-write\*\)/, 'writes are denied by default');
  assert.ok(profile.includes(`(allow file-write* (subpath "${root}") (subpath "${temp}"))`), 'only the project and temp are writable');
  assert.ok(profile.includes(`(subpath "${data}")`), "U1's own data folder is hidden from commands");
  assert.ok(profile.includes(`(subpath "${path.join(root, '.git', 'hooks')}")`), 'git hooks cannot be planted');
  assert.match(profile, /\(deny network\*\)/, 'an offline command has no network');
});

test('U1-0123 U1-0124 commands cannot read keys, browser data or the Keychain, and cannot call U1 itself', () => {
  const home = scratch();
  const profile = seatbeltProfile({ root: scratch(), tempDir: scratch(), dataDir: scratch(), network: true, ownPort: 4321, home });
  for (const secret of ['.ssh', '.aws', '.npmrc', '.git-credentials', 'Library/Keychains', 'Library/Application Support/Google/Chrome', 'Library/Messages']) {
    assert.ok(profile.includes(`(subpath "${path.join(home, secret)}")`), `${secret} is unreadable`);
  }
  assert.match(profile, /\(deny process-exec \(literal "\/usr\/bin\/security"\)\)/);
  assert.match(profile, /\(deny network-outbound \(remote ip "\*:4321"\)\)/, "a networked command still cannot reach U1's own port");
});

test('U1-0125 commands cannot drive the mouse, keyboard, screen or other apps', () => {
  const profile = seatbeltProfile({ root: scratch(), tempDir: scratch(), dataDir: scratch(), network: false, ownPort: 4321, home: scratch() });
  assert.match(profile, /\(deny appleevent-send\)/);
  assert.ok(profile.includes("windowserver"), "the window server is denied");
  assert.match(profile, /IOHIDEventServiceUserClient/);
});

test('U1-0140 incident containment redacts secrets, records a digest and halts running work', () => {
  const controller = new EmergencyStopController({ codeGenerator: () => 'ESTOP-INC' });
  let halted = 0;
  installEmergencyHalt(controller, { stopTurns: () => { halted += 1; }, stopJobs: () => {}, stopCommands: () => {} });
  const key = ['ghp_', 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'].join('');
  const bundle = containIncident(
    { reason: `token ${key} leaked in agent output`, rawIndicators: [`curl -H "Authorization: token ${key}"`], severity: 'critical' },
    controller,
  );
  assert.equal(controller.isEngaged(), true);
  assert.equal(halted, 1, 'containment stops the work that is running');
  assert.ok(!JSON.stringify(bundle).includes(key), 'the forensic bundle holds no secret');
  assert.equal(bundle.redactedSecretsCount, 2);
  assert.match(bundle.bundleSha256, /^[0-9a-f]{64}$/);
  assert.throws(() => containIncident({ reason: '  ' }, controller), /non-empty reason/);
});

test('U1-0142 the security centre reports the real emergency stop state', () => {
  const controller = new EmergencyStopController({ codeGenerator: () => 'ESTOP-SC' });
  assert.equal(getTrustCenterStatus(controller).emergencyStop.engaged, false);
  controller.engage('test', 'tester');
  assert.equal(getTrustCenterStatus(controller).emergencyStop.engaged, true);
  controller.release('tester', 'ESTOP-SC');
  assert.equal(getTrustCenterStatus(controller).emergencyStop.engaged, false);
});

test('U1-0136 U1-0137 media with faces or voices needs consent, and nothing leaves a local-only project', () => {
  const base = { containsBiometrics: false, explicitBiometricConsent: false, stripExifMetadata: true, destinationIsCloud: false, localOnlyProject: false };
  assert.equal(evaluateMediaPrivacyPolicy(base).allowed, true);
  assert.equal(evaluateMediaPrivacyPolicy({ ...base, containsBiometrics: true }).allowed, false);
  assert.equal(evaluateMediaPrivacyPolicy({ ...base, containsBiometrics: true, explicitBiometricConsent: true }).allowed, true);
  assert.equal(evaluateMediaPrivacyPolicy({ ...base, destinationIsCloud: true, localOnlyProject: true }).allowed, false);
  assert.equal(evaluateMediaPrivacyPolicy({ ...base, destinationIsCloud: true, stripExifMetadata: false }).allowed, false);
});
