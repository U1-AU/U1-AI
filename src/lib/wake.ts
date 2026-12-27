import { SpeechDetector } from './speech';

const RATE = 16_000;
const BEFORE = RATE * 0.6;
const SHORTEST = RATE * 0.9;
const LONGEST = RATE * 10;

/** What was said after "Hey U1", or undefined when that was not said. The recogniser writes the name in many ways. */
export function afterWakeWords(text: string): string | undefined {
  const match = text.trim().match(/^\W*(?:hey|hay|hi|okay|ok)\W+(?:(?:u|you|yu|ew)[\s-]*(?:1|one|won|wan)|yuan)(?![\p{L}\p{N}])\W*(.*)$/isu);
  return match?.[1].trim();
}

/** Cuts the sound of the microphone into things that were said. Everything else is forgotten at once. */
export class Hearing {
  private parts: Float32Array[] = [];
  private size = 0;
  private readonly detector = new SpeechDetector(650, 100);

  push(chunk: Float32Array): Float32Array | undefined {
    let sum = 0;
    for (const value of chunk) sum += value * value;
    const change = this.detector.push(Math.sqrt(sum / chunk.length), (chunk.length / RATE) * 1000);
    this.parts.push(chunk);
    this.size += chunk.length;
    if (change === 'end') {
      const said = this.size;
      const parts = this.parts;
      this.parts = [];
      this.size = 0;
      // A conversation or the television is longer. A cough is shorter.
      if (said < SHORTEST + BEFORE || said > LONGEST) return undefined;
      const whole = new Float32Array(said);
      let at = 0;
      for (const part of parts) {
        whole.set(part, at);
        at += part.length;
      }
      return whole;
    }
    // Until someone talks, only the last moment is kept, so that the first word is not cut off.
    const keep = this.detector.talking ? LONGEST + RATE : BEFORE;
    while (this.size - this.parts[0].length >= keep) this.size -= this.parts.shift()!.length;
    return undefined;
  }
}

/** 16 bit sound in one channel, as base64. */
export function toWav(samples: Float32Array): string {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const word = (at: number, text: string) => [...text].forEach((letter, index) => view.setUint8(at + index, letter.charCodeAt(0)));
  word(0, 'RIFF');
  view.setUint32(4, bytes.length - 8, true);
  word(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  word(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((value, index) => view.setInt16(44 + index * 2, Math.max(-1, Math.min(1, value)) * 32_767, true));
  let text = '';
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192));
  return btoa(text);
}

const WORKLET = `registerProcessor('u1-ear', class extends AudioWorkletProcessor {
  constructor() { super(); this.kept = new Float32Array(800); this.at = 0; }
  process([[channel]]) {
    if (channel) for (const value of channel) { this.kept[this.at++] = value; if (this.at === 800) { this.port.postMessage(this.kept.slice()); this.at = 0; } }
    return true;
  }
})`;

/** Turns the microphone on and passes the sound on in short pieces. Returns a function that turns it off. */
async function openEar(onSound: (chunk: Float32Array) => void): Promise<() => void> {
  const status = (await fetch('/api/voice/status').then((res) => res.json())) as { available?: boolean };
  if (!status.available) throw new Error('Speech on this Mac is not set up yet. In Terminal, run: brew install whisper-cpp ffmpeg. Then put a Whisper model in ~/.local/share/whisper.');
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { noiseSuppression: true, echoCancellation: true } }).catch(() => {
    throw new Error('U1 can’t use the microphone. Allow it in System Settings, Privacy & Security, Microphone.');
  });
  const audio = new AudioContext({ sampleRate: RATE });
  const stop = () => {
    for (const track of stream.getTracks()) track.stop();
    void audio.close();
  };
  const module = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
  try {
    await audio.audioWorklet.addModule(module);
  } catch (error) {
    stop();
    throw error;
  } finally {
    URL.revokeObjectURL(module);
  }
  const ear = new AudioWorkletNode(audio, 'u1-ear', { numberOfOutputs: 0 });
  audio.createMediaStreamSource(stream).connect(ear);
  ear.port.onmessage = ({ data }: MessageEvent<Float32Array>) => onSound(data);
  return stop;
}

async function writeDown(sound: Float32Array): Promise<string> {
  const res = await fetch('/api/voice/transcribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ audioBase64: toWav(sound), mimeType: 'audio/wav' }) });
  const { text = '', error } = (await res.json()) as { text?: string; error?: string };
  if (error) throw new Error(error);
  return text;
}

/** Without the notes that the recogniser makes about noises, such as [MUSIC] or (coughs). */
export const onlyWords = (text: string): string => text.replace(/\[[^\]]*\]|\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();

/** Listens for "Hey U1" on this computer. Returns a function that turns the microphone off. */
export async function listenForWakeWords(onWake: (rest: string) => void): Promise<() => void> {
  const hearing = new Hearing();
  let busy = false;
  let off = false;
  const stop = await openEar(async (chunk) => {
    const said = hearing.push(chunk);
    if (!said || busy) return;
    busy = true;
    try {
      const rest = afterWakeWords(await writeDown(said));
      if (rest !== undefined && !off) onWake(onlyWords(rest));
    } catch {
      // The next words get a new try.
    }
    busy = false;
  });
  return () => {
    off = true;
    stop();
  };
}

export interface Recording {
  /** Turns the microphone off and gives what was said */
  finish(): Promise<string>;
  stop(): void;
}

/** Records until it is told to finish. `onLevel` gets the loudness, from 0 to 1. */
export async function recordSpeech(onLevel: (level: number) => void): Promise<Recording> {
  const parts: Float32Array[] = [];
  let loudest = 0;
  const stop = await openEar((chunk) => {
    parts.push(chunk);
    const level = Math.sqrt(chunk.reduce((sum, value) => sum + value * value, 0) / chunk.length);
    loudest = Math.max(loudest, level);
    onLevel(level);
  });
  return {
    stop,
    async finish() {
      stop();
      // The recogniser makes words up when it gets silence.
      if (loudest < 0.006) return '';
      const sound = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
      let at = 0;
      for (const part of parts) {
        sound.set(part, at);
        at += part.length;
      }
      return onlyWords(await writeDown(sound));
    },
  };
}
