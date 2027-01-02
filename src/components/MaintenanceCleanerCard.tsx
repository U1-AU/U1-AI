import { useState } from 'react';
import { HardDrive } from 'lucide-react';
import { Card, Note, Actions } from './settings/kit';
import { sure } from './Sure';

type Preview = { id: string | null; files: number; bytes: number };
async function request<T>(url: string, body?: object): Promise<T> {
  const res = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Maintenance check failed.');
  return data as T;
}

export function MaintenanceCleanerCard() {
  const [preview, setPreview] = useState<Preview>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const scan = async () => {
    setBusy(true); setMessage(''); setError(''); setPreview(undefined);
    try { setPreview(await request<Preview>('/api/upkeep/cleanup/preview')); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };
  const clean = async () => {
    const id = preview?.id;
    if (!id || !await sure('Remove reviewed diagnostic duplicates?', 'Remove duplicates', 'Only the exact reviewed, redundant U1 benchmark staging files will be removed. The completed report and everything else are retained.')) return;
    setBusy(true); setError(''); setPreview(undefined);
    try {
      const result = await request<{removed: number; bytes: number; skipped: number}>('/api/upkeep/cleanup/apply', { id, confirmed: true });
      setMessage(`Removed ${result.removed} duplicate staging file(s), freeing ${result.bytes.toLocaleString()} bytes.${result.skipped ? ` ${result.skipped} changed or unsafe file(s) were left untouched or retained for review.` : ''}`);
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };
  return <Card title="Safe cleanup" icon={HardDrive}>
    <Note>Checks for stale duplicate first-launch benchmark staging files only. No chats, models, downloads, backups, settings or other files are cleaned. Nothing is removed until you review and confirm.</Note>
    {preview && <Note role="status">{preview.files ? `${preview.files} redundant file(s), ${preview.bytes.toLocaleString()} bytes available. Preview expires in five minutes.` : 'No verified redundant staging files were found.'}</Note>}
    {message && <Note role="status">{message}</Note>}
    {error && <Note role="alert" tone="bad">{error}</Note>}
    <Actions><button className="btn" type="button" disabled={busy} onClick={() => void scan()}>{busy ? 'Working…' : 'Preview cleanup'}</button>
      <button className="btn primary" type="button" disabled={busy || !preview?.id} onClick={() => void clean()}>Review and remove</button></Actions>
  </Card>;
}
