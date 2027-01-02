import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { isProfessionalVoice, normalizeVoiceRate, voiceLocaleLabel } from '../shared/voiceOptions.js';
import type { VoiceStatus } from '../shared/types.js';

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


export function getVoiceStatus(): VoiceStatus {
  const whisperPath = findBinary('whisper-cli');
  const ffmpegPath = findBinary('ffmpeg');
  let model: ReturnType<typeof findWhisperModel> = null;
  try { model=findWhisperModel(); } catch { /* Missing or inaccessible local model. */ }
  const ttsEncoder = process.platform === 'darwin' && fs.existsSync('/usr/bin/say') ? (fs.existsSync('/usr/bin/afconvert') ? 'afconvert' : ffmpegPath ? 'ffmpeg' : 'none') : 'none';
  return {
    available: Boolean(whisperPath && ffmpegPath && model),
    whisperPath,
    ffmpegPath,
    modelName: model?.name ?? null,
    modelSizeBytes: model?.sizeBytes ?? 0,
    missing: [...(!whisperPath ? ['whisper-cli'] : []), ...(!ffmpegPath ? ['ffmpeg'] : []), ...(!model ? ['Whisper model'] : [])],
    ttsAvailable: ttsEncoder !== 'none',
    ttsEngine: ttsEncoder !== 'none' ? 'macos-say' : 'none',
    ttsEncoder,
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
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-voice-'));
  const ext = /mp4|m4a/i.test(mimeType)
    ? '.m4a'
    : /ogg/i.test(mimeType)
      ? '.ogg'
      : /wav/i.test(mimeType)
        ? '.wav'
        : /mp3|mpeg/i.test(mimeType)
          ? '.mp3'
          : '.webm';
  const inputPath = path.join(directory, `input${ext}`);
  const wavPath = path.join(directory, 'speech.wav');
  const modelPath = path.join(WHISPER_DIR, status.modelName);
  const lang = status.modelName.includes('.en.') ? 'en' : 'auto';

  try {
    fs.writeFileSync(inputPath, audio, {mode:0o600,flag:'wx'});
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
    try { fs.rmSync(directory, {recursive:true,force:true}); } catch { /* ignore */ }
  }
}

const PREFERRED_VOICE_ORDER = ['Samantha', 'Karen', 'Daniel', 'Moira', 'Tessa', 'Rishi', 'Alex', 'Flo (English (US))'];

export interface LocalVoiceOption {
  name: string;
  locale: string;
  localeLabel: string;
  provider: 'macos-say';
}

export function parseMacVoices(raw: string): LocalVoiceOption[] {
  const seen = new Set<string>();
  const items: LocalVoiceOption[] = [];
  for (const line of raw.split('\n')) {
    const m = line.match(/^(.+?)\s+([a-z]{2,3}(?:[_-][A-Za-z0-9]{2,8})+)\s+#/i);
    if (!m) continue;
    const name = m[1].trim(), locale = m[2];
    if (!isProfessionalVoice(name) || seen.has(name)) continue;
    seen.add(name);
    items.push({name,locale,localeLabel:voiceLocaleLabel(locale),provider:'macos-say'});
  }
  return items.sort((a,b)=>{
    const ia=PREFERRED_VOICE_ORDER.indexOf(a.name),ib=PREFERRED_VOICE_ORDER.indexOf(b.name);
    if(ia>=0&&ib>=0)return ia-ib;
    if(ia>=0)return -1;
    if(ib>=0)return 1;
    return a.localeLabel.localeCompare(b.localeLabel)||a.name.localeCompare(b.name);
  });
}
let cachedVoices: {at:number;voices:LocalVoiceOption[]} | null = null;

export async function listLocalVoices(refresh = false): Promise<LocalVoiceOption[]> {
  if (!refresh && cachedVoices && Date.now()-cachedVoices.at<120000) return cachedVoices.voices;
  if (process.platform !== 'darwin' || !fs.existsSync('/usr/bin/say')) return [];
  try {
    const voices = parseMacVoices(await runExec('/usr/bin/say', ['-v', '?'], 8000));
    cachedVoices = {at:Date.now(),voices};
    return voices;
  } catch { return []; }
}

export async function synthesizeLocalSpeech(
  text: string,
  requestedVoice?: string,
  requestedRate?: number,
): Promise<{ audio: Buffer; voice: string }> {
  if (process.platform !== 'darwin' || !fs.existsSync('/usr/bin/say')) {
    throw new Error('Offline TTS requires macOS /usr/bin/say.');
  }
  const ffmpegPath = findBinary('ffmpeg');
  const afconvert = fs.existsSync('/usr/bin/afconvert') ? '/usr/bin/afconvert' : null;
  if (!ffmpegPath && !afconvert) throw new Error('No local WAV encoder is available on this Mac.');
  const voices = await listLocalVoices();
  const voice = requestedVoice || voices[0]?.name;
  if (!voice || !voices.some(item=>item.name===voice)) throw new Error('That installed local voice is unavailable. Refresh the voice list.');
  const rate = String(normalizeVoiceRate(requestedRate));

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

  // Private temporary directory. Text goes via a file, not command-line arguments
  // (which other local processes might inspect). No recording or persistent cache.
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-tts-'));
  const textPath = path.join(directory, 'speech.txt');
  const aiffPath = path.join(directory, 'speech.aiff');
  const wavPath = path.join(directory, 'speech.wav');
  try {
    fs.writeFileSync(textPath, cleanText, {mode:0o600,flag:'wx'});
    await runExec('/usr/bin/say', ['-v', voice, '-r', rate, '-o', aiffPath, '-f', textPath], 30000);
    if (afconvert) {
      try { await runExec(afconvert, ['-f','WAVE','-d','LEI16@22050','-c','1',aiffPath,wavPath], 20000); }
      catch (error) {
        if (!ffmpegPath) throw error;
        await runExec(ffmpegPath, ['-y','-i',aiffPath,'-ar','22050','-ac','1',wavPath], 20000);
      }
    } else if (ffmpegPath) {
      await runExec(ffmpegPath, ['-y','-i',aiffPath,'-ar','22050','-ac','1',wavPath], 20000);
    }
    const audio = fs.readFileSync(wavPath);
    if(audio.length<=44 || audio.toString('ascii',0,4)!=='RIFF' || audio.toString('ascii',8,12)!=='WAVE')throw new Error('Invalid WAV output');
    return {audio,voice};
  } catch {
    throw new Error('Local speech could not be generated with this voice. Check the installed voices or choose another.');
  } finally {
    try { fs.rmSync(directory,{recursive:true,force:true}); } catch { /* ignore */ }
  }
}
