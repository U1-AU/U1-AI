import crypto from 'node:crypto';

// ============================================================================
// 1. Cinema / Video Timeline & Dubbing Compiler
//    (U1-0074, U1-0367, U1-0506)
// ============================================================================

export type ClipTransition = 'cut' | 'fade' | 'dissolve';

export interface TimelineClipInput {
  id: string;
  label: string;
  durationSec: number;
  transition?: ClipTransition;
  audioText?: string;
}

export interface CompileVideoTimelineOptions {
  title: string;
  fps?: number;
  clips: TimelineClipInput[];
}

export interface TimecodeEntry {
  index: number;
  id: string;
  label: string;
  transition: ClipTransition;
  startSec: number;
  endSec: number;
  durationSec: number;
  startTc: string;
  endTc: string;
  audioText?: string;
}

export interface CompiledVideoTimeline {
  title: string;
  fps: number;
  clipCount: number;
  totalDurationSec: number;
  totalTimecode: string;
  timecodeTable: TimecodeEntry[];
  edlText: string;
  srtText: string;
  ffmpegCommandTemplate: string;
  executed: false;
}

function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, '0');
}

function pad3(n: number): string {
  return String(Math.floor(n)).padStart(3, '0');
}

function formatSmpteTimecode(seconds: number, fps: number): string {
  const totalFrames = Math.max(0, Math.round(seconds * fps));
  const roundedFps = Math.max(1, Math.round(fps));
  const frames = totalFrames % roundedFps;
  const totalSec = Math.floor(totalFrames / roundedFps);
  const secs = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const mins = totalMin % 60;
  const hours = Math.floor(totalMin / 60);
  return `${pad2(hours)}:${pad2(mins)}:${pad2(secs)}:${pad2(frames)}`;
}

function formatSrtTimestamp(seconds: number): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const secs = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const mins = totalMin % 60;
  const hours = Math.floor(totalMin / 60);
  return `${pad2(hours)}:${pad2(mins)}:${pad2(secs)},${pad3(ms)}`;
}

function sanitizeSafeToken(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 48);
  return cleaned || fallback;
}

export function compileVideoTimeline(opts: CompileVideoTimelineOptions): CompiledVideoTimeline {
  const fps = opts.fps ?? 24;
  if (!Number.isFinite(fps) || fps <= 0) {
    throw new Error('fps must be a positive finite number.');
  }
  if (!Array.isArray(opts.clips) || opts.clips.length === 0) {
    throw new Error('At least one clip is required.');
  }

  const safeTitle = opts.title.replace(/[\r\n]+/g, ' ').trim() || 'Untitled Timeline';
  const timecodeTable: TimecodeEntry[] = [];
  const edlLines: string[] = [`TITLE: ${safeTitle}`, 'FCM: NON-DROP FRAME', ''];
  const srtBlocks: string[] = [];

  let cursorSec = 0;
  let srtIndex = 1;

  for (let i = 0; i < opts.clips.length; i++) {
    const clip = opts.clips[i];
    if (!Number.isFinite(clip.durationSec) || clip.durationSec <= 0) {
      throw new Error(`Clip "${clip.id}" durationSec must be positive.`);
    }
    const transition: ClipTransition = clip.transition ?? 'cut';
    const startSec = cursorSec;
    const endSec = cursorSec + clip.durationSec;
    cursorSec = endSec;

    const startTc = formatSmpteTimecode(startSec, fps);
    const endTc = formatSmpteTimecode(endSec, fps);
    const srcStartTc = formatSmpteTimecode(0, fps);
    const srcEndTc = formatSmpteTimecode(clip.durationSec, fps);

    timecodeTable.push({
      index: i + 1,
      id: clip.id,
      label: clip.label,
      transition,
      startSec: Number(startSec.toFixed(3)),
      endSec: Number(endSec.toFixed(3)),
      durationSec: Number(clip.durationSec.toFixed(3)),
      startTc,
      endTc,
      ...(clip.audioText !== undefined ? { audioText: clip.audioText } : {}),
    });

    const eventNum = String(i + 1).padStart(3, '0');
    const reelName = sanitizeSafeToken(clip.id, `CLIP${i + 1}`).toUpperCase().slice(0, 8).padEnd(8, ' ');
    const transitionField =
      transition === 'cut'
        ? 'C        '
        : `D    ${String(Math.min(Math.round(fps / 2), Math.max(1, Math.round(clip.durationSec * fps)))).padStart(3, '0')} `;
    edlLines.push(`${eventNum}  ${reelName} V     ${transitionField}${srcStartTc} ${srcEndTc} ${startTc} ${endTc}`);
    edlLines.push(`* FROM CLIP NAME: ${clip.label.replace(/[\r\n]+/g, ' ').trim()}`);
    if (transition === 'fade') {
      edlLines.push('* COMMENT: FADE TRANSITION');
    }

    if (clip.audioText && clip.audioText.trim().length > 0) {
      srtBlocks.push(
        `${srtIndex}\n${formatSrtTimestamp(startSec)} --> ${formatSrtTimestamp(endSec)}\n${clip.audioText.trim()}`,
      );
      srtIndex++;
    }
  }

  // Build safe, non-executed FFmpeg filtergraph command template
  const inputArgs = opts.clips
    .map((clip, i) => `-i ${sanitizeSafeToken(clip.id, `clip_${i}`)}.mp4`)
    .join(' ');
  const filterStages: string[] = [];
  const concatInputs: string[] = [];
  for (let i = 0; i < opts.clips.length; i++) {
    const clip = opts.clips[i];
    const transition = clip.transition ?? 'cut';
    const fadeFilter =
      transition === 'fade' || transition === 'dissolve'
        ? `,fade=t=in:st=0:d=${Math.min(0.5, clip.durationSec / 2).toFixed(2)}`
        : '';
    filterStages.push(`[${i}:v]fps=${fps},setpts=PTS-STARTPTS${fadeFilter}[v${i}]`);
    filterStages.push(`[${i}:a]asetpts=PTS-STARTPTS[a${i}]`);
    concatInputs.push(`[v${i}][a${i}]`);
  }
  filterStages.push(`${concatInputs.join('')}concat=n=${opts.clips.length}:v=1:a=1[vout][aout]`);
  const outName = `${sanitizeSafeToken(safeTitle, 'timeline')}.mp4`;
  const ffmpegCommandTemplate = `ffmpeg ${inputArgs} -filter_complex "${filterStages.join(';')}" -map "[vout]" -map "[aout]" -r ${fps} ${outName}`;

  return {
    title: safeTitle,
    fps,
    clipCount: opts.clips.length,
    totalDurationSec: Number(cursorSec.toFixed(3)),
    totalTimecode: formatSmpteTimecode(cursorSec, fps),
    timecodeTable,
    edlText: edlLines.join('\n'),
    srtText: srtBlocks.join('\n\n'),
    ffmpegCommandTemplate,
    executed: false,
  };
}

// ============================================================================
// 2. 3D Scene Graph / glTF 2.0 & Avatar Visemes
//    (U1-0080, U1-0502, U1-0046, U1-0047)
// ============================================================================

export interface GltfNodeInput {
  name: string;
  translation?: [number, number, number];
  scale?: [number, number, number];
  colorHex?: string;
}

export interface BuildGltfSceneOptions {
  name: string;
  nodes: GltfNodeInput[];
}

export interface GltfMaterial {
  name: string;
  pbrMetallicRoughness: {
    baseColorFactor: [number, number, number, number];
    metallicFactor: number;
    roughnessFactor: number;
  };
}

export interface GltfNode {
  name: string;
  translation?: [number, number, number];
  scale?: [number, number, number];
  extras?: { materialIndex?: number; colorHex?: string };
}

export interface GltfAssetDocument {
  asset: {
    version: '2.0';
    generator: string;
  };
  scene: number;
  scenes: Array<{
    name: string;
    nodes: number[];
  }>;
  nodes: GltfNode[];
  materials: GltfMaterial[];
}

export interface BuildGltfSceneResult {
  gltf: GltfAssetDocument;
  jsonText: string;
  nodeCount: number;
  materialCount: number;
}

function hexToRgbaFactor(hex: string): [number, number, number, number] {
  const cleaned = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  const r = parseInt(cleaned.slice(0, 2), 16) / 255;
  const g = parseInt(cleaned.slice(2, 4), 16) / 255;
  const b = parseInt(cleaned.slice(4, 6), 16) / 255;
  return [Number(r.toFixed(4)), Number(g.toFixed(4)), Number(b.toFixed(4)), 1];
}

export function buildGltfScene(opts: BuildGltfSceneOptions): BuildGltfSceneResult {
  const materials: GltfMaterial[] = [];
  const colorToMatIdx = new Map<string, number>();
  const nodes: GltfNode[] = [];
  const rootNodeIndices: number[] = [];

  for (let i = 0; i < opts.nodes.length; i++) {
    const input = opts.nodes[i];
    const node: GltfNode = {
      name: input.name.trim() || `Node_${i}`,
    };
    if (input.translation) {
      node.translation = [...input.translation];
    }
    if (input.scale) {
      node.scale = [...input.scale];
    }
    if (input.colorHex) {
      const normalizedHex = `#${input.colorHex.trim().replace(/^#/, '').toLowerCase()}`;
      let matIdx = colorToMatIdx.get(normalizedHex);
      if (matIdx === undefined) {
        matIdx = materials.length;
        colorToMatIdx.set(normalizedHex, matIdx);
        materials.push({
          name: `Mat_${normalizedHex.slice(1)}`,
          pbrMetallicRoughness: {
            baseColorFactor: hexToRgbaFactor(normalizedHex),
            metallicFactor: 0.1,
            roughnessFactor: 0.8,
          },
        });
      }
      node.extras = { materialIndex: matIdx, colorHex: normalizedHex };
    }
    nodes.push(node);
    rootNodeIndices.push(i);
  }

  if (materials.length === 0) {
    materials.push({
      name: 'DefaultMaterial',
      pbrMetallicRoughness: {
        baseColorFactor: [0.8, 0.8, 0.8, 1],
        metallicFactor: 0.1,
        roughnessFactor: 0.8,
      },
    });
  }

  const gltf: GltfAssetDocument = {
    asset: {
      version: '2.0',
      generator: 'U1-AI MediaMeshEngine',
    },
    scene: 0,
    scenes: [
      {
        name: opts.name.trim() || 'DefaultScene',
        nodes: rootNodeIndices,
      },
    ],
    nodes,
    materials,
  };

  return {
    gltf,
    jsonText: JSON.stringify(gltf, null, 2),
    nodeCount: nodes.length,
    materialCount: materials.length,
  };
}

export type VisemeCode = 'sil' | 'AA' | 'EE' | 'OO' | 'MBP' | 'FV' | 'TH';
export type AvatarMood = 'neutral' | 'happy' | 'focused' | 'alert';

export interface SynthesizeAvatarVisemesOptions {
  text: string;
  wpm?: number;
  mood?: AvatarMood;
}

export interface VisemeKeyframe {
  startMs: number;
  endMs: number;
  durationMs: number;
  viseme: VisemeCode;
  weight: number;
  token: string;
}

export interface AvatarVisemesResult {
  text: string;
  wpm: number;
  mood: AvatarMood;
  totalDurationMs: number;
  keyframes: VisemeKeyframe[];
  visemeCounts: Record<VisemeCode, number>;
  svgPreview: string;
}

function renderSafeAvatarSvg(mood: AvatarMood, peakViseme: VisemeCode): string {
  const palette: Record<AvatarMood, { bg: string; face: string; accent: string; browDy: number; eyeH: number }> = {
    neutral: { bg: '#1e293b', face: '#f1c27d', accent: '#38bdf8', browDy: 0, eyeH: 7 },
    happy: { bg: '#14532d', face: '#f1c27d', accent: '#4ade80', browDy: -4, eyeH: 6 },
    focused: { bg: '#1e1b4b', face: '#f1c27d', accent: '#818cf8', browDy: 3, eyeH: 5 },
    alert: { bg: '#451a03', face: '#f1c27d', accent: '#fb923c', browDy: -6, eyeH: 9 },
  };
  const style = palette[mood];

  let mouthSvg = '<line x1="78" y1="138" x2="122" y2="138" stroke="#7c2d12" stroke-width="4" stroke-linecap="round" />';
  if (peakViseme === 'AA') {
    mouthSvg = '<ellipse cx="100" cy="138" rx="16" ry="11" fill="#7c2d12" />';
  } else if (peakViseme === 'EE') {
    mouthSvg = '<rect x="76" y="133" width="48" height="10" rx="5" fill="#7c2d12" />';
  } else if (peakViseme === 'OO') {
    mouthSvg = '<circle cx="100" cy="138" r="9" fill="#7c2d12" />';
  } else if (peakViseme === 'FV' || peakViseme === 'TH') {
    mouthSvg =
      '<path d="M 80 135 Q 100 146 120 135" fill="none" stroke="#7c2d12" stroke-width="4" stroke-linecap="round" />';
  } else if (mood === 'happy') {
    mouthSvg =
      '<path d="M 76 134 Q 100 152 124 134" fill="none" stroke="#7c2d12" stroke-width="4" stroke-linecap="round" />';
  }

  const browY = 74 + style.browDy;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200" role="img" aria-label="Avatar ${mood}">`,
    `  <rect x="0" y="0" width="200" height="200" rx="24" fill="${style.bg}" />`,
    `  <circle cx="100" cy="102" r="64" fill="${style.face}" stroke="${style.accent}" stroke-width="4" />`,
    `  <line x1="64" y1="${browY}" x2="86" y2="${browY}" stroke="#1e293b" stroke-width="4" stroke-linecap="round" />`,
    `  <line x1="114" y1="${browY}" x2="136" y2="${browY}" stroke="#1e293b" stroke-width="4" stroke-linecap="round" />`,
    `  <ellipse cx="75" cy="92" rx="7" ry="${style.eyeH}" fill="#0f172a" />`,
    `  <ellipse cx="125" cy="92" rx="7" ry="${style.eyeH}" fill="#0f172a" />`,
    `  ${mouthSvg}`,
    '</svg>',
  ].join('\n');
}

export function synthesizeAvatarVisemes(opts: SynthesizeAvatarVisemesOptions): AvatarVisemesResult {
  const wpm = opts.wpm ?? 150;
  const mood: AvatarMood = opts.mood ?? 'neutral';
  if (!Number.isFinite(wpm) || wpm <= 0) {
    throw new Error('wpm must be a positive finite number.');
  }

  // Average English word ~5 chars => chars/sec = (wpm * 5) / 60
  const baseCharMs = Math.max(25, Math.round(60000 / (wpm * 5)));
  const lower = opts.text.toLowerCase();

  const keyframes: VisemeKeyframe[] = [];
  const visemeCounts: Record<VisemeCode, number> = {
    sil: 0,
    AA: 0,
    EE: 0,
    OO: 0,
    MBP: 0,
    FV: 0,
    TH: 0,
  };

  let cursorMs = 0;
  let i = 0;
  while (i < lower.length) {
    let token = lower[i];
    let viseme: VisemeCode = 'sil';
    let durationMs = baseCharMs;
    let weight = 0.85;

    if (lower.slice(i, i + 2) === 'th') {
      token = 'th';
      viseme = 'TH';
      durationMs = Math.round(baseCharMs * 1.15);
      i += 2;
    } else if (/[fv]/.test(token)) {
      viseme = 'FV';
      i += 1;
    } else if (/[mbp]/.test(token)) {
      viseme = 'MBP';
      i += 1;
    } else if (/[a]/.test(token)) {
      viseme = 'AA';
      durationMs = Math.round(baseCharMs * 1.2);
      weight = 1.0;
      i += 1;
    } else if (/[eiy]/.test(token)) {
      viseme = 'EE';
      durationMs = Math.round(baseCharMs * 1.1);
      weight = 0.9;
      i += 1;
    } else if (/[ouw]/.test(token)) {
      viseme = 'OO';
      durationMs = Math.round(baseCharMs * 1.15);
      weight = 0.95;
      i += 1;
    } else if (/[.,!?;:]/.test(token)) {
      viseme = 'sil';
      durationMs = Math.round(baseCharMs * 1.8);
      weight = 0;
      i += 1;
    } else if (/\s/.test(token)) {
      viseme = 'sil';
      durationMs = Math.round(baseCharMs * 0.6);
      weight = 0;
      i += 1;
    } else {
      // Other consonants map to brief open/neutral articulation
      viseme = 'EE';
      durationMs = Math.round(baseCharMs * 0.75);
      weight = 0.45;
      i += 1;
    }

    keyframes.push({
      startMs: cursorMs,
      endMs: cursorMs + durationMs,
      durationMs,
      viseme,
      weight,
      token,
    });
    visemeCounts[viseme] += 1;
    cursorMs += durationMs;
  }

  let peakViseme: VisemeCode = 'sil';
  let peakCount = 0;
  for (const code of ['AA', 'EE', 'OO', 'MBP', 'FV', 'TH'] as const) {
    if (visemeCounts[code] > peakCount) {
      peakCount = visemeCounts[code];
      peakViseme = code;
    }
  }

  return {
    text: opts.text,
    wpm,
    mood,
    totalDurationMs: cursorMs,
    keyframes,
    visemeCounts,
    svgPreview: renderSafeAvatarSvg(mood, peakViseme),
  };
}

// ============================================================================
// 3. Group Call WebRTC Signaling & Opt-In LAN/P2P Mesh Handshake
//    (U1-0340, U1-0538, U1-0539)
// ============================================================================

export type SignalType = 'offer' | 'answer' | 'ice-candidate';

export interface SignalEnvelope {
  id: string;
  roomId: string;
  fromPeerId: string;
  toPeerId: string;
  type: SignalType;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface SignalingPeer {
  peerId: string;
  joinedAt: string;
  metadata?: Record<string, string>;
}

export interface SignalingRoom {
  id: string;
  name: string;
  maxPeers: number;
  createdAt: string;
  peers: SignalingPeer[];
  queuedSignalCount: number;
}

interface InternalRoomState {
  id: string;
  name: string;
  maxPeers: number;
  createdAt: string;
  peers: Map<string, SignalingPeer>;
  queues: Map<string, SignalEnvelope[]>;
}

export class SignalingRoomManager {
  private readonly rooms = new Map<string, InternalRoomState>();

  createRoom(opts: { id?: string; name?: string; maxPeers?: number } = {}): SignalingRoom {
    const id = opts.id?.trim() || `room-${crypto.randomUUID().slice(0, 8)}`;
    if (this.rooms.has(id)) {
      throw new Error(`Room already exists: ${id}`);
    }
    const maxPeers = opts.maxPeers ?? 16;
    if (!Number.isInteger(maxPeers) || maxPeers < 2 || maxPeers > 128) {
      throw new Error('maxPeers must be an integer between 2 and 128.');
    }
    const state: InternalRoomState = {
      id,
      name: opts.name?.trim() || id,
      maxPeers,
      createdAt: new Date().toISOString(),
      peers: new Map(),
      queues: new Map(),
    };
    this.rooms.set(id, state);
    return this.serializeRoom(state);
  }

  getRoom(roomId: string): SignalingRoom | undefined {
    const state = this.rooms.get(roomId);
    return state ? this.serializeRoom(state) : undefined;
  }

  listRooms(): SignalingRoom[] {
    return Array.from(this.rooms.values()).map((r) => this.serializeRoom(r));
  }

  joinRoom(roomId: string, peerId: string, metadata?: Record<string, string>): SignalingRoom {
    const room = this.requireRoom(roomId);
    const cleanPeer = peerId.trim();
    if (!cleanPeer) {
      throw new Error('peerId is required.');
    }
    if (!room.peers.has(cleanPeer) && room.peers.size >= room.maxPeers) {
      throw new Error(`Room "${roomId}" is at capacity (${room.maxPeers} peers).`);
    }
    room.peers.set(cleanPeer, {
      peerId: cleanPeer,
      joinedAt: new Date().toISOString(),
      ...(metadata ? { metadata: { ...metadata } } : {}),
    });
    if (!room.queues.has(cleanPeer)) {
      room.queues.set(cleanPeer, []);
    }
    return this.serializeRoom(room);
  }

  leaveRoom(roomId: string, peerId: string): SignalingRoom {
    const room = this.requireRoom(roomId);
    room.peers.delete(peerId);
    room.queues.delete(peerId);
    return this.serializeRoom(room);
  }

  enqueueSignal(
    roomId: string,
    signal: {
      fromPeerId: string;
      toPeerId: string;
      type: SignalType;
      payload: Record<string, unknown>;
    },
  ): SignalEnvelope {
    const room = this.requireRoom(roomId);
    if (!room.peers.has(signal.fromPeerId)) {
      throw new Error(`Sender peer "${signal.fromPeerId}" is not in room "${roomId}".`);
    }
    if (!room.peers.has(signal.toPeerId)) {
      throw new Error(`Recipient peer "${signal.toPeerId}" is not in room "${roomId}".`);
    }
    const envelope: SignalEnvelope = {
      id: `sig-${crypto.randomUUID().slice(0, 8)}`,
      roomId,
      fromPeerId: signal.fromPeerId,
      toPeerId: signal.toPeerId,
      type: signal.type,
      payload: { ...signal.payload },
      createdAt: new Date().toISOString(),
    };
    const queue = room.queues.get(signal.toPeerId) ?? [];
    queue.push(envelope);
    room.queues.set(signal.toPeerId, queue);
    return envelope;
  }

  drainSignals(roomId: string, peerId: string): SignalEnvelope[] {
    const room = this.requireRoom(roomId);
    const queue = room.queues.get(peerId) ?? [];
    room.queues.set(peerId, []);
    return queue;
  }

  peekSignals(roomId: string, peerId: string): SignalEnvelope[] {
    const room = this.requireRoom(roomId);
    return [...(room.queues.get(peerId) ?? [])];
  }

  private requireRoom(roomId: string): InternalRoomState {
    const room = this.rooms.get(roomId);
    if (!room) {
      throw new Error(`Signaling room not found: ${roomId}`);
    }
    return room;
  }

  private serializeRoom(room: InternalRoomState): SignalingRoom {
    let queuedSignalCount = 0;
    for (const q of room.queues.values()) {
      queuedSignalCount += q.length;
    }
    return {
      id: room.id,
      name: room.name,
      maxPeers: room.maxPeers,
      createdAt: room.createdAt,
      peers: Array.from(room.peers.values()),
      queuedSignalCount,
    };
  }
}

export interface PeerManifestInput {
  peerId: string;
  displayName: string;
  capabilities: string[];
  sharedSecret: string;
  optIn: boolean;
  bindAddress?: string;
  ttlSec?: number;
}

export interface SignedPeerManifest {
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

export interface HandshakeVerificationResult {
  valid: boolean;
  reason?: string;
  peerId: string;
  loopbackOnly: boolean;
}

function isLoopbackAddress(addr: string): boolean {
  const trimmed = addr.trim().toLowerCase();
  return trimmed === '127.0.0.1' || trimmed === '::1' || trimmed === 'localhost';
}

function canonicalManifestPayload(manifest: Omit<SignedPeerManifest, 'signatureHex'>): string {
  return JSON.stringify({
    version: manifest.version,
    peerId: manifest.peerId,
    displayName: manifest.displayName,
    capabilities: [...manifest.capabilities].sort(),
    optIn: manifest.optIn,
    bindAddress: manifest.bindAddress,
    loopbackOnly: manifest.loopbackOnly,
    issuedAt: manifest.issuedAt,
    expiresAt: manifest.expiresAt,
    nonce: manifest.nonce,
    algorithm: manifest.algorithm,
  });
}

export class PeerMeshHandshake {
  static createManifest(opts: PeerManifestInput, nowMs: number = Date.now()): SignedPeerManifest {
    if (opts.optIn !== true) {
      throw new Error('LAN/P2P mesh handshake is strictly opt-in (optIn must be true).');
    }
    if (!opts.sharedSecret || opts.sharedSecret.length < 8) {
      throw new Error('sharedSecret must be at least 8 characters.');
    }
    const bindAddress = opts.bindAddress?.trim() || '127.0.0.1';
    const ttlSec = opts.ttlSec ?? 300;
    if (!Number.isFinite(ttlSec) || ttlSec <= 0 || ttlSec > 86400) {
      throw new Error('ttlSec must be between 1 and 86400 seconds.');
    }

    const unsigned: Omit<SignedPeerManifest, 'signatureHex'> = {
      version: '1.0',
      peerId: opts.peerId.trim(),
      displayName: opts.displayName.trim(),
      capabilities: Array.from(new Set(opts.capabilities.map((c) => c.trim()).filter(Boolean))).sort(),
      optIn: true,
      bindAddress,
      loopbackOnly: isLoopbackAddress(bindAddress),
      issuedAt: nowMs,
      expiresAt: nowMs + Math.round(ttlSec * 1000),
      nonce: crypto.randomBytes(16).toString('hex'),
      algorithm: 'HMAC-SHA256',
    };

    const payload = canonicalManifestPayload(unsigned);
    const signatureHex = crypto.createHmac('sha256', opts.sharedSecret).update(payload).digest('hex');

    return {
      ...unsigned,
      signatureHex,
    };
  }

  static verifyHandshake(
    manifest: SignedPeerManifest,
    sharedSecret: string,
    nowMs: number = Date.now(),
  ): HandshakeVerificationResult {
    const loopbackOnly = isLoopbackAddress(manifest.bindAddress);

    if (manifest.optIn !== true) {
      return { valid: false, reason: 'Peer manifest is not opted in.', peerId: manifest.peerId, loopbackOnly };
    }
    if (manifest.algorithm !== 'HMAC-SHA256') {
      return { valid: false, reason: 'Unsupported handshake algorithm.', peerId: manifest.peerId, loopbackOnly };
    }
    if (!sharedSecret || sharedSecret.length < 8) {
      return { valid: false, reason: 'Invalid shared secret.', peerId: manifest.peerId, loopbackOnly };
    }
    if (nowMs > manifest.expiresAt) {
      return { valid: false, reason: 'Peer manifest has expired.', peerId: manifest.peerId, loopbackOnly };
    }
    if (!/^[0-9a-fA-F]{64}$/.test(manifest.signatureHex)) {
      return { valid: false, reason: 'Malformed signature hex.', peerId: manifest.peerId, loopbackOnly };
    }

    const { signatureHex, ...unsigned } = manifest;
    const expectedHex = crypto
      .createHmac('sha256', sharedSecret)
      .update(canonicalManifestPayload(unsigned))
      .digest('hex');

    const actualBuf = Buffer.from(signatureHex, 'hex');
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
      return { valid: false, reason: 'HMAC-SHA256 signature mismatch.', peerId: manifest.peerId, loopbackOnly };
    }

    return { valid: true, peerId: manifest.peerId, loopbackOnly };
  }
}
