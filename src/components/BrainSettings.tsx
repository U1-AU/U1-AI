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
  if (!iso) return 'Not synced yet';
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
      if (!res.ok) throw new Error(payload.error ?? 'Could not build brain.');
      await applyOverviewAndSettings(payload, true);
      setName('');
      setDescription('');
      setSystemInstructions('');
      setStatusNote(`Built and activated "${payload.profile?.name ?? 'custom brain'}".`);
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
      if (!res.ok) throw new Error(payload.error ?? 'Could not activate brain.');
      await applyOverviewAndSettings(payload, true);
      setStatusNote(`Activated "${payload.profile?.name ?? id}".`);
    });

  const handleDelete = (id: string) =>
    runAction(`delete:${id}`, async () => {
      const res = await fetch(`/api/brain/profiles/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const payload = (await res.json().catch(() => ({}))) as BrainOverviewResponse & {
        error?: string;
      };
      if (!res.ok) throw new Error(payload.error ?? 'Could not delete brain.');
      await applyOverviewAndSettings(payload, false);
      setStatusNote('Removed custom brain profile.');
    });

  const handleDownload = (id: string) =>
    runAction('download', async () => {
      const res = await fetch(`/api/brain/profiles/${encodeURIComponent(id)}/export`);
      if (!res.ok) {
        const problem = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(problem.error ?? 'Could not export brain bundle.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${id}.u1brain.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setStatusNote(`Downloaded ${id}.u1brain.json (secret-free & SHA-256 verified).`);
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
      if (!res.ok) throw new Error(payload.error ?? 'Could not import brain file.');
      await applyOverviewAndSettings(payload, true);
      setStatusNote(`Imported and activated "${payload.profile?.name ?? file.name}".`);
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
      if (!res.ok) throw new Error(payload.error ?? 'Could not sync brain.');
      await applyOverviewAndSettings(payload, false);
      const summary = payload.mergedChanges?.join(' • ') || 'Synced';
      setStatusNote(`Synced at ${formatTimestamp(payload.syncedAt)}: ${summary}`);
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
      {/* Live Brain Status & Learning Insights */}
      <div className="setting">
        <span>
          <Brain size={15} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
          Active brain: <strong>{activeBrain?.name ?? 'Adaptive Everyday + Coder Brain'}</strong>
          <small>
            {activeBrain?.description ?? 'Switches automatically between conversational chat and Code mode.'}
          </small>
          <small className="muted">
            Chat: <code>{activeBrain?.chatbotModel ?? settings.defaultModel}</code> · Code:{' '}
            <code>{activeBrain?.codingModel ?? 'qwen2.5-coder:14b'}</code> · Last sync:{' '}
            {formatTimestamp(activeBrain?.syncedAt)}
          </small>
        </span>
      </div>

      <label className="setting">
        <span>
          Auto-switch chat ↔ code
          <small>
            Automatically routes everyday questions to your Chatbot model and switches to Code mode + your best coding model for workspace jobs.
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
          Continuous self-improvement
          <small>
            Learns from thumbs-up feedback, kept edits, and passing tests to rank your strongest models automatically.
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
          Brain Learning Insights
          <small>
            Learned turns: <strong>{learning?.totalRecordedTurns ?? 0}</strong> ({learning?.modelsTracked ?? 0} models tracked) · Top Chatbot model:{' '}
            <strong>{learning?.topChatbotModel ?? 'Learning…'}</strong> · Top Coding model:{' '}
            <strong>{learning?.topCodingModel ?? 'Learning…'}</strong>
          </small>
        </span>
      </div>

      {/* Download / Import / Sync a Brain */}
      <div className="setting">
        <span>
          Download, import &amp; sync brain
          <small>
            Export your active brain as a secret-free, SHA-256 verified <code>.u1brain.json</code> file, import a shared brain, or conflict-free sync across devices.
          </small>
          <div className="form-actions" style={{ marginTop: 10 }}>
            <button
              type="button"
              className="btn"
              disabled={Boolean(busy) || !activeBrain}
              onClick={() => activeBrain && void handleDownload(activeBrain.id)}
            >
              <Download size={14} /> {busy === 'download' ? 'Exporting…' : 'Download .u1brain.json'}
            </button>
            <button
              type="button"
              className="btn quiet"
              disabled={Boolean(busy)}
              onClick={() => importInputRef.current?.click()}
            >
              <Upload size={14} /> {busy === 'import' ? 'Importing…' : 'Import Brain File'}
            </button>
            <button
              type="button"
              className="btn quiet"
              disabled={Boolean(busy) || !activeBrain}
              onClick={() => void handleSync()}
            >
              <RefreshCw size={14} /> {busy === 'sync' ? 'Syncing…' : 'Sync Brain'}
            </button>
            <button
              type="button"
              className="btn quiet"
              disabled={Boolean(busy) || !activeBrain}
              onClick={() => syncFileInputRef.current?.click()}
            >
              Merge File
            </button>
          </div>
          <input
            ref={importInputRef}
            type="file"
            accept=".json,.u1brain.json"
            style={{ display: 'none' }}
            aria-label="Import Brain File"
            onChange={handleImportFile}
          />
          <input
            ref={syncFileInputRef}
            type="file"
            accept=".json,.u1brain.json"
            style={{ display: 'none' }}
            aria-label="Merge Brain File"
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

      {/* Build a Brain */}
      <form className="stack-form" onSubmit={handleBuildAndActivate} style={{ marginTop: 14 }}>
        <h4>Build a Brain</h4>
        <p className="muted">
          Create a reusable brain with dedicated Chatbot and Coding models plus custom instructions. API keys are stripped automatically.
        </p>
        <label className="field">
          Name
          <input
            required
            type="text"
            maxLength={120}
            placeholder="e.g. Swift + Everyday Assistant"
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
          Chatbot Model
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
          Coding Model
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
          System Instructions
          <textarea
            required
            rows={4}
            maxLength={12000}
            placeholder="Describe how this brain should reason, answer questions, write code, and verify work…"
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
            {busy === 'build' ? 'Building…' : 'Build & Activate Brain'}
          </button>
        </div>
      </form>

      {/* Custom Saved Brains */}
      {customBrains.length > 0 && (
        <div style={{ marginTop: 20 }}>
          <h4>Your Custom Brains</h4>
          <ul className="ext-grid">
            {customBrains.map((brain) => {
              const isActive = overview?.activeId === brain.id;
              return (
                <li key={brain.id} data-on={isActive ? 'true' : 'false'}>
                  <label>
                    <Brain size={16} />
                    <b>{brain.name}</b>
                    {isActive && <Check size={15} aria-label="Active" />}
                  </label>
                  <p>{brain.description || 'Custom local brain profile.'}</p>
                  <small className="muted">
                    Chat: <code>{brain.chatbotModel}</code> · Code: <code>{brain.codingModel}</code>
                  </small>
                  <div className="form-actions">
                    <button
                      type="button"
                      className={isActive ? 'btn quiet' : 'btn primary'}
                      disabled={Boolean(busy) || isActive}
                      onClick={() => void handleActivate(brain.id)}
                    >
                      {isActive ? 'Active' : 'Activate'}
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

      {/* Load Preset Brains */}
      <div style={{ marginTop: 20 }}>
        <h4>Load Preset Brains</h4>
        <p className="muted">Ready-to-use brain templates tuned for everyday chat, deep research, fast laptops, and full-stack engineering.</p>
        <ul className="ext-grid">
          {(overview?.presets ?? []).map((preset) => {
            const isActive = overview?.activeId === preset.id;
            return (
              <li key={preset.id} data-on={isActive ? 'true' : 'false'}>
                <label>
                  <Brain size={16} />
                  <b>{preset.name}</b>
                  {isActive && <Check size={15} aria-label="Active" />}
                </label>
                <p>{preset.description}</p>
                <small className="muted">
                  Chat: <code>{preset.chatbotModel}</code> · Code: <code>{preset.codingModel}</code>
                </small>
                <div className="form-actions">
                  <button
                    type="button"
                    className={isActive ? 'btn quiet' : 'btn primary'}
                    disabled={Boolean(busy) || isActive}
                    onClick={() => void handleActivate(preset.id)}
                  >
                    {isActive ? 'Active' : 'Load & Activate'}
                  </button>
                  <button
                    type="button"
                    className="btn quiet"
                    disabled={Boolean(busy)}
                    onClick={() => void handleDownload(preset.id)}
                  >
                    <Download size={13} /> .u1brain.json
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
