export interface PixelFrameInput {
  width: number;
  height: number;
  rgba: Uint8ClampedArray | number[];
}

export type ExposureClass = 'underexposed' | 'balanced' | 'overexposed';
export type BlurClass = 'sharp' | 'moderate' | 'blurry';
export type ObjectShapeHint = 'square' | 'wide' | 'tall' | 'compact';

export interface DominantColorSwatch {
  hex: string;
  rgb: [number, number, number];
  /** Fraction of pixels in [0, 1]. */
  coverage: number;
  /** Percentage of pixels in [0, 100], rounded to 1 decimal place. */
  percent: number;
}

export interface SalientObjectBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  areaRatio: number;
  dominantHex: string;
  shapeHint: ObjectShapeHint;
}

export interface PixelFrameAnalysis {
  width: number;
  height: number;
  pixelCount: number;
  /** Average Rec. 709 luminance in [0, 1]. */
  brightness: number;
  /** Standard deviation of luminance in [0, 1]. */
  rmsContrast: number;
  /** Normalized Laplacian gradient sharpness score in [0, 1]. */
  sharpnessScore: number;
  /** Raw variance of the 4-neighbor luminance Laplacian. */
  laplacianVariance: number;
  blurClass: BlurClass;
  exposure: ExposureClass;
  backgroundHex: string;
  dominantPalette: DominantColorSwatch[];
  objects: SalientObjectBox[];
}

export interface AnalyzePixelFrameOptions {
  maxPalette?: number;
  maxObjects?: number;
  foregroundThreshold?: number;
  minObjectAreaRatio?: number;
}

export type LiveSessionStatus =
  | 'idle'
  | 'listening'
  | 'camera-active'
  | 'analyzing'
  | 'paused';

export interface LiveMediaCapabilities {
  hasMediaDevices: boolean;
  hasCamera: boolean;
  hasMicrophone: boolean;
  hasSpeechRecognition: boolean;
  headless: boolean;
  fallbackReason: string | null;
}

export interface LiveTranscriptLine {
  id: string;
  speaker: 'user' | 'assistant' | 'system';
  text: string;
  final: boolean;
  timestamp: string;
}

export interface CapturedFrameRecord {
  id: string;
  label: string;
  capturedAt: string;
  analysis: PixelFrameAnalysis;
}

export interface LiveSessionState {
  status: LiveSessionStatus;
  previousActiveStatus: 'listening' | 'camera-active' | null;
  capabilities: LiveMediaCapabilities;
  transcript: LiveTranscriptLine[];
  analyses: CapturedFrameRecord[];
  lastError: string | null;
  startedAt: string | null;
  updatedAt: string;
}

export type LiveSessionAction =
  | { type: 'START_LISTENING'; at?: string; requireHardware?: boolean }
  | { type: 'START_CAMERA'; at?: string; requireHardware?: boolean }
  | { type: 'BEGIN_ANALYSIS'; at?: string }
  | {
      type: 'COMPLETE_ANALYSIS';
      label: string;
      analysis: PixelFrameAnalysis;
      id?: string;
      at?: string;
    }
  | {
      type: 'ADD_TRANSCRIPT';
      text: string;
      speaker?: 'user' | 'assistant' | 'system';
      final?: boolean;
      id?: string;
      at?: string;
    }
  | { type: 'PAUSE'; at?: string }
  | { type: 'RESUME'; at?: string }
  | { type: 'SET_CAPABILITIES'; capabilities: LiveMediaCapabilities; at?: string }
  | { type: 'REPORT_ERROR'; error: string; fallbackToIdle?: boolean; at?: string }
  | { type: 'STOP'; at?: string }
  | { type: 'RESET'; at?: string };

const MAX_RGB_DISTANCE = Math.sqrt(255 * 255 * 3);
const MAX_ANALYSIS_DIM = 320;
const MAX_TRANSCRIPT_LINES = 100;
const MAX_CAPTURED_FRAMES = 20;

function clampByte(v: number): number {
  if (!Number.isFinite(v)) return 0;
  if (v <= 0) return 0;
  if (v >= 255) return 255;
  return Math.round(v);
}

function toHexByte(v: number): string {
  return clampByte(v).toString(16).padStart(2, '0');
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function histogramMedian(hist: Uint32Array, total: number): number {
  if (total <= 0) return 0;
  const target = Math.floor((total - 1) / 2);
  let cumulative = 0;
  for (let i = 0; i < 256; i += 1) {
    cumulative += hist[i];
    if (cumulative > target) return i;
  }
  return 255;
}

function classifyExposure(brightness: number): ExposureClass {
  if (brightness < 0.24) return 'underexposed';
  if (brightness > 0.78) return 'overexposed';
  return 'balanced';
}

function classifyBlur(sharpnessScore: number): BlurClass {
  if (sharpnessScore >= 0.22) return 'sharp';
  if (sharpnessScore >= 0.08) return 'moderate';
  return 'blurry';
}

function classifyShapeHint(
  width: number,
  height: number,
  pixelCount: number,
): ObjectShapeHint {
  const aspect = width / Math.max(1, height);
  if (aspect >= 1.35) return 'wide';
  if (aspect <= 1 / 1.35) return 'tall';
  const fillRatio = pixelCount / Math.max(1, width * height);
  return fillRatio >= 0.82 ? 'square' : 'compact';
}

/**
 * Pure TypeScript pixel frame analyzer.
 * Computes brightness, RMS contrast, Laplacian sharpness, exposure class,
 * quantized dominant color palette, and connected-component salient object boxes.
 */
export function analyzePixelFrame(
  frame: PixelFrameInput,
  options: AnalyzePixelFrameOptions = {},
): PixelFrameAnalysis {
  const width = Math.floor(frame.width);
  const height = Math.floor(frame.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`Invalid frame dimensions: ${frame.width}x${frame.height}`);
  }
  const pixelCount = width * height;
  if (!frame.rgba || frame.rgba.length < pixelCount * 4) {
    throw new Error(
      `RGBA buffer too short: expected at least ${pixelCount * 4} values for ${width}x${height}, got ${frame.rgba?.length ?? 0}`,
    );
  }

  const maxPalette = Math.max(1, Math.min(12, Math.floor(options.maxPalette ?? 5)));
  const maxObjects = Math.max(1, Math.min(32, Math.floor(options.maxObjects ?? 12)));
  const fgThreshold = Math.max(0.04, Math.min(0.8, options.foregroundThreshold ?? 0.12));
  const minAreaRatio = Math.max(0.0005, Math.min(0.25, options.minObjectAreaRatio ?? 0.0025));

  const rgba = frame.rgba;

  // Luminance buffer (full resolution for exact sharpness on moderate frames,
  // or strided downsample when frame is very large to keep browser latency low).
  const stride = Math.max(
    1,
    Math.ceil(Math.max(width, height) / MAX_ANALYSIS_DIM),
  );
  const sampleW = Math.ceil(width / stride);
  const sampleH = Math.ceil(height / stride);
  const sampleCount = sampleW * sampleH;

  const luma = new Float32Array(sampleCount);
  const sampleR = new Uint8Array(sampleCount);
  const sampleG = new Uint8Array(sampleCount);
  const sampleB = new Uint8Array(sampleCount);

  const histR = new Uint32Array(256);
  const histG = new Uint32Array(256);
  const histB = new Uint32Array(256);

  // 8x8x8 quantized color histogram (512 bins) with running RGB sums for accurate centroids.
  const bucketCount = new Uint32Array(512);
  const bucketSumR = new Float64Array(512);
  const bucketSumG = new Float64Array(512);
  const bucketSumB = new Float64Array(512);

  let sumLuma = 0;
  let sumLumaSq = 0;
  let opaqueSamples = 0;

  for (let sy = 0; sy < sampleH; sy += 1) {
    const srcY = Math.min(height - 1, sy * stride);
    for (let sx = 0; sx < sampleW; sx += 1) {
      const srcX = Math.min(width - 1, sx * stride);
      const srcIdx = (srcY * width + srcX) * 4;
      const r = clampByte(rgba[srcIdx]);
      const g = clampByte(rgba[srcIdx + 1]);
      const b = clampByte(rgba[srcIdx + 2]);
      const a = clampByte(rgba[srcIdx + 3]);

      const idx = sy * sampleW + sx;
      sampleR[idx] = r;
      sampleG[idx] = g;
      sampleB[idx] = b;

      const y = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      luma[idx] = y;

      if (a > 0) {
        opaqueSamples += 1;
        sumLuma += y;
        sumLumaSq += y * y;
        histR[r] += 1;
        histG[g] += 1;
        histB[b] += 1;

        const qIdx = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
        bucketCount[qIdx] += 1;
        bucketSumR[qIdx] += r;
        bucketSumG[qIdx] += g;
        bucketSumB[qIdx] += b;
      }
    }
  }

  // Fallback if entire frame was alpha === 0 so metrics remain finite.
  const effectiveSamples = opaqueSamples > 0 ? opaqueSamples : sampleCount;
  if (opaqueSamples === 0) {
    for (let i = 0; i < sampleCount; i += 1) {
      const y = luma[i];
      sumLuma += y;
      sumLumaSq += y * y;
      const r = sampleR[i];
      const g = sampleG[i];
      const b = sampleB[i];
      histR[r] += 1;
      histG[g] += 1;
      histB[b] += 1;
      const qIdx = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
      bucketCount[qIdx] += 1;
      bucketSumR[qIdx] += r;
      bucketSumG[qIdx] += g;
      bucketSumB[qIdx] += b;
    }
  }

  const brightness = sumLuma / effectiveSamples;
  const lumaVariance = Math.max(0, sumLumaSq / effectiveSamples - brightness * brightness);
  const rmsContrast = Math.sqrt(lumaVariance);

  // Discrete 4-neighbor Laplacian variance on interior pixels for blur/sharpness estimation.
  let lapSum = 0;
  let lapSqSum = 0;
  let lapCount = 0;
  if (sampleW >= 3 && sampleH >= 3) {
    for (let y = 1; y < sampleH - 1; y += 1) {
      const row = y * sampleW;
      for (let x = 1; x < sampleW - 1; x += 1) {
        const idx = row + x;
        const lap =
          4 * luma[idx] -
          luma[idx - 1] -
          luma[idx + 1] -
          luma[idx - sampleW] -
          luma[idx + sampleW];
        lapSum += lap;
        lapSqSum += lap * lap;
        lapCount += 1;
      }
    }
  }
  const lapMean = lapCount > 0 ? lapSum / lapCount : 0;
  const laplacianVariance =
    lapCount > 0 ? Math.max(0, lapSqSum / lapCount - lapMean * lapMean) : 0;
  // Monotonic bounded sharpness score in [0, 1]; 0 for flat frames, higher for crisp edges.
  const sharpnessScore = Math.min(1, Math.sqrt(laplacianVariance) * 2.5);

  // Dominant color palette (top N quantized buckets sorted by coverage).
  const paletteEntries: DominantColorSwatch[] = [];
  for (let q = 0; q < 512; q += 1) {
    const count = bucketCount[q];
    if (count === 0) continue;
    const avgR = clampByte(bucketSumR[q] / count);
    const avgG = clampByte(bucketSumG[q] / count);
    const avgB = clampByte(bucketSumB[q] / count);
    const coverage = count / effectiveSamples;
    paletteEntries.push({
      hex: rgbToHex(avgR, avgG, avgB),
      rgb: [avgR, avgG, avgB],
      coverage: round4(coverage),
      percent: round1(coverage * 100),
    });
  }
  paletteEntries.sort((a, b) => b.coverage - a.coverage);
  const dominantPalette = paletteEntries.slice(0, maxPalette);

  // Background median color via O(N) channel histograms.
  const bgR = histogramMedian(histR, effectiveSamples);
  const bgG = histogramMedian(histG, effectiveSamples);
  const bgB = histogramMedian(histB, effectiveSamples);
  const backgroundHex = rgbToHex(bgR, bgG, bgB);

  // Foreground mask by thresholding RGB distance against background median.
  const fgMask = new Uint8Array(sampleCount);
  for (let i = 0; i < sampleCount; i += 1) {
    const dr = sampleR[i] - bgR;
    const dg = sampleG[i] - bgG;
    const db = sampleB[i] - bgB;
    const dist = Math.sqrt(dr * dr + dg * dg + db * db) / MAX_RGB_DISTANCE;
    if (dist >= fgThreshold) {
      fgMask[i] = 1;
    }
  }

  // 4-connected component labeling using an iterative BFS queue.
  const visited = new Uint8Array(sampleCount);
  const queue = new Int32Array(sampleCount);
  const minComponentPixels = Math.max(4, Math.floor(sampleCount * minAreaRatio));
  const rawBoxes: Array<Omit<SalientObjectBox, 'id'>> = [];

  for (let start = 0; start < sampleCount; start += 1) {
    if (fgMask[start] === 0 || visited[start] === 1) continue;

    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    visited[start] = 1;

    let minX = sampleW;
    let maxX = 0;
    let minY = sampleH;
    let maxY = 0;
    let compPixels = 0;
    let sumCR = 0;
    let sumCG = 0;
    let sumCB = 0;

    while (head < tail) {
      const idx = queue[head++];
      const cx = idx % sampleW;
      const cy = (idx - cx) / sampleW;

      compPixels += 1;
      sumCR += sampleR[idx];
      sumCG += sampleG[idx];
      sumCB += sampleB[idx];

      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;

      if (cx > 0) {
        const left = idx - 1;
        if (fgMask[left] === 1 && visited[left] === 0) {
          visited[left] = 1;
          queue[tail++] = left;
        }
      }
      if (cx + 1 < sampleW) {
        const right = idx + 1;
        if (fgMask[right] === 1 && visited[right] === 0) {
          visited[right] = 1;
          queue[tail++] = right;
        }
      }
      if (cy > 0) {
        const up = idx - sampleW;
        if (fgMask[up] === 1 && visited[up] === 0) {
          visited[up] = 1;
          queue[tail++] = up;
        }
      }
      if (cy + 1 < sampleH) {
        const down = idx + sampleW;
        if (fgMask[down] === 1 && visited[down] === 0) {
          visited[down] = 1;
          queue[tail++] = down;
        }
      }
    }

    const areaRatio = compPixels / sampleCount;
    if (compPixels < minComponentPixels || areaRatio > 0.85) continue;

    const origX = minX * stride;
    const origY = minY * stride;
    const origW = Math.min(width - origX, (maxX - minX + 1) * stride);
    const origH = Math.min(height - origY, (maxY - minY + 1) * stride);

    rawBoxes.push({
      x: origX,
      y: origY,
      width: origW,
      height: origH,
      areaRatio: round4(areaRatio),
      dominantHex: rgbToHex(
        sumCR / compPixels,
        sumCG / compPixels,
        sumCB / compPixels,
      ),
      shapeHint: classifyShapeHint(
        maxX - minX + 1,
        maxY - minY + 1,
        compPixels,
      ),
    });
  }

  rawBoxes.sort((a, b) => b.areaRatio - a.areaRatio);
  const objects: SalientObjectBox[] = rawBoxes.slice(0, maxObjects).map((box, index) => ({
    id: `obj-${index + 1}`,
    ...box,
  }));

  const roundedBrightness = round4(brightness);
  const roundedSharpness = round4(sharpnessScore);

  return {
    width,
    height,
    pixelCount,
    brightness: roundedBrightness,
    rmsContrast: round4(rmsContrast),
    sharpnessScore: roundedSharpness,
    laplacianVariance: round4(laplacianVariance),
    blurClass: classifyBlur(roundedSharpness),
    exposure: classifyExposure(roundedBrightness),
    backgroundHex,
    dominantPalette,
    objects,
  };
}

/**
 * Generates a deterministic synthetic RGBA frame with a neutral background and
 * distinct geometric foreground objects for local UI demos and offline tests.
 */
export function generateSamplePixelFrame(
  width = 160,
  height = 100,
): PixelFrameInput {
  const rgba = new Uint8ClampedArray(width * height * 4);

  const fillRect = (
    rx: number,
    ry: number,
    rw: number,
    rh: number,
    r: number,
    g: number,
    b: number,
  ) => {
    const x0 = Math.max(0, Math.floor(rx));
    const y0 = Math.max(0, Math.floor(ry));
    const x1 = Math.min(width, Math.floor(rx + rw));
    const y1 = Math.min(height, Math.floor(ry + rh));
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        const idx = (y * width + x) * 4;
        rgba[idx] = r;
        rgba[idx + 1] = g;
        rgba[idx + 2] = b;
        rgba[idx + 3] = 255;
      }
    }
  };

  // Neutral dark-slate canvas background
  fillRect(0, 0, width, height, 30, 41, 59);
  // Warm amber square object (left)
  fillRect(width * 0.1, height * 0.2, width * 0.2, width * 0.2, 245, 158, 11);
  // Vibrant cyan wide banner object (top-right)
  fillRect(width * 0.48, height * 0.16, width * 0.4, height * 0.22, 56, 189, 248);
  // Coral tall pillar object (bottom-right)
  fillRect(width * 0.72, height * 0.48, width * 0.12, height * 0.4, 244, 63, 94);

  return { width, height, rgba };
}

interface MediaEnvLike {
  navigator?: {
    mediaDevices?: {
      getUserMedia?: unknown;
    };
  };
  window?: {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
}

/**
 * Safely probes browser multimodal APIs without throwing in Node or headless environments.
 */
export function detectLiveMediaCapabilities(
  env?: MediaEnvLike,
): LiveMediaCapabilities {
  const nav =
    env && 'navigator' in env
      ? env.navigator
      : typeof globalThis !== 'undefined' && 'navigator' in globalThis
        ? (globalThis as unknown as MediaEnvLike).navigator
        : undefined;
  const win =
    env && 'window' in env
      ? env.window
      : typeof globalThis !== 'undefined' && 'window' in globalThis
        ? (globalThis as unknown as MediaEnvLike).window
        : undefined;

  const hasGetUserMedia = typeof nav?.mediaDevices?.getUserMedia === 'function';
  const hasSpeechRecognition =
    typeof win?.SpeechRecognition === 'function' ||
    typeof win?.webkitSpeechRecognition === 'function';

  if (!hasGetUserMedia) {
    return {
      hasMediaDevices: false,
      hasCamera: false,
      hasMicrophone: false,
      hasSpeechRecognition,
      headless: true,
      fallbackReason:
        'navigator.mediaDevices.getUserMedia is unavailable in this headless or non-secure environment; local canvas & image upload fallback is active.',
    };
  }

  return {
    hasMediaDevices: true,
    hasCamera: true,
    hasMicrophone: true,
    hasSpeechRecognition,
    headless: false,
    fallbackReason: null,
  };
}

export function createLiveSessionState(options?: {
  capabilities?: LiveMediaCapabilities;
  now?: string;
}): LiveSessionState {
  const now = options?.now ?? new Date().toISOString();
  return {
    status: 'idle',
    previousActiveStatus: null,
    capabilities: options?.capabilities ?? detectLiveMediaCapabilities(),
    transcript: [],
    analyses: [],
    lastError: null,
    startedAt: null,
    updatedAt: now,
  };
}

export function reduceLiveSessionState(
  state: LiveSessionState,
  action: LiveSessionAction,
): LiveSessionState {
  const now = action.at ?? new Date().toISOString();

  switch (action.type) {
    case 'SET_CAPABILITIES':
      return {
        ...state,
        capabilities: action.capabilities,
        updatedAt: now,
      };

    case 'START_LISTENING': {
      if (action.requireHardware && !state.capabilities.hasMicrophone) {
        return {
          ...state,
          lastError:
            state.capabilities.fallbackReason ??
            'Microphone hardware is unavailable in this environment.',
          updatedAt: now,
        };
      }
      return {
        ...state,
        status: 'listening',
        previousActiveStatus: 'listening',
        lastError: null,
        startedAt: state.startedAt ?? now,
        updatedAt: now,
      };
    }

    case 'START_CAMERA': {
      if (action.requireHardware && !state.capabilities.hasCamera) {
        return {
          ...state,
          lastError:
            state.capabilities.fallbackReason ??
            'Camera hardware is unavailable in this environment.',
          updatedAt: now,
        };
      }
      return {
        ...state,
        status: 'camera-active',
        previousActiveStatus: 'camera-active',
        lastError: null,
        startedAt: state.startedAt ?? now,
        updatedAt: now,
      };
    }

    case 'BEGIN_ANALYSIS': {
      const prev =
        state.status === 'listening' || state.status === 'camera-active'
          ? state.status
          : state.previousActiveStatus;
      return {
        ...state,
        status: 'analyzing',
        previousActiveStatus: prev,
        lastError: null,
        startedAt: state.startedAt ?? now,
        updatedAt: now,
      };
    }

    case 'COMPLETE_ANALYSIS': {
      const record: CapturedFrameRecord = {
        id: action.id ?? `frame-${state.analyses.length + 1}`,
        label: action.label.trim() || `Frame ${state.analyses.length + 1}`,
        capturedAt: now,
        analysis: action.analysis,
      };
      const nextAnalyses = [record, ...state.analyses].slice(0, MAX_CAPTURED_FRAMES);
      const nextStatus: LiveSessionStatus =
        state.status === 'analyzing'
          ? (state.previousActiveStatus ?? 'idle')
          : state.status;
      return {
        ...state,
        status: nextStatus,
        analyses: nextAnalyses,
        lastError: null,
        updatedAt: now,
      };
    }

    case 'ADD_TRANSCRIPT': {
      const trimmed = action.text.trim();
      if (!trimmed) return state;
      const line: LiveTranscriptLine = {
        id: action.id ?? `tx-${state.transcript.length + 1}`,
        speaker: action.speaker ?? 'user',
        text: trimmed,
        final: action.final ?? true,
        timestamp: now,
      };
      return {
        ...state,
        transcript: [...state.transcript, line].slice(-MAX_TRANSCRIPT_LINES),
        updatedAt: now,
      };
    }

    case 'PAUSE': {
      if (state.status === 'idle' || state.status === 'paused') return state;
      const prev =
        state.status === 'listening' || state.status === 'camera-active'
          ? state.status
          : state.previousActiveStatus;
      return {
        ...state,
        status: 'paused',
        previousActiveStatus: prev,
        updatedAt: now,
      };
    }

    case 'RESUME': {
      if (state.status !== 'paused') return state;
      return {
        ...state,
        status: state.previousActiveStatus ?? 'listening',
        lastError: null,
        updatedAt: now,
      };
    }

    case 'REPORT_ERROR':
      return {
        ...state,
        status: action.fallbackToIdle ? 'idle' : state.status,
        lastError: action.error,
        updatedAt: now,
      };

    case 'STOP':
      return {
        ...state,
        status: 'idle',
        previousActiveStatus: null,
        updatedAt: now,
      };

    case 'RESET':
      return {
        ...state,
        status: 'idle',
        previousActiveStatus: null,
        transcript: [],
        analyses: [],
        lastError: null,
        startedAt: null,
        updatedAt: now,
      };

    default:
      return state;
  }
}
