import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Mic, MicOff, PhoneOff, Volume2, VolumeX } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { sounds } from '../lib/sounds';
import { nextSentences, SpeechDetector } from '../lib/speech';
import { reducedMotion } from '../lib/theme';
import { keepFocusIn, useReturnFocus } from '../lib/focus';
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

/** How many bars the wave under the orb has */
const BARS = 28;
/** Each bar's own height, so that the wave looks like a voice and not a row of equal blocks */
const SHAPE = Array.from({ length: BARS }, (_, i) => {
  const fromMiddle = Math.abs(i - (BARS - 1) / 2) / ((BARS - 1) / 2);
  return (0.55 + 0.45 * Math.cos(fromMiddle * Math.PI * 0.5)) * (0.78 + 0.22 * Math.abs(Math.sin(i * 2.17)));
});
/** How strongly the wave moves on its own in each phase, with no sound */
const IDLE: Record<Phase, number> = {
  starting: 0.08,
  listening: 0.12,
  hearing: 0.1,
  writing: 0.16,
  thinking: 0.18,
  speaking: 0.08,
  paused: 0,
  failed: 0,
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

  // The loudness changes twenty times a second, so it goes straight to the page instead of through React.
  const screen = useRef<HTMLDivElement>(null);
  // The keyboard stays in the voice screen while it is open, and goes back to where it was after.
  useReturnFocus(true, screen);
  const bars = useRef<Array<HTMLElement | null>>([]);
  useEffect(() => {
    const root = screen.current;
    if (!root) return;
    root.focus({ preventScroll: true });
    // Recent loudness, newest first. The middle bars show the newest and the outer bars the older ones.
    const history = new Array<number>(Math.ceil(BARS / 2)).fill(0);
    let smooth = 0;
    let frame = 0;
    let lastShift = 0;
    const draw = (time: number) => {
      frame = requestAnimationFrame(draw);
      const state = now.current.phase;
      if (reducedMotion()) {
        root.style.setProperty('--level', '0');
        bars.current.forEach((bar, i) => bar?.style.setProperty('--bar', String(0.14 * SHAPE[i])));
        return;
      }
      const live = state === 'paused' || state === 'failed' ? 0 : Math.min(1, level.current ?? 0);
      smooth += (live - smooth) * 0.25;
      root.style.setProperty('--level', smooth.toFixed(3));
      if (time - lastShift > 55) {
        history.pop();
        history.unshift(live);
        lastShift = time;
      }
      const idle = IDLE[state];
      const middle = (BARS - 1) / 2;
      bars.current.forEach((bar, i) => {
        if (!bar) return;
        const away = Math.min(history.length - 1, Math.round(Math.abs(i - middle)));
        const wave = idle * (0.5 + 0.5 * Math.sin(time / 420 - i * 0.42));
        const value = Math.max(0.06, Math.min(1, (wave + history[away] * 1.25) * SHAPE[i]));
        bar.style.setProperty('--bar', value.toFixed(3));
      });
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);

  // Keep the newest words of the answer in view.
  const replyBox = useRef<HTMLDivElement>(null);
  const showing = speech.current.active || phase === 'speaking' ? reply.slice(-600) : '';
  useEffect(() => {
    const box = replyBox.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [showing]);

  return createPortal(
    <div ref={screen} tabIndex={-1} onKeyDown={(event) => keepFocusIn(event, screen.current)} className="voice-screen" role="dialog" aria-modal="true" aria-label="Voice conversation" data-phase={phase} data-mood={MOODS[phase]}>
      <div className="voice-sky" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <header>
        <span className="voice-model">
          <i aria-hidden="true" />
          {model}
        </span>
        {voices.length > 0 && (
          <span className="voice-pick">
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
            <ChevronDown aria-hidden="true" />
          </span>
        )}
      </header>
      <div className="voice-stage">
        <Halo mood={MOODS[phase]} level={level} />
        <div className="voice-orb" aria-hidden="true">
          <i className="voice-orb-glow" />
          <i className="voice-orb-ring" />
          <i className="voice-orb-ring" />
          <i className="voice-orb-ring" />
          <i className="voice-orb-core" />
        </div>
      </div>
      <div className="voice-wave" aria-hidden="true">
        {SHAPE.map((_, i) => (
          <i key={i} ref={(bar) => void (bars.current[i] = bar)} style={{ '--i': i } as CSSProperties} />
        ))}
      </div>
      <h2 aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          <motion.span key={phase} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.22 }}>
            {LABELS[phase]}
          </motion.span>
        </AnimatePresence>
      </h2>
      {problem ? <p role="alert">{problem}</p> : <p className="voice-heard">{heard && `“${heard}”`}</p>}
      <div ref={replyBox} className="voice-reply custom-scroll" data-shown={Boolean(showing)}>
        {showing}
      </div>
      <footer>
        <button type="button" className="voice-pill" aria-pressed={phase === 'paused'} disabled={phase === 'failed' || phase === 'starting'} onClick={pause}>
          {phase === 'paused' ? <MicOff /> : <Mic />}
          {phase === 'paused' ? 'Continue' : 'Pause'}
        </button>
        <button type="button" className="voice-end" aria-label="End voice conversation" title="End voice conversation (Esc)" onClick={onClose}>
          <PhoneOff />
        </button>
        <button
          type="button"
          className="voice-pill"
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
      </footer>
    </div>,
    document.body,
  );
}
