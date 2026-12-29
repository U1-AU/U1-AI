import { useEffect, useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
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
  const picker = useRef<HTMLInputElement>(null);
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
    </div>
  );
}
