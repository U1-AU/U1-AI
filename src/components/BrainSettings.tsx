import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Brain, Check, Download, RefreshCw, Sparkles, Trash2, Upload } from 'lucide-react';
import type { AppSettings } from '../../shared/types';

interface BrainProfileView {
  id: string;
  name: string;
  description: string;
  version: string;
  createdAt: string;
  updatedAt: string;
  systemInstructions: string;
  chatbotModel: string;
  codingModel: string;
  autoSwitchModels: boolean;
  selfImprove: boolean;
  temperature: number;
  memoryRules: string[];
  tags: string[];
  syncedAt?: string;
  checksum: string;
}

interface BrainLearningView {
  totalRecordedTurns: number;
  modelsTracked: number;
  topChatbotModel: string | null;
  topCodingModel: string | null;
  selfImprovementActive: boolean;
}

interface BrainOverviewResponse {
  activeId: string;
  profiles: BrainProfileView[];
  presets: BrainProfileView[];
  learning: BrainLearningView;
}

const formatTimestamp = (iso?: string): string => {
  if (!iso) return 'never';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
};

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

  // Build a Brain form fields
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [chatbotModel, setChatbotModel] = useState(settings.defaultModel || 'gemma3:12b');
  const [codingModel, setCodingModel] = useState('qwen2.5-coder:14b');
  const [systemInstructions, setSystemInstructions] = useState('');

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
      setName('');
      setDescription('');
      setSystemInstructions('');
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
      const summary = payload.mergedChanges?.join(' · ') || 'nothing new';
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

  return (
    <div className="brain-settings">
      {/* Which brain is in use, and what it has learned */}
      <div className="setting">
        <span>
          <Brain size={15} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
          Brain in use: <strong>{activeBrain?.name ?? 'Everyday and coding'}</strong>
          <small>
            {activeBrain?.description ?? 'Moves between chatting and coding on its own.'}
          </small>
          <small className="muted">
            Chats with <code>{activeBrain?.chatbotModel ?? settings.defaultModel}</code> · Codes with{' '}
            <code>{activeBrain?.codingModel ?? 'qwen2.5-coder:14b'}</code> · Last synced{' '}
            {formatTimestamp(activeBrain?.syncedAt)}
          </small>
        </span>
      </div>

      <label className="setting">
        <span>
          Switch between chat and code by itself
          <small>
            Everyday questions go to your chat model. Work on your project goes to your best coding model.
          </small>
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={settings.autoSwitchModels !== false}
          onChange={(event) => void onUpdate({ autoSwitchModels: event.target.checked })}
        />
      </label>

      <label className="setting">
        <span>
          Keep getting better
          <small>
            Learns from your thumbs up, the edits you keep and tests that pass, so it picks the models that work best for you.
          </small>
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={Boolean(settings.dailyChecks)}
          onChange={(event) => void onUpdate({ dailyChecks: event.target.checked })}
        />
      </label>

      <div className="setting">
        <span>
          <Sparkles size={15} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
          What it has learned
          <small>
            Learned from <strong>{learning?.totalRecordedTurns ?? 0}</strong> replies across {learning?.modelsTracked ?? 0} models · Best for chat:{' '}
            <strong>{learning?.topChatbotModel ?? 'still learning'}</strong> · Best for coding:{' '}
            <strong>{learning?.topCodingModel ?? 'still learning'}</strong>
          </small>
        </span>
      </div>

      {/* Export, import or sync a brain */}
      <div className="setting">
        <span>
          Move your brain to another computer
          <small>
            Export your brain as a file you can import on another computer; keys are never included. You can also import a brain someone shared, or keep two computers in step.
          </small>
          <div className="form-actions" style={{ marginTop: 10 }}>
            <button
              type="button"
              className="btn"
              disabled={Boolean(busy) || !activeBrain}
              onClick={() => activeBrain && void handleDownload(activeBrain.id)}
            >
              <Download size={14} /> {busy === 'download' ? 'Exporting…' : 'Export brain'}
            </button>
            <button
              type="button"
              className="btn quiet"
              disabled={Boolean(busy)}
              onClick={() => importInputRef.current?.click()}
            >
              <Upload size={14} /> {busy === 'import' ? 'Importing…' : 'Import a brain'}
            </button>
            <button
              type="button"
              className="btn quiet"
              disabled={Boolean(busy) || !activeBrain}
              onClick={() => void handleSync()}
            >
              <RefreshCw size={14} /> {busy === 'sync' ? 'Syncing…' : 'Sync now'}
            </button>
            <button
              type="button"
              className="btn quiet"
              disabled={Boolean(busy) || !activeBrain}
              onClick={() => syncFileInputRef.current?.click()}
            >
              Merge from a file
            </button>
          </div>
          <input
            ref={importInputRef}
            type="file"
            accept=".json,.u1brain.json"
            style={{ display: 'none' }}
            aria-label="Import a brain"
            onChange={handleImportFile}
          />
          <input
            ref={syncFileInputRef}
            type="file"
            accept=".json,.u1brain.json"
            style={{ display: 'none' }}
            aria-label="Merge from a file"
            onChange={handleSyncFile}
          />
        </span>
      </div>

      {statusNote && (
        <p role="status" className="muted" style={{ margin: '6px 0 12px' }}>
          {statusNote}
        </p>
      )}
      {error && (
        <p role="alert" style={{ margin: '6px 0 12px' }}>
          {error}
        </p>
      )}

      {/* Make a brain */}
      <form className="stack-form" onSubmit={handleBuildAndActivate} style={{ marginTop: 14 }}>
        <h4>Make your own brain</h4>
        <p className="muted">
          Pick a model for chatting, a model for coding and tell it how to behave. Keys are never saved in it.
        </p>
        <label className="field">
          Name
          <input
            required
            type="text"
            maxLength={120}
            placeholder="For example, Swift and everyday help"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="field">
          Description
          <input
            type="text"
            maxLength={600}
            placeholder="What this brain is tuned for"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        <label className="field">
          Model for chatting
          <input
            required
            type="text"
            maxLength={120}
            placeholder="gemma3:12b"
            value={chatbotModel}
            onChange={(event) => setChatbotModel(event.target.value)}
          />
        </label>
        <label className="field">
          Model for coding
          <input
            required
            type="text"
            maxLength={120}
            placeholder="qwen2.5-coder:14b"
            value={codingModel}
            onChange={(event) => setCodingModel(event.target.value)}
          />
        </label>
        <label className="field">
          How it should behave
          <textarea
            required
            rows={4}
            maxLength={12000}
            placeholder="How should it think, answer, write code and check its work?"
            value={systemInstructions}
            onChange={(event) => setSystemInstructions(event.target.value)}
          />
        </label>
        <div className="form-actions">
          <button
            type="submit"
            className="btn primary"
            disabled={Boolean(busy) || !name.trim() || !systemInstructions.trim()}
          >
            {busy === 'build' ? 'Making…' : 'Make and use this brain'}
          </button>
        </div>
      </form>

      {/* Brains you made */}
      {customBrains.length > 0 && (
        <div style={{ marginTop: 20 }}>
          <h4>Your brains</h4>
          <ul className="ext-grid">
            {customBrains.map((brain) => {
              const isActive = overview?.activeId === brain.id;
              return (
                <li key={brain.id} data-on={isActive ? 'true' : 'false'}>
                  <label>
                    <Brain size={16} />
                    <b>{brain.name}</b>
                    {isActive && <Check size={15} aria-label="In use" />}
                  </label>
                  <p>{brain.description || 'A brain you made.'}</p>
                  <small className="muted">
                    Chats with <code>{brain.chatbotModel}</code> · Codes with <code>{brain.codingModel}</code>
                  </small>
                  <div className="form-actions">
                    <button
                      type="button"
                      className={isActive ? 'btn quiet' : 'btn primary'}
                      disabled={Boolean(busy) || isActive}
                      onClick={() => void handleActivate(brain.id)}
                    >
                      {isActive ? 'In use' : 'Use'}
                    </button>
                    <button
                      type="button"
                      className="btn quiet"
                      disabled={Boolean(busy)}
                      onClick={() => void handleDownload(brain.id)}
                    >
                      <Download size={13} /> Export
                    </button>
                    <button
                      type="button"
                      className="btn quiet"
                      disabled={Boolean(busy)}
                      aria-label={`Delete ${brain.name}`}
                      onClick={() => void handleDelete(brain.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Ready-made brains */}
      <div style={{ marginTop: 20 }}>
        <h4>Ready-made brains</h4>
        <p className="muted">Start from one tuned for everyday chat, deep research, quick answers on a laptop or building whole apps.</p>
        <ul className="ext-grid">
          {(overview?.presets ?? []).map((preset) => {
            const isActive = overview?.activeId === preset.id;
            return (
              <li key={preset.id} data-on={isActive ? 'true' : 'false'}>
                <label>
                  <Brain size={16} />
                  <b>{preset.name}</b>
                  {isActive && <Check size={15} aria-label="In use" />}
                </label>
                <p>{preset.description}</p>
                <small className="muted">
                  Chats with <code>{preset.chatbotModel}</code> · Codes with <code>{preset.codingModel}</code>
                </small>
                <div className="form-actions">
                  <button
                    type="button"
                    className={isActive ? 'btn quiet' : 'btn primary'}
                    disabled={Boolean(busy) || isActive}
                    onClick={() => void handleActivate(preset.id)}
                  >
                    {isActive ? 'In use' : 'Use this brain'}
                  </button>
                  <button
                    type="button"
                    className="btn quiet"
                    disabled={Boolean(busy)}
                    onClick={() => void handleDownload(preset.id)}
                  >
                    <Download size={13} /> Export
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
