import { useRef, useState, type Dispatch, type SetStateAction } from 'react';

type Toast = (msg: string, kind?: 'info' | 'success' | 'error') => void;

interface BrowserRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

/**
 * Dictation into the message box. It writes on this computer with whisper when that is set up,
 * and otherwise falls back to the browser's own speech recognition, which may need the internet.
 */
export function useVoiceInput({ text, setText, offline, onToast }: { text: string; setText: Dispatch<SetStateAction<string>>; offline: boolean; onToast?: Toast }) {
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  const transcribe = (blob: Blob) => {
    setTranscribing(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const dataUrl = String(reader.result || '');
        const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
        const res = await fetch('/api/voice/transcribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ audioBase64: base64, mimeType: blob.type }),
        });
        const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string; durationMs?: number };
        if (res.ok && data.text) {
          setText((prev) => (prev.trim() ? `${prev.trimEnd()} ${data.text}` : data.text || ''));
          onToast?.('Written down on this computer', 'success');
        } else {
          onToast?.(data.error || 'No speech detected in clip.', 'info');
        }
      } catch (err) {
        onToast?.(err instanceof Error ? err.message : 'Offline transcription failed', 'error');
      } finally {
        setTranscribing(false);
      }
    };
    reader.readAsDataURL(blob);
  };

  const toggle = async () => {
    if (listening && mediaRecRef.current) {
      mediaRecRef.current.stop();
      setListening(false);
      return;
    }
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    // Prefer whisper on this computer when it is available.
    try {
      const st = (await fetch('/api/voice/status').then((r) => (r.ok ? r.json() : null))) as { available?: boolean } | null;
      if (st?.available && typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined') {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const rec = new MediaRecorder(stream);
        chunksRef.current = [];
        rec.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunksRef.current.push(ev.data);
        };
        rec.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
          chunksRef.current = [];
          if (blob.size >= 200) transcribe(blob);
        };
        mediaRecRef.current = rec;
        rec.start();
        setListening(true);
        return;
      }
    } catch {
      // fall through to browser SpeechRecognition
    }

    // Some browsers send speech to their maker's servers to turn it into text.
    if (offline) {
      onToast?.('Voice input in this browser needs an outside connection, and those are blocked.', 'info');
      return;
    }
    const w = window as unknown as { SpeechRecognition?: new () => BrowserRecognition; webkitSpeechRecognition?: new () => BrowserRecognition };
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Rec) {
      onToast?.('Microphone unavailable — grant mic permission in macOS System Settings.', 'info');
      return;
    }
    const rec = new Rec();
    rec.lang = 'en-US';
    rec.continuous = true;
    rec.interimResults = true;
    const baseText = text ? `${text.trimEnd()} ` : '';
    rec.onresult = (ev) => {
      let transcript = '';
      for (let i = 0; i < ev.results.length; i += 1) transcript += ev.results[i][0].transcript;
      setText(baseText + transcript);
    };
    rec.onerror = (ev) => {
      setListening(false);
      if (ev.error && ev.error !== 'no-speech' && ev.error !== 'aborted') onToast?.(`Microphone error: ${ev.error}`, 'error');
    };
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  };

  return { listening, transcribing, toggle };
}
