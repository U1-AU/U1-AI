import { useEffect, useRef, useState } from 'react';
import { Download, Lock, Upload } from 'lucide-react';
import type { BackupState } from '../../shared/types';
import { sure } from './Sure';

const when = (time: number) => new Date(time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

/** Saves everything U1 keeps in one file, and puts such a file back. */
export function Backup() {
  const [state, setState] = useState<BackupState>({});
  const [password, setPassword] = useState('');
  const [file, setFile] = useState<File>();
  const [locked, setLocked] = useState(false);
  const [opening, setOpening] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [vaultPassphrase, setVaultPassphrase] = useState('');
  const [vaultBusy, setVaultBusy] = useState<'export' | 'import' | ''>('');
  const [vaultError, setVaultError] = useState('');
  const [vaultSuccess, setVaultSuccess] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const vaultPicker = useRef<HTMLInputElement>(null);
  const run = async (name: string, work: () => Promise<void>) => {
    setBusy(name);
    setError('');
    try {
      await work();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy('');
    }
  };
  const call = async (path: string, options: RequestInit = {}) => {
    const answer = await fetch(`/api/backup${path}`, options);
    if (answer.ok) return answer;
    const problem = (await answer.json().catch(() => ({}))) as { error?: string; locked?: boolean };
    if (problem.locked) setLocked(true);
    throw new Error(problem.error ?? 'That did not work. Try again.');
  };
  const update = async (path: string, options?: RequestInit) => setState((await (await call(path, options)).json()) as BackupState);
  useEffect(() => void update('').catch(() => {}), []);

  const save = (allowUnencrypted = false) =>
    run('save', async () => {
      const answer = await call('', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(allowUnencrypted ? { allowUnencrypted: true } : { password }) });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await answer.blob());
      link.download = `U1 AI ${new Date().toLocaleDateString('sv')}.u1backup`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      setPassword('');
    });
  const restore = (chosen: File, key: string) =>
    run('restore', async () => {
      await update('/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream', ...(key && { 'X-Backup-Password': encodeURIComponent(key) }) },
        body: chosen,
      });
      setFile(undefined);
      setLocked(false);
      setOpening('');
    });
  const choose = async (chosen: File) => {
    if (!(await sure('Put this backup in place?', 'Use this backup', 'It replaces your chats, settings, memories and pictures when U1 starts again. What you have now is kept, so you can go back. Only use a file that you made.'))) return;
    setFile(chosen);
    setLocked(false);
    await restore(chosen, '');
  };

  const exportVault = async () => {
    setVaultError('');
    setVaultSuccess('');
    if (vaultPassphrase.length < 8) {
      setVaultError('Passphrase must be at least 8 characters long.');
      return;
    }
    setVaultBusy('export');
    try {
      const response = await fetch('/api/backup/export-encrypted', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passphrase: vaultPassphrase }),
      });
      if (!response.ok) {
        const problem = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(problem.error ?? 'Could not export encrypted backup vault.');
      }
      const envelope = await response.json();
      const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `U1-AI-${new Date().toLocaleDateString('sv')}.u1vault.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      setVaultSuccess('Encrypted backup vault (.u1vault.json) downloaded.');
    } catch (failure) {
      setVaultError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setVaultBusy('');
    }
  };

  const importVault = async (chosen: File) => {
    setVaultError('');
    setVaultSuccess('');
    if (vaultPassphrase.length < 8) {
      setVaultError('Enter your vault passphrase (at least 8 characters) before restoring.');
      return;
    }
    if (!(await sure('Restore this encrypted vault?', 'Restore vault', 'It replaces your chats, settings, memories and pictures when U1 starts again. What you have now is kept, so you can go back.'))) return;
    setVaultBusy('import');
    try {
      let envelope: unknown;
      try {
        envelope = JSON.parse(await chosen.text());
      } catch {
        throw new Error('Selected file is not valid JSON (.u1vault.json).');
      }
      const response = await fetch('/api/backup/import-encrypted', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passphrase: vaultPassphrase, envelope }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        restored?: BackupState & { madeAt?: number; files?: string[] };
      };
      if (!response.ok || !data.ok) {
        throw new Error(data.error ?? 'Wrong passphrase or invalid encrypted vault.');
      }
      if (data.restored) {
        setState({ waiting: data.restored.waiting, before: data.restored.before });
      } else {
        await update('').catch(() => {});
      }
      setVaultPassphrase('');
      setVaultSuccess('Encrypted vault verified and staged. Quit and reopen U1 AI to apply the restored data.');
    } catch (failure) {
      setVaultError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setVaultBusy('');
    }
  };

  return (
    <div className="backup">
      <p className="muted">Backups include chats, settings, memories, study and practice data, studio files, analytics, spending history and pictures. API keys, sign-ins and paired phones are left out.</p>
      {state.waiting ? (
        <div className="backup-ready">
          <p>
            <b>Ready.</b> Quit U1 AI and open it again to use the data of {when(state.waiting)}.
          </p>
          <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => void run('cancel', () => update('/waiting', { method: 'DELETE' }))}>
            Keep what I have
          </button>
        </div>
      ) : (
        <>
          <form
            className="stack-form"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <label>
              Backup password (encrypted by default)
              <input type="password" autoComplete="new-password" required maxLength={200} value={password} onChange={(event) => setPassword(event.target.value)} />
            </label>
            <small>Keep this password safe. U1 cannot reset it or open the file without it.</small>
            <div className="form-actions">
              <button className="btn" disabled={Boolean(busy) || !password.trim()}>
                <Download /> {busy === 'save' ? 'Saving…' : 'Save encrypted backup'}
              </button>
              <button type="button" className="btn quiet" disabled={Boolean(busy)} onClick={() => picker.current?.click()}>
                <Upload /> {busy === 'restore' ? 'Reading…' : 'Use a backup'}
              </button>
            </div>
            <button
              type="button"
              className="link"
              disabled={Boolean(busy)}
              onClick={() => void sure('Export without encryption?', 'Export unencrypted', 'Anyone who obtains this file can read your backed-up data without a password. Only continue if you accept this risk.').then((yes) => yes ? save(true) : undefined)}
            >
              Export unencrypted…
            </button>
            <input
              ref={picker}
              type="file"
              hidden
              accept=".u1backup"
              aria-label="Backup file"
              onChange={(event) => {
                const chosen = event.target.files?.[0];
                event.target.value = '';
                if (chosen) void choose(chosen);
              }}
            />
          </form>
          {file && locked && (
            <form
              className="stack-form"
              onSubmit={(event) => {
                event.preventDefault();
                void restore(file, opening);
              }}
            >
              <label>
                Password of {file.name}
                <input autoFocus type="password" autoComplete="off" value={opening} onChange={(event) => setOpening(event.target.value)} />
              </label>
              <div className="form-actions">
                <button className="btn primary" disabled={Boolean(busy) || !opening}>
                  Open
                </button>
              </div>
            </form>
          )}
          {state.before && (
            <button
              type="button"
              className="link"
              disabled={Boolean(busy)}
              onClick={() => void sure('Go back to the data from before the last backup was used?', 'Go back', 'What you have now is kept, so you can change your mind.').then((yes) => (yes ? run('undo', () => update('/undo', { method: 'POST' })) : undefined))}
            >
              Go back to the data from before {when(state.before)}
            </button>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}

      <section className="stack-form" aria-labelledby="encrypted-vault-heading" style={{ marginTop: '1.5rem', paddingTop: '1.25rem', borderTop: '1px solid var(--border, rgba(255,255,255,0.12))' }}>
        <h3 id="encrypted-vault-heading" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
          <Lock size={16} /> Encrypted Backup Vault (AES-256-GCM)
        </h3>
        <p className="muted">Export or restore a portable, integrity-checked <code>.u1vault.json</code> vault encrypted with scrypt + AES-256-GCM.</p>
        <label>
          Vault passphrase (minimum 8 characters)
          <input
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={200}
            placeholder="Enter at least 8 characters"
            value={vaultPassphrase}
            onChange={(event) => {
              setVaultPassphrase(event.target.value);
              if (vaultError) setVaultError('');
            }}
          />
        </label>
        <div className="form-actions">
          <button
            type="button"
            className="btn"
            disabled={Boolean(vaultBusy) || vaultPassphrase.length < 8}
            onClick={() => void exportVault()}
          >
            <Download /> {vaultBusy === 'export' ? 'Encrypting…' : 'Download Encrypted .u1vault.json'}
          </button>
          <button
            type="button"
            className="btn quiet"
            disabled={Boolean(vaultBusy) || vaultPassphrase.length < 8}
            onClick={() => vaultPicker.current?.click()}
          >
            <Upload /> {vaultBusy === 'import' ? 'Restoring…' : 'Restore Encrypted Vault'}
          </button>
        </div>
        <input
          ref={vaultPicker}
          type="file"
          hidden
          accept=".u1vault.json,application/json"
          aria-label="Encrypted backup vault file"
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            event.target.value = '';
            if (chosen) void importVault(chosen);
          }}
        />
        {vaultSuccess && <p role="status">{vaultSuccess}</p>}
        {vaultError && <p role="alert">{vaultError}</p>}
      </section>
    </div>
  );
}
