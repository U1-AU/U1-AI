import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUp, Keyboard, Mic, MicOff, PhoneOff, Play, Square, Volume2, VolumeX } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { sounds } from '../lib/sounds';
import { nextSentences, SpeechDetector } from '../lib/speech';
import { reducedMotion } from '../lib/theme';
import { keepFocusIn, useReturnFocus } from '../lib/focus';
import { BrandIcon } from './BrandIcon';
import { LABELS, loudness, MOODS, speak, toBase64, browserChoices, readVoicePreference, readVoiceRate, saveVoicePreference, playLocalSpeech, playBrowserVoice, PREVIEW_TEXT, type Phase, type Voice, type VoiceChoice } from './overlays/voice/voiceParts';
import { VOICE_RATE_MIN, VOICE_RATE_MAX, voiceLocaleLabel } from '../../shared/voiceOptions';
import type { VoiceStatus } from '../../shared/types';

/** A spoken conversation: it hears when you stop, answers sentence by sentence, and stops when you talk over it. */
export function VoiceChat({
  model,
  conversationTitle,
  streaming,
  reply,
  replyId,
  opening = '',
  onSend,
  onStop,
  onClose,
}: {
  model: string;
  conversationTitle: string;
  streaming: boolean;
  /** The text of the last message when it is an answer, while it is being written too */
  reply: string;
  replyId: string;
  /** Words that were already said, to answer first */
  opening?: string;
  onSend: (text: string) => Promise<string | undefined>;
  onStop: () => void;
  onClose: () => void;
}) {
  const [phase, setPhaseState] = useState<Phase>('starting');
  const [problem, setProblem] = useState('');
  const [heard, setHeard] = useState('');
  const [muted, setMuted] = useState(false);
  const [voices, setVoices] = useState<Voice[]>([]);
  const [voice, setVoice] = useState(readVoicePreference);
  const [rate,setRate] = useState(readVoiceRate);
  const [status,setStatus]=useState<VoiceStatus|null>(null);
  const [deviceVoices,setDeviceVoices]=useState<VoiceChoice[]>(browserChoices);
  const [voiceProblem,setVoiceProblem]=useState('');
  const [previewing,setPreviewing]=useState(false);
  const preview=useRef<AbortController>(undefined);
  const browserPlayback=useRef<AbortController>(undefined);
  const options:VoiceChoice[]=[...(status?.ttsAvailable===false?[]:voices.map(item=>({id:'mac:'+item.name,name:item.name,locale:item.locale,label:item.localeLabel??voiceLocaleLabel(item.locale),provider:'macOS' as const}))),...deviceVoices];
  const selected=options.find(item=>item.id===voice);
  const effectiveVoice=selected?voice:options[0]?.id??'';

  const level = useRef(0);
  const first = useRef(opening);

  // The audio callbacks run outside React, so they read the latest values from here.
  const now = useRef({ phase: 'starting' as Phase, muted, voice:effectiveVoice, rate, streaming, onSend, onStop });
  Object.assign(now.current, { muted, voice:effectiveVoice, rate, streaming, onSend, onStop });
  const setPhase = useCallback((next: Phase) => {
    now.current.phase = next;
    setPhaseState(next);
  }, []);

  const recorder = useRef<MediaRecorder>(undefined);
  const transcription = useRef<AbortController>(undefined);
  const micPaused = useRef(false);
  const microphone = useRef<MediaStream>(undefined);
  const context = useRef<AudioContext>(undefined);
  const output = useRef<AnalyserNode>(undefined);
  const detector = useRef(new SpeechDetector());

  /** The answer being spoken. A new object replaces it when it is interrupted. */
  const speech = useRef({ active: false, before: '' as string | undefined, spoken: 0, queue: [] as Array<Promise<Blob | string>>, playing: false, player: undefined as HTMLAudioElement | undefined });

  const replyRef = useRef(reply);
  const replyIdRef = useRef(replyId);
  replyIdRef.current = replyId;
  const [localReply, setLocalReply] = useState('');
  replyRef.current = reply;

  const tell = useCallback(
    (text: string) => {
      setHeard(text);
      setLocalReply('');
      speech.current = { active: true, before: replyIdRef.current, spoken: 0, queue: [], playing: false, player: undefined };
      setPhase('thinking');
      const mine = speech.current;
      void now.current.onSend(text).then(result => {
        if (mine !== speech.current || now.current.phase === 'paused') return;
        if (result) setLocalReply(result);
        else if (mine.before !== undefined && replyIdRef.current === mine.before) setLocalReply('No reply was received. You can try again or return to the conversation.');
      }, () => {
        if (mine === speech.current && now.current.phase !== 'paused') setLocalReply('Could not send your message. Please try again.');
      });
    },
    [setPhase],
  );

  const listen = useCallback(() => {
    const stream = microphone.current;
    // With no microphone, U1 waits for typed words instead.
    if (!stream) return setPhase(now.current.phase === 'failed' ? 'failed' : 'ready');
    if (micPaused.current) return setPhase('paused');
    detector.current.reset();
    if (recorder.current?.state === 'recording') recorder.current.stop();
    const chunks: Blob[] = [];
    const next = new MediaRecorder(stream);
    next.ondataavailable = (event) => chunks.push(event.data);
    next.onstop = async () => {
      if (now.current.phase !== 'writing' || recorder.current !== next) return;
      const controller = new AbortController();
      transcription.current = controller;
      try {
        const audio = new Blob(chunks, { type: next.mimeType || 'audio/webm' });
        const res = await fetch('/api/voice/transcribe', {
          signal: controller.signal,
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ audioBase64: await toBase64(audio), mimeType: audio.type }),
        });
        const data = (await res.json()) as { text?: string; error?: string };
        if (controller.signal.aborted || now.current.phase !== 'writing' || recorder.current !== next) return;
        if (!res.ok) throw new Error(data.error ?? 'Your words could not be written down.');
        // The recogniser describes a noise in brackets, such as [BLANK_AUDIO].
        const text = (data.text ?? '').replace(/\[[^\]]*\]|\([^)]*\)/g, '').trim();
        if (!text) return listen();
        tell(text);
      } catch (error) {
        if (controller.signal.aborted || recorder.current !== next) return;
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
    browserPlayback.current?.abort();browserPlayback.current=undefined;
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
        level.current = 0.4;
        const controller=new AbortController();browserPlayback.current=controller;
        const played=await playBrowserVoice(audio,now.current.voice,now.current.rate,controller.signal);
        if(browserPlayback.current===controller)browserPlayback.current=undefined;
        if(!played&&mine===speech.current)setVoiceProblem('No installed local playback voice could speak this response. The text is still available in the conversation.');
        else if(played&&mine===speech.current&&now.current.voice.startsWith('mac:'))setVoiceProblem('Mac voice playback was unavailable; used an installed local device voice.');
        continue;
      }
      const url = URL.createObjectURL(audio);
      const player = new Audio(url);
      mine.player = player;
      // Without a microphone the sound has no context yet, so make one for the voice alone.
      if (!context.current) context.current = new AudioContext();
      if (!output.current) {
        output.current = context.current.createAnalyser();
        output.current.fftSize = 1024;
        output.current.connect(context.current.destination);
      }
      context.current.createMediaElementSource(player).connect(output.current);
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
      if (!localReply && replyId === mine.before) return;
      mine.before = undefined;
    }
    const response = localReply || reply;
    const finished = !streaming && Boolean(response);
    if (!now.current.muted) {
      const { say, to } = nextSentences(response, mine.spoken, finished);
      mine.spoken = to;
      for (const sentence of say) mine.queue.push(speak(sentence, now.current.voice, now.current.rate));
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
  }, [reply, replyId, localReply, streaming, play, listen]);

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
      setStatus(status);
      if (!status.available) {
        setProblem('Microphone input needs free local Whisper, FFmpeg and a downloaded Whisper model. Type instead while using the local playback voice. Setup instructions are below.');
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
    const refreshBrowser=()=>setDeviceVoices(browserChoices());
    window.speechSynthesis?.addEventListener('voiceschanged',refreshBrowser);
    refreshBrowser();
    void fetch('/api/voice/voices').then((res) => res.json()).then((data) => !closed && setVoices(data.voices ?? []), () => {});
    return () => {
      closed = true;
      clearInterval(timer);
      window.speechSynthesis?.removeEventListener('voiceschanged',refreshBrowser);
      preview.current?.abort();preview.current=undefined;
      browserPlayback.current?.abort();browserPlayback.current=undefined;
      now.current.phase = 'paused';
      transcription.current?.abort();
      micPaused.current = false;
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
    const resume = phase === 'paused';
    micPaused.current = !resume;
    microphone.current?.getAudioTracks().forEach((track) => { track.enabled = resume; });
    transcription.current?.abort();
    if (resume) return listen();
    hush();
    setPhase('paused');
    if (recorder.current?.state === 'recording') recorder.current.stop();
  };

  // The loudness changes twenty times a second, so it goes straight to the page instead of through React.
  const screen = useRef<HTMLDivElement>(null);
  // The keyboard stays in the voice screen while it is open, and goes back to where it was after.
  useReturnFocus(true, screen);
  useEffect(() => {
    const root = screen.current;
    if (!root) return;
    root.focus({ preventScroll: true });
    const samples = new Float32Array(1024);
    let smooth = 0;
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const state = now.current.phase;
      // With no microphone, nothing else measures U1's own voice, so measure it here.
      if (state === 'speaking' && !microphone.current && output.current) {
        level.current = Math.max(level.current * 0.8, Math.min(1, loudness(output.current, samples) * 5));
      }
      if (reducedMotion()) return root.style.setProperty('--level', '0');
      const live = state === 'paused' || state === 'failed' || state === 'ready' ? 0 : Math.min(1, level.current ?? 0);
      smooth += (live - smooth) * 0.2;
      root.style.setProperty('--level', smooth.toFixed(3));
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);

  // Keep the newest words of the answer in view.
  const replyBox = useRef<HTMLDivElement>(null);
  const showing = speech.current.active || phase === 'speaking' ? (localReply || (speech.current.before === replyId ? '' : reply)).slice(-420) : '';
  useEffect(() => {
    const box = replyBox.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [showing]);

  // Typing works at any time, and is the way to talk when there is no microphone.
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const noMic = phase === 'failed' || phase === 'ready';
  const typeShown = typing || noMic;
  useEffect(() => {
    if (typing) field.current?.focus();
  }, [typing]);
  const sendTyped = () => {
    const text = draft.trim();
    if (!text || preview.current || phase === 'thinking' || phase === 'writing') return;
    if (phase === 'speaking') hush();
    if (recorder.current?.state === 'recording') {
      // What the microphone was taking down is not wanted now.
      now.current.phase = 'thinking';
      recorder.current.stop();
    }
    setDraft('');
    tell(text);
  };
  const mood = MOODS[phase];
  const canPreview=['ready','failed','paused','listening'].includes(phase)&&!streaming&&!muted&&options.length>0;
  const runPreview=async()=>{
    if(preview.current){preview.current.abort();return;}
    if(!canPreview)return;
    const controller=new AbortController();preview.current=controller;setPreviewing(true);setVoiceProblem('');
    const resume=phase==='listening'&&Boolean(microphone.current);
    if(resume){
      micPaused.current=true;microphone.current?.getAudioTracks().forEach(track=>{track.enabled=false;});
      setPhase('paused');if(recorder.current?.state==='recording')recorder.current.stop();
    }
    try{
      const played=await playLocalSpeech(PREVIEW_TEXT,effectiveVoice,rate,controller.signal,true);
      if(!controller.signal.aborted&&!played)setVoiceProblem('The selected installed voice could not play a preview. Choose another local voice.');
    }catch{if(!controller.signal.aborted)setVoiceProblem('Local preview was unavailable.');}
    finally{
      if(preview.current===controller){preview.current=undefined;setPreviewing(false);
        if(resume&&microphone.current?.active){micPaused.current=false;microphone.current.getAudioTracks().forEach(track=>{track.enabled=true;});listen();}
      }
    }
  };

  return createPortal(
    <div ref={screen} tabIndex={-1} onKeyDown={(event) => keepFocusIn(event, screen.current)} className="ov-surface vc" role="dialog" aria-modal="true" aria-label="Voice conversation" data-phase={phase} data-mood={mood}>
      <div className="vc-sky" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <header className="vc-top">
        <span className="vc-model">
          <BrandIcon of={model} size={16} fallback={<i className="vc-model-dot" aria-hidden="true" />} />
          <span>{model}</span>
          <i className="vc-live" aria-hidden="true" />
        </span>
        <button type="button" className="vc-pill" aria-pressed={typeShown} disabled={noMic} onClick={() => setTyping(!typing)}>
          <Keyboard aria-hidden="true" />
          Type instead
        </button>
      </header>

      <section className="vc-voice-settings" aria-label="Voice settings">
        <label>Local playback voice<select aria-label="Voice" value={effectiveVoice} disabled={!options.length||previewing||phase==='speaking'} onChange={event=>{setVoice(event.target.value);saveVoicePreference(event.target.value,rate);setVoiceProblem('');}}>
          {!options.length&&<option value="">No installed local playback voice</option>}
          {options.filter(item=>item.provider==='macOS').length>0&&<optgroup label="macOS installed voices">{options.filter(item=>item.provider==='macOS').map(item=><option key={item.id} value={item.id}>{item.name} — {item.label}</option>)}</optgroup>}
          {options.filter(item=>item.provider==='Device voice').length>0&&<optgroup label="Local device voices">{options.filter(item=>item.provider==='Device voice').map(item=><option key={item.id} value={item.id}>{item.name} — {item.label}</option>)}</optgroup>}
        </select></label>
        <label>Speaking speed <span className="vc-rate">{rate} words/min target</span><input type="range" aria-label="Speaking speed" min={VOICE_RATE_MIN} max={VOICE_RATE_MAX} step={5} value={rate} disabled={previewing||phase==='speaking'||!options.length} onChange={event=>{const next=Number(event.target.value);setRate(next);saveVoicePreference(effectiveVoice,next);}} /></label>
        <button type="button" className="vc-pill" disabled={!previewing&&!canPreview} onClick={()=>void runPreview()}>{previewing?<Square/>:<Play/>}{previewing?'Stop preview':'Preview voice'}</button>
        <small>{voice&&!selected&&options.length?'Saved voice unavailable; using the first available local voice. ':''}{options.length?'Installed system voices only. Speed is supported; pitch and style are not available on every engine.':'No installed local voice is available; text remains available.'}</small>
        {voiceProblem&&<p role="status" className="vc-problem">{voiceProblem}</p>}
      </section>
      {status&&!status.available&&<details className="vc-setup"><summary>Free local microphone setup</summary><p>Missing: {status.missing?.join(', ')||'local speech recogniser, converter or model'}. Playback is independent from microphone input.</p><p>On Mac, install Whisper CPP and FFmpeg from Homebrew (if Homebrew is already set up), and a Whisper model from its official project in <code>~/.local/share/whisper</code>. No installation or microphone upload happens automatically.</p><p><a href="https://github.com/ggml-org/whisper.cpp" target="_blank" rel="noreferrer">Whisper CPP project</a> · <a href="https://brew.sh/" target="_blank" rel="noreferrer">Homebrew instructions</a>. Reopen Voice after setup.</p></details>}
      <div className="vc-stage">
        <div className="vc-wave" aria-hidden="true">{Array.from({length: 15}, (_, i) => <i key={i} style={{height: `${12 + (1 - Math.abs(i - 7) / 8) * 36}px`}} />)}</div>
      </div>

      <div className="vc-captions">
        <p className="vc-heard">Voice call · {conversationTitle}</p>
        <p className="vc-heard">Speech is processed locally. Replies use this conversation’s selected model and permissions.</p>
        <h2 aria-live="polite" className="vc-state">
          <AnimatePresence mode="wait" initial={false}>
            <motion.span key={phase} initial={{ opacity: 0, y: 10, filter: 'blur(6px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }} exit={{ opacity: 0, y: -8, filter: 'blur(4px)' }} transition={{ duration: 0.28 }}>
              {LABELS[phase]}
            </motion.span>
          </AnimatePresence>
        </h2>
        <p className="vc-heard">{heard && `“${heard}”`}</p>
        <div ref={replyBox} className="vc-reply custom-scroll" data-shown={Boolean(showing)}>
          {showing}
        </div>
        {problem && (
          <p role="alert" className="vc-problem" data-quiet={phase !== 'failed' || undefined}>
            {problem}
          </p>
        )}
      </div>

      <AnimatePresence initial={false}>
        {typeShown && (
          <motion.form
            className="vc-type"
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 460, damping: 34 }}
            onSubmit={(event) => {
              event.preventDefault();
              sendTyped();
            }}
          >
            <input ref={field} aria-label="Type to U1" placeholder={noMic ? 'Type what you want to say' : 'Or type instead'} value={draft} maxLength={8000} onChange={(event) => setDraft(event.target.value)} />
            <button type="submit" className="vc-send" aria-label="Send" title="Send" disabled={!draft.trim() || previewing || phase === 'thinking' || phase === 'writing'}>
              <ArrowUp />
            </button>
          </motion.form>
        )}
      </AnimatePresence>

      <footer className="vc-controls">
        <button type="button" className="vc-round" aria-pressed={phase === 'paused'} disabled={previewing || phase === 'failed' || phase === 'starting' || phase === 'ready'} onClick={pause} title={phase === 'paused' ? 'Continue' : 'Pause'}>
          {phase === 'paused' ? <MicOff /> : <Mic />}
          <span>{phase === 'paused' ? 'Continue' : 'Pause'}</span>
        </button>
        <button type="button" className="vc-end" aria-label="End voice conversation" title="End voice conversation (Esc)" onClick={onClose}>
          <PhoneOff />
        </button>
        <button
          type="button"
          className="vc-round"
          aria-pressed={muted}
          disabled={previewing}
          title={muted ? 'Voice off' : 'Voice on'}
          onClick={() => {
            speech.current.player?.pause();
            browserPlayback.current?.abort();browserPlayback.current=undefined;
            window.speechSynthesis?.cancel();
            speech.current.queue = [];
            setMuted(!muted);
          }}
        >
          {muted ? <VolumeX /> : <Volume2 />}
          <span>{muted ? 'Voice off' : 'Voice on'}</span>
        </button>
      </footer>
    </div>,
    document.body,
  );
}
