import { getNotificationPrefs, saveNotificationPrefs, shouldPlaySound } from './notificationPrefs';

let audioCtx: AudioContext | null = null;
let audioCtxCtor: unknown = null;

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
}

function playTone(
  freq: number,
  endFreq: number,
  durationSec: number,
  gainPeak: number,
  type: OscillatorType = 'sine',
  delaySec = 0,
): void {
  const prefs = getNotificationPrefs();
  if (!shouldPlaySound(prefs)) return;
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
  osc.start(now);
  osc.stop(now + durationSec + 0.03);
}

/**
 * Refined, Apple-Vision-style harmonic micro-sound engine (100% offline Web Audio API).
 */
export const sounds = {
  send() {
    playTone(440, 587.33, 0.14, 0.04, 'sine', 0);
    playTone(659.25, 880, 0.18, 0.025, 'triangle', 0.045);
  },
  complete() {
    playTone(523.25, 523.25, 0.22, 0.035, 'sine', 0);
    playTone(783.99, 783.99, 0.34, 0.028, 'sine', 0.075);
  },
  toggle(on: boolean) {
    playTone(on ? 520 : 380, on ? 680 : 290, 0.065, 0.028, 'triangle', 0);
  },
  open() {
    playTone(330, 520, 0.12, 0.022, 'sine', 0);
  },
  voiceStart() {
    playTone(523.25, 659.25, 0.12, 0.04, 'sine', 0);
    playTone(783.99, 987.77, 0.16, 0.028, 'sine', 0.07);
  },
  voiceEnd() {
    playTone(659.25, 440, 0.14, 0.03, 'sine', 0);
  },
  undo() {
    playTone(580, 340, 0.12, 0.032, 'triangle', 0);
  },
  notify() {
    playTone(698.46, 698.46, 0.16, 0.028, 'sine', 0);
    playTone(1046.5, 1046.5, 0.22, 0.022, 'sine', 0.08);
  },
  power() {
    playTone(392, 587.33, 0.14, 0.032, 'sine', 0);
    playTone(587.33, 783.99, 0.18, 0.022, 'triangle', 0.045);
  },
  tick() {
    playTone(640, 520, 0.04, 0.018, 'sine', 0);
  },
  alert() {
    playTone(290, 210, 0.16, 0.038, 'triangle', 0);
    playTone(220, 165, 0.2, 0.032, 'triangle', 0.09);
  },
  warning() {
    playTone(740, 740, 0.12, 0.034, 'triangle', 0);
    playTone(740, 740, 0.12, 0.034, 'triangle', 0.18);
    playTone(554.37, 554.37, 0.26, 0.034, 'triangle', 0.36);
  },
  error() {
    playTone(210, 145, 0.2, 0.04, 'triangle', 0);
  },
};
