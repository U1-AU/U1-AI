import type { OrbMood } from './PrismOrb';

export type Phase = 'starting' | 'listening' | 'hearing' | 'writing' | 'thinking' | 'speaking' | 'paused' | 'ready' | 'failed';
export type Voice = { name: string; locale: string };

/** What the screen says U1 is doing, in big type. */
export const LABELS: Record<Phase, string> = {
  starting: 'Turning on the microphone…',
  listening: 'Listening',
  hearing: 'Go on, I’m listening',
  writing: 'One moment…',
  thinking: 'Thinking…',
  speaking: 'Speaking. Talk to interrupt.',
  paused: 'Paused',
  ready: 'Type to talk with U1',
  failed: 'Voice is not available',
};

export const MOODS: Record<Phase, OrbMood> = {
  starting: 'idle',
  listening: 'listening',
  hearing: 'listening',
  writing: 'thinking',
  thinking: 'thinking',
  speaking: 'speaking',
  paused: 'resting',
  ready: 'idle',
  failed: 'resting',
};

/** How loud the sound in an analyser is now, 0 and up. */
export function loudness(analyser: AnalyserNode, samples: Float32Array<ArrayBuffer>): number {
  analyser.getFloatTimeDomainData(samples);
  let sum = 0;
  for (const value of samples) sum += value * value;
  return Math.sqrt(sum / samples.length);
}

export function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** The sentence as sound from the Mac's voice, or the sentence itself where there is none. */
export async function speak(sentence: string, voice: string): Promise<Blob | string> {
  try {
    const res = await fetch('/api/voice/speak', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: sentence.slice(0, 1400), ...(voice ? { voice } : {}) }),
    });
    return res.ok ? await res.blob() : sentence;
  } catch {
    return sentence;
  }
}
