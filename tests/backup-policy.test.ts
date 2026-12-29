import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backupPassword, BackupPolicyError } from '../server/backupPolicy.ts';

test('Export requires a nonblank password or explicit plaintext consent', () => {
  for (const options of [undefined, null, [], {}, { password: '' }, { password: '   ' }, { password: 123 }, { password: 'x'.repeat(201) }, { allowUnencrypted: false }, { allowUnencrypted: 'true' }, { allowUnencrypted: 1 }, { password: 'secret', allowUnencrypted: true }]) {
    assert.throws(() => backupPassword(options), BackupPolicyError);
  }
});

test('Encryption preserves password exactly; explicit opt-out is supported', () => {
  assert.equal(backupPassword({ password: ' pässword ' }), ' pässword ');
  assert.equal(backupPassword({ password: 'x'.repeat(200) }), 'x'.repeat(200));
  assert.equal(backupPassword({ allowUnencrypted: true }), undefined);
});
