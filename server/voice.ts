import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';

const HOME = os.homedir();
const WHISPER_DIR = path.join(HOME, '.local', 'share', 'whisper');

function findBinary(name: string): string | null {
  const candidates = [
    path.join(HOME, '.local', 'bin', name),
    `/opt/homebrew/bin/${name}`,
    `/usr/local/bin/${name}`,
    `/usr/bin/${name}`,
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function findWhisperModel(): { path: string; name: string; sizeBytes: number } | null {
  if (!fs.existsSync(WHISPER_DIR)) return null;
  const preferred = ['ggml-base.en.bin', 'ggml-base.bin', 'ggml-small.en.bin', 'ggml-tiny.en.bin'];
  for (const file of preferred) {
    const full = path.join(WHISPER_DIR, file);
    if (fs.existsSync(full)) {
      const stat = fs.statSync(full);
      if (stat.size > 1_000_000) {
        return { path: full, name: file, sizeBytes: stat.size };
      }
    }
  }
  const any = fs.readdirSync(WHISPER_DIR).find((f) => f.endsWith('.bin'));
  if (any) {
    const full = path.join(WHISPER_DIR, any);
    const stat = fs.statSync(full);
    if (stat.size > 1_000_000) {
      return { path: full, name: any, sizeBytes: stat.size };
    }
  }
  return null;
}

export interface VoiceStatus {
  available: boolean;
  whisperPath: string | null;
  ffmpegPath: string | null;
  modelName: string | null;
  modelSizeBytes: number;
  engine: 'whisper-cli' | 'none';
}

export function getVoiceStatus(): VoiceStatus {
  const whisperPath = findBinary('whisper-cli');
  const ffmpegPath = findBinary('ffmpeg');
  const model = findWhisperModel();
  return {
    available: Boolean(whisperPath && ffmpegPath && model),
    whisperPath,
    ffmpegPath,
    modelName: model?.name ?? null,
    modelSizeBytes: model?.sizeBytes ?? 0,
    engine: whisperPath && ffmpegPath && model ? 'whisper-cli' : 'none',
  };
}

function runExec(bin: string, args: string[], timeoutMs = 90_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error((stderr || err.message || 'Voice command failed').slice(-400)));
        return;
      }
      resolve(stdout || '');
    });
  });
}

export async function transcribeAudioBuffer(
  audio: Buffer,
  mimeType = 'audio/webm',
): Promise<{ text: string; durationMs: number; model: string }> {
  const status = getVoiceStatus();
  if (!status.available || !status.whisperPath || !status.ffmpegPath || !status.modelName) {
    throw new Error('Offline voice engine not ready (requires whisper-cli, ffmpeg, and a model in ~/.local/share/whisper).');
  }
  if (audio.length === 0 || audio.length > 25 * 1024 * 1024) {
    throw new Error('Audio clip must be between 1 byte and 25 MB.');
  }

  const started = Date.now();
  const id = crypto.randomBytes(6).toString('hex');
  const ext = /mp4|m4a/i.test(mimeType)
    ? '.m4a'
    : /ogg/i.test(mimeType)
      ? '.ogg'
      : /wav/i.test(mimeType)
        ? '.wav'
        : /mp3|mpeg/i.test(mimeType)
          ? '.mp3'
          : '.webm';
  const inputPath = path.join(os.tmpdir(), `u1-voice-${id}-in${ext}`);
  const wavPath = path.join(os.tmpdir(), `u1-voice-${id}-out.wav`);
  const modelPath = path.join(WHISPER_DIR, status.modelName);
  const lang = status.modelName.includes('.en.') ? 'en' : 'auto';

  try {
    fs.writeFileSync(inputPath, audio);
    await runExec(
      status.ffmpegPath,
      ['-y', '-i', inputPath, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wavPath],
      60_000,
    );
    const out = await runExec(
      status.whisperPath,
      ['-m', modelPath, '-f', wavPath, '-nt', '-np', '-l', lang, '-t', '4'],
      120_000,
    );
    const text = out
      .replace(/\[BLANK_AUDIO\]/gi, '')
      .replace(/\r?\n/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { text, durationMs: Date.now() - started, model: status.modelName };
  } finally {
    try { fs.unlinkSync(inputPath); } catch { /* ignore */ }
    try { fs.unlinkSync(wavPath); } catch { /* ignore */ }
  }
}

const NOVELTY_VOICES = new Set([
  'Albert', 'Bad News', 'Bahh', 'Bells', 'Boing', 'Bubbles', 'Cellos', 'Wobble',
  'Good News', 'Jester', 'Junior', 'Organ', 'Superstar', 'Trinoids', 'Whisper', 'Zarvox',
  'Deranged', 'Hysterical', 'Pipe Organ', 'Ralph', 'Fred', 'Kathy', 'Princess',
]);

const PREFERRED_VOICE_ORDER = ['Samantha', 'Karen', 'Daniel', 'Moira', 'Tessa', 'Rishi', 'Alex', 'Flo (English (US))'];

export interface LocalVoiceOption {
  name: string;
  locale: string;
}

let cachedVoices: LocalVoiceOption[] | null = null;

export async function listLocalVoices(): Promise<LocalVoiceOption[]> {
  if (cachedVoices) return cachedVoices;
  if (process.platform !== 'darwin' || !fs.existsSync('/usr/bin/say')) {
    return [];
  }
  try {
    const raw = await runExec('/usr/bin/say', ['-v', '?'], 8000);
    const seen = new Set<string>();
    const items: LocalVoiceOption[] = [];
    for (const line of raw.split('\n')) {
      const m = line.match(/^(.+?)\s+(en_[A-Z]{2})\s+#/);
      if (!m) continue;
      const name = m[1].trim();
      const locale = m[2];
      if (NOVELTY_VOICES.has(name) || seen.has(name)) continue;
      seen.add(name);
      items.push({ name, locale });
    }
    items.sort((a, b) => {
      const ia = PREFERRED_VOICE_ORDER.indexOf(a.name);
      const ib = PREFERRED_VOICE_ORDER.indexOf(b.name);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.name.localeCompare(b.name);
    });
    cachedVoices = items.slice(0, 18);
    return cachedVoices;
  } catch {
    return [];
  }
}

export async function synthesizeLocalSpeech(
  text: string,
  requestedVoice?: string,
): Promise<{ audio: Buffer; voice: string }> {
  if (process.platform !== 'darwin' || !fs.existsSync('/usr/bin/say')) {
    throw new Error('Offline TTS requires macOS /usr/bin/say.');
  }
  const ffmpegPath = findBinary('ffmpeg');
  if (!ffmpegPath) {
    throw new Error('ffmpeg is required to encode offline speech audio.');
  }
  const voices = await listLocalVoices();
  const allowed = new Set(voices.map((v) => v.name));
  const voice =
    requestedVoice && allowed.has(requestedVoice)
      ? requestedVoice
      : voices[0]?.name || 'Karen';

  // Strip markdown syntax so spoken output sounds natural
  const cleanText = text
    .replace(/```[\s\S]*?```/g, ' Code snippet shown on screen. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#*_>~|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1400);

  if (!cleanText) {
    throw new Error('Nothing to speak.');
  }

  const id = crypto.randomBytes(6).toString('hex');
  const aiffPath = path.join(os.tmpdir(), `u1-tts-${id}.aiff`);
  const wavPath = path.join(os.tmpdir(), `u1-tts-${id}.wav`);
  try {
    await runExec('/usr/bin/say', ['-v', voice, '-r', '185', '-o', aiffPath, cleanText], 30_000);
    await runExec(ffmpegPath, ['-y', '-i', aiffPath, '-ar', '22050', '-ac', '1', wavPath], 20_000);
    const audio = fs.readFileSync(wavPath);
    return { audio, voice };
  } finally {
    try { fs.unlinkSync(aiffPath); } catch { /* ignore */ }
    try { fs.unlinkSync(wavPath); } catch { /* ignore */ }
  }
}
