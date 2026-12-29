/**
 * U1 Media Studio Engine
 *
 * Implements:
 * - Colour Grading & Adobe `.cube` 3D LUT Engine (U1-0505)
 * - Deterministic Audio WAV & Standard MIDI Music Synthesizer (U1-0079, U1-0368)
 * - Seeded Procedural Terrain & Biome World Generator (U1-0504)
 *
 * Pure TypeScript + Node Buffer with zero external runtime dependencies.
 */

export type RgbTriplet = [number, number, number];

export interface ColorGradeParams {
  /** Exposure offset in stops (EV). 0 = identity, +1 = 2x gain, -1 = 0.5x gain. */
  exposure?: number;
  /** White-balance temperature shift (-2 cool .. +2 warm). 0 = identity. */
  temperature?: number;
  /** White-balance green/magenta tint shift (-2 green .. +2 magenta). 0 = identity. */
  tint?: number;
  /** Contrast multiplier around 0.5 pivot. 1 = identity. */
  contrast?: number;
  /** Saturation multiplier using Rec.709 luminance. 1 = identity, 0 = grayscale. */
  saturation?: number;
  /** Shadow lift offset (scalar or per-channel RGB). 0 = identity. */
  lift?: number | RgbTriplet;
  /** Midtone gamma (scalar or per-channel RGB; >1 brightens midtones). 1 = identity. */
  gamma?: number | RgbTriplet;
  /** Highlight gain multiplier (scalar or per-channel RGB). 1 = identity. */
  gain?: number | RgbTriplet;
}

export interface CubeLutOptions {
  title?: string;
  size?: number;
}

export interface CubeLutSummary {
  title: string;
  size: number;
  entryCount: number;
  domainMin: RgbTriplet;
  domainMax: RgbTriplet;
  averageLuminanceShift: number;
  maxChannelDelta: number;
}

export interface GeneratedCubeLut {
  title: string;
  size: number;
  entryCount: number;
  domainMin: RgbTriplet;
  domainMax: RgbTriplet;
  cubeText: string;
  summary: CubeLutSummary;
}

export interface ParsedCubeLut {
  title: string;
  size: number;
  entryCount: number;
  domainMin: RgbTriplet;
  domainMax: RgbTriplet;
  table: RgbTriplet[];
}

export type MusicalScale = 'major' | 'minor' | 'dorian' | 'pentatonic';
export type SynthWaveform = 'sine' | 'triangle' | 'sawtooth' | 'square';

export interface NoteEvent {
  midi: number;
  startBeat: number;
  durationBeats: number;
  velocity?: number;
}

export interface ChordProgressionOptions {
  rootMidi?: number;
  scale?: MusicalScale;
  bars?: number;
  bpm?: number;
}

export interface ChordEvent {
  bar: number;
  name: string;
  degree: string;
  midiNotes: number[];
  startBeat: number;
  durationBeats: number;
}

export interface ChordProgressionResult {
  rootMidi: number;
  scale: MusicalScale;
  bars: number;
  bpm: number;
  chords: ChordEvent[];
  chordNotes: NoteEvent[];
  melodyNotes: NoteEvent[];
  notes: NoteEvent[];
}

export interface SynthesizeWavOptions {
  notes: NoteEvent[];
  bpm?: number;
  waveform?: SynthWaveform;
  sampleRate?: number;
}

export interface SynthesizedWavResult {
  mimeType: 'audio/wav';
  sampleRate: number;
  durationSeconds: number;
  byteLength: number;
  base64: string;
}

export interface GenerateMidiOptions {
  notes: NoteEvent[];
  bpm?: number;
  ticksPerBeat?: number;
}

export interface GeneratedMidiResult {
  mimeType: 'audio/midi';
  byteLength: number;
  trackEvents: number;
  base64: string;
}

export type BiomeType =
  | 'deep-ocean'
  | 'shallow-ocean'
  | 'beach'
  | 'grassland'
  | 'forest'
  | 'desert'
  | 'mountain'
  | 'snow';

export interface ProceduralWorldOptions {
  seed: number;
  width?: number;
  height?: number;
  scale?: number;
  seaLevel?: number;
}

export interface ProceduralWorldTileSummary {
  totalTiles: number;
  landTiles: number;
  waterTiles: number;
  landRatio: number;
  dominantBiome: BiomeType;
  minElevation: number;
  maxElevation: number;
  meanElevation: number;
  meanMoisture: number;
}

export interface ProceduralWorldResult {
  seed: number;
  width: number;
  height: number;
  scale: number;
  seaLevel: number;
  biomeCounts: Record<BiomeType, number>;
  biomeDistribution: Record<BiomeType, number>;
  svgPreview: string;
  tileSummary: ProceduralWorldTileSummary;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function expandTriplet(value: number | RgbTriplet | undefined, fallback: number): RgbTriplet {
  if (value === undefined) return [fallback, fallback, fallback];
  if (typeof value === 'number') return [value, value, value];
  return [value[0], value[1], value[2]];
}

function rec709Luma(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function normalizeVelocity(velocity: number | undefined): number {
  if (velocity === undefined || !Number.isFinite(velocity)) return 0.8;
  if (velocity > 1) return clamp(velocity / 127, 0, 1);
  return clamp(velocity, 0, 1);
}

// ---------------------------------------------------------------------------
// 1. Colour Grading & Adobe .cube 3D LUT Engine (U1-0505)
// ---------------------------------------------------------------------------

/**
 * Applies colour grading to an RGB pixel in normalized [0, 1] space:
 * exposure EV -> temperature/tint white balance -> contrast (0.5 pivot) ->
 * saturation (Rec.709 luminance) -> lift/gamma/gain -> [0, 1] clamp.
 */
export function gradeRgbPixel(rgb: RgbTriplet, params: ColorGradeParams = {}): RgbTriplet {
  let r = clamp(rgb[0], 0, 1);
  let g = clamp(rgb[1], 0, 1);
  let b = clamp(rgb[2], 0, 1);

  // 1. Exposure (EV stops)
  const exposure = params.exposure ?? 0;
  if (exposure !== 0) {
    const evMult = 2 ** clamp(exposure, -10, 10);
    r *= evMult;
    g *= evMult;
    b *= evMult;
  }

  // 2. Temperature & tint white balance (strictly positive exponential gains)
  const temperature = clamp(params.temperature ?? 0, -2, 2);
  const tint = clamp(params.tint ?? 0, -2, 2);
  if (temperature !== 0) {
    r *= 2 ** (temperature * 0.25);
    b *= 2 ** (-temperature * 0.25);
  }
  if (tint !== 0) {
    g *= 2 ** (-tint * 0.25);
    r *= 2 ** (tint * 0.125);
    b *= 2 ** (tint * 0.125);
  }

  // 3. Contrast around 0.5 pivot
  const contrast = params.contrast ?? 1;
  if (contrast !== 1) {
    const c = clamp(contrast, 0, 5);
    r = (r - 0.5) * c + 0.5;
    g = (g - 0.5) * c + 0.5;
    b = (b - 0.5) * c + 0.5;
  }

  // 4. Saturation (Rec.709 luminance)
  const saturation = params.saturation ?? 1;
  if (saturation !== 1) {
    const s = clamp(saturation, 0, 5);
    const luma = rec709Luma(r, g, b);
    r = luma + (r - luma) * s;
    g = luma + (g - luma) * s;
    b = luma + (b - luma) * s;
  }

  // 5. Lift / Gamma / Gain
  const lift = expandTriplet(params.lift, 0);
  const gain = expandTriplet(params.gain, 1);
  const gamma = expandTriplet(params.gamma, 1);

  const applyLgg = (v: number, l: number, gn: number, gm: number): number => {
    let out = v;
    if (gn !== 1 || l !== 0) {
      out = out * gn + l;
    }
    if (gm !== 1) {
      const safeGamma = clamp(gm, 0.05, 10);
      out = out <= 0 ? 0 : Math.pow(out, 1 / safeGamma);
    }
    return clamp(out, 0, 1);
  };

  return [
    applyLgg(r, lift[0], gain[0], gamma[0]),
    applyLgg(g, lift[1], gain[1], gamma[1]),
    applyLgg(b, lift[2], gain[2], gamma[2]),
  ];
}

/**
 * Generates an Adobe `.cube` 3D LUT string in standard R-fastest order
 * along with parsed metadata and grade summary statistics.
 */
export function generateCubeLut(
  params: ColorGradeParams = {},
  opts: CubeLutOptions = {},
): GeneratedCubeLut {
  const rawSize = opts.size ?? 17;
  if (!Number.isInteger(rawSize) || rawSize < 2 || rawSize > 65) {
    throw new Error('LUT_3D_SIZE must be an integer between 2 and 65.');
  }
  const size = rawSize;
  const rawTitle = (opts.title ?? 'U1 Media Studio Grade').replace(/[\r\n"]/g, ' ').trim();
  const title = rawTitle || 'U1 Media Studio Grade';
  const domainMin: RgbTriplet = [0, 0, 0];
  const domainMax: RgbTriplet = [1, 1, 1];
  const entryCount = size * size * size;

  const lines: string[] = [
    `TITLE "${title}"`,
    `LUT_3D_SIZE ${size}`,
    'DOMAIN_MIN 0.0 0.0 0.0',
    'DOMAIN_MAX 1.0 1.0 1.0',
  ];

  const denom = size - 1;
  let lumaShiftSum = 0;
  let maxChannelDelta = 0;

  // Adobe .cube standard order: R increments fastest, then G, then B.
  for (let bi = 0; bi < size; bi++) {
    const b = bi / denom;
    for (let gi = 0; gi < size; gi++) {
      const g = gi / denom;
      for (let ri = 0; ri < size; ri++) {
        const r = ri / denom;
        const [or, og, ob] = gradeRgbPixel([r, g, b], params);
        lines.push(`${or.toFixed(6)} ${og.toFixed(6)} ${ob.toFixed(6)}`);

        lumaShiftSum += rec709Luma(or, og, ob) - rec709Luma(r, g, b);
        const delta = Math.max(Math.abs(or - r), Math.abs(og - g), Math.abs(ob - b));
        if (delta > maxChannelDelta) maxChannelDelta = delta;
      }
    }
  }

  const cubeText = `${lines.join('\n')}\n`;
  const summary: CubeLutSummary = {
    title,
    size,
    entryCount,
    domainMin,
    domainMax,
    averageLuminanceShift: roundTo(lumaShiftSum / entryCount, 6),
    maxChannelDelta: roundTo(maxChannelDelta, 6),
  };

  return {
    title,
    size,
    entryCount,
    domainMin,
    domainMax,
    cubeText,
    summary,
  };
}

/**
 * Parses an Adobe `.cube` 3D LUT document and validates that it contains
 * exactly `size^3` RGB triplets.
 */
export function parseCubeLut(cubeText: string): ParsedCubeLut {
  if (typeof cubeText !== 'string' || !cubeText.trim()) {
    throw new Error('Empty .cube LUT content.');
  }

  let title = 'Untitled LUT';
  let size: number | null = null;
  let domainMin: RgbTriplet = [0, 0, 0];
  let domainMax: RgbTriplet = [1, 1, 1];
  const table: RgbTriplet[] = [];

  const lines = cubeText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;

    if (line.startsWith('TITLE')) {
      const rest = line.slice('TITLE'.length).trim();
      const match = rest.match(/^"(.*)"$/);
      title = (match ? match[1] : rest).trim() || title;
      continue;
    }

    if (line.startsWith('LUT_1D_SIZE')) {
      throw new Error('Only 3D .cube LUTs (LUT_3D_SIZE) are supported.');
    }

    if (line.startsWith('LUT_3D_SIZE')) {
      const parts = line.split(/\s+/);
      const parsedSize = Number(parts[1]);
      if (!Number.isInteger(parsedSize) || parsedSize < 2 || parsedSize > 65) {
        throw new Error(`Invalid LUT_3D_SIZE on line ${i + 1}: "${parts[1] ?? ''}".`);
      }
      size = parsedSize;
      continue;
    }

    if (line.startsWith('DOMAIN_MIN')) {
      const parts = line.split(/\s+/).slice(1).map(Number);
      if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
        throw new Error(`Invalid DOMAIN_MIN on line ${i + 1}.`);
      }
      domainMin = [parts[0], parts[1], parts[2]];
      continue;
    }

    if (line.startsWith('DOMAIN_MAX')) {
      const parts = line.split(/\s+/).slice(1).map(Number);
      if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
        throw new Error(`Invalid DOMAIN_MAX on line ${i + 1}.`);
      }
      domainMax = [parts[0], parts[1], parts[2]];
      continue;
    }

    // Ignore unrecognized uppercase metadata keywords if they contain letters
    if (/^[A-Z_]+\b/.test(line)) {
      continue;
    }

    const parts = line.split(/\s+/);
    if (parts.length !== 3) {
      throw new Error(`Malformed LUT entry on line ${i + 1}: expected 3 numeric values.`);
    }
    const r = Number(parts[0]);
    const g = Number(parts[1]);
    const b = Number(parts[2]);
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
      throw new Error(`Non-numeric LUT entry on line ${i + 1}.`);
    }
    table.push([r, g, b]);
  }

  if (size === null) {
    throw new Error('Missing LUT_3D_SIZE directive in .cube LUT.');
  }

  for (let ch = 0; ch < 3; ch++) {
    if (domainMax[ch] <= domainMin[ch]) {
      throw new Error('DOMAIN_MAX must be strictly greater than DOMAIN_MIN for all channels.');
    }
  }

  const expected = size * size * size;
  if (table.length !== expected) {
    throw new Error(
      `Invalid .cube LUT entry count: expected ${expected} (${size}^3), got ${table.length}.`,
    );
  }

  return {
    title,
    size,
    entryCount: table.length,
    domainMin,
    domainMax,
    table,
  };
}

/**
 * Applies a parsed 3D `.cube` LUT to an RGB triplet using trilinear interpolation.
 */
export function applyCubeLutTrilinear(lut: ParsedCubeLut, rgb: RgbTriplet): RgbTriplet {
  const { size, domainMin, domainMax, table } = lut;
  if (table.length !== size * size * size) {
    throw new Error(`LUT table length (${table.length}) does not match size^3 (${size ** 3}).`);
  }

  const nr = clamp((rgb[0] - domainMin[0]) / (domainMax[0] - domainMin[0]), 0, 1);
  const ng = clamp((rgb[1] - domainMin[1]) / (domainMax[1] - domainMin[1]), 0, 1);
  const nb = clamp((rgb[2] - domainMin[2]) / (domainMax[2] - domainMin[2]), 0, 1);

  const scale = size - 1;
  const rx = nr * scale;
  const gx = ng * scale;
  const bx = nb * scale;

  const r0 = Math.floor(rx);
  const g0 = Math.floor(gx);
  const b0 = Math.floor(bx);
  const r1 = Math.min(scale, r0 + 1);
  const g1 = Math.min(scale, g0 + 1);
  const b1 = Math.min(scale, b0 + 1);

  const dr = rx - r0;
  const dg = gx - g0;
  const db = bx - b0;

  const at = (ri: number, gi: number, bi: number): RgbTriplet =>
    table[(bi * size + gi) * size + ri];

  const c000 = at(r0, g0, b0);
  const c100 = at(r1, g0, b0);
  const c010 = at(r0, g1, b0);
  const c110 = at(r1, g1, b0);
  const c001 = at(r0, g0, b1);
  const c101 = at(r1, g0, b1);
  const c011 = at(r0, g1, b1);
  const c111 = at(r1, g1, b1);

  const out: RgbTriplet = [0, 0, 0];
  for (let ch = 0; ch < 3; ch++) {
    const c00 = c000[ch] + (c100[ch] - c000[ch]) * dr;
    const c10 = c010[ch] + (c110[ch] - c010[ch]) * dr;
    const c01 = c001[ch] + (c101[ch] - c001[ch]) * dr;
    const c11 = c011[ch] + (c111[ch] - c011[ch]) * dr;

    const c0 = c00 + (c10 - c00) * dg;
    const c1 = c01 + (c11 - c01) * dg;

    out[ch] = clamp(c0 + (c1 - c0) * db, 0, 1);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 2. Deterministic Audio WAV & Standard MIDI Music Synthesizer (U1-0079, U1-0368)
// ---------------------------------------------------------------------------

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

const SCALE_INTERVALS: Record<MusicalScale, readonly number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  pentatonic: [0, 2, 4, 7, 9],
};

const PROGRESSION_CYCLES: Record<MusicalScale, readonly { degreeIndex: number; label: string }[]> = {
  major: [
    { degreeIndex: 0, label: 'I' },
    { degreeIndex: 4, label: 'V' },
    { degreeIndex: 5, label: 'vi' },
    { degreeIndex: 3, label: 'IV' },
  ],
  minor: [
    { degreeIndex: 0, label: 'i' },
    { degreeIndex: 5, label: 'VI' },
    { degreeIndex: 2, label: 'III' },
    { degreeIndex: 6, label: 'VII' },
  ],
  dorian: [
    { degreeIndex: 0, label: 'i' },
    { degreeIndex: 3, label: 'IV' },
    { degreeIndex: 4, label: 'v' },
    { degreeIndex: 1, label: 'ii' },
  ],
  pentatonic: [
    { degreeIndex: 0, label: 'I5' },
    { degreeIndex: 3, label: 'V5' },
    { degreeIndex: 4, label: 'vi' },
    { degreeIndex: 2, label: 'III' },
  ],
};

function scaleDegreeToMidi(rootMidi: number, intervals: readonly number[], degree: number): number {
  const len = intervals.length;
  const octaveOffset = Math.floor(degree / len);
  const idx = ((degree % len) + len) % len;
  return clamp(rootMidi + octaveOffset * 12 + intervals[idx], 21, 108);
}

function classifyTriadQuality(notes: number[]): string {
  if (notes.length < 3) return '';
  const third = notes[1] - notes[0];
  const fifth = notes[2] - notes[0];
  if (third === 3 && fifth === 6) return 'dim';
  if (third === 3 && fifth === 7) return 'm';
  if (third === 4 && fifth === 7) return '';
  if (third === 4 && fifth === 8) return 'aug';
  return 'sus';
}

/**
 * Generates a deterministic music-theory chord progression and companion melody.
 */
export function buildChordProgression(opts: ChordProgressionOptions = {}): ChordProgressionResult {
  const rootMidi = Math.round(clamp(opts.rootMidi ?? 60, 24, 96));
  const scale: MusicalScale = opts.scale ?? 'major';
  const bars = Math.round(clamp(opts.bars ?? 4, 1, 16));
  const bpm = clamp(opts.bpm ?? 120, 40, 240);

  const intervals = SCALE_INTERVALS[scale];
  const cycle = PROGRESSION_CYCLES[scale];

  const chords: ChordEvent[] = [];
  const chordNotes: NoteEvent[] = [];
  const melodyNotes: NoteEvent[] = [];

  for (let bar = 0; bar < bars; bar++) {
    const step = cycle[bar % cycle.length];
    const d = step.degreeIndex;
    const startBeat = bar * 4;

    const root = scaleDegreeToMidi(rootMidi, intervals, d);
    const third = scaleDegreeToMidi(rootMidi, intervals, d + 2);
    const fifth = scaleDegreeToMidi(rootMidi, intervals, d + 4);
    const bass = clamp(root - 12, 24, 96);

    const triad = [root, third, fifth];
    const noteName = NOTE_NAMES[((root % 12) + 12) % 12];
    const quality = classifyTriadQuality(triad);

    chords.push({
      bar: bar + 1,
      name: `${noteName}${quality}`,
      degree: step.label,
      midiNotes: [bass, ...triad],
      startBeat,
      durationBeats: 4,
    });

    // Warm sustained chord voicing (slightly shorter than 4 beats for clear separation)
    for (const midi of [bass, ...triad]) {
      chordNotes.push({
        midi,
        startBeat,
        durationBeats: 3.75,
        velocity: midi === bass ? 0.62 : 0.48,
      });
    }

    // Deterministic melodic motif using chord tones + scale passing tone one octave above root
    const motifOffsets = bar % 2 === 0 ? [0, 2, 4, 3] : [4, 2, 1, 0];
    const beatDurations = [1, 1, 1, 0.9];
    for (let beat = 0; beat < 4; beat++) {
      const melodyMidi = scaleDegreeToMidi(rootMidi + 12, intervals, d + motifOffsets[beat]);
      melodyNotes.push({
        midi: melodyMidi,
        startBeat: startBeat + beat,
        durationBeats: beatDurations[beat],
        velocity: beat === 0 ? 0.85 : 0.74,
      });
    }
  }

  const notes = [...chordNotes, ...melodyNotes].sort((a, b) =>
    a.startBeat !== b.startBeat ? a.startBeat - b.startBeat : a.midi - b.midi,
  );

  return {
    rootMidi,
    scale,
    bars,
    bpm,
    chords,
    chordNotes,
    melodyNotes,
    notes,
  };
}

const MAX_WAV_DURATION_SECONDS = 12;
const MAX_WAV_SAMPLE_RATE = 44100;
const MIN_WAV_SAMPLE_RATE = 8000;

function sampleOscillator(waveform: SynthWaveform, phase: number): number {
  const p = phase - Math.floor(phase);
  switch (waveform) {
    case 'sine':
      return Math.sin(2 * Math.PI * p);
    case 'triangle':
      return 4 * Math.abs(p - 0.5) - 1;
    case 'sawtooth':
      return 2 * p - 1;
    case 'square':
      return p < 0.5 ? 1 : -1;
  }
}

/**
 * Renders a deterministic 16-bit signed PCM mono RIFF/WAVE audio file with
 * ADSR envelopes and soft clipping, returning base64-encoded bytes.
 * Capped at <= 12 seconds and <= 44100 Hz to prevent memory abuse.
 */
export function synthesizeWavBase64(opts: SynthesizeWavOptions): SynthesizedWavResult {
  const bpm = clamp(opts.bpm ?? 120, 30, 300);
  const waveform: SynthWaveform = opts.waveform ?? 'triangle';
  const sampleRate = Math.round(
    clamp(opts.sampleRate ?? 22050, MIN_WAV_SAMPLE_RATE, MAX_WAV_SAMPLE_RATE),
  );
  const notes = Array.isArray(opts.notes) ? opts.notes : [];

  const secondsPerBeat = 60 / bpm;
  const releaseTailSeconds = 0.08;

  let endSeconds = 0;
  for (const note of notes) {
    const startSec = Math.max(0, note.startBeat) * secondsPerBeat;
    const durSec = Math.max(0.01, note.durationBeats) * secondsPerBeat;
    const noteEnd = startSec + durSec + releaseTailSeconds;
    if (noteEnd > endSeconds) endSeconds = noteEnd;
  }

  const durationSeconds = roundTo(
    clamp(endSeconds > 0 ? endSeconds : 0.1, 0.05, MAX_WAV_DURATION_SECONDS),
    4,
  );
  const numSamples = Math.max(1, Math.floor(durationSeconds * sampleRate));
  const mixBuffer = new Float32Array(numSamples);

  const voiceGain = 0.32;

  for (const note of notes) {
    const midi = clamp(note.midi, 0, 127);
    const freq = 440 * 2 ** ((midi - 69) / 12);
    const vel = normalizeVelocity(note.velocity);

    const startSec = Math.max(0, note.startBeat) * secondsPerBeat;
    const holdSec = Math.max(0.01, note.durationBeats) * secondsPerBeat;
    if (startSec >= durationSeconds) continue;

    const attackSec = Math.min(0.015, holdSec * 0.25);
    const decaySec = Math.min(0.08, holdSec * 0.4);
    const sustainLevel = 0.7;
    const releaseSec = releaseTailSeconds;

    const totalNoteSec = holdSec + releaseSec;
    const startIdx = Math.floor(startSec * sampleRate);
    const endIdx = Math.min(numSamples, Math.ceil((startSec + totalNoteSec) * sampleRate));

    for (let i = startIdx; i < endIdx; i++) {
      const t = i / sampleRate - startSec;
      if (t < 0) continue;

      let env = 0;
      if (t < holdSec) {
        if (attackSec > 0 && t < attackSec) {
          env = t / attackSec;
        } else if (decaySec > 0 && t < attackSec + decaySec) {
          const decayProgress = (t - attackSec) / decaySec;
          env = 1 - (1 - sustainLevel) * decayProgress;
        } else {
          env = sustainLevel;
        }
      } else {
        const relProgress = (t - holdSec) / releaseSec;
        if (relProgress >= 1) continue;
        // Start release from whatever envelope level existed at holdSec
        let levelAtRelease = sustainLevel;
        if (attackSec > 0 && holdSec < attackSec) {
          levelAtRelease = holdSec / attackSec;
        } else if (decaySec > 0 && holdSec < attackSec + decaySec) {
          levelAtRelease = 1 - (1 - sustainLevel) * ((holdSec - attackSec) / decaySec);
        }
        env = levelAtRelease * (1 - relProgress);
      }

      const osc = sampleOscillator(waveform, freq * t);
      mixBuffer[i] += osc * env * vel * voiceGain;
    }
  }

  // RIFF/WAVE header (44 bytes) + 16-bit mono PCM samples
  const dataByteLength = numSamples * 2;
  const totalByteLength = 44 + dataByteLength;
  const buffer = Buffer.alloc(totalByteLength);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataByteLength, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16); // PCM fmt chunk size
  buffer.writeUInt16LE(1, 20); // AudioFormat = 1 (PCM)
  buffer.writeUInt16LE(1, 22); // NumChannels = 1 (mono)
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // ByteRate
  buffer.writeUInt16LE(2, 32); // BlockAlign
  buffer.writeUInt16LE(16, 34); // BitsPerSample
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataByteLength, 40);

  for (let i = 0; i < numSamples; i++) {
    // Soft clipping with tanh prevents harsh digital wraparound
    const clipped = Math.tanh(mixBuffer[i]);
    const int16 = Math.round(clamp(clipped, -1, 1) * 32767);
    buffer.writeInt16LE(int16, 44 + i * 2);
  }

  return {
    mimeType: 'audio/wav',
    sampleRate,
    durationSeconds,
    byteLength: totalByteLength,
    base64: buffer.toString('base64'),
  };
}

function encodeVlq(value: number): number[] {
  let v = Math.max(0, Math.floor(value));
  const bytes: number[] = [v & 0x7f];
  v >>>= 7;
  while (v > 0) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.reverse();
  return bytes;
}

interface RawMidiEvent {
  tick: number;
  order: number;
  bytes: number[];
}

/**
 * Encodes notes into a Standard MIDI File (Format 0: `MThd` + single `MTrk`
 * with tempo meta event, Note On/Off events, and End-of-Track meta event).
 */
export function generateMidiBase64(opts: GenerateMidiOptions): GeneratedMidiResult {
  const bpm = clamp(opts.bpm ?? 120, 30, 300);
  const ticksPerBeat = Math.round(clamp(opts.ticksPerBeat ?? 480, 48, 960));
  const notes = Array.isArray(opts.notes) ? opts.notes : [];

  const events: RawMidiEvent[] = [];

  // Tempo meta event at tick 0 (FF 51 03 tt tt tt)
  const mpqn = Math.round(60_000_000 / bpm);
  events.push({
    tick: 0,
    order: 0,
    bytes: [0xff, 0x51, 0x03, (mpqn >> 16) & 0xff, (mpqn >> 8) & 0xff, mpqn & 0xff],
  });

  // Note On (0x90) and Note Off (0x80) events on channel 0
  for (const note of notes) {
    const midiNum = Math.round(clamp(note.midi, 0, 127));
    const velocity = Math.round(clamp(normalizeVelocity(note.velocity) * 127, 1, 127));
    const onTick = Math.max(0, Math.round(Math.max(0, note.startBeat) * ticksPerBeat));
    const offTick = Math.max(
      onTick + 1,
      Math.round((Math.max(0, note.startBeat) + Math.max(0.01, note.durationBeats)) * ticksPerBeat),
    );

    events.push({ tick: onTick, order: 2, bytes: [0x90, midiNum, velocity] });
    events.push({ tick: offTick, order: 1, bytes: [0x80, midiNum, 0x00] });
  }

  // Sort chronologically; at identical ticks, tempo first, then Note Off before Note On
  events.sort((a, b) => {
    if (a.tick !== b.tick) return a.tick - b.tick;
    if (a.order !== b.order) return a.order - b.order;
    return (a.bytes[1] ?? 0) - (b.bytes[1] ?? 0);
  });

  const trackBytes: number[] = [];
  let prevTick = 0;
  for (const ev of events) {
    const delta = ev.tick - prevTick;
    prevTick = ev.tick;
    trackBytes.push(...encodeVlq(delta), ...ev.bytes);
  }

  // End of Track meta event (00 FF 2F 00)
  trackBytes.push(0x00, 0xff, 0x2f, 0x00);
  const trackEvents = events.length + 1;

  // MThd header (14 bytes) + MTrk header (8 bytes) + track payload
  const header = Buffer.alloc(14);
  header.write('MThd', 0, 'ascii');
  header.writeUInt32BE(6, 4); // Header length
  header.writeUInt16BE(0, 8); // SMF Format 0
  header.writeUInt16BE(1, 10); // 1 track
  header.writeUInt16BE(ticksPerBeat, 12);

  const trackHeader = Buffer.alloc(8);
  trackHeader.write('MTrk', 0, 'ascii');
  trackHeader.writeUInt32BE(trackBytes.length, 4);

  const fullBuffer = Buffer.concat([header, trackHeader, Buffer.from(trackBytes)]);

  return {
    mimeType: 'audio/midi',
    byteLength: fullBuffer.length,
    trackEvents,
    base64: fullBuffer.toString('base64'),
  };
}

// ---------------------------------------------------------------------------
// 3. Seeded Procedural Terrain & Biome World Generator (U1-0504)
// ---------------------------------------------------------------------------

const ALL_BIOMES: readonly BiomeType[] = [
  'deep-ocean',
  'shallow-ocean',
  'beach',
  'grassland',
  'forest',
  'desert',
  'mountain',
  'snow',
];

const BIOME_COLORS: Record<BiomeType, string> = {
  'deep-ocean': '#12355b',
  'shallow-ocean': '#2b6cb0',
  beach: '#e9d8a6',
  grassland: '#6ab04c',
  forest: '#2d6a4f',
  desert: '#d4a373',
  mountain: '#6c757d',
  snow: '#f8f9fa',
};

function hash2D(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 0xffffffff;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function valueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = fade(x - ix);
  const fy = fade(y - iy);

  const v00 = hash2D(ix, iy, seed);
  const v10 = hash2D(ix + 1, iy, seed);
  const v01 = hash2D(ix, iy + 1, seed);
  const v11 = hash2D(ix + 1, iy + 1, seed);

  const nx0 = v00 + (v10 - v00) * fx;
  const nx1 = v01 + (v11 - v01) * fx;
  return nx0 + (nx1 - nx0) * fy;
}

function fbm2D(x: number, y: number, seed: number, octaves = 4): number {
  let value = 0;
  let amplitude = 0.5;
  let frequency = 1;
  let norm = 0;

  for (let o = 0; o < octaves; o++) {
    const octaveSeed = (seed + Math.imul(o + 1, 0x9e3779b9)) >>> 0;
    value += valueNoise2D(x * frequency, y * frequency, octaveSeed) * amplitude;
    norm += amplitude;
    amplitude *= 0.5;
    frequency *= 2;
  }

  return norm > 0 ? value / norm : 0;
}

function classifyBiome(elevation: number, moisture: number, seaLevel: number): BiomeType {
  if (elevation < seaLevel - 0.14) return 'deep-ocean';
  if (elevation < seaLevel) return 'shallow-ocean';
  if (elevation < seaLevel + 0.05) return 'beach';
  if (elevation >= 0.82) return 'snow';
  if (elevation >= 0.68) return 'mountain';
  if (moisture < 0.34) return 'desert';
  if (moisture >= 0.58) return 'forest';
  return 'grassland';
}

/**
 * Generates a deterministic seeded 2D heightmap + moisture map, classifies biomes,
 * computes distribution statistics, and renders a safe pure-SVG `<rect>` preview.
 * Dimensions are capped to <= 64x64.
 */
export function generateProceduralWorld(opts: ProceduralWorldOptions): ProceduralWorldResult {
  const seed = Math.trunc(opts.seed) >>> 0;
  const width = Math.round(clamp(opts.width ?? 32, 1, 64));
  const height = Math.round(clamp(opts.height ?? 24, 1, 64));
  const scale = clamp(opts.scale ?? 8, 1, 64);
  const seaLevel = clamp(opts.seaLevel ?? 0.42, 0.05, 0.9);

  const moistureSeed = (seed ^ 0x9e3779b9) >>> 0;

  const biomeCounts: Record<BiomeType, number> = {
    'deep-ocean': 0,
    'shallow-ocean': 0,
    beach: 0,
    grassland: 0,
    forest: 0,
    desert: 0,
    mountain: 0,
    snow: 0,
  };

  let minElevation = 1;
  let maxElevation = 0;
  let elevationSum = 0;
  let moistureSum = 0;

  const rects: string[] = [];

  for (let y = 0; y < height; y++) {
    let runBiome: BiomeType | null = null;
    let runStart = 0;
    let runLength = 0;

    const flushRun = () => {
      if (runBiome !== null && runLength > 0) {
        rects.push(
          `<rect x="${runStart}" y="${y}" width="${runLength}" height="1" fill="${BIOME_COLORS[runBiome]}" />`,
        );
      }
    };

    for (let x = 0; x < width; x++) {
      const nx = x / scale;
      const ny = y / scale;

      const rawElev = fbm2D(nx, ny, seed, 4);
      // Mild contrast expansion around 0.5 so multi-octave fBm spans full elevation bands
      const elevation = clamp((rawElev - 0.5) * 1.65 + 0.5, 0, 1);

      const rawMoist = fbm2D(nx * 0.85 + 17.3, ny * 0.85 - 11.7, moistureSeed, 4);
      const moisture = clamp((rawMoist - 0.5) * 1.5 + 0.5, 0, 1);

      const biome = classifyBiome(elevation, moisture, seaLevel);
      biomeCounts[biome] += 1;

      if (elevation < minElevation) minElevation = elevation;
      if (elevation > maxElevation) maxElevation = elevation;
      elevationSum += elevation;
      moistureSum += moisture;

      if (biome === runBiome) {
        runLength += 1;
      } else {
        flushRun();
        runBiome = biome;
        runStart = x;
        runLength = 1;
      }
    }
    flushRun();
  }

  const totalTiles = width * height;
  const waterTiles = biomeCounts['deep-ocean'] + biomeCounts['shallow-ocean'];
  const landTiles = totalTiles - waterTiles;

  const biomeDistribution: Record<BiomeType, number> = {
    'deep-ocean': 0,
    'shallow-ocean': 0,
    beach: 0,
    grassland: 0,
    forest: 0,
    desert: 0,
    mountain: 0,
    snow: 0,
  };

  let dominantBiome: BiomeType = ALL_BIOMES[0];
  let dominantCount = -1;
  for (const biome of ALL_BIOMES) {
    const count = biomeCounts[biome];
    biomeDistribution[biome] = roundTo((count / totalTiles) * 100, 2);
    if (count > dominantCount) {
      dominantCount = count;
      dominantBiome = biome;
    }
  }

  const pixelScale = Math.max(4, Math.floor(320 / Math.max(width, height)));
  const svgWidth = width * pixelScale;
  const svgHeight = height * pixelScale;
  const svgPreview =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${svgWidth}" height="${svgHeight}" shape-rendering="crispEdges" role="img" aria-label="Procedural world map seed ${seed}">` +
    rects.join('') +
    '</svg>';

  return {
    seed,
    width,
    height,
    scale,
    seaLevel,
    biomeCounts,
    biomeDistribution,
    svgPreview,
    tileSummary: {
      totalTiles,
      landTiles,
      waterTiles,
      landRatio: roundTo(landTiles / totalTiles, 4),
      dominantBiome,
      minElevation: roundTo(minElevation, 4),
      maxElevation: roundTo(maxElevation, 4),
      meanElevation: roundTo(elevationSum / totalTiles, 4),
      meanMoisture: roundTo(moistureSum / totalTiles, 4),
    },
  };
}
