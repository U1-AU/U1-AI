import { getNotificationPrefs, saveNotificationPrefs, shouldPlaySound, type SoundCategory } from './notificationPrefs';

let audioCtx: AudioContext | null = null;
let audioCtxCtor: unknown = null;
let speechActive = false;
const activeTones = new Map<OscillatorNode, SoundCategory>();

export function stopSoundEffects(includeVoice = true): void {
  for (const [tone, category] of activeTones) {
    if (!includeVoice && category === 'voice') continue;
    try { tone.stop(); } catch { /* may already have ended */ }
    activeTones.delete(tone);
  }
}
export function setSpeechActive(active: boolean): void {
  speechActive = active;
  if (active) stopSoundEffects(false);
}

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx || audioCtxCtor !== Ctor) {
    try {
      audioCtx = new Ctor();
      audioCtxCtor = Ctor;
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function isSoundEnabled(): boolean {
  return getNotificationPrefs().soundEnabled;
}

export function setSoundEnabled(next: boolean): void {
  saveNotificationPrefs({ soundEnabled: next });
  if (!next) stopSoundEffects();
}

function playTone(
  category: SoundCategory,
  freq: number,
  endFreq: number,
  durationSec: number,
  gainPeak: number,
  type: OscillatorType = 'sine',
  delaySec = 0,
): void {
  const prefs = getNotificationPrefs();
  if ((speechActive && category !== 'voice') || !shouldPlaySound(prefs, category === 'approval' ? 'urgent' : 'normal', new Date(), category)) return;
  const volume = Math.min(1, Math.max(0, Number.isFinite(prefs.soundVolume) ? prefs.soundVolume : 1));
  const scaledPeak = gainPeak * volume;
  if (scaledPeak <= 0) return;

  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq !== freq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + durationSec);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(scaledPeak, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  activeTones.set(osc, category);
  osc.onended = () => {
    activeTones.delete(osc);
    osc.disconnect?.();
    gain.disconnect?.();
  };
  osc.start(now);
  osc.stop(now + durationSec + 0.03);
}

/**
 * Offline UI sound cue engine (100% offline Web Audio API).
 */
export const sounds = {
  /** A light upward glide: the message leaves. */
  send() {
    playTone('interaction', 523.25, 1046.5, 0.16, 0.034, 'sine', 0);
    playTone('interaction', 1567.98, 2093, 0.12, 0.012, 'sine', 0.05);
  },
  /** A soft three-note chime, a fifth and a ninth over the root: the answer is ready. */
  complete() {
    playTone('completion', 659.25, 659.25, 0.26, 0.03, 'sine', 0);
    playTone('completion', 987.77, 987.77, 0.32, 0.024, 'sine', 0.07);
    playTone('completion', 1479.98, 1479.98, 0.42, 0.012, 'sine', 0.14);
  },
  toggle(on: boolean) {
    playTone('interaction', on ? 587.33 : 440, on ? 783.99 : 349.23, 0.07, 0.026, 'sine', 0);
  },
  open() {
    playTone('interaction', 392, 587.33, 0.13, 0.02, 'sine', 0);
    playTone('interaction', 1174.66, 1174.66, 0.1, 0.006, 'sine', 0.04);
  },
  voiceStart() {
    playTone('voice', 523.25, 783.99, 0.14, 0.036, 'sine', 0);
    playTone('voice', 1046.5, 1318.51, 0.18, 0.024, 'sine', 0.08);
  },
  voiceEnd() {
    playTone('voice', 783.99, 493.88, 0.16, 0.028, 'sine', 0);
  },
  undo() {
    playTone('interaction', 659.25, 392, 0.12, 0.028, 'sine', 0);
  },
  notify() {
    playTone('approval', 783.99, 783.99, 0.18, 0.026, 'sine', 0);
    playTone('approval', 1174.66, 1174.66, 0.26, 0.02, 'sine', 0.09);
  },
  power() {
    playTone('interaction', 349.23, 698.46, 0.18, 0.03, 'sine', 0);
    playTone('interaction', 1046.5, 1396.91, 0.2, 0.014, 'sine', 0.06);
  },
  tick() {
    playTone('interaction', 640, 520, 0.04, 0.018, 'sine', 0);
  },
  /** A small bright pop for a reaction on an answer */
  react() {
    playTone('interaction', 880, 1318.51, 0.07, 0.022, 'sine', 0);
    playTone('interaction', 1760, 1760, 0.06, 0.008, 'sine', 0.035);
  },
  alert() {
    playTone('failure', 311.13, 233.08, 0.18, 0.034, 'triangle', 0);
    playTone('failure', 233.08, 174.61, 0.22, 0.028, 'triangle', 0.1);
  },
  warning() {
    playTone('failure', 739.99, 739.99, 0.12, 0.03, 'sine', 0);
    playTone('failure', 739.99, 739.99, 0.12, 0.03, 'sine', 0.18);
    playTone('failure', 554.37, 554.37, 0.28, 0.03, 'sine', 0.36);
  },
  error() {
    playTone('failure', 233.08, 155.56, 0.22, 0.036, 'triangle', 0);
  },
};
