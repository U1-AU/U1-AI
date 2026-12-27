import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Mic, MicOff, Volume2, VolumeX, X } from 'lucide-react';
import { sounds } from '../lib/sounds';
import { nextSentences, SpeechDetector } from '../lib/speech';
import { Halo, type HaloMood } from './Halo';

type Phase = 'starting' | 'listening' | 'hearing' | 'writing' | 'thinking' | 'speaking' | 'paused' | 'failed';
type Voice = { name: string; locale: string };

const LABELS: Record<Phase, string> = {
  starting: 'Turning on the microphone…',
  listening: 'Listening',
  hearing: 'Go on, I’m listening',
  writing: 'One moment…',
  thinking: 'Thinking…',
  speaking: 'Speaking. Talk to interrupt.',
  paused: 'Paused',
  failed: 'Voice is not available',
};
const MOODS: Record<Phase, HaloMood> = {
  starting: 'idle',
  listening: 'listening',
  hearing: 'listening',
  writing: 'thinking',
  thinking: 'thinking',
  speaking: 'speaking',
  paused: 'idle',
  failed: 'idle',
};

function loudness(analyser: AnalyserNode, samples: Float32Array<ArrayBuffer>): number {
  analyser.getFloatTimeDomainData(samples);
  let sum = 0;
  for (const value of samples) sum += value * value;
  return Math.sqrt(sum / samples.length);
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** The sentence as sound from the Mac's voice, or the sentence itself where there is none. */
async function speak(sentence: string, voice: string): Promise<Blob | string> {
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

/** A spoken conversation: it hears when you stop, answers sentence by sentence, and stops when you talk over it. */
export function VoiceChat({
  model,
  streaming,
  reply,
  opening = '',
  onSend,
  onStop,
  onClose,
}: {
  model: string;
  streaming: boolean;
  /** The text of the last message when it is an answer, while it is being written too */
  reply: string;
  /** Words that were already said, to answer first */
  opening?: string;
  onSend: (text: string) => void;
  onStop: () => void;
  onClose: () => void;
}) {
  const [phase, setPhaseState] = useState<Phase>('starting');
  const [problem, setProblem] = useState('');
  const [heard, setHeard] = useState('');
  const [muted, setMuted] = useState(false);
  const [voices, setVoices] = useState<Voice[]>([]);
  const [voice, setVoice] = useState(() => localStorage.getItem('u1-voice') ?? '');
  const level = useRef(0);
  const first = useRef(opening);

  // The audio callbacks run outside React, so they read the latest values from here.
  const now = useRef({ phase: 'starting' as Phase, muted, voice, streaming, onSend, onStop });
  Object.assign(now.current, { muted, voice, streaming, onSend, onStop });
  const setPhase = useCallback((next: Phase) => {
    now.current.phase = next;
    setPhaseState(next);
  }, []);

  const recorder = useRef<MediaRecorder>(undefined);
  const microphone = useRef<MediaStream>(undefined);
  const context = useRef<AudioContext>(undefined);
  const output = useRef<AnalyserNode>(undefined);
  const detector = useRef(new SpeechDetector());

  /** The answer being spoken. A new object replaces it when it is interrupted. */
  const speech = useRef({ active: false, before: '' as string | undefined, spoken: 0, queue: [] as Array<Promise<Blob | string>>, playing: false, player: undefined as HTMLAudioElement | undefined });

  const replyRef = useRef(reply);
  replyRef.current = reply;

  const tell = useCallback(
    (text: string) => {
      setHeard(text);
      speech.current = { active: true, before: replyRef.current, spoken: 0, queue: [], playing: false, player: undefined };
      setPhase('thinking');
      now.current.onSend(text);
    },
    [setPhase],
  );

  const listen = useCallback(() => {
    const stream = microphone.current;
    if (!stream) return;
    detector.current.reset();
    recorder.current?.stop();
    const chunks: Blob[] = [];
    const next = new MediaRecorder(stream);
    next.ondataavailable = (event) => chunks.push(event.data);
    next.onstop = async () => {
      if (now.current.phase !== 'writing' || recorder.current !== next) return;
      try {
        const audio = new Blob(chunks, { type: next.mimeType || 'audio/webm' });
        const res = await fetch('/api/voice/transcribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ audioBase64: await toBase64(audio), mimeType: audio.type }),
        });
        const data = (await res.json()) as { text?: string; error?: string };
        if (now.current.phase !== 'writing') return;
        if (!res.ok) throw new Error(data.error ?? 'Your words could not be written down.');
        // The recogniser describes a noise in brackets, such as [BLANK_AUDIO].
        const text = (data.text ?? '').replace(/\[[^\]]*\]|\([^)]*\)/g, '').trim();
        if (!text) return listen();
        tell(text);
      } catch (error) {
        setProblem(error instanceof Error ? error.message : String(error));
        setPhase('failed');
      }
    };
    recorder.current = next;
    next.start();
    setPhase('listening');
  }, [setPhase, tell]);

  const hush = useCallback(() => {
    speech.current.player?.pause();
    speech.current = { active: false, before: undefined, spoken: 0, queue: [], playing: false, player: undefined };
    window.speechSynthesis?.cancel();
    if (now.current.streaming) now.current.onStop();
  }, []);

  /** Plays what is waiting, one sentence after another. */
  const play = useCallback(async () => {
    const mine = speech.current;
    if (mine.playing) return;
    mine.playing = true;
    while (mine === speech.current && mine.queue.length) {
      const audio = await mine.queue.shift()!;
      if (mine !== speech.current) return;
      setPhase('speaking');
      if (typeof audio === 'string') {
        // No Mac voice here, so use the browser's.
        level.current = 0.4;
        await new Promise<void>((done) => {
          const utterance = new SpeechSynthesisUtterance(audio);
          utterance.onend = utterance.onerror = () => done();
          window.speechSynthesis.speak(utterance);
        });
        continue;
      }
      const url = URL.createObjectURL(audio);
      const player = new Audio(url);
      mine.player = player;
      context.current!.createMediaElementSource(player).connect(output.current!);
      await new Promise<void>((done) => {
        player.onended = player.onerror = player.onpause = () => done();
        player.play().catch(() => done());
      });
      URL.revokeObjectURL(url);
    }
    mine.playing = false;
  }, [setPhase]);

  // Turn the answer into speech while it is still being written.
  useEffect(() => {
    const mine = speech.current;
    if (!mine.active) return;
    // The previous answer is still the last one until the new one begins.
    if (mine.before !== undefined) {
      if (reply === mine.before && reply) return;
      mine.before = undefined;
    }
    const finished = !streaming && Boolean(reply);
    if (!now.current.muted) {
      const { say, to } = nextSentences(reply, mine.spoken, finished);
      mine.spoken = to;
      for (const sentence of say) mine.queue.push(speak(sentence, now.current.voice));
      if (say.length) void play();
    }
    if (!finished) return;
    const timer = setInterval(() => {
      if (mine !== speech.current || mine.playing || mine.queue.length) return;
      clearInterval(timer);
      mine.active = false;
      listen();
    }, 120);
    return () => clearInterval(timer);
  }, [reply, streaming, play, listen]);

  // An answer that failed or was stopped has no text, so go back to listening.
  const wasStreaming = useRef(streaming);
  useEffect(() => {
    const ended = wasStreaming.current && !streaming;
    wasStreaming.current = streaming;
    if (ended && speech.current.active && !replyRef.current) {
      speech.current.active = false;
      listen();
    }
  }, [streaming, listen]);

  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    void (async () => {
      const status = await fetch('/api/voice/status').then((res) => res.json(), () => ({}));
      if (closed) return;
      if (!status.available) {
        setProblem('Install the speech recogniser once to talk with U1. In Terminal, run: brew install whisper-cpp ffmpeg. Then put a Whisper model in ~/.local/share/whisper.');
        return setPhase('failed');
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        if (closed) return stream.getTracks().forEach((track) => track.stop());
        microphone.current = stream;
      } catch {
        setProblem('U1 can’t use the microphone. Allow it in System Settings, Privacy & Security, Microphone.');
        return setPhase('failed');
      }
      const audio = new AudioContext();
      context.current = audio;
      const input = audio.createAnalyser();
      input.fftSize = 1024;
      audio.createMediaStreamSource(microphone.current).connect(input);
      output.current = audio.createAnalyser();
      output.current.fftSize = 1024;
      output.current.connect(audio.destination);
      const samples = new Float32Array(1024);
      // While U1 speaks, only a clear voice counts, so that it does not interrupt itself.
      const interruption = new SpeechDetector(1100, 260, 6);
      let last = performance.now();
      timer = setInterval(() => {
        const at = performance.now();
        const passed = at - last;
        last = at;
        const mic = loudness(input, samples);
        const state = now.current.phase;
        if (state === 'speaking') {
          level.current = Math.max(level.current * 0.8, Math.min(1, loudness(output.current!, samples) * 5));
          if (interruption.push(mic, passed) === 'start') {
            interruption.reset();
            sounds.tick();
            hush();
            listen();
          }
          return;
        }
        interruption.reset();
        const hearing = state === 'listening' || state === 'hearing';
        level.current = hearing ? Math.max(level.current * 0.8, Math.min(1, mic * 7)) : level.current * 0.9;
        if (!hearing) return;
        const change = detector.current.push(mic, passed);
        if (change === 'start') setPhase('hearing');
        if (change === 'end') {
          sounds.voiceEnd();
          setPhase('writing');
          recorder.current?.stop();
        }
      }, 50);
      sounds.voiceStart();
      if (first.current) tell(first.current);
      else listen();
    })();
    void fetch('/api/voice/voices').then((res) => res.json()).then((data) => !closed && setVoices(data.voices ?? []), () => {});
    return () => {
      closed = true;
      clearInterval(timer);
      now.current.phase = 'paused';
      if (recorder.current?.state === 'recording') recorder.current.stop();
      speech.current.player?.pause();
      speech.current = { ...speech.current, active: false, queue: [] };
      window.speechSynthesis?.cancel();
      microphone.current?.getTracks().forEach((track) => track.stop());
      void context.current?.close();
    };
  }, [hush, listen, setPhase, tell]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const pause = () => {
    if (phase === 'paused') return listen();
    hush();
    setPhase('paused');
    if (recorder.current?.state === 'recording') recorder.current.stop();
  };

  return createPortal(
    <div className="voice-screen" role="dialog" aria-modal="true" aria-label="Voice conversation" data-phase={phase}>
      <header>
        <span>{model}</span>
        <button type="button" className="btn quiet" aria-label="End voice conversation" onClick={onClose}>
          <X />
        </button>
      </header>
      <div className="voice-stage">
        <Halo mood={MOODS[phase]} level={level} />
      </div>
      <h2 aria-live="polite">{LABELS[phase]}</h2>
      {problem ? <p role="alert">{problem}</p> : <p className="voice-heard">{heard && `“${heard}”`}</p>}
      <div className="voice-reply custom-scroll">{speech.current.active || phase === 'speaking' ? reply.slice(-600) : ''}</div>
      <footer>
        <button type="button" aria-pressed={phase === 'paused'} disabled={phase === 'failed' || phase === 'starting'} onClick={pause}>
          {phase === 'paused' ? <MicOff /> : <Mic />}
          {phase === 'paused' ? 'Continue' : 'Pause'}
        </button>
        <button
          type="button"
          aria-pressed={muted}
          onClick={() => {
            speech.current.player?.pause();
            speech.current.queue = [];
            setMuted(!muted);
          }}
        >
          {muted ? <VolumeX /> : <Volume2 />}
          {muted ? 'Voice off' : 'Voice on'}
        </button>
        {voices.length > 0 && (
          <select
            aria-label="Voice"
            value={voice}
            onChange={(event) => {
              setVoice(event.target.value);
              localStorage.setItem('u1-voice', event.target.value);
            }}
          >
            <option value="">Standard voice</option>
            {voices.map((item) => (
              <option key={item.name} value={item.name}>
                {item.name}
              </option>
            ))}
          </select>
        )}
      </footer>
    </div>,
    document.body,
  );
}
