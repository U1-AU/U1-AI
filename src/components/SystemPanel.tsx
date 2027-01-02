import { useCallback, useEffect, useState } from 'react';
import { Activity, Box, CheckCircle2, Cpu, FileClock, Gauge, Laptop, Leaf, Scale, ShieldCheck, SlidersHorizontal, Target, TriangleAlert } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { FileCheckpointMeta, HardwareProfile, SpeedSample, SystemTelemetry, VoiceStatus, WorkloadProfile } from '../../shared/types';
import { formatBytes } from '../lib/utils';
import { ProgressBar } from './ProgressBar';
import { BrandIcon } from './BrandIcon';
import { Ring, Sparkline } from '../ui';
import { Card, Item, Items, Note } from './settings/kit';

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

const MODES: Array<[CoolingPerfMode, string, string, LucideIcon]> = [
  ['quiet', 'Quiet', 'One chat at a time, a smaller Ollama context and less thinking.', Leaf],
  ['balanced', 'Balanced', 'Up to two chats at once, with no automatic second pass.', Scale],
  ['focused', 'Focused', 'One chat at a time, keeping your context and thinking.', Target],
  ['custom', 'Custom', 'Your own saved answer settings.', SlidersHorizontal],
];

const get = <T,>(path: string): Promise<T | null> =>
  fetch(path)
    .then((res) => (res.ok ? (res.json() as Promise<T>) : null))
    .catch(() => null);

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

  if (!telemetry)
    return (
      <Card title="This computer right now" icon={Activity}>
        <ProgressBar label="Reading this computer" />
      </Card>
    );
  const { thermal, runningModels } = telemetry;
  const diskUsed = telemetry.diskTotalBytes - telemetry.diskFreeBytes;
  const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0);
  const speeds = speedSamples.map((sample) => sample.tokPerSec);
  const average = speeds.reduce((sum, speed) => sum + speed, 0) / speeds.length;
  const meters: Array<[string, number, string]> = [
    ['Memory', share(telemetry.ramUsedBytes, telemetry.ramTotalBytes), `${formatBytes(telemetry.ramUsedBytes)} of ${formatBytes(telemetry.ramTotalBytes, 0)}`],
    ['Processor', telemetry.cpuPercent / 100, `${hardware?.cpuCores ?? ''} cores`],
    ['Storage', share(diskUsed, telemetry.diskTotalBytes), `${formatBytes(telemetry.diskFreeBytes, 0)} free`],
  ];
  const working = security?.checks.filter((check) => check.ok).length ?? 0;

  return (
    <>
      <Card title="This computer right now" icon={Activity}>
        <div className="st-meters">
          {meters.map(([name, part, detail]) => (
            <div key={name} className="st-meter">
              <Ring share={part} size={58} label={name}>
                {Math.round(part * 100)}%
              </Ring>
              <span>
                <b>{name}</b>
                <small>{detail}</small>
              </span>
            </div>
          ))}
        </div>
        <div className="st-chart">
          <Sparkline values={cpuHistory} max={100} label="Processor use over the last few minutes" height={52} />
          <small>Processor use over the last few minutes</small>
        </div>
      </Card>

      <Card title="First-launch benchmark" icon={Gauge}>
        {telemetry.firstBenchmark ? <>
          <Items label="First-launch measured results">
            <Item title="CPU SHA-256 sample" note={telemetry.firstBenchmark.cpuHashMiBPerSecond.toLocaleString()+' MiB/s'} icon={<Cpu />} />
            <Item title="Memory" note={telemetry.firstBenchmark.memoryGiB+' GiB total · '+telemetry.firstBenchmark.freeMemoryGiB+' GiB free at sample'} icon={<Activity />} />
            <Item title="Free storage" note={telemetry.firstBenchmark.diskFreeGiB===null?'Unavailable':telemetry.firstBenchmark.diskFreeGiB+' GiB'} icon={<Box />} />
          </Items>
          <Note>{telemetry.firstBenchmark.recommendation.summary} No model inference benchmark has been run. The report stays on this computer until you share it.</Note>
          <a className="btn" href="/api/system/first-benchmark?download=1" download>Export benchmark report</a>
        </> : <><Note>The local benchmark starts automatically after launch.</Note><button type="button" className="btn" onClick={()=>void fetch('/api/system/first-benchmark',{method:'POST'})}>Generate report</button></>}
      </Card>
      <Card title="In memory now" icon={Cpu}>
        {runningModels.length ? (
          <Items label="Models in memory">
            {runningModels.map((model) => (
              <Item key={model.name} icon={<BrandIcon of={model.name} size={16} fallback={<Box />} />} title={model.name} note={formatBytes(model.sizeBytes)}>
                <button type="button" className="btn quiet" onClick={() => void onUnload(model.name)}>
                  Unload
                </button>
              </Item>
            ))}
          </Items>
        ) : (
          <Note>{telemetry.engineOnline ? 'No model. One loads when you send a message.' : 'Ollama is not running, so models on this computer can’t answer.'}</Note>
        )}
        {speeds.length > 1 && (
          <div className="st-chart" data-tone="aqua">
            <Sparkline values={speeds} max={Math.max(...speeds)} label="Speed of recent answers" height={44} />
            <small>
              Recent answers averaged <b className="num">{average.toFixed(1)}</b> tokens per second.
            </small>
          </div>
        )}
      </Card>

      <Card title="Workload profile" icon={Gauge}>
        <Note>Applies to new chat turns. It does not change fans, clocks or provider prices, and does not stop loaded models.</Note>
        <div className="st-modes">
          {MODES.map(([id, name, detail, Icon]) => (
            <button key={id} type="button" className="st-mode" aria-pressed={mode === id} onClick={() => void onApplyPerfMode(id)}>
              <span className="st-mode-icon" aria-hidden="true">
                <Icon />
              </span>
              <b>{name}</b>
              <small>{detail}</small>
            </button>
          ))}
        </div>
        {thermal && (
          <Note>
            {thermal.powerSource === 'Battery' ? `On battery${thermal.batteryPercent === undefined ? '' : ` (${thermal.batteryPercent}%)`}, which can slow answers. ` : ''}
            {thermal.cpuSpeedLimit === undefined ? 'This device does not report a processor speed limit.' : thermal.cpuSpeedLimit < 100 ? `Reported processor speed limit: ${thermal.cpuSpeedLimit}%.` : 'No processor speed limit reported.'}
          </Note>
        )}
      </Card>

      <Card title="Protections" icon={ShieldCheck}>
        {security ? (
          <>
            <div className="st-callout" data-tone={working === security.checks.length ? 'aqua' : 'ember'}>
              <p>
                <b className="num">
                  {working} of {security.checks.length}
                </b>{' '}
                protections worked when U1 tried them at {new Date(security.checkedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.
              </p>
            </div>
            <Note>
              FileVault {security.fileVault === true ? 'is on' : security.fileVault === false ? 'is off. Turn on disk encryption in macOS System Settings to protect your data' : 'status is unavailable'}.{' '}
              {security.chatsEncrypted ? 'Live chats are encrypted with a key in the macOS Keychain.' : 'Live chats use this installation’s disk protection.'}
            </Note>
            <ul className="st-checks">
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
      </Card>

      {versions.length > 0 && (
        <Card title="Files as they were before U1 changed them" icon={FileClock}>
          <Items label="Earlier versions of files">
            {versions.slice(0, 5).map((version) => (
              <Item key={version.id} title={<code>{version.relPath}</code>} note={`${version.summary}${version.restored ? ', put back' : ''}`}>
                <button type="button" className="btn quiet" disabled={restoring === version.id} onClick={() => void restore(version.id)}>
                  Put back
                </button>
              </Item>
            ))}
          </Items>
        </Card>
      )}

      {hardware && (
        <Card title={hardware.modelName} icon={Laptop}>
          <dl className="st-specs">
            <div>
              <dt>Processor</dt>
              <dd>{hardware.cpuModel}</dd>
            </div>
            {hardware.gpuSummary.map((gpu) => (
              <div key={gpu.name}>
                <dt>Graphics</dt>
                <dd>{[gpu.name, gpu.vram].filter(Boolean).join(', ')}</dd>
              </div>
            ))}
            <div>
              <dt>System</dt>
              <dd>{hardware.osVersion}</dd>
            </div>
            <div>
              <dt>Ollama</dt>
              <dd>{telemetry.engineOnline ? (telemetry.engineVersion ?? 'Running') : 'Not running'}</dd>
            </div>
            <div>
              <dt>Dictation</dt>
              <dd>{voice?.available ? 'Ready, on this computer' : 'Needs whisper-cli, ffmpeg and a speech model'}</dd>
            </div>
          </dl>
        </Card>
      )}
    </>
  );
}
