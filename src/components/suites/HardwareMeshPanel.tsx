import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  Car,
  CheckCircle2,
  Cpu,
  Eye,
  Glasses,
  HardDrive,
  Home,
  KeyRound,
  Laptop,
  Network,
  Play,
  Plus,
  Power,
  Radar,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Tv,
  Watch,
  Wifi,
  XCircle,
} from 'lucide-react';

type DeviceCategory =
  | 'dedicated-computer'
  | 'smart-home'
  | 'wearable'
  | 'watch'
  | 'glasses'
  | 'ar'
  | 'vr'
  | 'tv'
  | 'vehicle'
  | 'nas'
  | 'gpu'
  | 'future-device';

type DeviceKind = DeviceCategory | 'gpu-node' | 'dedicated-host';

interface LanInterfaceInfo {
  name: string;
  address: string;
  netmask: string;
  mac: string;
  cidr: string | null;
}

interface DiskTelemetry {
  path: string;
  totalBytes: number;
  freeBytes: number;
  availableBytes: number;
  usedBytes: number;
  usedPct: number;
}

interface GpuAcceleratorInfo {
  name: string;
  vendor?: string;
  vramMb?: number | null;
  utilizationPct?: number | null;
  temperatureC?: number | null;
  driverVersion?: string;
}

interface HostHardwareTelemetry {
  collectedAt: string;
  hostname: string;
  platform: string;
  release: string;
  arch: string;
  uptimeSec: number | null;
  cpu: {
    model: string;
    cores: number;
    speedMhz: number;
    loadAvg: [number, number, number];
  };
  memory: {
    totalBytes: number;
    freeBytes: number;
    usedBytes: number;
    usedPct: number;
  };
  disk: DiskTelemetry | null;
  lanAvailable?: boolean;
  lanInterfaces: LanInterfaceInfo[];
  gpu: {
    available: boolean;
    source: 'nvidia-smi' | 'system_profiler' | 'none';
    devices: GpuAcceleratorInfo[];
    reason?: string;
  };
}

interface DeviceRecord {
  id: string;
  name: string;
  kind: DeviceKind;
  room?: string;
  endpoint?: string;
  notes?: string;
  capabilities: string[];
  state: Record<string, string | number | boolean>;
  online: boolean;
  transport: 'software-simulator' | 'hardware-adapter';
  adapterId?: string;
  lastProbedAt?: string;
  lastProbeLatencyMs?: number;
  lastProbeOk?: boolean;
  lastProbeMessage?: string;
  registeredAt: string;
  updatedAt: string;
}

interface AutomationScene {
  id: string;
  name: string;
  description?: string;
  conditions: Array<{ deviceId: string; key: string; equals: string | number | boolean }>;
  actions: Array<{ deviceId: string; patch: Record<string, string | number | boolean> }>;
  createdAt: string;
}

interface SceneExecutionAudit {
  auditId: string;
  timestamp: string;
  sceneId: string;
  sceneName: string;
  dryRun: boolean;
  transport: 'software-simulator' | 'hardware-adapter';
  conditionsMatched: boolean;
  transitions: Array<{
    deviceId: string;
    deviceName: string;
    transport: string;
    before: Record<string, string | number | boolean>;
    after: Record<string, string | number | boolean>;
    applied: boolean;
    reason?: string;
  }>;
}

interface DeviceProbeResult {
  deviceId: string;
  endpoint?: string;
  protocol?: 'http' | 'https' | 'tcp';
  resolvedAddress?: string;
  port?: number;
  reachable: boolean;
  checked: boolean;
  blocked: boolean;
  statusCode?: number;
  latencyMs?: number;
  reason: string;
  checkedAt: string;
}

interface SignedPeerManifest {
  version: '1.0';
  peerId: string;
  displayName: string;
  capabilities: string[];
  optIn: true;
  bindAddress: string;
  loopbackOnly: boolean;
  issuedAt: number;
  expiresAt: number;
  nonce: string;
  algorithm: 'HMAC-SHA256';
  signatureHex: string;
}

interface VerifiedPeerEntry {
  manifest: SignedPeerManifest;
  verified: boolean;
  reason?: string;
  verifiedAt: string;
}

const CATEGORY_META: Array<{ id: DeviceCategory; label: string; icon: typeof Cpu }> = [
  { id: 'dedicated-computer', label: 'Dedicated Computer', icon: Laptop },
  { id: 'smart-home', label: 'Smart Home', icon: Home },
  { id: 'wearable', label: 'Wearable', icon: Activity },
  { id: 'watch', label: 'Watch', icon: Watch },
  { id: 'glasses', label: 'Glasses', icon: Glasses },
  { id: 'ar', label: 'AR', icon: Eye },
  { id: 'vr', label: 'VR', icon: Eye },
  { id: 'tv', label: 'TV', icon: Tv },
  { id: 'vehicle', label: 'Vehicle', icon: Car },
  { id: 'nas', label: 'NAS', icon: Server },
  { id: 'gpu', label: 'GPU', icon: Cpu },
  { id: 'future-device', label: 'Future Device', icon: Sparkles },
];

const CATEGORY_LABEL = new Map<DeviceCategory, string>(CATEGORY_META.map((c) => [c.id, c.label]));

function normalizeCategory(kind: DeviceKind): DeviceCategory {
  if (kind === 'gpu-node') return 'gpu';
  if (kind === 'dedicated-host') return 'dedicated-computer';
  return kind;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value.toFixed(value >= 100 || idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function formatUptime(sec: number): string {
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

const INPUT_STYLE: React.CSSProperties = {
  width: '100%',
  padding: '7px 10px',
  borderRadius: '8px',
  border: '1px solid var(--line-strong)',
  background: 'var(--raised)',
  color: 'var(--text)',
  fontSize: '13px',
};

const PANEL_BOX_STYLE: React.CSSProperties = {
  padding: '12px',
  borderRadius: '10px',
  border: '1px solid var(--line)',
  background: 'var(--panel)',
};

export function HardwareMeshPanel() {
  // 1. Live Host Telemetry state
  const [telemetry, setTelemetry] = useState<HostHardwareTelemetry | null>(null);
  const [telemetryBusy, setTelemetryBusy] = useState(false);
  const [telemetryError, setTelemetryError] = useState('');

  // 2. Device Registry state
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [scenes, setScenes] = useState<AutomationScene[]>([]);
  const [recentAudits, setRecentAudits] = useState<SceneExecutionAudit[]>([]);
  const [devicesBusy, setDevicesBusy] = useState(false);
  const [deviceError, setDeviceError] = useState('');
  const [deviceNotice, setDeviceNotice] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'all' | DeviceCategory>('all');
  const [probingId, setProbingId] = useState<string | null>(null);
  const [lastProbeById, setLastProbeById] = useState<Record<string, DeviceProbeResult>>({});

  // Register Device form
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<DeviceCategory>('smart-home');
  const [newRoom, setNewRoom] = useState('studio');
  const [newEndpoint, setNewEndpoint] = useState('');
  const [newCapabilities, setNewCapabilities] = useState('power, telemetry');
  const [newPower, setNewPower] = useState(true);
  const [registerBusy, setRegisterBusy] = useState(false);

  // Automation Scene Runner state
  const [sceneName, setSceneName] = useState('Focus Environment');
  const [sceneTargetIds, setSceneTargetIds] = useState<string[]>([]);
  const [scenePowerState, setScenePowerState] = useState<'true' | 'false'>('true');
  const [sceneMode, setSceneMode] = useState('active');
  const [sceneDryRun, setSceneDryRun] = useState(true);
  const [sceneSave, setSceneSave] = useState(true);
  const [sceneBusy, setSceneBusy] = useState(false);
  const [lastAudit, setLastAudit] = useState<SceneExecutionAudit | null>(null);

  // 3. P2P & LAN Peer Mesh state (/api/media-mesh/p2p/handshake)
  const [peerId, setPeerId] = useState('node-workstation-01');
  const [peerDisplayName, setPeerDisplayName] = useState('Primary Local Node');
  const [peerBindAddress, setPeerBindAddress] = useState('127.0.0.1');
  const [peerCapabilities, setPeerCapabilities] = useState('inference, storage, media-relay');
  const [peerSecret, setPeerSecret] = useState('mesh-local-secret-2026');
  const [peerTtlSec, setPeerTtlSec] = useState('300');
  const [peerOptIn, setPeerOptIn] = useState(true);
  const [verifySecret, setVerifySecret] = useState('mesh-local-secret-2026');
  const [activeManifest, setActiveManifest] = useState<SignedPeerManifest | null>(null);
  const [verifiedPeers, setVerifiedPeers] = useState<VerifiedPeerEntry[]>([]);
  const [meshBusy, setMeshBusy] = useState(false);
  const [meshError, setMeshError] = useState('');
  const [meshNotice, setMeshNotice] = useState('');

  const loadTelemetry = useCallback(async () => {
    setTelemetryBusy(true);
    setTelemetryError('');
    try {
      const res = await fetch('/api/hardware-bridges/telemetry');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const parsed = data as HostHardwareTelemetry;
      setTelemetry(parsed);
      if (parsed.lanInterfaces.length > 0 && peerBindAddress === '127.0.0.1') {
        setPeerBindAddress(parsed.lanInterfaces[0].address);
      }
    } catch (err) {
      setTelemetryError(err instanceof Error ? err.message : String(err));
    } finally {
      setTelemetryBusy(false);
    }
  }, [peerBindAddress]);

  const loadDevices = useCallback(async () => {
    setDevicesBusy(true);
    setDeviceError('');
    try {
      const res = await fetch('/api/hardware-bridges/devices');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const nextDevices = Array.isArray(data.devices) ? (data.devices as DeviceRecord[]) : [];
      setDevices(nextDevices);
      setScenes(Array.isArray(data.scenes) ? (data.scenes as AutomationScene[]) : []);
      setRecentAudits(Array.isArray(data.recentAudits) ? (data.recentAudits as SceneExecutionAudit[]) : []);
    } catch (err) {
      setDeviceError(err instanceof Error ? err.message : String(err));
    } finally {
      setDevicesBusy(false);
    }
  }, []);

  useEffect(() => {
    void loadTelemetry();
    void loadDevices();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const categoryCounts = useMemo(() => {
    const counts = new Map<DeviceCategory, number>();
    for (const c of CATEGORY_META) counts.set(c.id, 0);
    for (const dev of devices) {
      const cat = normalizeCategory(dev.kind);
      counts.set(cat, (counts.get(cat) ?? 0) + 1);
    }
    return counts;
  }, [devices]);

  const filteredDevices = useMemo(() => {
    if (selectedCategory === 'all') return devices;
    return devices.filter((d) => normalizeCategory(d.kind) === selectedCategory);
  }, [devices, selectedCategory]);

  const handleRegisterDevice = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = newName.trim();
    if (!trimmedName) {
      setDeviceError('Enter a device name before registering.');
      return;
    }
    setRegisterBusy(true);
    setDeviceError('');
    setDeviceNotice('');
    try {
      const capabilities = newCapabilities
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      const res = await fetch('/api/hardware-bridges/devices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          kind: newKind,
          ...(newRoom.trim() ? { room: newRoom.trim() } : {}),
          ...(newEndpoint.trim() ? { endpoint: newEndpoint.trim() } : {}),
          capabilities,
          state: { power: newPower, mode: 'ready' },
          online: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setNewName('');
      setNewEndpoint('');
      setDeviceNotice(`Registered "${(data.device as DeviceRecord).name}" (${CATEGORY_LABEL.get(newKind) ?? newKind}).`);
      await loadDevices();
    } catch (err) {
      setDeviceError(err instanceof Error ? err.message : String(err));
    } finally {
      setRegisterBusy(false);
    }
  };

  const handleToggleDevicePower = async (dev: DeviceRecord) => {
    setDeviceError('');
    setDeviceNotice('');
    try {
      const nextPower = !(dev.state.power === true);
      const res = await fetch(`/api/hardware-bridges/devices/${encodeURIComponent(dev.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: { power: nextPower } }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setDeviceNotice(`${dev.name}: power set to ${nextPower ? 'ON' : 'OFF'}.`);
      await loadDevices();
    } catch (err) {
      setDeviceError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggleOnline = async (dev: DeviceRecord) => {
    setDeviceError('');
    setDeviceNotice('');
    try {
      const res = await fetch(`/api/hardware-bridges/devices/${encodeURIComponent(dev.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ online: !dev.online }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setDeviceNotice(`${dev.name} marked ${!dev.online ? 'online' : 'offline'}.`);
      await loadDevices();
    } catch (err) {
      setDeviceError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleProbeDevice = async (dev: DeviceRecord) => {
    setProbingId(dev.id);
    setDeviceError('');
    setDeviceNotice('');
    try {
      const res = await fetch(`/api/hardware-bridges/devices/${encodeURIComponent(dev.id)}/probe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      const probe = data.probe as DeviceProbeResult | undefined;
      if (probe) {
        setLastProbeById((prev) => ({ ...prev, [dev.id]: probe }));
      }
      if (!res.ok) {
        setDeviceError(data.error || `Probe rejected (HTTP ${res.status}).`);
      } else if (probe) {
        setDeviceNotice(
          `${dev.name}: ${probe.reachable ? 'Reachable' : 'Unreachable'}${
            probe.latencyMs !== undefined ? ` (${probe.latencyMs} ms)` : ''
          } — ${probe.reason}`,
        );
      }
      await loadDevices();
    } catch (err) {
      setDeviceError(err instanceof Error ? err.message : String(err));
    } finally {
      setProbingId(null);
    }
  };

  const handleDeleteDevice = async (dev: DeviceRecord) => {
    setDeviceError('');
    setDeviceNotice('');
    try {
      const res = await fetch(`/api/hardware-bridges/devices/${encodeURIComponent(dev.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setSceneTargetIds((prev) => prev.filter((id) => id !== dev.id));
      setDeviceNotice(`Removed "${dev.name}" from device registry.`);
      await loadDevices();
    } catch (err) {
      setDeviceError(err instanceof Error ? err.message : String(err));
    }
  };

  const toggleSceneTarget = (id: string) => {
    setSceneTargetIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleRunScene = async (e: FormEvent) => {
    e.preventDefault();
    const targets = sceneTargetIds.length > 0 ? sceneTargetIds : devices.slice(0, 3).map((d) => d.id);
    if (targets.length === 0) {
      setDeviceError('Register at least one device before running an automation scene.');
      return;
    }
    setSceneBusy(true);
    setDeviceError('');
    setDeviceNotice('');
    try {
      const patch: Record<string, string | number | boolean> = {
        power: scenePowerState === 'true',
      };
      if (sceneMode.trim()) {
        patch.mode = sceneMode.trim();
      }
      const res = await fetch('/api/hardware-bridges/scenes/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scene: {
            name: sceneName.trim() || 'Automation Scene',
            actions: targets.map((deviceId) => ({ deviceId, patch })),
          },
          save: sceneSave,
          dryRun: sceneDryRun,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const audit = data.audit as SceneExecutionAudit;
      setLastAudit(audit);
      setDeviceNotice(
        `Scene "${audit.sceneName}" completed (${audit.dryRun ? 'dry-run simulation' : 'live state transition'}, ${
          audit.transitions.filter((t) => t.applied).length
        }/${audit.transitions.length} applied).`,
      );
      await loadDevices();
    } catch (err) {
      setDeviceError(err instanceof Error ? err.message : String(err));
    } finally {
      setSceneBusy(false);
    }
  };

  const handleRunSavedScene = async (sceneId: string, dryRun: boolean) => {
    setSceneBusy(true);
    setDeviceError('');
    setDeviceNotice('');
    try {
      const res = await fetch('/api/hardware-bridges/scenes/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sceneId, dryRun }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const audit = data.audit as SceneExecutionAudit;
      setLastAudit(audit);
      setDeviceNotice(
        `Ran saved scene "${audit.sceneName}" (${audit.dryRun ? 'dry-run' : 'live'}).`,
      );
      await loadDevices();
    } catch (err) {
      setDeviceError(err instanceof Error ? err.message : String(err));
    } finally {
      setSceneBusy(false);
    }
  };

  const handleCreatePeerManifest = async (e: FormEvent) => {
    e.preventDefault();
    setMeshBusy(true);
    setMeshError('');
    setMeshNotice('');
    try {
      const capabilities = peerCapabilities
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      const res = await fetch('/api/media-mesh/p2p/handshake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          peerId: peerId.trim(),
          displayName: peerDisplayName.trim(),
          capabilities,
          sharedSecret: peerSecret,
          optIn: peerOptIn,
          bindAddress: peerBindAddress.trim() || '127.0.0.1',
          ttlSec: Math.max(15, Math.min(86400, Number(peerTtlSec) || 300)),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const manifest = data.manifest as SignedPeerManifest;
      setActiveManifest(manifest);
      setVerifySecret(peerSecret);
      setMeshNotice(`Signed HMAC-SHA256 peer manifest for "${manifest.displayName}" (${manifest.peerId}).`);
    } catch (err) {
      setMeshError(err instanceof Error ? err.message : String(err));
    } finally {
      setMeshBusy(false);
    }
  };

  const handleVerifyManifest = async () => {
    if (!activeManifest) return;
    setMeshBusy(true);
    setMeshError('');
    setMeshNotice('');
    try {
      const res = await fetch('/api/media-mesh/p2p/handshake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify',
          manifest: activeManifest,
          sharedSecret: verifySecret,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const verification = data.verification as {
        valid: boolean;
        reason?: string;
        peerId: string;
        loopbackOnly: boolean;
      };
      const entry: VerifiedPeerEntry = {
        manifest: activeManifest,
        verified: verification.valid,
        reason: verification.reason,
        verifiedAt: new Date().toISOString(),
      };
      setVerifiedPeers((prev) => [
        entry,
        ...prev.filter((p) => p.manifest.nonce !== activeManifest.nonce),
      ]);
      if (verification.valid) {
        setMeshNotice(
          `Handshake verified for ${verification.peerId} (${verification.loopbackOnly ? 'loopback-only' : 'LAN peer'}).`,
        );
      } else {
        setMeshError(`Handshake verification failed: ${verification.reason ?? 'Invalid signature'}`);
      }
    } catch (err) {
      setMeshError(err instanceof Error ? err.message : String(err));
    } finally {
      setMeshBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* Section 1: Live Host Hardware Telemetry */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <Cpu size={16} aria-hidden="true" />
            <h3>Host &amp; Hardware Telemetry</h3>
            {telemetry && (
              <span className="tag">
                {telemetry.hostname} · {telemetry.platform}/{telemetry.arch}
              </span>
            )}
          </div>
          <div className="mc-actions">
            <button
              type="button"
              className="btn"
              disabled={telemetryBusy}
              onClick={() => void loadTelemetry()}
            >
              <RefreshCw size={14} aria-hidden="true" />
              {telemetryBusy ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </header>

        {telemetryError && (
          <p className="muted" style={{ color: 'var(--bad)', marginTop: '6px' }}>
            {telemetryError}
          </p>
        )}

        {telemetry ? (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
              gap: '10px',
              marginTop: '10px',
            }}
          >
            <div style={PANEL_BOX_STYLE}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600, fontSize: '12.5px' }}>
                <Cpu size={14} aria-hidden="true" />
                CPU
              </div>
              <div style={{ fontSize: '15px', fontWeight: 600, marginTop: '4px' }}>
                {telemetry.cpu.cores} cores
              </div>
              <div className="muted" style={{ fontSize: '12px', marginTop: '2px' }}>
                {telemetry.cpu.model}
              </div>
              <div className="muted" style={{ fontSize: '12px', marginTop: '2px' }}>
                Load avg: {telemetry.cpu.loadAvg.join(' / ')} · {telemetry.uptimeSec == null ? 'Uptime unavailable' : 'Up ' + formatUptime(telemetry.uptimeSec)}
              </div>
            </div>

            <div style={PANEL_BOX_STYLE}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600, fontSize: '12.5px' }}>
                <Activity size={14} aria-hidden="true" />
                Memory
              </div>
              <div style={{ fontSize: '15px', fontWeight: 600, marginTop: '4px' }}>
                {formatBytes(telemetry.memory.usedBytes)} / {formatBytes(telemetry.memory.totalBytes)}
              </div>
              <div className="muted" style={{ fontSize: '12px', marginTop: '2px' }}>
                {telemetry.memory.usedPct}% used · {formatBytes(telemetry.memory.freeBytes)} free
              </div>
            </div>

            <div style={PANEL_BOX_STYLE}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600, fontSize: '12.5px' }}>
                <HardDrive size={14} aria-hidden="true" />
                Storage
              </div>
              {telemetry.disk ? (
                <>
                  <div style={{ fontSize: '15px', fontWeight: 600, marginTop: '4px' }}>
                    {formatBytes(telemetry.disk.availableBytes)} free
                  </div>
                  <div className="muted" style={{ fontSize: '12px', marginTop: '2px' }}>
                    {formatBytes(telemetry.disk.usedBytes)} / {formatBytes(telemetry.disk.totalBytes)} ({telemetry.disk.usedPct}%)
                  </div>
                </>
              ) : (
                <div className="muted" style={{ fontSize: '12px', marginTop: '4px' }}>
                  Disk capacity unavailable
                </div>
              )}
            </div>

            <div style={PANEL_BOX_STYLE}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600, fontSize: '12.5px' }}>
                <Wifi size={14} aria-hidden="true" />
                LAN Interfaces
              </div>
              {telemetry.lanInterfaces.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', marginTop: '4px' }}>
                  {telemetry.lanInterfaces.slice(0, 3).map((iface) => (
                    <div key={`${iface.name}-${iface.address}`} style={{ fontSize: '12.5px' }}>
                      <strong>{iface.address}</strong>{' '}
                      <span className="muted">({iface.name})</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="muted" style={{ fontSize: '12px', marginTop: '4px' }}>
                  {telemetry.lanAvailable === false ? 'Network interface information unavailable' : 'Loopback only (no active non-internal IPv4 LAN interface)'}
                </div>
              )}
            </div>

            <div style={PANEL_BOX_STYLE}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600, fontSize: '12.5px' }}>
                <Sparkles size={14} aria-hidden="true" />
                GPU / Accelerator
              </div>
              {telemetry.gpu.available && telemetry.gpu.devices.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', marginTop: '4px' }}>
                  {telemetry.gpu.devices.map((g, idx) => (
                    <div key={`${g.name}-${idx}`} style={{ fontSize: '12.5px' }}>
                      <strong>{g.name}</strong>
                      <div className="muted" style={{ fontSize: '11.5px' }}>
                        {[
                          g.vramMb != null ? `${g.vramMb} MB VRAM` : null,
                          g.utilizationPct != null ? `${g.utilizationPct}% util` : null,
                          g.temperatureC != null ? `${g.temperatureC}°C` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || telemetry.gpu.source}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="muted" style={{ fontSize: '12px', marginTop: '4px' }}>
                  Not detected ({telemetry.gpu.reason ?? 'no compatible GPU accelerator found'})
                </div>
              )}
            </div>
          </div>
        ) : (
          <p className="muted" style={{ marginTop: '8px' }}>
            Collecting host hardware telemetry…
          </p>
        )}
      </article>

      {/* Section 2: Multi-Device Registry & Smart Home Automation */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <Home size={16} aria-hidden="true" />
            <h3>Device Registry &amp; Smart Home Control</h3>
            <span className="tag">{devices.length} registered</span>
          </div>
          <div className="mc-actions">
            <button
              type="button"
              className="btn"
              disabled={devicesBusy}
              onClick={() => void loadDevices()}
            >
              <RefreshCw size={14} aria-hidden="true" />
              {devicesBusy ? 'Syncing…' : 'Sync Registry'}
            </button>
          </div>
        </header>

        <p className="muted" style={{ marginTop: '4px' }}>
          Manage local and LAN devices across 12 hardware categories. Network probes enforce strict loopback and private RFC1918 LAN boundaries.
        </p>

        {/* Category Filter Pills */}
        <div className="chips" role="group" aria-label="Filter devices by category" style={{ marginTop: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            aria-pressed={selectedCategory === 'all'}
            onClick={() => setSelectedCategory('all')}
          >
            All ({devices.length})
          </button>
          {CATEGORY_META.map((cat) => {
            const count = categoryCounts.get(cat.id) ?? 0;
            return (
              <button
                key={cat.id}
                type="button"
                aria-pressed={selectedCategory === cat.id}
                onClick={() => setSelectedCategory(cat.id)}
              >
                {cat.label}
                {count > 0 ? ` (${count})` : ''}
              </button>
            );
          })}
        </div>

        {deviceError && (
          <p className="muted" style={{ color: 'var(--bad)', marginTop: '8px' }}>
            {deviceError}
          </p>
        )}
        {deviceNotice && (
          <p className="muted" style={{ color: 'var(--good)', marginTop: '8px' }}>
            {deviceNotice}
          </p>
        )}

        {/* Register Device Form */}
        <form
          onSubmit={(e) => void handleRegisterDevice(e)}
          style={{
            ...PANEL_BOX_STYLE,
            marginTop: '12px',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
            gap: '10px',
            alignItems: 'end',
          }}
        >
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
            <span className="muted">Device Name</span>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Studio Workstation or Living Room Hub"
              style={INPUT_STYLE}
              required
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
            <span className="muted">Category</span>
            <select
              value={newKind}
              onChange={(e) => setNewKind(e.target.value as DeviceCategory)}
              style={INPUT_STYLE}
            >
              {CATEGORY_META.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
            <span className="muted">Room / Zone</span>
            <input
              type="text"
              value={newRoom}
              onChange={(e) => setNewRoom(e.target.value)}
              placeholder="office, lab, garage"
              style={INPUT_STYLE}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
            <span className="muted">Local / LAN Endpoint (optional)</span>
            <input
              type="text"
              value={newEndpoint}
              onChange={(e) => setNewEndpoint(e.target.value)}
              placeholder="http://127.0.0.1:8123 or 192.168.1.40:80"
              style={INPUT_STYLE}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
            <span className="muted">Capabilities (comma-separated)</span>
            <input
              type="text"
              value={newCapabilities}
              onChange={(e) => setNewCapabilities(e.target.value)}
              placeholder="power, dimmer, telemetry"
              style={INPUT_STYLE}
            />
          </label>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', justifyContent: 'space-between' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12.5px' }}>
              <input
                type="checkbox"
                checked={newPower}
                onChange={(e) => setNewPower(e.target.checked)}
              />
              Power ON
            </label>
            <button type="submit" className="btn primary" disabled={registerBusy}>
              <Plus size={14} aria-hidden="true" />
              {registerBusy ? 'Saving…' : 'Register Device'}
            </button>
          </div>
        </form>

        {/* Registered Devices Grid */}
        {filteredDevices.length === 0 ? (
          <div style={{ ...PANEL_BOX_STYLE, marginTop: '12px' }}>
            <p className="muted" style={{ margin: 0 }}>
              No devices registered in this category yet. Use the form above to add a local workstation, smart-home controller, wearable, NAS, GPU node, or custom hardware device.
            </p>
          </div>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
              gap: '10px',
              marginTop: '12px',
            }}
          >
            {filteredDevices.map((dev) => {
              const cat = normalizeCategory(dev.kind);
              const meta = CATEGORY_META.find((c) => c.id === cat);
              const Icon = meta?.icon ?? Cpu;
              const isSelectedForScene = sceneTargetIds.includes(dev.id);
              const powerOn = dev.state.power === true;
              const latestProbe = lastProbeById[dev.id];

              return (
                <div
                  key={dev.id}
                  style={{
                    ...PANEL_BOX_STYLE,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    borderColor: isSelectedForScene ? 'var(--action)' : 'var(--line)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
                      <Icon size={15} aria-hidden="true" />
                      <strong style={{ fontSize: '13.5px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {dev.name}
                      </strong>
                    </div>
                    <span
                      className="tag"
                      style={{
                        color: dev.online ? 'var(--good)' : 'var(--bad)',
                      }}
                    >
                      {dev.online ? 'Online' : 'Offline'}
                    </span>
                  </div>

                  <div className="tags" style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                    <span className="tag">{meta?.label ?? dev.kind}</span>
                    {dev.room && <span className="tag">{dev.room}</span>}
                    <span className="tag">{powerOn ? 'Power: ON' : 'Power: OFF'}</span>
                    {dev.state.mode !== undefined && (
                      <span className="tag">Mode: {String(dev.state.mode)}</span>
                    )}
                  </div>

                  {dev.endpoint && (
                    <div className="muted" style={{ fontSize: '12px', wordBreak: 'break-all' }}>
                      Endpoint: <code>{dev.endpoint}</code>
                    </div>
                  )}

                  {dev.capabilities.length > 0 && (
                    <div className="muted" style={{ fontSize: '12px' }}>
                      Capabilities: {dev.capabilities.join(', ')}
                    </div>
                  )}

                  {(latestProbe || dev.lastProbeMessage) && (
                    <div
                      className="muted"
                      style={{
                        fontSize: '11.5px',
                        color: latestProbe?.blocked
                          ? 'var(--bad)'
                          : (latestProbe?.reachable ?? dev.lastProbeOk)
                            ? 'var(--good)'
                            : 'var(--text-3)',
                      }}
                    >
                      Probe: {latestProbe?.reason ?? dev.lastProbeMessage}
                      {(latestProbe?.latencyMs ?? dev.lastProbeLatencyMs) !== undefined
                        ? ` (${latestProbe?.latencyMs ?? dev.lastProbeLatencyMs} ms)`
                        : ''}
                    </div>
                  )}

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: 'auto', paddingTop: '4px' }}>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void handleToggleDevicePower(dev)}
                    >
                      <Power size={13} aria-hidden="true" />
                      {powerOn ? 'Power Off' : 'Power On'}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={probingId === dev.id || !dev.endpoint}
                      title={dev.endpoint ? `Probe ${dev.endpoint}` : 'Configure a local/LAN endpoint to probe'}
                      onClick={() => void handleProbeDevice(dev)}
                    >
                      <Radar size={13} aria-hidden="true" />
                      {probingId === dev.id ? 'Probing…' : 'Probe'}
                    </button>
                    <button
                      type="button"
                      className="btn quiet"
                      onClick={() => void handleToggleOnline(dev)}
                    >
                      {dev.online ? 'Set Offline' : 'Set Online'}
                    </button>
                    <button
                      type="button"
                      className="btn quiet"
                      aria-pressed={isSelectedForScene}
                      onClick={() => toggleSceneTarget(dev.id)}
                    >
                      {isSelectedForScene ? 'In Scene' : '+ Scene'}
                    </button>
                    <button
                      type="button"
                      className="btn quiet"
                      aria-label={`Remove ${dev.name}`}
                      onClick={() => void handleDeleteDevice(dev)}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Automation Scene Runner */}
        <form
          onSubmit={(e) => void handleRunScene(e)}
          style={{
            ...PANEL_BOX_STYLE,
            marginTop: '14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <strong style={{ fontSize: '13.5px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <Play size={14} aria-hidden="true" />
              Automation Scene Runner
            </strong>
            <span className="muted" style={{ fontSize: '12px' }}>
              {sceneTargetIds.length > 0
                ? `${sceneTargetIds.length} target device(s) selected`
                : 'Defaults to first 3 registered devices if none selected'}
            </span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
              gap: '10px',
              alignItems: 'end',
            }}
          >
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
              <span className="muted">Scene Name</span>
              <input
                type="text"
                value={sceneName}
                onChange={(e) => setSceneName(e.target.value)}
                style={INPUT_STYLE}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
              <span className="muted">Target Power State</span>
              <select
                value={scenePowerState}
                onChange={(e) => setScenePowerState(e.target.value as 'true' | 'false')}
                style={INPUT_STYLE}
              >
                <option value="true">Power ON (true)</option>
                <option value="false">Power OFF (false)</option>
              </select>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
              <span className="muted">Mode Patch</span>
              <input
                type="text"
                value={sceneMode}
                onChange={(e) => setSceneMode(e.target.value)}
                placeholder="focus, cinema, standby"
                style={INPUT_STYLE}
              />
            </label>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12.5px' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <input
                  type="checkbox"
                  checked={sceneDryRun}
                  onChange={(e) => setSceneDryRun(e.target.checked)}
                />
                Dry-run only (preview transitions)
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <input
                  type="checkbox"
                  checked={sceneSave}
                  onChange={(e) => setSceneSave(e.target.checked)}
                />
                Save scene definition
              </label>
            </div>

            <div>
              <button type="submit" className="btn primary" disabled={sceneBusy || devices.length === 0}>
                <Play size={14} aria-hidden="true" />
                {sceneBusy ? 'Running…' : sceneDryRun ? 'Simulate Scene' : 'Run Live Scene'}
              </button>
            </div>
          </div>

          {scenes.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
              <span className="muted" style={{ fontSize: '12px' }}>Saved scenes:</span>
              {scenes.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  className="btn"
                  disabled={sceneBusy}
                  onClick={() => void handleRunSavedScene(sc.id, sceneDryRun)}
                >
                  {sc.name} ({sc.actions.length})
                </button>
              ))}
            </div>
          )}

          {(lastAudit ?? recentAudits[recentAudits.length - 1]) && (() => {
            const audit = lastAudit ?? recentAudits[recentAudits.length - 1];
            return (
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: '8px',
                  background: 'var(--raised)',
                  fontSize: '12px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
                  <strong>
                    Audit {audit.auditId} · {audit.sceneName}
                  </strong>
                  <span className="tag">
                    {audit.dryRun ? 'Dry-Run' : 'Live Transition'} · {audit.transport}
                  </span>
                </div>
                <ul style={{ margin: '6px 0 0 16px', padding: 0 }}>
                  {audit.transitions.map((t, idx) => (
                    <li key={`${t.deviceId}-${idx}`} style={{ marginBottom: '2px' }}>
                      <strong>{t.deviceName}</strong>:{' '}
                      {t.applied ? 'Applied' : 'Not applied'} —{' '}
                      <code>{JSON.stringify(t.before)}</code> → <code>{JSON.stringify(t.after)}</code>
                      {t.reason ? ` (${t.reason})` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })()}
        </form>
      </article>

      {/* Section 3: P2P & LAN Peer Mesh (/api/media-mesh/p2p/handshake) */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <Network size={16} aria-hidden="true" />
            <h3>P2P &amp; LAN Peer Mesh</h3>
            <span className="tag">{verifiedPeers.filter((p) => p.verified).length} verified peers</span>
          </div>
        </header>

        <p className="muted" style={{ marginTop: '4px' }}>
          Create opt-in signed capability manifests and verify peer handshakes with HMAC-SHA256 over loopback or private LAN addresses.
        </p>

        {meshError && (
          <p className="muted" style={{ color: 'var(--bad)', marginTop: '8px' }}>
            {meshError}
          </p>
        )}
        {meshNotice && (
          <p className="muted" style={{ color: 'var(--good)', marginTop: '8px' }}>
            {meshNotice}
          </p>
        )}

        <form
          onSubmit={(e) => void handleCreatePeerManifest(e)}
          style={{
            ...PANEL_BOX_STYLE,
            marginTop: '10px',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
            gap: '10px',
            alignItems: 'end',
          }}
        >
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
            <span className="muted">Peer ID</span>
            <input
              type="text"
              value={peerId}
              onChange={(e) => setPeerId(e.target.value)}
              style={INPUT_STYLE}
              required
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
            <span className="muted">Display Name</span>
            <input
              type="text"
              value={peerDisplayName}
              onChange={(e) => setPeerDisplayName(e.target.value)}
              style={INPUT_STYLE}
              required
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
            <span className="muted">Bind Address</span>
            <input
              type="text"
              value={peerBindAddress}
              onChange={(e) => setPeerBindAddress(e.target.value)}
              placeholder="127.0.0.1 or LAN IP"
              style={INPUT_STYLE}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
            <span className="muted">Capabilities</span>
            <input
              type="text"
              value={peerCapabilities}
              onChange={(e) => setPeerCapabilities(e.target.value)}
              style={INPUT_STYLE}
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
            <span className="muted">Shared Secret (min 8 chars)</span>
            <input
              type="password"
              value={peerSecret}
              onChange={(e) => setPeerSecret(e.target.value)}
              style={INPUT_STYLE}
              minLength={8}
              required
            />
          </label>

          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
            <span className="muted">TTL (seconds)</span>
            <input
              type="number"
              min={15}
              max={86400}
              value={peerTtlSec}
              onChange={(e) => setPeerTtlSec(e.target.value)}
              style={INPUT_STYLE}
            />
          </label>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', justifyContent: 'space-between' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12.5px' }}>
              <input
                type="checkbox"
                checked={peerOptIn}
                onChange={(e) => setPeerOptIn(e.target.checked)}
              />
              Opt-in Mesh
            </label>
            <button type="submit" className="btn primary" disabled={meshBusy}>
              <KeyRound size={14} aria-hidden="true" />
              {meshBusy ? 'Signing…' : 'Create Manifest'}
            </button>
          </div>
        </form>

        {activeManifest && (
          <div style={{ ...PANEL_BOX_STYLE, marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <strong style={{ fontSize: '13px' }}>
                Signed Peer Manifest · {activeManifest.peerId}
              </strong>
              <div className="tags" style={{ display: 'flex', gap: '6px' }}>
                <span className="tag">{activeManifest.algorithm}</span>
                <span className="tag">{activeManifest.loopbackOnly ? 'Loopback Only' : `LAN ${activeManifest.bindAddress}`}</span>
              </div>
            </div>

            <div className="muted" style={{ fontSize: '12px', wordBreak: 'break-all' }}>
              Signature: <code>{activeManifest.signatureHex}</code>
            </div>
            <div className="muted" style={{ fontSize: '12px' }}>
              Capabilities: {activeManifest.capabilities.join(', ') || 'none'} · Expires:{' '}
              {new Date(activeManifest.expiresAt).toLocaleTimeString()}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
              <input
                type="password"
                value={verifySecret}
                onChange={(e) => setVerifySecret(e.target.value)}
                placeholder="Shared secret for verification"
                aria-label="Shared secret for handshake verification"
                style={{ ...INPUT_STYLE, maxWidth: '280px' }}
              />
              <button
                type="button"
                className="btn primary"
                disabled={meshBusy}
                onClick={() => void handleVerifyManifest()}
              >
                <ShieldCheck size={14} aria-hidden="true" />
                Verify HMAC-SHA256 Handshake
              </button>
            </div>
          </div>
        )}

        {/* Verified Peers List */}
        <div style={{ marginTop: '12px' }}>
          <strong style={{ fontSize: '13px' }}>Handshake Verification Log</strong>
          {verifiedPeers.length === 0 ? (
            <p className="muted" style={{ marginTop: '4px' }}>
              No peer handshakes verified in this session yet. Create a capability manifest above and run HMAC-SHA256 verification to add a peer.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '8px' }}>
              {verifiedPeers.map((entry) => (
                <div
                  key={entry.manifest.nonce}
                  style={{
                    ...PANEL_BOX_STYLE,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '8px',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600 }}>
                      {entry.verified ? (
                        <CheckCircle2 size={14} style={{ color: 'var(--good)' }} aria-hidden="true" />
                      ) : (
                        <XCircle size={14} style={{ color: 'var(--bad)' }} aria-hidden="true" />
                      )}
                      {entry.manifest.displayName} <span className="muted">({entry.manifest.peerId})</span>
                    </div>
                    <div className="muted" style={{ fontSize: '12px', marginTop: '2px' }}>
                      {entry.manifest.bindAddress} · {entry.manifest.capabilities.join(', ')}
                      {entry.reason ? ` · ${entry.reason}` : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span className="tag">
                      {entry.manifest.loopbackOnly ? 'Loopback' : 'LAN'}
                    </span>
                    <span
                      className="tag"
                      style={{ color: entry.verified ? 'var(--good)' : 'var(--bad)' }}
                    >
                      {entry.verified ? (
                        <>
                          <ShieldCheck size={12} style={{ marginRight: '4px', verticalAlign: '-2px' }} />
                          Verified
                        </>
                      ) : (
                        <>
                          <ShieldAlert size={12} style={{ marginRight: '4px', verticalAlign: '-2px' }} />
                          Rejected
                        </>
                      )}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </article>
    </div>
  );
}
