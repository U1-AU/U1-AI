/** Validate export consent before reading any account data. */
export class BackupPolicyError extends Error {}

export function backupPassword(input: unknown): string | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new BackupPolicyError('Enter a backup password to encrypt your file.');
  }
  const { password, allowUnencrypted } = input as Record<string, unknown>;
  if (allowUnencrypted !== undefined && allowUnencrypted !== true) {
    throw new BackupPolicyError('Unencrypted exports require explicit consent.');
  }
  if (allowUnencrypted === true) {
    if (password !== undefined) throw new BackupPolicyError('Choose either encryption or an unencrypted export.');
    return undefined;
  }
  if (typeof password !== 'string' || !password.trim() || password.length > 200) {
    throw new BackupPolicyError('Enter a backup password (1–200 characters) to encrypt your file.');
  }
  return password;
}
