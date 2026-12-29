import crypto from 'node:crypto';

// ============================================================================
// 1. Smart Home, Wearables & Device Bridge Simulator
//    (U1-0066, U1-0092, U1-0248, U1-0389, U1-0432–U1-0439)
// ============================================================================

export const DEVICE_KINDS = [
  'smart-home',
  'watch',
  'glasses',
  'ar',
  'vr',
  'tv',
  'vehicle',
  'nas',
  'gpu-node',
  'dedicated-host',
  'wearable',
] as const;

export type DeviceKind = (typeof DEVICE_KINDS)[number];
export type DeviceTransport = 'software-simulator' | 'hardware-adapter';
export type DeviceStateValue = string | number | boolean;
export type DeviceState = Record<string, DeviceStateValue>;

export interface DeviceRecord {
  id: string;
  name: string;
  kind: DeviceKind;
  room?: string;
  capabilities: string[];
  state: DeviceState;
  online: boolean;
  transport: DeviceTransport;
  adapterId?: string;
  registeredAt: string;
  updatedAt: string;
}

export interface RegisterDeviceInput {
  id?: string;
  name: string;
  kind: DeviceKind;
  room?: string;
  capabilities?: string[];
  state?: DeviceState;
  online?: boolean;
  adapterId?: string;
}

export interface UpdateDevicePatch {
  name?: string;
  room?: string;
  capabilities?: string[];
  state?: DeviceState;
  online?: boolean;
  adapterId?: string;
}

export interface DeviceQueryFilter {
  kind?: DeviceKind;
  room?: string;
  online?: boolean;
  capability?: string;
}

export interface SceneCondition {
  deviceId: string;
  key: string;
  equals: DeviceStateValue;
}

export interface SceneAction {
  deviceId: string;
  patch: DeviceState;
}

export interface AutomationScene {
  id: string;
  name: string;
  description?: string;
  conditions: SceneCondition[];
  actions: SceneAction[];
  createdAt: string;
}

export interface DefineSceneInput {
  id?: string;
  name: string;
  description?: string;
  conditions?: SceneCondition[];
  actions: SceneAction[];
}

export interface DeviceTransitionAudit {
  deviceId: string;
  deviceName: string;
  transport: DeviceTransport;
  before: DeviceState;
  after: DeviceState;
  applied: boolean;
  reason?: string;
}

export interface SceneExecutionAudit {
  auditId: string;
  timestamp: string;
  sceneId: string;
  sceneName: string;
  dryRun: boolean;
  transport: DeviceTransport;
  conditionsMatched: boolean;
  transitions: DeviceTransitionAudit[];
}

export interface RunSceneOptions {
  sceneId?: string;
  scene?: DefineSceneInput;
  dryRun?: boolean;
}

export class DeviceBridgeRegistry {
  private readonly devices = new Map<string, DeviceRecord>();
  private readonly scenes = new Map<string, AutomationScene>();
  private readonly auditTrail: SceneExecutionAudit[] = [];

  registerDevice(input: RegisterDeviceInput): DeviceRecord {
    const id = input.id?.trim() || `dev-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const transport: DeviceTransport = input.adapterId ? 'hardware-adapter' : 'software-simulator';
    const record: DeviceRecord = {
      id,
      name: input.name.trim(),
      kind: input.kind,
      ...(input.room !== undefined ? { room: input.room.trim() } : {}),
      capabilities: Array.from(new Set((input.capabilities ?? []).map((c) => c.trim()).filter(Boolean))),
      state: { ...(input.state ?? {}) },
      online: input.online ?? true,
      transport,
      ...(input.adapterId ? { adapterId: input.adapterId } : {}),
      registeredAt: now,
      updatedAt: now,
    };
    this.devices.set(id, record);
    return this.cloneDevice(record);
  }

  updateDevice(id: string, patch: UpdateDevicePatch): DeviceRecord {
    const existing = this.devices.get(id);
    if (!existing) {
      throw new Error(`Device not found: ${id}`);
    }
    const updated: DeviceRecord = {
      ...existing,
      ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      ...(patch.room !== undefined ? { room: patch.room.trim() } : {}),
      ...(patch.capabilities !== undefined
        ? { capabilities: Array.from(new Set(patch.capabilities.map((c) => c.trim()).filter(Boolean))) }
        : {}),
      ...(patch.state !== undefined ? { state: { ...existing.state, ...patch.state } } : {}),
      ...(patch.online !== undefined ? { online: patch.online } : {}),
      ...(patch.adapterId !== undefined
        ? {
            adapterId: patch.adapterId || undefined,
            transport: patch.adapterId ? 'hardware-adapter' : 'software-simulator',
          }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    this.devices.set(id, updated);
    return this.cloneDevice(updated);
  }

  getDevice(id: string): DeviceRecord | undefined {
    const found = this.devices.get(id);
    return found ? this.cloneDevice(found) : undefined;
  }

  queryDevices(filter: DeviceQueryFilter = {}): DeviceRecord[] {
    const results: DeviceRecord[] = [];
    for (const dev of this.devices.values()) {
      if (filter.kind !== undefined && dev.kind !== filter.kind) continue;
      if (filter.room !== undefined && dev.room !== filter.room) continue;
      if (filter.online !== undefined && dev.online !== filter.online) continue;
      if (filter.capability !== undefined && !dev.capabilities.includes(filter.capability)) continue;
      results.push(this.cloneDevice(dev));
    }
    return results;
  }

  defineScene(input: DefineSceneInput): AutomationScene {
    const id = input.id?.trim() || `scene-${crypto.randomUUID().slice(0, 8)}`;
    const scene: AutomationScene = {
      id,
      name: input.name.trim(),
      ...(input.description !== undefined ? { description: input.description.trim() } : {}),
      conditions: (input.conditions ?? []).map((c) => ({ ...c })),
      actions: input.actions.map((a) => ({ deviceId: a.deviceId, patch: { ...a.patch } })),
      createdAt: new Date().toISOString(),
    };
    this.scenes.set(id, scene);
    return {
      ...scene,
      conditions: scene.conditions.map((c) => ({ ...c })),
      actions: scene.actions.map((a) => ({ deviceId: a.deviceId, patch: { ...a.patch } })),
    };
  }

  listScenes(): AutomationScene[] {
    return Array.from(this.scenes.values()).map((s) => ({
      ...s,
      conditions: s.conditions.map((c) => ({ ...c })),
      actions: s.actions.map((a) => ({ deviceId: a.deviceId, patch: { ...a.patch } })),
    }));
  }

  runScene(opts: RunSceneOptions): SceneExecutionAudit {
    let scene: AutomationScene | undefined;
    if (opts.sceneId) {
      scene = this.scenes.get(opts.sceneId);
      if (!scene) {
        throw new Error(`Scene not found: ${opts.sceneId}`);
      }
    } else if (opts.scene) {
      scene = {
        id: opts.scene.id?.trim() || `inline-${crypto.randomUUID().slice(0, 8)}`,
        name: opts.scene.name.trim(),
        ...(opts.scene.description !== undefined ? { description: opts.scene.description.trim() } : {}),
        conditions: (opts.scene.conditions ?? []).map((c) => ({ ...c })),
        actions: opts.scene.actions.map((a) => ({ deviceId: a.deviceId, patch: { ...a.patch } })),
        createdAt: new Date().toISOString(),
      };
    } else {
      throw new Error('Either sceneId or scene definition must be provided.');
    }

    const dryRun = opts.dryRun ?? false;
    const conditionsMatched = scene.conditions.every((cond) => {
      const dev = this.devices.get(cond.deviceId);
      if (!dev || !dev.online) return false;
      return dev.state[cond.key] === cond.equals;
    });

    const transitions: DeviceTransitionAudit[] = [];
    let allHardware = scene.actions.length > 0;

    for (const action of scene.actions) {
      const dev = this.devices.get(action.deviceId);
      if (!dev) {
        allHardware = false;
        transitions.push({
          deviceId: action.deviceId,
          deviceName: '(unknown)',
          transport: 'software-simulator',
          before: {},
          after: {},
          applied: false,
          reason: 'Device not registered',
        });
        continue;
      }

      if (dev.transport !== 'hardware-adapter') {
        allHardware = false;
      }

      const before: DeviceState = { ...dev.state };
      const after: DeviceState = { ...dev.state, ...action.patch };

      if (!conditionsMatched) {
        transitions.push({
          deviceId: dev.id,
          deviceName: dev.name,
          transport: dev.transport,
          before,
          after: before,
          applied: false,
          reason: 'Scene conditions not met',
        });
        continue;
      }

      if (!dev.online) {
        transitions.push({
          deviceId: dev.id,
          deviceName: dev.name,
          transport: dev.transport,
          before,
          after: before,
          applied: false,
          reason: 'Device is offline',
        });
        continue;
      }

      if (!dryRun) {
        dev.state = after;
        dev.updatedAt = new Date().toISOString();
      }

      transitions.push({
        deviceId: dev.id,
        deviceName: dev.name,
        transport: dev.transport,
        before,
        after,
        applied: !dryRun,
        ...(dryRun ? { reason: 'Dry-run simulation only (state not mutated)' } : {}),
      });
    }

    const audit: SceneExecutionAudit = {
      auditId: `audit-${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      sceneId: scene.id,
      sceneName: scene.name,
      dryRun,
      transport: allHardware ? 'hardware-adapter' : 'software-simulator',
      conditionsMatched,
      transitions,
    };

    this.auditTrail.push(audit);
    return audit;
  }

  getAuditTrail(limit?: number): SceneExecutionAudit[] {
    if (limit !== undefined && limit >= 0) {
      return this.auditTrail.slice(-limit);
    }
    return [...this.auditTrail];
  }

  private cloneDevice(dev: DeviceRecord): DeviceRecord {
    return {
      ...dev,
      capabilities: [...dev.capabilities],
      state: { ...dev.state },
    };
  }
}

// ============================================================================
// 2. CAD / 3D Printing / G-Code / BIM / Industrial Engine
//    (U1-0492–U1-0496, U1-0503, U1-0509, U1-0510)
// ============================================================================

export type ParametricShape = 'box' | 'cylinder' | 'bracket';

export interface ParametricStlOptions {
  shape: ParametricShape;
  widthMm: number;
  depthMm: number;
  heightMm: number;
  segments?: number;
}

export interface ParametricStlResult {
  shape: ParametricShape;
  stlText: string;
  triangleCount: number;
  volumeCm3: number;
  boundingBoxMm: {
    min: [number, number, number];
    max: [number, number, number];
    size: [number, number, number];
  };
  filamentWeightG: {
    pla: number;
    petg: number;
    abs: number;
  };
  estimatedPrintTimeMin: number;
}

type Vec3 = [number, number, number];
type Triangle = [Vec3, Vec3, Vec3];

function computeNormal(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz);
  if (len === 0) return [0, 0, 0];
  return [nx / len, ny / len, nz / len];
}

function signedMeshVolumeMm3(triangles: Triangle[]): number {
  let sum = 0;
  for (const [a, b, c] of triangles) {
    const crossX = b[1] * c[2] - b[2] * c[1];
    const crossY = b[2] * c[0] - b[0] * c[2];
    const crossZ = b[0] * c[1] - b[1] * c[0];
    sum += (a[0] * crossX + a[1] * crossY + a[2] * crossZ) / 6;
  }
  return Math.abs(sum);
}

function formatNum(n: number): string {
  const cleaned = Math.abs(n) < 1e-9 ? 0 : n;
  return Number(cleaned.toFixed(6)).toString();
}

function buildBoxTriangles(w: number, d: number, h: number): Triangle[] {
  const p000: Vec3 = [0, 0, 0];
  const p100: Vec3 = [w, 0, 0];
  const p110: Vec3 = [w, d, 0];
  const p010: Vec3 = [0, d, 0];
  const p001: Vec3 = [0, 0, h];
  const p101: Vec3 = [w, 0, h];
  const p111: Vec3 = [w, d, h];
  const p011: Vec3 = [0, d, h];

  return [
    // Bottom (z = 0, normal -Z)
    [p000, p110, p100],
    [p000, p010, p110],
    // Top (z = h, normal +Z)
    [p001, p101, p111],
    [p001, p111, p011],
    // Front (y = 0, normal -Y)
    [p000, p100, p101],
    [p000, p101, p001],
    // Back (y = d, normal +Y)
    [p010, p111, p110],
    [p010, p011, p111],
    // Left (x = 0, normal -X)
    [p000, p001, p011],
    [p000, p011, p010],
    // Right (x = w, normal +X)
    [p100, p110, p111],
    [p100, p111, p101],
  ];
}

function buildCylinderTriangles(w: number, d: number, h: number, segments: number): Triangle[] {
  const rx = w / 2;
  const ry = d / 2;
  const cx = rx;
  const cy = ry;
  const bottomCenter: Vec3 = [cx, cy, 0];
  const topCenter: Vec3 = [cx, cy, h];
  const ringBottom: Vec3[] = [];
  const ringTop: Vec3[] = [];

  for (let i = 0; i < segments; i++) {
    const theta = (2 * Math.PI * i) / segments;
    const x = cx + rx * Math.cos(theta);
    const y = cy + ry * Math.sin(theta);
    ringBottom.push([x, y, 0]);
    ringTop.push([x, y, h]);
  }

  const tris: Triangle[] = [];
  for (let i = 0; i < segments; i++) {
    const next = (i + 1) % segments;
    const b0 = ringBottom[i];
    const b1 = ringBottom[next];
    const t0 = ringTop[i];
    const t1 = ringTop[next];

    // Bottom cap (outward -Z)
    tris.push([bottomCenter, b1, b0]);
    // Top cap (outward +Z)
    tris.push([topCenter, t0, t1]);
    // Side quad
    tris.push([b0, b1, t1]);
    tris.push([b0, t1, t0]);
  }
  return tris;
}

function buildBracketTriangles(w: number, d: number, h: number): Triangle[] {
  // L-shaped bracket extruded along X from 0..w.
  // Cross-section in YZ plane:
  // (0,0) -> (d,0) -> (d,t) -> (t,t) -> (t,h) -> (0,h)
  const t = Math.min(d, h) * 0.25;
  const profile: Array<[number, number]> = [
    [0, 0],
    [d, 0],
    [d, t],
    [t, t],
    [t, h],
    [0, h],
  ];

  const left = (idx: number): Vec3 => [0, profile[idx][0], profile[idx][1]];
  const right = (idx: number): Vec3 => [w, profile[idx][0], profile[idx][1]];

  const tris: Triangle[] = [];

  // Left cap (x = 0, normal -X): split L into 2 quads (4 triangles)
  // Base quad: 0,1,2,3 ; Upright quad: 0,3,4,5
  tris.push([left(0), left(2), left(1)]);
  tris.push([left(0), left(3), left(2)]);
  tris.push([left(0), left(4), left(3)]);
  tris.push([left(0), left(5), left(4)]);

  // Right cap (x = w, normal +X)
  tris.push([right(0), right(1), right(2)]);
  tris.push([right(0), right(2), right(3)]);
  tris.push([right(0), right(3), right(4)]);
  tris.push([right(0), right(4), right(5)]);

  // 6 side walls along X
  for (let i = 0; i < profile.length; i++) {
    const next = (i + 1) % profile.length;
    const l0 = left(i);
    const l1 = left(next);
    const r0 = right(i);
    const r1 = right(next);
    tris.push([l0, l1, r1]);
    tris.push([l0, r1, r0]);
  }

  return tris;
}

export function generateParametricStl(opts: ParametricStlOptions): ParametricStlResult {
  const { shape, widthMm, depthMm, heightMm } = opts;
  if (!Number.isFinite(widthMm) || widthMm <= 0) {
    throw new Error('widthMm must be a positive finite number.');
  }
  if (!Number.isFinite(depthMm) || depthMm <= 0) {
    throw new Error('depthMm must be a positive finite number.');
  }
  if (!Number.isFinite(heightMm) || heightMm <= 0) {
    throw new Error('heightMm must be a positive finite number.');
  }

  const segments = Math.max(8, Math.min(128, Math.round(opts.segments ?? 24)));
  let triangles: Triangle[];

  if (shape === 'box') {
    triangles = buildBoxTriangles(widthMm, depthMm, heightMm);
  } else if (shape === 'cylinder') {
    triangles = buildCylinderTriangles(widthMm, depthMm, heightMm, segments);
  } else if (shape === 'bracket') {
    triangles = buildBracketTriangles(widthMm, depthMm, heightMm);
  } else {
    throw new Error(`Unsupported shape: ${String(shape)}`);
  }

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  const lines: string[] = [`solid u1_${shape}`];
  for (const [a, b, c] of triangles) {
    for (const v of [a, b, c]) {
      if (v[0] < minX) minX = v[0];
      if (v[1] < minY) minY = v[1];
      if (v[2] < minZ) minZ = v[2];
      if (v[0] > maxX) maxX = v[0];
      if (v[1] > maxY) maxY = v[1];
      if (v[2] > maxZ) maxZ = v[2];
    }
    const n = computeNormal(a, b, c);
    lines.push(`  facet normal ${formatNum(n[0])} ${formatNum(n[1])} ${formatNum(n[2])}`);
    lines.push('    outer loop');
    lines.push(`      vertex ${formatNum(a[0])} ${formatNum(a[1])} ${formatNum(a[2])}`);
    lines.push(`      vertex ${formatNum(b[0])} ${formatNum(b[1])} ${formatNum(b[2])}`);
    lines.push(`      vertex ${formatNum(c[0])} ${formatNum(c[1])} ${formatNum(c[2])}`);
    lines.push('    endloop');
    lines.push('  endfacet');
  }
  lines.push(`endsolid u1_${shape}`);

  const volumeMm3 = signedMeshVolumeMm3(triangles);
  const volumeCm3 = Number((volumeMm3 / 1000).toFixed(4));

  // Standard filament densities (g/cm³): PLA 1.24, PETG 1.27, ABS 1.04
  const filamentWeightG = {
    pla: Number((volumeCm3 * 1.24).toFixed(2)),
    petg: Number((volumeCm3 * 1.27).toFixed(2)),
    abs: Number((volumeCm3 * 1.04).toFixed(2)),
  };

  // Effective average volumetric rate ~8 mm³/s (0.48 cm³/min) + 4 min heat/homing overhead
  const estimatedPrintTimeMin = Number((4 + volumeCm3 / 0.48).toFixed(1));

  return {
    shape,
    stlText: lines.join('\n'),
    triangleCount: triangles.length,
    volumeCm3,
    boundingBoxMm: {
      min: [Number(minX.toFixed(4)), Number(minY.toFixed(4)), Number(minZ.toFixed(4))],
      max: [Number(maxX.toFixed(4)), Number(maxY.toFixed(4)), Number(maxZ.toFixed(4))],
      size: [
        Number((maxX - minX).toFixed(4)),
        Number((maxY - minY).toFixed(4)),
        Number((maxZ - minZ).toFixed(4)),
      ],
    },
    filamentWeightG,
    estimatedPrintTimeMin,
  };
}

export interface GcodeValidationLimits {
  maxNozzleC?: number;
  maxBedC?: number;
  bedXMm?: number;
  bedYMm?: number;
  bedZMm?: number;
}

export interface GcodeIssue {
  line: number;
  code: string;
  message: string;
}

export interface GcodeValidationReport {
  safe: boolean;
  lineCount: number;
  commandCount: number;
  maxNozzleTempC: number;
  maxBedTempC: number;
  boundsMm: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
  };
  errors: GcodeIssue[];
  warnings: GcodeIssue[];
}

const UNSAFE_GCODE_COMMANDS: Record<string, string> = {
  M112: 'Emergency stop command (M112) found in G-code stream.',
  M302: 'Cold extrusion override (M302) is unsafe for unattended printing.',
  M502: 'EEPROM factory reset (M502) is disallowed in print files.',
  M999: 'Restart-after-error command (M999) is disallowed in print files.',
  M303: 'PID autotune (M303) should not be embedded in a print job.',
};

export function validateGcode(gcode: string, limits: GcodeValidationLimits = {}): GcodeValidationReport {
  const maxNozzleC = limits.maxNozzleC ?? 300;
  const maxBedC = limits.maxBedC ?? 120;
  const bedXMm = limits.bedXMm ?? 250;
  const bedYMm = limits.bedYMm ?? 250;
  const bedZMm = limits.bedZMm ?? 250;

  const rawLines = gcode.split(/\r?\n/);
  const errors: GcodeIssue[] = [];
  const warnings: GcodeIssue[] = [];

  let commandCount = 0;
  let maxNozzleTempC = 0;
  let maxBedTempC = 0;
  let absoluteMode = true;
  let curX = 0;
  let curY = 0;
  let curZ = 0;
  let hasMove = false;
  let minX = 0;
  let maxX = 0;
  let minY = 0;
  let maxY = 0;
  let minZ = 0;
  let maxZ = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const lineNum = i + 1;
    const stripped = rawLines[i].split(';')[0].trim();
    if (!stripped) continue;

    const tokens = stripped.split(/\s+/);
    const cmd = tokens[0].toUpperCase();
    if (!/^[GM]\d+$/.test(cmd)) {
      warnings.push({ line: lineNum, code: 'UNKNOWN_TOKEN', message: `Unrecognized G-code token "${cmd}".` });
      continue;
    }

    commandCount++;

    if (UNSAFE_GCODE_COMMANDS[cmd]) {
      errors.push({ line: lineNum, code: `UNSAFE_${cmd}`, message: UNSAFE_GCODE_COMMANDS[cmd] });
      continue;
    }

    const params = new Map<string, number>();
    for (let t = 1; t < tokens.length; t++) {
      const m = /^([A-Za-z])([-+]?\d*\.?\d+)$/.exec(tokens[t]);
      if (m) {
        params.set(m[1].toUpperCase(), Number(m[2]));
      }
    }

    if (cmd === 'G90') {
      absoluteMode = true;
    } else if (cmd === 'G91') {
      absoluteMode = false;
    } else if (cmd === 'M104' || cmd === 'M109') {
      const temp = params.get('S');
      if (temp !== undefined) {
        if (temp > maxNozzleTempC) maxNozzleTempC = temp;
        if (temp < 0 || temp > maxNozzleC) {
          errors.push({
            line: lineNum,
            code: 'NOZZLE_TEMP_LIMIT',
            message: `Nozzle temperature ${temp}°C exceeds safety limit (0–${maxNozzleC}°C).`,
          });
        }
      }
    } else if (cmd === 'M140' || cmd === 'M190') {
      const temp = params.get('S');
      if (temp !== undefined) {
        if (temp > maxBedTempC) maxBedTempC = temp;
        if (temp < 0 || temp > maxBedC) {
          errors.push({
            line: lineNum,
            code: 'BED_TEMP_LIMIT',
            message: `Bed temperature ${temp}°C exceeds safety limit (0–${maxBedC}°C).`,
          });
        }
      }
    } else if (cmd === 'G0' || cmd === 'G1') {
      const x = params.get('X');
      const y = params.get('Y');
      const z = params.get('Z');

      if (x !== undefined) curX = absoluteMode ? x : curX + x;
      if (y !== undefined) curY = absoluteMode ? y : curY + y;
      if (z !== undefined) curZ = absoluteMode ? z : curZ + z;

      if (x !== undefined || y !== undefined || z !== undefined) {
        if (!hasMove) {
          hasMove = true;
          minX = maxX = curX;
          minY = maxY = curY;
          minZ = maxZ = curZ;
        } else {
          if (curX < minX) minX = curX;
          if (curX > maxX) maxX = curX;
          if (curY < minY) minY = curY;
          if (curY > maxY) maxY = curY;
          if (curZ < minZ) minZ = curZ;
          if (curZ > maxZ) maxZ = curZ;
        }

        if (curX < 0 || curX > bedXMm) {
          errors.push({
            line: lineNum,
            code: 'BED_BOUNDS_X',
            message: `X=${curX}mm is outside bed bounds (0–${bedXMm}mm).`,
          });
        }
        if (curY < 0 || curY > bedYMm) {
          errors.push({
            line: lineNum,
            code: 'BED_BOUNDS_Y',
            message: `Y=${curY}mm is outside bed bounds (0–${bedYMm}mm).`,
          });
        }
        if (curZ < 0 || curZ > bedZMm) {
          errors.push({
            line: lineNum,
            code: 'BED_BOUNDS_Z',
            message: `Z=${curZ}mm is outside build height (0–${bedZMm}mm).`,
          });
        }
      }
    }
  }

  return {
    safe: errors.length === 0,
    lineCount: rawLines.length,
    commandCount,
    maxNozzleTempC,
    maxBedTempC,
    boundsMm: {
      minX: Number(minX.toFixed(3)),
      maxX: Number(maxX.toFixed(3)),
      minY: Number(minY.toFixed(3)),
      maxY: Number(maxY.toFixed(3)),
      minZ: Number(minZ.toFixed(3)),
      maxZ: Number(maxZ.toFixed(3)),
    },
    errors,
    warnings,
  };
}

export interface BimBomItemInput {
  name: string;
  category: string;
  quantity: number;
  unit: string;
  unitCost: number;
  wastePct?: number;
}

export interface BimBomItemResult extends BimBomItemInput {
  wastePct: number;
  baseCost: number;
  wasteAllowance: number;
  lineTotal: number;
}

export interface BimBomCategorySummary {
  itemCount: number;
  baseCost: number;
  wasteAllowance: number;
  totalCost: number;
}

export interface BimBomEstimate {
  items: BimBomItemResult[];
  subtotal: number;
  wasteAllowance: number;
  subtotalWithWaste: number;
  contingencyPct: number;
  contingency: number;
  grandTotal: number;
  categoryBreakdown: Record<string, BimBomCategorySummary>;
}

export function estimateBimBom(
  items: BimBomItemInput[],
  opts: { contingencyPct?: number } = {},
): BimBomEstimate {
  const contingencyPct = opts.contingencyPct ?? 10;
  if (!Number.isFinite(contingencyPct) || contingencyPct < 0) {
    throw new Error('contingencyPct must be a non-negative finite number.');
  }

  let subtotal = 0;
  let wasteAllowance = 0;
  const categoryBreakdown: Record<string, BimBomCategorySummary> = {};
  const enriched: BimBomItemResult[] = [];

  for (const item of items) {
    const wastePct = item.wastePct ?? 0;
    const baseCost = item.quantity * item.unitCost;
    const itemWaste = baseCost * (wastePct / 100);
    const lineTotal = baseCost + itemWaste;

    subtotal += baseCost;
    wasteAllowance += itemWaste;

    const cat = item.category.trim() || 'Uncategorized';
    if (!categoryBreakdown[cat]) {
      categoryBreakdown[cat] = { itemCount: 0, baseCost: 0, wasteAllowance: 0, totalCost: 0 };
    }
    categoryBreakdown[cat].itemCount += 1;
    categoryBreakdown[cat].baseCost += baseCost;
    categoryBreakdown[cat].wasteAllowance += itemWaste;
    categoryBreakdown[cat].totalCost += lineTotal;

    enriched.push({
      ...item,
      wastePct,
      baseCost: Number(baseCost.toFixed(2)),
      wasteAllowance: Number(itemWaste.toFixed(2)),
      lineTotal: Number(lineTotal.toFixed(2)),
    });
  }

  for (const cat of Object.keys(categoryBreakdown)) {
    categoryBreakdown[cat].baseCost = Number(categoryBreakdown[cat].baseCost.toFixed(2));
    categoryBreakdown[cat].wasteAllowance = Number(categoryBreakdown[cat].wasteAllowance.toFixed(2));
    categoryBreakdown[cat].totalCost = Number(categoryBreakdown[cat].totalCost.toFixed(2));
  }

  const subtotalWithWaste = subtotal + wasteAllowance;
  const contingency = subtotalWithWaste * (contingencyPct / 100);
  const grandTotal = subtotalWithWaste + contingency;

  return {
    items: enriched,
    subtotal: Number(subtotal.toFixed(2)),
    wasteAllowance: Number(wasteAllowance.toFixed(2)),
    subtotalWithWaste: Number(subtotalWithWaste.toFixed(2)),
    contingencyPct,
    contingency: Number(contingency.toFixed(2)),
    grandTotal: Number(grandTotal.toFixed(2)),
    categoryBreakdown,
  };
}

export interface GeoPoint {
  lat: number;
  lon: number;
}

export interface FleetStop extends GeoPoint {
  id: string;
  demand?: number;
}

export interface OptimizeFleetRouteOptions {
  depot: GeoPoint;
  stops: FleetStop[];
  averageSpeedKmh?: number;
  serviceTimeMinPerStop?: number;
  returnToDepot?: boolean;
}

export interface FleetRouteLeg {
  fromId: string;
  toId: string;
  distanceKm: number;
}

export interface FleetRouteResult {
  depot: GeoPoint;
  orderedStops: FleetStop[];
  legs: FleetRouteLeg[];
  distanceMatrixKm: number[][];
  totalDistanceKm: number;
  totalDemand: number;
  estimatedDriveTimeMin: number;
  estimatedServiceTimeMin: number;
  estimatedTotalEtaMin: number;
}

export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const R = 6371.0088;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function optimizeFleetRoute(opts: OptimizeFleetRouteOptions): FleetRouteResult {
  const averageSpeedKmh = opts.averageSpeedKmh ?? 45;
  const serviceTimeMinPerStop = opts.serviceTimeMinPerStop ?? 8;
  const returnToDepot = opts.returnToDepot ?? true;

  if (!Number.isFinite(averageSpeedKmh) || averageSpeedKmh <= 0) {
    throw new Error('averageSpeedKmh must be a positive finite number.');
  }

  const allPoints: Array<{ id: string; lat: number; lon: number }> = [
    { id: 'depot', lat: opts.depot.lat, lon: opts.depot.lon },
    ...opts.stops.map((s) => ({ id: s.id, lat: s.lat, lon: s.lon })),
  ];

  const n = allPoints.length;
  const distanceMatrixKm: number[][] = Array.from({ length: n }, () => Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dist = Number(haversineKm(allPoints[i], allPoints[j]).toFixed(4));
      distanceMatrixKm[i][j] = dist;
      distanceMatrixKm[j][i] = dist;
    }
  }

  const unvisited = new Set<number>();
  for (let i = 1; i < n; i++) unvisited.add(i);

  const orderedStops: FleetStop[] = [];
  const legs: FleetRouteLeg[] = [];
  let currentIdx = 0;
  let totalDistanceKm = 0;

  while (unvisited.size > 0) {
    let bestIdx = -1;
    let bestDist = Infinity;
    for (const candidate of unvisited) {
      const d = distanceMatrixKm[currentIdx][candidate];
      if (d < bestDist) {
        bestDist = d;
        bestIdx = candidate;
      }
    }
    unvisited.delete(bestIdx);
    const stop = opts.stops[bestIdx - 1];
    orderedStops.push(stop);
    legs.push({
      fromId: allPoints[currentIdx].id,
      toId: stop.id,
      distanceKm: bestDist,
    });
    totalDistanceKm += bestDist;
    currentIdx = bestIdx;
  }

  if (returnToDepot && orderedStops.length > 0) {
    const returnDist = distanceMatrixKm[currentIdx][0];
    legs.push({
      fromId: allPoints[currentIdx].id,
      toId: 'depot',
      distanceKm: returnDist,
    });
    totalDistanceKm += returnDist;
  }

  const totalDemand = orderedStops.reduce((acc, s) => acc + (s.demand ?? 0), 0);
  const estimatedDriveTimeMin = (totalDistanceKm / averageSpeedKmh) * 60;
  const estimatedServiceTimeMin = orderedStops.length * serviceTimeMinPerStop;
  const estimatedTotalEtaMin = estimatedDriveTimeMin + estimatedServiceTimeMin;

  return {
    depot: { ...opts.depot },
    orderedStops,
    legs,
    distanceMatrixKm,
    totalDistanceKm: Number(totalDistanceKm.toFixed(3)),
    totalDemand: Number(totalDemand.toFixed(3)),
    estimatedDriveTimeMin: Number(estimatedDriveTimeMin.toFixed(1)),
    estimatedServiceTimeMin: Number(estimatedServiceTimeMin.toFixed(1)),
    estimatedTotalEtaMin: Number(estimatedTotalEtaMin.toFixed(1)),
  };
}

export interface MocapKeyframe {
  tMs: number;
  joints: Record<string, [number, number, number]>;
}

export interface JointMotionSummary {
  sampleCount: number;
  totalDisplacement: number;
  netDisplacement: number;
  peakVelocityUnitsPerSec: number;
  meanVelocityUnitsPerSec: number;
  rangeOfMotion: {
    min: [number, number, number];
    max: [number, number, number];
    span: [number, number, number];
  };
}

export interface MocapAnalysisReport {
  frameCount: number;
  durationMs: number;
  jointCount: number;
  mostActiveJoint: string | null;
  joints: Record<string, JointMotionSummary>;
}

export function analyzeMocapKeyframes(frames: MocapKeyframe[]): MocapAnalysisReport {
  if (frames.length === 0) {
    throw new Error('At least one mocap keyframe is required.');
  }

  const sorted = [...frames].sort((a, b) => a.tMs - b.tMs);
  const durationMs = Math.max(0, sorted[sorted.length - 1].tMs - sorted[0].tMs);

  const jointSamples = new Map<string, Array<{ tMs: number; pos: [number, number, number] }>>();
  for (const frame of sorted) {
    for (const [jointName, pos] of Object.entries(frame.joints)) {
      let arr = jointSamples.get(jointName);
      if (!arr) {
        arr = [];
        jointSamples.set(jointName, arr);
      }
      arr.push({ tMs: frame.tMs, pos });
    }
  }

  const joints: Record<string, JointMotionSummary> = {};
  let mostActiveJoint: string | null = null;
  let maxDisp = -1;

  for (const [name, samples] of jointSamples.entries()) {
    let totalDisplacement = 0;
    let peakVelocity = 0;
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;

    for (let i = 0; i < samples.length; i++) {
      const [x, y, z] = samples[i].pos;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;

      if (i > 0) {
        const prev = samples[i - 1];
        const dist = Math.hypot(
          x - prev.pos[0],
          y - prev.pos[1],
          z - prev.pos[2],
        );
        totalDisplacement += dist;
        const dtSec = (samples[i].tMs - prev.tMs) / 1000;
        if (dtSec > 0) {
          const vel = dist / dtSec;
          if (vel > peakVelocity) peakVelocity = vel;
        }
      }
    }

    const first = samples[0];
    const last = samples[samples.length - 1];
    const netDisplacement = Math.hypot(
      last.pos[0] - first.pos[0],
      last.pos[1] - first.pos[1],
      last.pos[2] - first.pos[2],
    );
    const jointDurSec = (last.tMs - first.tMs) / 1000;
    const meanVelocity = jointDurSec > 0 ? totalDisplacement / jointDurSec : 0;

    joints[name] = {
      sampleCount: samples.length,
      totalDisplacement: Number(totalDisplacement.toFixed(4)),
      netDisplacement: Number(netDisplacement.toFixed(4)),
      peakVelocityUnitsPerSec: Number(peakVelocity.toFixed(4)),
      meanVelocityUnitsPerSec: Number(meanVelocity.toFixed(4)),
      rangeOfMotion: {
        min: [Number(minX.toFixed(4)), Number(minY.toFixed(4)), Number(minZ.toFixed(4))],
        max: [Number(maxX.toFixed(4)), Number(maxY.toFixed(4)), Number(maxZ.toFixed(4))],
        span: [
          Number((maxX - minX).toFixed(4)),
          Number((maxY - minY).toFixed(4)),
          Number((maxZ - minZ).toFixed(4)),
        ],
      },
    };

    if (totalDisplacement > maxDisp) {
      maxDisp = totalDisplacement;
      mostActiveJoint = name;
    }
  }

  return {
    frameCount: sorted.length,
    durationMs,
    jointCount: jointSamples.size,
    mostActiveJoint,
    joints,
  };
}
