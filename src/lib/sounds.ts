const SOUND_KEY = 'u1-ui-sounds-enabled';

let audioCtx: AudioContext | null = null;
let enabledCache: boolean | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      audioCtx = new Ctor();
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
  if (enabledCache !== null) return enabledCache;
  try {
    const raw = localStorage.getItem(SOUND_KEY);
    enabledCache = raw === null ? true : raw === '1';
  } catch {
    enabledCache = true;
  }
  return enabledCache;
}

export function setSoundEnabled(next: boolean): void {
  enabledCache = next;
  try {
    localStorage.setItem(SOUND_KEY, next ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

function playTone(
  freq: number,
  endFreq: number,
  durationSec: number,
  gainPeak: number,
  type: OscillatorType = 'sine',
  delaySec = 0,
): void {
  if (!isSoundEnabled()) return;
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
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012);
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
