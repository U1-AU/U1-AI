import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, TriangleAlert } from 'lucide-react';
import type { FileCheckpointMeta, HardwareProfile, SpeedSample, SystemTelemetry, VoiceStatus, WorkloadProfile } from '../../shared/types';
import { formatBytes } from '../lib/utils';
import { ProgressBar } from './ProgressBar';

interface SecurityReport {
  fileVault: boolean | null;
  chatsEncrypted?: boolean;
  checkedAt: number;
  checks: Array<{ id: string; label: string; ok: boolean; detail: string }>;
}

export type CoolingPerfMode = WorkloadProfile;

interface SystemPanelProps {
  hardware: HardwareProfile | null;
  telemetry: SystemTelemetry | null;
  cpuHistory: number[];
  speedSamples: SpeedSample[];
  mode?: CoolingPerfMode;
  onApplyPerfMode: (mode: CoolingPerfMode) => Promise<void>;
  onUnload: (model: string) => Promise<void>;
}

const MODES: Array<[CoolingPerfMode, string, string]> = [
  ['quiet', 'Quiet', 'One chat at a time; smaller Ollama context, less thinking'],
  ['balanced', 'Balanced', 'Up to two chats; no automatic second pass'],
  ['focused', 'Focused', 'One chat at a time; keep your selected context and thinking'],
  ['custom', 'Custom', 'Restore your saved answer settings'],
];

const get = <T,>(path: string): Promise<T | null> =>
  fetch(path)
    .then((res) => (res.ok ? (res.json() as Promise<T>) : null))
    .catch(() => null);

function Line({ values, max, label }: { values: number[]; max: number; label: string }) {
  if (values.length < 2) return null;
  const points = values.map((value, i) => `${((i / (values.length - 1)) * 300).toFixed(1)},${(46 - (value / max) * 42).toFixed(1)}`).join(' ');
  return (
    <svg className="line" viewBox="0 0 300 48" preserveAspectRatio="none" role="img" aria-label={label}>
      <polygon points={`0,48 ${points} 300,48`} />
      <polyline points={points} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** What this computer is doing for U1, and how well it is protected. */
export function SystemPanel({ hardware, telemetry, cpuHistory, speedSamples, mode, onApplyPerfMode, onUnload }: SystemPanelProps) {
  const [voice, setVoice] = useState<VoiceStatus | null>(null);
  const [security, setSecurity] = useState<SecurityReport | null>(null);
  const [versions, setVersions] = useState<FileCheckpointMeta[]>([]);
  const [restoring, setRestoring] = useState<string | null>(null);

  const loadVersions = useCallback(async () => {
    const data = await get<{ checkpoints?: FileCheckpointMeta[] }>('/api/checkpoints');
    if (data?.checkpoints) setVersions(data.checkpoints);
  }, []);
  useEffect(() => {
    void loadVersions();
    void get<VoiceStatus>('/api/voice/status').then(setVoice);
    // These checks try real attempts, so they run when the panel opens and not on a timer.
    void get<SecurityReport>('/api/security/status').then(setSecurity);
    const timer = window.setInterval(() => void loadVersions(), 8000);
    return () => window.clearInterval(timer);
  }, [loadVersions]);

  const restore = async (id: string) => {
    setRestoring(id);
    await fetch(`/api/checkpoints/${id}/restore`, { method: 'POST' }).catch(() => {});
    await loadVersions();
    setRestoring(null);
  };

  if (!telemetry) return <p className="connections-empty">Reading this computer…</p>;
  const { thermal, runningModels } = telemetry;
  const diskUsed = telemetry.diskTotalBytes - telemetry.diskFreeBytes;
  const share = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
  const speeds = speedSamples.map((sample) => sample.tokPerSec);
  const average = speeds.reduce((sum, speed) => sum + speed, 0) / speeds.length;
  const meters: Array<[string, number, string]> = [
    ['Memory', share(telemetry.ramUsedBytes, telemetry.ramTotalBytes), `${formatBytes(telemetry.ramUsedBytes)} of ${formatBytes(telemetry.ramTotalBytes, 0)}`],
    ['Processor', Math.round(telemetry.cpuPercent), `${hardware?.cpuCores ?? ''} cores`],
    ['Storage', share(diskUsed, telemetry.diskTotalBytes), `${formatBytes(telemetry.diskFreeBytes, 0)} free`],
  ];

  return (
    <div className="system">
      <section>
        <div className="meters">
          {meters.map(([name, percent, detail]) => (
            <div key={name}>
              <span className="ring" role="progressbar" aria-label={name} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} data-high={percent >= 90} style={{ '--p': percent } as React.CSSProperties}>
                {percent}%
              </span>
              <b>{name}</b>
              <small>{detail}</small>
            </div>
          ))}
        </div>
        <Line values={cpuHistory} max={100} label="Processor use over the last few minutes" />
        <small>Processor use over the last few minutes</small>
      </section>

      <section>
        <h3>In memory now</h3>
        {runningModels.length ? (
          <ul>
            {runningModels.map((model) => (
              <li key={model.name}>
                <span>
                  {model.name} <small>{formatBytes(model.sizeBytes)}</small>
                </span>
                <button type="button" className="link" onClick={() => void onUnload(model.name)}>
                  Unload
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p>{telemetry.engineOnline ? 'No model. One loads when you send a message.' : 'Ollama is not running, so models on this computer can’t answer.'}</p>
        )}
        {speeds.length > 1 && (
          <>
            <Line values={speeds} max={Math.max(...speeds)} label="Speed of recent answers" />
            <small>Recent answers averaged {average.toFixed(1)} tokens per second.</small>
          </>
        )}
      </section>

      <section>
        <h3>Workload profile</h3>
        <p>Applies to new chat turns. Does not change fans, clocks, provider prices or stop loaded models.</p>
        <div className="modes">
          {MODES.map(([id, name, detail]) => (
            <button key={id} type="button" aria-pressed={mode === id} onClick={() => void onApplyPerfMode(id)}>
              <b>{name}</b>
              <small>{detail}</small>
            </button>
          ))}
        </div>
        {thermal && (
          <p>
            {thermal.powerSource === 'Battery' ? `On battery${thermal.batteryPercent === undefined ? '' : ` (${thermal.batteryPercent}%)`}, which can slow answers. ` : ''}
            {thermal.cpuSpeedLimit === undefined ? 'CPU speed limit is not reported by this device.' : thermal.cpuSpeedLimit < 100 ? `Reported CPU speed limit: ${thermal.cpuSpeedLimit}%.` : 'No CPU speed restriction reported.'}
          </p>
        )}
      </section>

      <section>
        <h3>Protections</h3>
        {security ? (
          <>
            <p>FileVault {security.fileVault === true ? 'is on' : security.fileVault === false ? 'is off' : 'status is unavailable'}.
               Enable disk encryption in macOS System Settings to protect the data volume.</p>
            <p>{security.chatsEncrypted ? 'Live chat contents are encrypted with a key in the macOS Keychain.' : 'Live chats use this installation’s disk protection.'}</p>
            <p>
              {security.checks.filter((check) => check.ok).length} of {security.checks.length} worked when U1 tried them at{' '}
              {new Date(security.checkedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.
            </p>
            <ul className="checks">
              {security.checks.map((check) => (
                <li key={check.id} data-ok={check.ok}>
                  {check.ok ? <CheckCircle2 aria-label="Works" /> : <TriangleAlert aria-label="Needs attention" />}
                  <span>
                    {check.label}
                    <small>{check.detail}</small>
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <ProgressBar label="Trying the protections" />
        )}
      </section>

      {versions.length > 0 && (
        <section>
          <h3>Files as they were before U1 changed them</h3>
          <ul>
            {versions.slice(0, 5).map((version) => (
              <li key={version.id}>
                <span>
                  {version.relPath}
                  <small>
                    {version.summary}
                    {version.restored ? ', put back' : ''}
                  </small>
                </span>
                <button type="button" className="link" disabled={restoring === version.id} onClick={() => void restore(version.id)}>
                  Put back
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {hardware && (
        <section>
          <h3>{hardware.modelName}</h3>
          <dl>
            <dt>Processor</dt>
            <dd>{hardware.cpuModel}</dd>
            {hardware.gpuSummary.map((gpu) => (
              <div key={gpu.name}>
                <dt>Graphics</dt>
                <dd>{[gpu.name, gpu.vram].filter(Boolean).join(', ')}</dd>
              </div>
            ))}
            <dt>System</dt>
            <dd>{hardware.osVersion}</dd>
            <dt>Ollama</dt>
            <dd>{telemetry.engineOnline ? (telemetry.engineVersion ?? 'Running') : 'Not running'}</dd>
            <dt>Dictation</dt>
            <dd>{voice?.available ? 'Ready, on this computer' : 'Needs whisper-cli, ffmpeg and a speech model'}</dd>
          </dl>
        </section>
      )}
    </div>
  );
}
