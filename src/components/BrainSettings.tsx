import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ArrowLeftRight, Download, Library, RefreshCw, Sparkles, Upload, Wand2 } from 'lucide-react';
import type { AppSettings } from '../../shared/types';
import { Card, Note, Switch } from './settings/kit';
import { BrainCard, BrainGrid, BrainHero, BrainMaker, formatTimestamp, type BrainDraft, type BrainLearningView, type BrainProfileView } from './settings/BrainParts';

interface BrainOverviewResponse {
  activeId: string;
  profiles: BrainProfileView[];
  presets: BrainProfileView[];
  learning: BrainLearningView;
}

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export function BrainSettings({
  settings,
  onUpdate,
}: {
  settings: AppSettings;
  onUpdate: (patch: Partial<AppSettings>) => Promise<void>;
}) {
  const [overview, setOverview] = useState<BrainOverviewResponse | null>(null);
  const [busy, setBusy] = useState('');
  const [statusNote, setStatusNote] = useState('');
  const [error, setError] = useState('');

  // The form that makes a brain
  const [draft, setDraft] = useState<BrainDraft>({ name: '', description: '', chatbotModel: settings.defaultModel || 'gemma3:12b', codingModel: 'qwen2.5-coder:14b', systemInstructions: '' });
  const { name, description, chatbotModel, codingModel, systemInstructions } = draft;

  const importInputRef = useRef<HTMLInputElement>(null);
  const syncFileInputRef = useRef<HTMLInputElement>(null);

  const loadOverview = useCallback(async () => {
    try {
      const res = await fetch('/api/brain/profiles');
      if (!res.ok) throw new Error(`Failed to load brains (HTTP ${res.status})`);
      const data = (await res.json()) as BrainOverviewResponse;
      setOverview(data);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const runAction = async (label: string, task: () => Promise<void>) => {
    setBusy(label);
    setError('');
    setStatusNote('');
    try {
      await task();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy('');
    }
  };

  const applyOverviewAndSettings = async (
    data: BrainOverviewResponse & { profile?: BrainProfileView },
    syncSettings = false,
  ) => {
    setOverview({
      activeId: data.activeId,
      profiles: data.profiles,
      presets: data.presets,
      learning: data.learning,
    });
    if (syncSettings && data.profile) {
      await onUpdate({
        autoSwitchModels: data.profile.autoSwitchModels,
        dailyChecks: data.profile.selfImprove,
        defaultModel: data.profile.chatbotModel,
        systemPrompt: data.profile.systemInstructions,
        temperature: data.profile.temperature,
      });
    }
  };

  const handleBuildAndActivate = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !systemInstructions.trim()) return;
    void runAction('build', async () => {
      const res = await fetch('/api/brain/profiles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          chatbotModel: chatbotModel.trim() || 'gemma3:12b',
          codingModel: codingModel.trim() || 'qwen2.5-coder:14b',
          systemInstructions: systemInstructions.trim(),
          autoSwitchModels: settings.autoSwitchModels !== false,
          selfImprove: Boolean(settings.dailyChecks),
          temperature: settings.temperature ?? 0.4,
          activate: true,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as BrainOverviewResponse & {
        profile?: BrainProfileView;
        error?: string;
      };
      if (!res.ok) throw new Error(payload.error ?? 'Could not make the brain.');
      await applyOverviewAndSettings(payload, true);
      setDraft((now) => ({ ...now, name: '', description: '', systemInstructions: '' }));
      setStatusNote(`Made "${payload.profile?.name ?? 'your brain'}" and switched to it.`);
    });
  };

  const handleActivate = (id: string) =>
    runAction(`activate:${id}`, async () => {
      const res = await fetch(`/api/brain/profiles/${encodeURIComponent(id)}/activate`, {
        method: 'POST',
      });
      const payload = (await res.json().catch(() => ({}))) as BrainOverviewResponse & {
        profile?: BrainProfileView;
        error?: string;
      };
      if (!res.ok) throw new Error(payload.error ?? 'Could not switch to that brain.');
      await applyOverviewAndSettings(payload, true);
      setStatusNote(`Now using "${payload.profile?.name ?? id}".`);
    });

  const handleDelete = (id: string) =>
    runAction(`delete:${id}`, async () => {
      const res = await fetch(`/api/brain/profiles/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const payload = (await res.json().catch(() => ({}))) as BrainOverviewResponse & {
        error?: string;
      };
      if (!res.ok) throw new Error(payload.error ?? 'Could not delete the brain.');
      await applyOverviewAndSettings(payload, false);
      setStatusNote('Brain deleted.');
    });

  const handleDownload = (id: string) =>
    runAction('download', async () => {
      const res = await fetch(`/api/brain/profiles/${encodeURIComponent(id)}/export`);
      if (!res.ok) {
        const problem = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(problem.error ?? 'Could not export the brain.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${id}.u1brain.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setStatusNote('Brain exported. Your keys were left out.');
    });

  const handleImportFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    void runAction('import', async () => {
      const rawJson = await file.text();
      const res = await fetch('/api/brain/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawJson, activate: true }),
      });
      const payload = (await res.json().catch(() => ({}))) as BrainOverviewResponse & {
        profile?: BrainProfileView;
        error?: string;
      };
      if (!res.ok) throw new Error(payload.error ?? 'Could not import that file.');
      await applyOverviewAndSettings(payload, true);
      setStatusNote(`Imported "${payload.profile?.name ?? file.name}" and switched to it.`);
    });
  };

  const handleSync = (remoteBundle?: string) =>
    runAction('sync', async () => {
      const activeId = overview?.activeId;
      const res = await fetch('/api/brain/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(activeId ? { id: activeId } : {}),
          ...(remoteBundle ? { remoteBundle } : {}),
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as BrainOverviewResponse & {
        profile?: BrainProfileView;
        mergedChanges?: string[];
        syncedAt?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(payload.error ?? 'Could not sync the brain.');
      await applyOverviewAndSettings(payload, false);
      const summary = payload.mergedChanges?.join(', ') || 'nothing new';
      setStatusNote(`Synced ${formatTimestamp(payload.syncedAt)}: ${summary}`);
    });

  const handleSyncFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    void file.text().then((text) => handleSync(text));
  };

  const activeBrain =
    overview?.profiles.find((p) => p.id === overview.activeId) ?? overview?.presets[0] ?? null;
  const presetIds = new Set((overview?.presets ?? []).map((p) => p.id));
  const customBrains = (overview?.profiles ?? []).filter((p) => !presetIds.has(p.id));
  const learning = overview?.learning;

  const busyNow = Boolean(busy);

  return (
    <>
      <Card className="st-brain-card">
        <BrainHero brain={activeBrain} fallbackModel={settings.defaultModel} learning={learning} />
        {statusNote && <Note tone="good" role="status">{statusNote}</Note>}
        {error && <Note tone="bad" role="alert">{error}</Note>}
      </Card>

      <Card title="How it works" icon={Sparkles}>
        <Switch
          label="Switch between chat and code by itself"
          hint="Everyday questions go to your chat model. Work on your project goes to your best coding model."
          checked={settings.autoSwitchModels !== false}
          onChange={(on) => void onUpdate({ autoSwitchModels: on })}
        />
        <Switch
          label="Keep getting better"
          hint="Learns from your thumbs up, the edits you keep and tests that pass, so it picks the models that work best for you."
          checked={Boolean(settings.dailyChecks)}
          onChange={(on) => void onUpdate({ dailyChecks: on })}
        />
      </Card>

      <Card title="Ready-made brains" icon={Library}>
        <Note>Start from one tuned for everyday chat, deep research, quick answers on a laptop or building whole apps.</Note>
        <BrainGrid>
          {(overview?.presets ?? []).map((preset) => (
            <BrainCard key={preset.id} brain={preset} active={overview?.activeId === preset.id} busy={busyNow} useWords="Use this brain" onUse={() => void handleActivate(preset.id)} onExport={() => void handleDownload(preset.id)} />
          ))}
        </BrainGrid>
      </Card>

      {customBrains.length > 0 && (
        <Card title="Your brains">
          <BrainGrid>
            {customBrains.map((brain) => (
              <BrainCard key={brain.id} brain={brain} active={overview?.activeId === brain.id} busy={busyNow} useWords="Use" onUse={() => void handleActivate(brain.id)} onExport={() => void handleDownload(brain.id)} onDelete={() => void handleDelete(brain.id)} />
            ))}
          </BrainGrid>
        </Card>
      )}

      <Card title="Make your own brain" icon={Wand2}>
        <Note>Pick a model for chatting, a model for coding, and tell it how to behave.</Note>
        <BrainMaker draft={draft} onDraft={setDraft} onSubmit={handleBuildAndActivate} busy={busyNow} making={busy === 'build'} />
      </Card>

      <Card title="Move your brain to another computer" icon={ArrowLeftRight}>
        <Note>Export your brain as a file to import on another computer. Keys are never included. You can also import a brain someone shared, or keep two computers in step.</Note>
        <div className="st-actions">
          <button type="button" className="btn" disabled={busyNow || !activeBrain} onClick={() => activeBrain && void handleDownload(activeBrain.id)}>
            <Download aria-hidden="true" /> {busy === 'download' ? 'Exporting…' : 'Export brain'}
          </button>
          <button type="button" className="btn quiet" disabled={busyNow} onClick={() => importInputRef.current?.click()}>
            <Upload aria-hidden="true" /> {busy === 'import' ? 'Importing…' : 'Import a brain'}
          </button>
          <button type="button" className="btn quiet" disabled={busyNow || !activeBrain} onClick={() => void handleSync()}>
            <RefreshCw aria-hidden="true" /> {busy === 'sync' ? 'Syncing…' : 'Sync now'}
          </button>
          <button type="button" className="btn quiet" disabled={busyNow || !activeBrain} onClick={() => syncFileInputRef.current?.click()}>
            Merge from a file
          </button>
          <input ref={importInputRef} type="file" hidden accept=".json,.u1brain.json" aria-label="Import a brain" onChange={handleImportFile} />
          <input ref={syncFileInputRef} type="file" hidden accept=".json,.u1brain.json" aria-label="Merge from a file" onChange={handleSyncFile} />
        </div>
      </Card>
    </>
  );
}
