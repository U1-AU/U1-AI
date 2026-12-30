export type RealtimeVoiceState =
  | 'idle'
  | 'listening'
  | 'speaking'
  | 'barge-in'
  | 'paused';

export interface VoiceCapabilities {
  hasMediaDevices: boolean;
  hasAudioContext: boolean;
  hasSpeechSynthesis: boolean;
  hasSpeechRecognition: boolean;
  fullDuplexReady: boolean;
  headless: boolean;
  fallbackReason: string | null;
}

export interface VoiceTranscriptEntry {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  timestampMs: number;
  interrupted?: boolean;
  turnLatencyMs?: number | null;
}

export interface VadFrameResult {
  rms: number;
  isSpeech: boolean;
  speechActive: boolean;
  state: RealtimeVoiceState;
  bargeInTriggered: boolean;
  speechStarted: boolean;
  speechEnded: boolean;
}

export interface BargeInResult {
  interrupted: boolean;
  clearedChunks: number;
  transitions: RealtimeVoiceState[];
  state: RealtimeVoiceState;
}

export interface RealtimeVoiceTelemetry {
  lastTurnLatencyMs: number | null;
  averageTurnLatencyMs: number | null;
  bargeInCount: number;
  turnsCompleted: number;
  currentRms: number;
  peakRms: number;
  queuedChunks: number;
  activeSpeechChunk: string | null;
}

export interface RealtimeVoiceSnapshot {
  state: RealtimeVoiceState;
  vadThreshold: number;
  silenceHoldMs: number;
  speechActive: boolean;
  currentRms: number;
  peakRms: number;
  queuedChunks: string[];
  activeSpeechChunk: string | null;
  lastTurnLatencyMs: number | null;
  averageTurnLatencyMs: number | null;
  bargeInCount: number;
  turnsCompleted: number;
  transcriptLog: VoiceTranscriptEntry[];
  startedAtMs: number | null;
  updatedAtMs: number;
}

export interface RealtimeVoiceOptions {
  vadThreshold?: number;
  silenceHoldMs?: number;
  maxChunkChars?: number;
  maxTranscriptEntries?: number;
  now?: () => number;
  onStateChange?: (snapshot: RealtimeVoiceSnapshot) => void;
}

export interface RealtimeVoiceSession {
  readonly state: RealtimeVoiceState;
  readonly vadThreshold: number;
  readonly silenceHoldMs: number;
  readonly lastTurnLatencyMs: number | null;
  readonly bargeInCount: number;
  readonly turnsCompleted: number;
  readonly transcriptLog: ReadonlyArray<VoiceTranscriptEntry>;
  start(timestampMs?: number): RealtimeVoiceSnapshot;
  pause(timestampMs?: number): RealtimeVoiceSnapshot;
  resume(timestampMs?: number): RealtimeVoiceSnapshot;
  stop(timestampMs?: number): RealtimeVoiceSnapshot;
  reset(timestampMs?: number): RealtimeVoiceSnapshot;
  setVadThreshold(threshold: number): number;
  setSilenceHoldMs(ms: number): number;
  processAudioFrame(
    samples: Float32Array | number[],
    timestampMs?: number,
  ): VadFrameResult;
  recordUserUtterance(text: string, timestampMs?: number): VoiceTranscriptEntry | null;
  enqueueSpeech(text: string, timestampMs?: number): string[];
  nextSpeechChunk(timestampMs?: number): string | null;
  finishSpeaking(timestampMs?: number): RealtimeVoiceSnapshot;
  interruptOnUserSpeech(timestampMs?: number): BargeInResult;
  getQueuedChunks(): string[];
  getTelemetry(): RealtimeVoiceTelemetry;
  getSnapshot(): RealtimeVoiceSnapshot;
  getStateHistory(): RealtimeVoiceState[];
}

export interface VoiceEnvLike {
  navigator?: {
    mediaDevices?: {
      getUserMedia?: unknown;
    };
  };
  window?: {
    AudioContext?: unknown;
    webkitAudioContext?: unknown;
    speechSynthesis?: {
      speak?: unknown;
      cancel?: unknown;
    };
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  AudioContext?: unknown;
  speechSynthesis?: {
    speak?: unknown;
    cancel?: unknown;
  };
}

export const DEFAULT_VAD_THRESHOLD = 0.04;
export const DEFAULT_SILENCE_HOLD_MS = 650;
const DEFAULT_MAX_CHUNK_CHARS = 180;
const DEFAULT_MAX_TRANSCRIPT_ENTRIES = 100;
const MAX_STATE_HISTORY = 120;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/**
 * Computes root-mean-square (RMS) energy of an audio sample buffer.
 * Headless-safe for Float32Array and number[]; returns 0 for empty or non-finite inputs.
 */
export function computeRmsEnergy(samples: Float32Array | number[]): number {
  const len = samples?.length ?? 0;
  if (len === 0) return 0;

  let sumSq = 0;
  let validCount = 0;
  for (let i = 0; i < len; i += 1) {
    const sample = samples[i];
    if (!Number.isFinite(sample)) continue;
    sumSq += sample * sample;
    validCount += 1;
  }

  if (validCount === 0) return 0;
  return Math.sqrt(sumSq / validCount);
}

/**
 * Splits assistant text into streaming TTS sentence chunks for low-latency playback
 * and immediate barge-in cancellation.
 */
export function splitIntoSpeechChunks(
  text: string,
  maxChunkChars = DEFAULT_MAX_CHUNK_CHARS,
): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];

  const limit = Math.max(24, Math.floor(maxChunkChars));
  const rawSentences = normalized
    .split(/(?<=[.!?])\s+|\n+/)
    .map((segment) => segment.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  for (const sentence of rawSentences) {
    if (sentence.length <= limit) {
      chunks.push(sentence);
      continue;
    }

    // Sub-split long sentences cleanly on clause punctuation or word boundaries.
    const clauses = sentence
      .split(/(?<=[,;:])\s+/)
      .map((c) => c.trim())
      .filter(Boolean);

    let buffer = '';
    for (const clause of clauses) {
      if (clause.length > limit) {
        if (buffer) {
          chunks.push(buffer);
          buffer = '';
        }
        const words = clause.split(/\s+/);
        let wordBuf = '';
        for (const word of words) {
          if (!wordBuf) {
            wordBuf = word;
          } else if (wordBuf.length + 1 + word.length <= limit) {
            wordBuf = `${wordBuf} ${word}`;
          } else {
            chunks.push(wordBuf);
            wordBuf = word;
          }
        }
        if (wordBuf) chunks.push(wordBuf);
        continue;
      }

      if (!buffer) {
        buffer = clause;
      } else if (buffer.length + 1 + clause.length <= limit) {
        buffer = `${buffer} ${clause}`;
      } else {
        chunks.push(buffer);
        buffer = clause;
      }
    }

    if (buffer) {
      chunks.push(buffer);
    }
  }

  return chunks;
}

function safeRead<T>(getter: () => T): T | undefined {
  try {
    return getter();
  } catch {
    return undefined;
  }
}

/**
 * Safely checks browser full-duplex voice APIs (MediaDevices, AudioContext,
 * SpeechSynthesis, SpeechRecognition) without throwing in Node or headless environments.
 */
export function detectVoiceCapabilities(env?: VoiceEnvLike): VoiceCapabilities {
  const globalObj =
    typeof globalThis !== 'undefined'
      ? (globalThis as unknown as VoiceEnvLike)
      : undefined;

  const nav =
    env && 'navigator' in env
      ? safeRead(() => env.navigator)
      : safeRead(() => globalObj?.navigator);
  const win =
    env && 'window' in env
      ? safeRead(() => env.window)
      : safeRead(() => globalObj?.window);

  const hasMediaDevices =
    typeof safeRead(() => nav?.mediaDevices?.getUserMedia) === 'function';

  const audioCtxCtor =
    safeRead(() => win?.AudioContext) ??
    safeRead(() => win?.webkitAudioContext) ??
    (env ? safeRead(() => env.AudioContext) : safeRead(() => globalObj?.AudioContext));
  const hasAudioContext = typeof audioCtxCtor === 'function';

  const synthObj =
    safeRead(() => win?.speechSynthesis) ??
    (env ? safeRead(() => env.speechSynthesis) : safeRead(() => globalObj?.speechSynthesis));
  const hasSpeechSynthesis =
    Boolean(synthObj) && typeof safeRead(() => synthObj?.speak) === 'function';

  const hasSpeechRecognition =
    typeof safeRead(() => win?.SpeechRecognition) === 'function' ||
    typeof safeRead(() => win?.webkitSpeechRecognition) === 'function';

  const fullDuplexReady = hasMediaDevices && hasAudioContext && hasSpeechSynthesis;
  const headless = !hasMediaDevices && !hasAudioContext && !hasSpeechSynthesis;

  const missing: string[] = [];
  if (!hasMediaDevices) missing.push('navigator.mediaDevices.getUserMedia');
  if (!hasAudioContext) missing.push('AudioContext');
  if (!hasSpeechSynthesis) missing.push('speechSynthesis');

  return {
    hasMediaDevices,
    hasAudioContext,
    hasSpeechSynthesis,
    hasSpeechRecognition,
    fullDuplexReady,
    headless,
    fallbackReason:
      missing.length > 0
        ? `Unavailable in this environment: ${missing.join(', ')}. Local voice simulation and text queue controls remain active.`
        : null,
  };
}

/**
 * Creates a pure, headless-safe full-duplex realtime voice session with:
 * - RMS energy Voice Activity Detection (VAD) and configurable silence hold
 * - Streaming TTS sentence chunk queue with immediate barge-in interruption
 * - Turn latency, barge-in count, completed turns, and transcript telemetry
 */
export function createRealtimeVoiceSession(
  options: RealtimeVoiceOptions = {},
): RealtimeVoiceSession {
  const clock = options.now ?? (() => Date.now());
  const maxChunkChars = Math.max(24, Math.floor(options.maxChunkChars ?? DEFAULT_MAX_CHUNK_CHARS));
  const maxTranscriptEntries = Math.max(
    10,
    Math.floor(options.maxTranscriptEntries ?? DEFAULT_MAX_TRANSCRIPT_ENTRIES),
  );
  const onStateChange = options.onStateChange;

  let currentState: RealtimeVoiceState = 'idle';
  let previousActiveState: 'listening' | 'speaking' = 'listening';
  let vadThreshold = clamp(options.vadThreshold ?? DEFAULT_VAD_THRESHOLD, 0.001, 0.95);
  let silenceHoldMs = clamp(options.silenceHoldMs ?? DEFAULT_SILENCE_HOLD_MS, 50, 10000);

  let speechActive = false;
  let lastSpeechDetectedMs: number | null = null;
  let pendingTurnStartMs: number | null = null;
  let currentRms = 0;
  let peakRms = 0;

  let speechQueue: string[] = [];
  let activeSpeechChunk: string | null = null;
  let activeAssistantEntryId: string | null = null;
  let turnLatencyRecordedForCurrentReply = false;

  let lastTurnLatencyMs: number | null = null;
  let turnLatencySumMs = 0;
  let turnLatencyCount = 0;
  let bargeInCount = 0;
  let turnsCompleted = 0;

  let transcriptLog: VoiceTranscriptEntry[] = [];
  let entrySeq = 0;
  let startedAtMs: number | null = null;
  let updatedAtMs = clock();
  let stateHistory: RealtimeVoiceState[] = ['idle'];

  function computeAverageLatency(): number | null {
    if (turnLatencyCount === 0) return null;
    return Math.round(turnLatencySumMs / turnLatencyCount);
  }

  function snapshot(): RealtimeVoiceSnapshot {
    return {
      state: currentState,
      vadThreshold,
      silenceHoldMs,
      speechActive,
      currentRms: round4(currentRms),
      peakRms: round4(peakRms),
      queuedChunks: [...speechQueue],
      activeSpeechChunk,
      lastTurnLatencyMs,
      averageTurnLatencyMs: computeAverageLatency(),
      bargeInCount,
      turnsCompleted,
      transcriptLog: transcriptLog.map((entry) => ({ ...entry })),
      startedAtMs,
      updatedAtMs,
    };
  }

  function pushTranscript(
    role: VoiceTranscriptEntry['role'],
    text: string,
    ts: number,
    extra?: { interrupted?: boolean; turnLatencyMs?: number | null },
  ): VoiceTranscriptEntry {
    entrySeq += 1;
    const entry: VoiceTranscriptEntry = {
      id: `vtx-${entrySeq}`,
      role,
      text,
      timestampMs: ts,
      ...(extra?.interrupted !== undefined ? { interrupted: extra.interrupted } : {}),
      ...(extra?.turnLatencyMs !== undefined ? { turnLatencyMs: extra.turnLatencyMs } : {}),
    };
    transcriptLog = [...transcriptLog, entry].slice(-maxTranscriptEntries);
    return entry;
  }

  function transitionTo(nextState: RealtimeVoiceState, ts: number): void {
    updatedAtMs = ts;
    if (currentState !== nextState) {
      currentState = nextState;
      stateHistory = [...stateHistory, nextState].slice(-MAX_STATE_HISTORY);
      onStateChange?.(snapshot());
    }
  }

  function start(timestampMs?: number): RealtimeVoiceSnapshot {
    const ts = timestampMs ?? clock();
    if (startedAtMs === null) {
      startedAtMs = ts;
    }
    previousActiveState = 'listening';
    transitionTo('listening', ts);
    return snapshot();
  }

  function pause(timestampMs?: number): RealtimeVoiceSnapshot {
    const ts = timestampMs ?? clock();
    if (currentState === 'idle' || currentState === 'paused') {
      updatedAtMs = ts;
      return snapshot();
    }
    previousActiveState = currentState === 'speaking' ? 'speaking' : 'listening';
    speechActive = false;
    lastSpeechDetectedMs = null;
    transitionTo('paused', ts);
    return snapshot();
  }

  function resume(timestampMs?: number): RealtimeVoiceSnapshot {
    const ts = timestampMs ?? clock();
    if (currentState !== 'paused') {
      updatedAtMs = ts;
      return snapshot();
    }
    const target: RealtimeVoiceState =
      previousActiveState === 'speaking' &&
      (activeSpeechChunk !== null || speechQueue.length > 0)
        ? 'speaking'
        : 'listening';
    transitionTo(target, ts);
    return snapshot();
  }

  function stop(timestampMs?: number): RealtimeVoiceSnapshot {
    const ts = timestampMs ?? clock();
    speechQueue = [];
    activeSpeechChunk = null;
    activeAssistantEntryId = null;
    turnLatencyRecordedForCurrentReply = false;
    speechActive = false;
    lastSpeechDetectedMs = null;
    pendingTurnStartMs = null;
    currentRms = 0;
    transitionTo('idle', ts);
    return snapshot();
  }

  function reset(timestampMs?: number): RealtimeVoiceSnapshot {
    const ts = timestampMs ?? clock();
    speechQueue = [];
    activeSpeechChunk = null;
    activeAssistantEntryId = null;
    turnLatencyRecordedForCurrentReply = false;
    speechActive = false;
    lastSpeechDetectedMs = null;
    pendingTurnStartMs = null;
    currentRms = 0;
    peakRms = 0;
    lastTurnLatencyMs = null;
    turnLatencySumMs = 0;
    turnLatencyCount = 0;
    bargeInCount = 0;
    turnsCompleted = 0;
    transcriptLog = [];
    entrySeq = 0;
    startedAtMs = null;
    updatedAtMs = ts;
    currentState = 'idle';
    stateHistory = ['idle'];
    onStateChange?.(snapshot());
    return snapshot();
  }

  function setVadThreshold(threshold: number): number {
    vadThreshold = clamp(threshold, 0.001, 0.95);
    updatedAtMs = clock();
    return vadThreshold;
  }

  function setSilenceHoldMs(ms: number): number {
    silenceHoldMs = clamp(Math.round(ms), 50, 10000);
    updatedAtMs = clock();
    return silenceHoldMs;
  }

  function interruptOnUserSpeech(timestampMs?: number): BargeInResult {
    const ts = timestampMs ?? clock();
    const hadPendingOrSpeaking =
      currentState === 'speaking' ||
      activeSpeechChunk !== null ||
      speechQueue.length > 0;

    if (!hadPendingOrSpeaking) {
      updatedAtMs = ts;
      return {
        interrupted: false,
        clearedChunks: 0,
        transitions: [],
        state: currentState,
      };
    }

    const clearedChunks = speechQueue.length + (activeSpeechChunk !== null ? 1 : 0);
    speechQueue = [];
    activeSpeechChunk = null;
    turnLatencyRecordedForCurrentReply = false;
    bargeInCount += 1;

    if (activeAssistantEntryId) {
      transcriptLog = transcriptLog.map((entry) =>
        entry.id === activeAssistantEntryId ? { ...entry, interrupted: true } : entry,
      );
      activeAssistantEntryId = null;
    }

    const transitions: RealtimeVoiceState[] = [];
    if (currentState !== 'barge-in') {
      transitionTo('barge-in', ts);
      transitions.push('barge-in');
    }
    previousActiveState = 'listening';
    transitionTo('listening', ts);
    transitions.push('listening');

    return {
      interrupted: true,
      clearedChunks,
      transitions,
      state: currentState,
    };
  }

  function processAudioFrame(
    samples: Float32Array | number[],
    timestampMs?: number,
  ): VadFrameResult {
    const ts = timestampMs ?? clock();
    const rms = computeRmsEnergy(samples);
    currentRms = rms;
    if (rms > peakRms) peakRms = rms;
    updatedAtMs = ts;

    if (currentState === 'idle' || currentState === 'paused') {
      return {
        rms: round4(rms),
        isSpeech: false,
        speechActive: false,
        state: currentState,
        bargeInTriggered: false,
        speechStarted: false,
        speechEnded: false,
      };
    }

    const isSpeech = rms >= vadThreshold;
    let bargeInTriggered = false;
    let speechStarted = false;
    let speechEnded = false;

    if (isSpeech) {
      lastSpeechDetectedMs = ts;
      if (currentState === 'speaking') {
        const bargeIn = interruptOnUserSpeech(ts);
        bargeInTriggered = bargeIn.interrupted;
      }
      if (!speechActive) {
        speechActive = true;
        speechStarted = true;
      }
    } else if (
      speechActive &&
      lastSpeechDetectedMs !== null &&
      ts - lastSpeechDetectedMs >= silenceHoldMs
    ) {
      speechActive = false;
      speechEnded = true;
      pendingTurnStartMs = ts;
      lastSpeechDetectedMs = null;
    }

    return {
      rms: round4(rms),
      isSpeech,
      speechActive,
      state: currentState,
      bargeInTriggered,
      speechStarted,
      speechEnded,
    };
  }

  function recordUserUtterance(
    text: string,
    timestampMs?: number,
  ): VoiceTranscriptEntry | null {
    const trimmed = text.trim();
    if (!trimmed) return null;
    const ts = timestampMs ?? clock();
    updatedAtMs = ts;
    if (pendingTurnStartMs === null) {
      pendingTurnStartMs = ts;
    }
    return pushTranscript('user', trimmed, ts);
  }

  function enqueueSpeech(text: string, timestampMs?: number): string[] {
    const ts = timestampMs ?? clock();
    const chunks = splitIntoSpeechChunks(text, maxChunkChars);
    if (chunks.length === 0) return [];

    if (speechQueue.length === 0 && activeSpeechChunk === null) {
      turnLatencyRecordedForCurrentReply = false;
    }

    speechQueue = [...speechQueue, ...chunks];
    updatedAtMs = ts;
    return chunks;
  }

  function nextSpeechChunk(timestampMs?: number): string | null {
    const ts = timestampMs ?? clock();
    updatedAtMs = ts;

    if (currentState === 'paused') {
      return null;
    }

    if (speechQueue.length === 0) {
      if (activeSpeechChunk !== null) {
        activeSpeechChunk = null;
        activeAssistantEntryId = null;
        turnLatencyRecordedForCurrentReply = false;
        turnsCompleted += 1;
        if (currentState === 'speaking') {
          previousActiveState = 'listening';
          transitionTo('listening', ts);
        }
      }
      return null;
    }

    const next = speechQueue.shift() ?? null;
    if (next === null) return null;

    let recordedLatency: number | null = null;
    if (!turnLatencyRecordedForCurrentReply && pendingTurnStartMs !== null) {
      recordedLatency = Math.max(0, Math.round(ts - pendingTurnStartMs));
      lastTurnLatencyMs = recordedLatency;
      turnLatencySumMs += recordedLatency;
      turnLatencyCount += 1;
      pendingTurnStartMs = null;
      turnLatencyRecordedForCurrentReply = true;
    }

    if (startedAtMs === null) {
      startedAtMs = ts;
    }

    activeSpeechChunk = next;
    previousActiveState = 'speaking';
    const entry = pushTranscript('assistant', next, ts, {
      turnLatencyMs: recordedLatency,
    });
    activeAssistantEntryId = entry.id;
    transitionTo('speaking', ts);
    return next;
  }

  function finishSpeaking(timestampMs?: number): RealtimeVoiceSnapshot {
    const ts = timestampMs ?? clock();
    if (activeSpeechChunk !== null && speechQueue.length === 0) {
      activeSpeechChunk = null;
      activeAssistantEntryId = null;
      turnLatencyRecordedForCurrentReply = false;
      turnsCompleted += 1;
      if (currentState === 'speaking') {
        previousActiveState = 'listening';
        transitionTo('listening', ts);
      }
    }
    updatedAtMs = ts;
    return snapshot();
  }

  return {
    get state() {
      return currentState;
    },
    get vadThreshold() {
      return vadThreshold;
    },
    get silenceHoldMs() {
      return silenceHoldMs;
    },
    get lastTurnLatencyMs() {
      return lastTurnLatencyMs;
    },
    get bargeInCount() {
      return bargeInCount;
    },
    get turnsCompleted() {
      return turnsCompleted;
    },
    get transcriptLog() {
      return transcriptLog;
    },
    start,
    pause,
    resume,
    stop,
    reset,
    setVadThreshold,
    setSilenceHoldMs,
    processAudioFrame,
    recordUserUtterance,
    enqueueSpeech,
    nextSpeechChunk,
    finishSpeaking,
    interruptOnUserSpeech,
    getQueuedChunks: () => [...speechQueue],
    getTelemetry: () => ({
      lastTurnLatencyMs,
      averageTurnLatencyMs: computeAverageLatency(),
      bargeInCount,
      turnsCompleted,
      currentRms: round4(currentRms),
      peakRms: round4(peakRms),
      queuedChunks: speechQueue.length,
      activeSpeechChunk,
    }),
    getSnapshot: snapshot,
    getStateHistory: () => [...stateHistory],
  };
}
