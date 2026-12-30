import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SILENCE_HOLD_MS,
  DEFAULT_VAD_THRESHOLD,
  computeRmsEnergy,
  createRealtimeVoiceSession,
  detectVoiceCapabilities,
  splitIntoSpeechChunks,
  type RealtimeVoiceState,
} from '../src/lib/realtimeVoice';
import {
  analyzePixelFrame,
  createLiveSessionState,
  detectLiveMediaCapabilities,
  generateSamplePixelFrame,
  reduceLiveSessionState,
} from '../src/lib/visionAnalyzer';

function makeConstantFrame(length: number, amplitude: number): Float32Array {
  return new Float32Array(length).fill(amplitude);
}

describe('computeRmsEnergy', () => {
  it('returns 0 for empty or silent buffers', () => {
    assert.equal(computeRmsEnergy([]), 0);
    assert.equal(computeRmsEnergy(new Float32Array(0)), 0);
    assert.equal(computeRmsEnergy(new Float32Array(256)), 0);
    assert.equal(computeRmsEnergy([0, 0, 0, 0]), 0);
  });

  it('computes exact RMS for constant alternating amplitudes and sine waves', () => {
    const alt = [0.5, -0.5, 0.5, -0.5];
    assert.ok(Math.abs(computeRmsEnergy(alt) - 0.5) < 1e-9);

    const typed = new Float32Array([0.25, -0.25, 0.25, -0.25]);
    assert.ok(Math.abs(computeRmsEnergy(typed) - 0.25) < 1e-6);

    // Full-cycle sine wave with peak 0.8 has theoretical RMS = 0.8 / sqrt(2)
    const n = 1024;
    const sine = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      sine[i] = 0.8 * Math.sin((2 * Math.PI * i) / n);
    }
    const expected = 0.8 / Math.SQRT2;
    assert.ok(
      Math.abs(computeRmsEnergy(sine) - expected) < 1e-4,
      `expected ~${expected}, got ${computeRmsEnergy(sine)}`,
    );
  });

  it('ignores non-finite samples without returning NaN', () => {
    const rms = computeRmsEnergy([NaN, 0.4, Infinity, -0.4, -Infinity]);
    assert.ok(Number.isFinite(rms));
    assert.ok(Math.abs(rms - 0.4) < 1e-9);
    assert.equal(computeRmsEnergy([NaN, Infinity]), 0);
  });
});

describe('detectVoiceCapabilities', () => {
  it('detects headless Node environment safely without throwing', () => {
    const caps = detectVoiceCapabilities();
    assert.equal(caps.hasMediaDevices, false);
    assert.equal(caps.hasAudioContext, false);
    assert.equal(caps.hasSpeechSynthesis, false);
    assert.equal(caps.fullDuplexReady, false);
    assert.equal(caps.headless, true);
    assert.ok(typeof caps.fallbackReason === 'string' && caps.fallbackReason.length > 0);
  });

  it('detects full-duplex capabilities in a mocked browser environment', () => {
    const caps = detectVoiceCapabilities({
      navigator: {
        mediaDevices: {
          getUserMedia: () => Promise.resolve(),
        },
      },
      window: {
        AudioContext: class MockAudioContext {},
        speechSynthesis: {
          speak: () => undefined,
          cancel: () => undefined,
        },
        webkitSpeechRecognition: class MockSpeechRecognition {},
      },
    });
    assert.equal(caps.hasMediaDevices, true);
    assert.equal(caps.hasAudioContext, true);
    assert.equal(caps.hasSpeechSynthesis, true);
    assert.equal(caps.hasSpeechRecognition, true);
    assert.equal(caps.fullDuplexReady, true);
    assert.equal(caps.headless, false);
    assert.equal(caps.fallbackReason, null);
  });

  it('handles partial environments and throwing property getters gracefully', () => {
    const throwingEnv = {
      get navigator(): never {
        throw new Error('Blocked navigator access');
      },
      window: {
        AudioContext: class MockAudioContext {},
      },
    };
    const caps = detectVoiceCapabilities(throwingEnv);
    assert.equal(caps.hasMediaDevices, false);
    assert.equal(caps.hasAudioContext, true);
    assert.equal(caps.hasSpeechSynthesis, false);
    assert.equal(caps.fullDuplexReady, false);
    assert.equal(caps.headless, false);
  });
});

describe('VAD speech onset & silence hold transitions', () => {
  it('uses default threshold 0.04 and silenceHoldMs 650 and tracks onset/offset cleanly', () => {
    let now = 1000;
    const session = createRealtimeVoiceSession({ now: () => now });

    assert.equal(session.state, 'idle');
    assert.equal(session.vadThreshold, DEFAULT_VAD_THRESHOLD);
    assert.equal(session.silenceHoldMs, DEFAULT_SILENCE_HOLD_MS);

    session.start(now);
    assert.equal(session.state, 'listening');

    // Below threshold -> no speech
    const quiet = session.processAudioFrame(makeConstantFrame(128, 0.015), 1100);
    assert.equal(quiet.isSpeech, false);
    assert.equal(quiet.speechActive, false);
    assert.equal(quiet.speechStarted, false);
    assert.equal(quiet.speechEnded, false);

    // Above threshold -> speech onset
    const loud = session.processAudioFrame(makeConstantFrame(128, 0.09), 1200);
    assert.equal(loud.isSpeech, true);
    assert.equal(loud.speechActive, true);
    assert.equal(loud.speechStarted, true);
    assert.equal(loud.speechEnded, false);

    // Continued speech does not re-fire speechStarted
    const loud2 = session.processAudioFrame(makeConstantFrame(128, 0.07), 1400);
    assert.equal(loud2.isSpeech, true);
    assert.equal(loud2.speechActive, true);
    assert.equal(loud2.speechStarted, false);

    // Brief silence (500ms < 650ms) stays speechActive
    const briefPause = session.processAudioFrame(makeConstantFrame(128, 0.005), 1900);
    assert.equal(briefPause.isSpeech, false);
    assert.equal(briefPause.speechActive, true);
    assert.equal(briefPause.speechEnded, false);

    // Silence reaching >= 650ms after last speech (1400 + 650 = 2050) ends speech
    const ended = session.processAudioFrame(makeConstantFrame(128, 0.005), 2050);
    assert.equal(ended.isSpeech, false);
    assert.equal(ended.speechActive, false);
    assert.equal(ended.speechEnded, true);
  });

  it('respects custom and runtime-updated VAD threshold and silenceHoldMs', () => {
    const session = createRealtimeVoiceSession({
      vadThreshold: 0.12,
      silenceHoldMs: 300,
    });
    session.start(0);

    // 0.08 is below custom 0.12 threshold
    const below = session.processAudioFrame(makeConstantFrame(64, 0.08), 100);
    assert.equal(below.isSpeech, false);

    // Lower threshold to 0.06 at runtime -> 0.08 now activates speech
    session.setVadThreshold(0.06);
    const above = session.processAudioFrame(makeConstantFrame(64, 0.08), 200);
    assert.equal(above.isSpeech, true);
    assert.equal(above.speechStarted, true);

    // Silence for 300ms ends speech
    const end = session.processAudioFrame(makeConstantFrame(64, 0.0), 500);
    assert.equal(end.speechEnded, true);
    assert.equal(end.speechActive, false);
  });
});

describe('Streaming TTS queue & barge-in interruption', () => {
  it('splits multi-sentence text and clears queued chunks on explicit barge-in', () => {
    const observedStates: RealtimeVoiceState[] = [];
    const session = createRealtimeVoiceSession({
      onStateChange: (snap) => observedStates.push(snap.state),
    });

    session.start(100);
    const text =
      'First sentence streams immediately. Second sentence waits in queue! Third sentence finishes the turn?';
    const chunks = session.enqueueSpeech(text, 150);
    assert.equal(chunks.length, 3);
    assert.deepEqual(splitIntoSpeechChunks(text), chunks);

    const first = session.nextSpeechChunk(200);
    assert.equal(first, 'First sentence streams immediately.');
    assert.equal(session.state, 'speaking');
    assert.equal(session.getQueuedChunks().length, 2);

    // Explicit barge-in clears both remaining queued chunks and active chunk
    const bargeIn = session.interruptOnUserSpeech(260);
    assert.equal(bargeIn.interrupted, true);
    assert.equal(bargeIn.clearedChunks, 3);
    assert.deepEqual(bargeIn.transitions, ['barge-in', 'listening']);
    assert.equal(session.state, 'listening');
    assert.equal(session.bargeInCount, 1);
    assert.equal(session.getQueuedChunks().length, 0);
    assert.equal(session.nextSpeechChunk(300), null);

    // Verify exact transition sequence speaking -> barge-in -> listening
    assert.deepEqual(observedStates, ['listening', 'speaking', 'barge-in', 'listening']);
    const history = session.getStateHistory();
    assert.deepEqual(history, ['idle', 'listening', 'speaking', 'barge-in', 'listening']);
  });

  it('triggers automatic barge-in when loud user speech arrives while speaking', () => {
    const session = createRealtimeVoiceSession({ vadThreshold: 0.05 });
    session.start(0);
    session.enqueueSpeech('Sentence one. Sentence two. Sentence three.', 10);

    const chunk1 = session.nextSpeechChunk(20);
    assert.equal(chunk1, 'Sentence one.');
    assert.equal(session.state, 'speaking');
    assert.equal(session.getQueuedChunks().length, 2);

    // User speaks loudly mid-response
    const vad = session.processAudioFrame(makeConstantFrame(128, 0.14), 80);
    assert.equal(vad.bargeInTriggered, true);
    assert.equal(vad.speechStarted, true);
    assert.equal(vad.state, 'listening');
    assert.equal(session.bargeInCount, 1);
    assert.equal(session.getQueuedChunks().length, 0);
    assert.equal(session.nextSpeechChunk(100), null);

    // Interrupted assistant line is flagged in transcriptLog
    const assistantEntry = session.transcriptLog.find((e) => e.role === 'assistant');
    assert.ok(assistantEntry);
    assert.equal(assistantEntry.interrupted, true);
  });
});

describe('Turn latency telemetry & full-duplex lifecycle', () => {
  it('measures turn latency from user speech end to first TTS chunk and tracks completed turns', () => {
    const session = createRealtimeVoiceSession({
      vadThreshold: 0.04,
      silenceHoldMs: 650,
    });

    session.start(1000);

    // Turn 1: User speaks at 1100, ends at 1750 (1100 + 650)
    session.processAudioFrame(makeConstantFrame(64, 0.12), 1100);
    const end1 = session.processAudioFrame(makeConstantFrame(64, 0.0), 1750);
    assert.equal(end1.speechEnded, true);
    session.recordUserUtterance('Summarize the sensor readout.', 1750);

    // Assistant starts first chunk 240ms later at 1990
    session.enqueueSpeech('Temperature is nominal. Pressure is stable.', 1980);
    const c1 = session.nextSpeechChunk(1990);
    assert.equal(c1, 'Temperature is nominal.');
    assert.equal(session.lastTurnLatencyMs, 240);

    const c2 = session.nextSpeechChunk(2300);
    assert.equal(c2, 'Pressure is stable.');
    // Latency stays at Turn 1's first-chunk latency
    assert.equal(session.lastTurnLatencyMs, 240);

    // Draining queue completes Turn 1 and returns to listening
    assert.equal(session.nextSpeechChunk(2600), null);
    assert.equal(session.turnsCompleted, 1);
    assert.equal(session.state, 'listening');

    // Turn 2: User utterance at 3000, assistant replies at 3400 -> 400ms latency
    session.recordUserUtterance('Any anomalies?', 3000);
    session.enqueueSpeech('No anomalies detected.', 3390);
    assert.equal(session.nextSpeechChunk(3400), 'No anomalies detected.');
    assert.equal(session.lastTurnLatencyMs, 400);
    session.finishSpeaking(3700);
    assert.equal(session.turnsCompleted, 2);
    assert.equal(session.state, 'listening');

    const telemetry = session.getTelemetry();
    assert.equal(telemetry.lastTurnLatencyMs, 400);
    assert.equal(telemetry.averageTurnLatencyMs, 320); // (240 + 400) / 2
    assert.equal(telemetry.turnsCompleted, 2);
    assert.equal(telemetry.bargeInCount, 0);
    assert.ok(session.transcriptLog.length >= 5);
  });

  it('supports full lifecycle pause, resume, stop, and reset cleanly', () => {
    const session = createRealtimeVoiceSession();
    assert.equal(session.state, 'idle');

    // Audio frames while idle are ignored
    const idleVad = session.processAudioFrame(makeConstantFrame(64, 0.25), 50);
    assert.equal(idleVad.isSpeech, false);
    assert.equal(idleVad.state, 'idle');

    session.start(100);
    assert.equal(session.state, 'listening');

    // Pause blocks VAD and nextSpeechChunk
    session.pause(200);
    assert.equal(session.state, 'paused');
    const pausedVad = session.processAudioFrame(makeConstantFrame(64, 0.3), 250);
    assert.equal(pausedVad.isSpeech, false);
    assert.equal(pausedVad.state, 'paused');

    session.enqueueSpeech('Queued while paused.', 260);
    assert.equal(session.nextSpeechChunk(270), null);

    // Resume returns to listening and allows queued TTS to stream
    session.resume(300);
    assert.equal(session.state, 'listening');
    assert.equal(session.nextSpeechChunk(310), 'Queued while paused.');
    assert.equal(session.state, 'speaking');

    // Stop clears speech queue and returns to idle
    session.stop(400);
    assert.equal(session.state, 'idle');
    assert.equal(session.getQueuedChunks().length, 0);

    // Reset zeroes all counters and transcript log
    session.reset(500);
    const snap = session.getSnapshot();
    assert.equal(snap.state, 'idle');
    assert.equal(snap.turnsCompleted, 0);
    assert.equal(snap.bargeInCount, 0);
    assert.equal(snap.lastTurnLatencyMs, null);
    assert.equal(snap.transcriptLog.length, 0);
  });
});

describe('Vision analyzer headless integration for RealtimeMultimodalPanel', () => {
  it('detects headless camera fallback and analyzes sample frame pixels cleanly', () => {
    const caps = detectLiveMediaCapabilities();
    assert.equal(caps.headless, true);
    assert.equal(caps.hasCamera, false);

    let state = createLiveSessionState({ capabilities: caps });
    state = reduceLiveSessionState(state, { type: 'START_CAMERA', requireHardware: true });
    assert.equal(state.status, 'idle');
    assert.ok(state.lastError);

    const frame = generateSamplePixelFrame(160, 100);
    const analysis = analyzePixelFrame(frame);
    state = reduceLiveSessionState(state, { type: 'BEGIN_ANALYSIS' });
    state = reduceLiveSessionState(state, {
      type: 'COMPLETE_ANALYSIS',
      label: 'sample-scene-160x100',
      analysis,
    });

    assert.equal(state.analyses.length, 1);
    assert.ok(analysis.dominantPalette.length >= 3);
    assert.ok(analysis.objects.length >= 3);
    assert.ok(analysis.brightness > 0 && analysis.brightness < 1);
    assert.ok(analysis.rmsContrast > 0);
  });
});
