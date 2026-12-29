# Credential preservation increment (AUD-03)

## Findings

The original `SecretFile.write` only rejected an existing encrypted key file if a configured key holder was unavailable. A restored/moved file without a holder could be replaced in plaintext; a different valid key could also be used to replace ciphertext even though it could not decrypt the existing file. An unreadable or malformed file could be overwritten.

## Change

Require existing encrypted credential bytes to decrypt before any replacement. Fail without writing on unavailable/wrong keys and unreadable existing data. Reset an incorrect cached key so the holder can retry after recovery. Keep private-file fallback for a new profile and existing plaintext migration; full credential-storage visibility and encrypted-by-default backups are still pending.

## Verification

Seven credential-focused cases from `tests/secrets.test.ts` executed locally on Node 26.15.1, macOS x64, directly importing the production `server/secrets.ts` code (without unrelated tests requiring npm dependencies). 7 passed, 0 failed, including three regressions: missing key, wrong key then recovery, malformed existing file. Fixtures are synthetic, no actual credentials or Keychain data were read. Full project CI and packaged launch are still required.

Rollback: revert this increment's commit before release. No credential format or data migration is introduced.
