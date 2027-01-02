import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ArrowLeftRight, Download, Library, RefreshCw, Sparkles, Upload, Wand2 } from 'lucide-react';
import type { AppSettings, McpServerConfig } from '../../shared/types';
import { Card, Field, Note, Switch } from './settings/kit';
import { BrainSources } from './settings/BrainSources';
import { showSettingsPart } from './SettingsPart';
import { BrainCard, BrainGrid, BrainHero, BrainMaker, isBrainApplied, formatTimestamp, type BrainDraft, type BrainLearningView, type BrainProfileView } from './settings/BrainParts';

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
  connections = [],
  onOpenConnections,
}: {
  settings: AppSettings;
  connections?: McpServerConfig[];
  onOpenConnections?: () => void;
  onUpdate: (patch: Partial<AppSettings>) => Promise<void>;
}) {
  const [chosenId, setChosenId] = useState('');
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
      setChosenId(payload.profile?.id ?? '');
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
      setChosenId(id);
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
        body: JSON.stringify({ rawJson, activate: false }),
      });
      const payload = (await res.json().catch(() => ({}))) as BrainOverviewResponse & {
        profile?: BrainProfileView;
        error?: string;
      };
      if (!res.ok) throw new Error(payload.error ?? 'Could not import that file.');
      await applyOverviewAndSettings(payload, false);
      setChosenId(payload.profile?.id ?? "");
      setStatusNote(`Imported "${payload.profile?.name ?? file.name}". Review its instructions before using it.`);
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
  const nativeBrains = (overview?.profiles ?? []).filter((p) => overview?.presets.some((preset) => preset.id === p.id && preset.checksum === p.checksum));
  const nativeIds = new Set(nativeBrains.map((p) => p.id));
  const customBrains = (overview?.profiles ?? []).filter((p) => !nativeIds.has(p.id));
  const chosenBrain = overview?.profiles.find((p) => p.id === chosenId) ?? activeBrain;
  const learning = overview?.learning;
  const activeApplied = isBrainApplied(activeBrain, overview?.activeId, settings);
  const chosenApplied = isBrainApplied(chosenBrain, overview?.activeId, settings);

  const busyNow = Boolean(busy);

  return (
    <>
      <Card className="st-brain-card">
        <BrainHero brain={activeBrain} fallbackModel={settings.defaultModel} learning={learning} applied={activeApplied} />
        {statusNote && <Note tone="good" role="status">{statusNote}</Note>}
        {error && <Note tone="bad" role="alert">{error}</Note>}
      </Card>

      <Card title="How it works" icon={Sparkles}>
        <Switch
          label="Recommend switching between chat and code"
          hint="U1 can recommend a suitable model. Existing model approvals still apply."
          checked={settings.autoSwitchModels !== false}
          onChange={(on) => void onUpdate({ autoSwitchModels: on })}
        />
        <Switch
          label="Daily checks"
          hint="Enable routine maintenance checks. Feedback records model performance; it does not retrain model weights."
          checked={Boolean(settings.dailyChecks)}
          onChange={(on) => void onUpdate({ dailyChecks: on })}
        />
      </Card>

      <Card title="Ready-made brains" icon={Library}>
        <Note>Free native U1 brains are ready to use: they are instruction profiles, not additional models or downloaded knowledge. Choosing one does not install or switch models or enable paid services.</Note>
        <Field label="Choose a brain">
          <select className="st-select" value={chosenBrain?.id ?? ''} onChange={(event) => setChosenId(event.target.value)} disabled={busyNow || !overview}>
            <optgroup label="Free U1 native brains">
              {nativeBrains.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
            </optgroup>
            {customBrains.length > 0 && <optgroup label="Your custom brains">{customBrains.map((brain) => <option key={brain.id} value={brain.id}>{brain.name}</option>)}</optgroup>}
          </select>
        </Field>
        {chosenBrain && <>
          <Note>{chosenBrain.description || 'Your custom instruction profile.'}</Note>
          <details><summary>Review brain instructions</summary><p>{chosenBrain.systemInstructions}</p></details>
          {chosenBrain.id === overview?.activeId && !chosenApplied && <Note>Saved instructions or temperature differ from your current settings. Review the profile, then apply it when ready.</Note>}
          <button type="button" className="btn primary" disabled={busyNow || chosenApplied} onClick={() => void handleActivate(chosenBrain.id)}>{chosenApplied ? 'In use' : chosenBrain.id === overview?.activeId ? 'Apply reviewed brain' : 'Use this brain'}</button>
        </>}
      </Card>

      {customBrains.length > 0 && (
        <Card title="Your brains">
          <BrainGrid>
            {customBrains.map((brain) => (
              <BrainCard key={brain.id} brain={brain} active={isBrainApplied(brain, overview?.activeId, settings)} busy={busyNow} useWords="Use" onUse={() => void handleActivate(brain.id)} onExport={() => void handleDownload(brain.id)} onDelete={() => void handleDelete(brain.id)} />
            ))}
          </BrainGrid>
        </Card>
      )}

      <Card title="Make your own brain" icon={Wand2}>
        <Note>Build your own instructions for free. Add personal files and memories separately in Memory &amp; Context. Neither option trains model weights or changes your model.</Note>
        <button type="button" className="btn" onClick={() => showSettingsPart('Memory & Context')}>Add files and manage memory</button>
        <BrainMaker draft={draft} onDraft={setDraft} onSubmit={handleBuildAndActivate} busy={busyNow} making={busy === 'build'} />
      </Card>

      <BrainSources blocked={settings.blockOutside} connections={connections} onOpenConnections={onOpenConnections} />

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
