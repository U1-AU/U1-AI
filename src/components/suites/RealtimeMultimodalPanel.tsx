import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import {
  Activity,
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Eye,
  Mic,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Upload,
  Volume2,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_SILENCE_HOLD_MS,
  DEFAULT_VAD_THRESHOLD,
  createRealtimeVoiceSession,
  detectVoiceCapabilities,
  type RealtimeVoiceSession,
  type RealtimeVoiceSnapshot,
  type RealtimeVoiceState,
} from '../../lib/realtimeVoice';
import {
  analyzePixelFrame,
  createLiveSessionState,
  detectLiveMediaCapabilities,
  generateSamplePixelFrame,
  reduceLiveSessionState,
  type PixelFrameAnalysis,
  type PixelFrameInput,
} from '../../lib/visionAnalyzer';

interface ExtendedVisionMetrics {
  analysis: PixelFrameAnalysis;
  edgeDensity: number;
  entropyBits: number;
  sourceLabel: string;
  analyzedAt: string;
}

const DEFAULT_TTS_SAMPLE =
  'Full-duplex voice streaming is active. You can speak at any moment to interrupt playback immediately. Queued speech chunks clear in a single frame with zero overlap.';

const MAX_OFFSCREEN_DIM = 480;

function voiceStateTone(
  state: RealtimeVoiceState,
): 'good' | 'warn' | 'accent' | undefined {
  if (state === 'listening') return 'good';
  if (state === 'speaking') return 'accent';
  if (state === 'barge-in' || state === 'paused') return 'warn';
  return undefined;
}

/**
 * Computes Sobel edge density [0, 1] and 256-bin Shannon luminance entropy [0, 8] bits
 * from raw RGBA pixel data to complement analyzePixelFrame().
 */
function computeEdgeDensityAndEntropy(frame: PixelFrameInput): {
  edgeDensity: number;
  entropyBits: number;
} {
  const { width, height, rgba } = frame;
  const stride = Math.max(1, Math.ceil(Math.max(width, height) / 320));
  const sw = Math.ceil(width / stride);
  const sh = Math.ceil(height / stride);
  const count = sw * sh;
  const luma = new Float32Array(count);
  const hist = new Uint32Array(256);

  for (let sy = 0; sy < sh; sy += 1) {
    const srcY = Math.min(height - 1, sy * stride);
    for (let sx = 0; sx < sw; sx += 1) {
      const srcX = Math.min(width - 1, sx * stride);
      const idx = (srcY * width + srcX) * 4;
      const r = rgba[idx] ?? 0;
      const g = rgba[idx + 1] ?? 0;
      const b = rgba[idx + 2] ?? 0;
      const y = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      luma[sy * sw + sx] = y;
      const bin = Math.max(0, Math.min(255, Math.round(y * 255)));
      hist[bin] += 1;
    }
  }

  // Shannon luminance entropy (bits in [0, 8])
  let entropy = 0;
  for (let i = 0; i < 256; i += 1) {
    if (hist[i] === 0) continue;
    const p = hist[i] / count;
    entropy -= p * Math.log2(p);
  }

  // Sobel gradient edge density
  let edgePixels = 0;
  let interiorPixels = 0;
  if (sw >= 3 && sh >= 3) {
    for (let y = 1; y < sh - 1; y += 1) {
      const rPrev = (y - 1) * sw;
      const rCurr = y * sw;
      const rNext = (y + 1) * sw;
      for (let x = 1; x < sw - 1; x += 1) {
        const tl = luma[rPrev + x - 1];
        const tc = luma[rPrev + x];
        const tr = luma[rPrev + x + 1];
        const ml = luma[rCurr + x - 1];
        const mr = luma[rCurr + x + 1];
        const bl = luma[rNext + x - 1];
        const bc = luma[rNext + x];
        const br = luma[rNext + x + 1];

        const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
        const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
        const mag = Math.hypot(gx, gy) / 4;
        if (mag >= 0.12) edgePixels += 1;
        interiorPixels += 1;
      }
    }
  }

  const edgeDensity = interiorPixels > 0 ? edgePixels / interiorPixels : 0;
  return {
    edgeDensity: Math.round(edgeDensity * 10000) / 10000,
    entropyBits: Math.round(entropy * 100) / 100,
  };
}

function buildVisionChatPrompt(metrics: ExtendedVisionMetrics): string {
  const { analysis, edgeDensity, entropyBits, sourceLabel } = metrics;
  const paletteSummary = analysis.dominantPalette
    .slice(0, 5)
    .map(
      (swatch) =>
        `${swatch.hex} (RGB ${swatch.rgb.join(', ')}, ${swatch.percent}%)`,
    )
    .join('; ');
  const objectSummary =
    analysis.objects.length > 0
      ? analysis.objects
          .slice(0, 6)
          .map(
            (obj) =>
              `${obj.id}: ${obj.shapeHint} region at (${obj.x},${obj.y}) ${obj.width}x${obj.height}px, color ${obj.dominantHex}, area ${(obj.areaRatio * 100).toFixed(1)}%`,
          )
          .join('; ')
      : 'No distinct foreground regions separated from background.';

  return [
    `Analyze this local vision frame capture (${sourceLabel}, ${analysis.width}x${analysis.height}px):`,
    `- Brightness: ${(analysis.brightness * 100).toFixed(1)}% (${analysis.exposure})`,
    `- RMS Contrast: ${(analysis.rmsContrast * 100).toFixed(1)}%`,
    `- Sharpness: ${(analysis.sharpnessScore * 100).toFixed(1)}% (${analysis.blurClass}, Laplacian variance ${analysis.laplacianVariance.toFixed(4)})`,
    `- Edge Density: ${(edgeDensity * 100).toFixed(1)}%`,
    `- Luminance Entropy: ${entropyBits.toFixed(2)} bits`,
    `- Background Color: ${analysis.backgroundHex}`,
    `- Dominant RGB Palette: ${paletteSummary || 'N/A'}`,
    `- Detected Regions (${analysis.objects.length}): ${objectSummary}`,
    'Provide a concise interpretation of image quality, lighting, visual complexity, and recommended improvements.',
  ].join('\n');
}

export function RealtimeMultimodalPanel({
  onAsk,
}: {
  onAsk?: (prompt: string) => void;
}) {
  // ---------------------------------------------------------------------------
  // Section A: Realtime Full-Duplex Voice Studio
  // ---------------------------------------------------------------------------
  const voiceCapabilities = useMemo(() => detectVoiceCapabilities(), []);
  const voiceSessionRef = useRef<RealtimeVoiceSession | null>(null);
  if (!voiceSessionRef.current) {
    voiceSessionRef.current = createRealtimeVoiceSession({
      vadThreshold: DEFAULT_VAD_THRESHOLD,
      silenceHoldMs: DEFAULT_SILENCE_HOLD_MS,
    });
  }

  const [voiceSnap, setVoiceSnap] = useState<RealtimeVoiceSnapshot>(() =>
    voiceSessionRef.current!.getSnapshot(),
  );
  const [vadThreshold, setVadThreshold] = useState(DEFAULT_VAD_THRESHOLD);
  const [silenceHoldMs, setSilenceHoldMs] = useState(DEFAULT_SILENCE_HOLD_MS);
  const [ttsDraft, setTtsDraft] = useState(DEFAULT_TTS_SAMPLE);
  const [voiceNotice, setVoiceNotice] = useState('');
  const [micActive, setMicActive] = useState(false);

  const micStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const ttsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const syncVoiceSnapshot = useCallback(() => {
    if (voiceSessionRef.current) {
      setVoiceSnap(voiceSessionRef.current.getSnapshot());
    }
  }, []);

  const stopSpeechPlayback = useCallback(() => {
    if (ttsTimerRef.current !== null) {
      clearTimeout(ttsTimerRef.current);
      ttsTimerRef.current = null;
    }
    if (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof window.speechSynthesis?.cancel === 'function'
    ) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore headless / permission errors
      }
    }
  }, []);

  const stopMicCapture = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (micStreamRef.current) {
      for (const track of micStreamRef.current.getTracks()) {
        track.stop();
      }
      micStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    setMicActive(false);
  }, []);

  const drainNextTtsChunk = useCallback(() => {
    const session = voiceSessionRef.current;
    if (!session) return;
    const chunk = session.nextSpeechChunk();
    syncVoiceSnapshot();
    if (!chunk) return;

    const hasBrowserSynth =
      typeof window !== 'undefined' &&
      typeof window.SpeechSynthesisUtterance === 'function' &&
      typeof window.speechSynthesis?.speak === 'function';

    if (hasBrowserSynth) {
      try {
        const utterance = new window.SpeechSynthesisUtterance(chunk);
        utterance.onend = () => {
          if (voiceSessionRef.current?.state === 'speaking') {
            drainNextTtsChunk();
          }
        };
        utterance.onerror = () => {
          syncVoiceSnapshot();
        };
        window.speechSynthesis.speak(utterance);
        return;
      } catch {
        // Fall through to deterministic timer stream
      }
    }

    // Fallback timed streaming playback so queue draining works without browser TTS
    const durationMs = Math.max(900, Math.min(2600, chunk.length * 24));
    ttsTimerRef.current = setTimeout(() => {
      ttsTimerRef.current = null;
      if (voiceSessionRef.current?.state === 'speaking') {
        drainNextTtsChunk();
      }
    }, durationMs);
  }, [syncVoiceSnapshot]);

  const handleStartVoice = async () => {
    const session = voiceSessionRef.current;
    if (!session) return;
    setVoiceNotice('');

    if (session.state === 'paused') {
      session.resume();
    } else {
      session.start();
    }
    syncVoiceSnapshot();

    if (
      voiceCapabilities.hasMediaDevices &&
      voiceCapabilities.hasAudioContext &&
      !micStreamRef.current
    ) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        micStreamRef.current = stream;

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;

        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 512;
          source.connect(analyser);

          const samples = new Float32Array(analyser.fftSize);
          setMicActive(true);
          setVoiceNotice('Live microphone stream connected to real-time RMS VAD.');

          const tick = () => {
            if (!voiceSessionRef.current || !micStreamRef.current) return;
            analyser.getFloatTimeDomainData(samples);
            const result = voiceSessionRef.current.processAudioFrame(samples);
            if (result.bargeInTriggered) {
              stopSpeechPlayback();
              setVoiceNotice(
                'Barge-in triggered by live microphone energy: queued speech cleared immediately.',
              );
            }
            setVoiceSnap(voiceSessionRef.current.getSnapshot());
            rafRef.current = requestAnimationFrame(tick);
          };
          rafRef.current = requestAnimationFrame(tick);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setVoiceNotice(
          `Microphone unavailable (${msg}). Session running in local simulation mode — use Pulse Mic or Test Barge-In below.`,
        );
      }
    } else if (!voiceCapabilities.hasMediaDevices) {
      setVoiceNotice(
        'No browser microphone API detected. Session active in local full-duplex simulation mode.',
      );
    }
  };

  const handlePauseVoice = () => {
    stopSpeechPlayback();
    voiceSessionRef.current?.pause();
    syncVoiceSnapshot();
  };

  const handleStopVoice = () => {
    stopSpeechPlayback();
    stopMicCapture();
    voiceSessionRef.current?.stop();
    setVoiceNotice('');
    syncVoiceSnapshot();
  };

  const handleResetVoice = () => {
    stopSpeechPlayback();
    stopMicCapture();
    voiceSessionRef.current?.reset();
    setVoiceNotice('Voice session and telemetry counters reset.');
    syncVoiceSnapshot();
  };

  const handleVadChange = (value: number) => {
    setVadThreshold(value);
    voiceSessionRef.current?.setVadThreshold(value);
    syncVoiceSnapshot();
  };

  const handleSilenceHoldChange = (value: number) => {
    setSilenceHoldMs(value);
    voiceSessionRef.current?.setSilenceHoldMs(value);
    syncVoiceSnapshot();
  };

  const handleQueueAndStream = () => {
    const session = voiceSessionRef.current;
    if (!session) return;
    if (session.state === 'idle') {
      session.start();
    } else if (session.state === 'paused') {
      session.resume();
    }
    const now = Date.now();
    if (session.lastTurnLatencyMs === null && session.transcriptLog.length === 0) {
      session.recordUserUtterance('Voice prompt submitted for streaming synthesis.', now - 140);
    }
    const chunks = session.enqueueSpeech(ttsDraft, now);
    if (chunks.length === 0) {
      setVoiceNotice('Enter at least one sentence to queue for streaming TTS.');
      return;
    }
    setVoiceNotice(`Queued ${chunks.length} streaming speech chunk${chunks.length === 1 ? '' : 's'}.`);
    syncVoiceSnapshot();
    if (session.state !== 'speaking') {
      drainNextTtsChunk();
    }
  };

  const handleStepNextChunk = () => {
    stopSpeechPlayback();
    const session = voiceSessionRef.current;
    if (!session) return;
    if (session.state === 'idle') session.start();
    const next = session.nextSpeechChunk();
    setVoiceNotice(
      next
        ? `Speaking chunk: "${next.slice(0, 64)}${next.length > 64 ? '…' : ''}"`
        : 'Speech queue drained; returned to listening state.',
    );
    syncVoiceSnapshot();
  };

  const handleSimulateSpeechBurst = () => {
    const session = voiceSessionRef.current;
    if (!session) return;
    if (session.state === 'idle') session.start();
    const peak = Math.min(0.45, Math.max(0.12, vadThreshold * 2.2));
    const burst = new Float32Array(256).fill(peak);
    const now = Date.now();
    const result = session.processAudioFrame(burst, now);
    if (result.bargeInTriggered) {
      stopSpeechPlayback();
      setVoiceNotice(
        `Simulated user speech burst (RMS ${result.rms.toFixed(3)}) triggered barge-in and cleared TTS queue.`,
      );
    } else {
      session.recordUserUtterance('Simulated microphone voice activity burst.', now);
      // Schedule matching silence frame after silenceHoldMs so turn latency can be measured
      setTimeout(() => {
        if (!voiceSessionRef.current) return;
        const silence = new Float32Array(256).fill(0);
        voiceSessionRef.current.processAudioFrame(silence, Date.now());
        syncVoiceSnapshot();
      }, Math.min(silenceHoldMs + 40, 1200));
      setVoiceNotice(
        `Detected speech energy (RMS ${result.rms.toFixed(3)} >= threshold ${vadThreshold.toFixed(3)}).`,
      );
    }
    syncVoiceSnapshot();
  };

  const handleBargeInInterrupt = () => {
    const session = voiceSessionRef.current;
    if (!session) return;
    stopSpeechPlayback();
    const result = session.interruptOnUserSpeech();
    if (result.interrupted) {
      setVoiceNotice(
        `Barge-in interrupt executed (${result.transitions.join(' → ')}): cleared ${result.clearedChunks} queued/active chunk${result.clearedChunks === 1 ? '' : 's'}.`,
      );
    } else {
      setVoiceNotice('No active or queued speech to interrupt; session remains ready.');
    }
    syncVoiceSnapshot();
  };

  // ---------------------------------------------------------------------------
  // Section B: Live Camera & Vision Frame Analyzer
  // ---------------------------------------------------------------------------
  const mediaCapabilities = useMemo(() => detectLiveMediaCapabilities(), []);
  const [liveSession, setLiveSession] = useState(() =>
    createLiveSessionState({ capabilities: mediaCapabilities }),
  );
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraNotice, setCameraNotice] = useState('');
  const [visionMetrics, setVisionMetrics] = useState<ExtendedVisionMetrics | null>(null);
  const [sentNotice, setSentNotice] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = useCallback(() => {
    if (cameraStreamRef.current) {
      for (const track of cameraStreamRef.current.getTracks()) {
        track.stop();
      }
      cameraStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setLiveSession((prev) => reduceLiveSessionState(prev, { type: 'STOP' }));
  }, []);

  const runPixelAnalysis = useCallback(
    (frame: PixelFrameInput, sourceLabel: string) => {
      setSentNotice('');
      setLiveSession((prev) =>
        reduceLiveSessionState(prev, { type: 'BEGIN_ANALYSIS' }),
      );

      const analysis = analyzePixelFrame(frame);
      const { edgeDensity, entropyBits } = computeEdgeDensityAndEntropy(frame);

      const record: ExtendedVisionMetrics = {
        analysis,
        edgeDensity,
        entropyBits,
        sourceLabel,
        analyzedAt: new Date().toISOString(),
      };
      setVisionMetrics(record);

      setLiveSession((prev) =>
        reduceLiveSessionState(prev, {
          type: 'COMPLETE_ANALYSIS',
          label: sourceLabel,
          analysis,
        }),
      );

      // Draw frame and salient object overlays onto the preview canvas
      const canvas = previewCanvasRef.current;
      if (canvas) {
        canvas.width = frame.width;
        canvas.height = frame.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const img = ctx.createImageData(frame.width, frame.height);
          img.data.set(frame.rgba);
          ctx.putImageData(img, 0, 0);
          ctx.strokeStyle = '#22c55e';
          ctx.lineWidth = Math.max(1.5, Math.min(3, frame.width / 120));
          for (const box of analysis.objects) {
            ctx.strokeRect(box.x, box.y, box.width, box.height);
          }
        }
      }
    },
    [],
  );

  const handleStartCamera = async () => {
    setCameraNotice('');
    if (!mediaCapabilities.hasCamera || !navigator.mediaDevices?.getUserMedia) {
      const reason =
        mediaCapabilities.fallbackReason ??
        'No camera hardware or MediaDevices API is available. Upload an image file or analyze a sample frame instead.';
      setCameraNotice(reason);
      setLiveSession((prev) =>
        reduceLiveSessionState(prev, {
          type: 'START_CAMERA',
          requireHardware: true,
        }),
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      cameraStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setCameraActive(true);
      setLiveSession((prev) =>
        reduceLiveSessionState(prev, { type: 'START_CAMERA' }),
      );
      setCameraNotice('Webcam stream active. Click "Capture Live Frame" to analyze pixels locally.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setCameraNotice(
        `Camera access unavailable (${msg}). You can still upload any image file or analyze a sample scene locally.`,
      );
      setLiveSession((prev) =>
        reduceLiveSessionState(prev, {
          type: 'REPORT_ERROR',
          error: msg,
          fallbackToIdle: true,
        }),
      );
    }
  };

  const handleCaptureCameraFrame = () => {
    const video = videoRef.current;
    if (!video || !cameraActive || video.videoWidth <= 0 || video.videoHeight <= 0) {
      setCameraNotice('Waiting for webcam video dimensions before capturing a frame.');
      return;
    }
    const scale = Math.min(
      1,
      MAX_OFFSCREEN_DIM / Math.max(video.videoWidth, video.videoHeight),
    );
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));

    const offscreen = document.createElement('canvas');
    offscreen.width = width;
    offscreen.height = height;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);
    runPixelAnalysis(
      { width, height, rgba: imageData.data },
      `webcam-${width}x${height}`,
    );
  };

  const handleImageUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCameraNotice('');

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const naturalW = img.naturalWidth || img.width;
        const naturalH = img.naturalHeight || img.height;
        const scale = Math.min(
          1,
          MAX_OFFSCREEN_DIM / Math.max(1, naturalW, naturalH),
        );
        const width = Math.max(1, Math.round(naturalW * scale));
        const height = Math.max(1, Math.round(naturalH * scale));

        const offscreen = document.createElement('canvas');
        offscreen.width = width;
        offscreen.height = height;
        const ctx = offscreen.getContext('2d');
        if (!ctx) {
          setCameraNotice('2D canvas context unavailable in this browser.');
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const imageData = ctx.getImageData(0, 0, width, height);
        runPixelAnalysis({ width, height, rgba: imageData.data }, file.name);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setCameraNotice(`Could not decode "${file.name}" as an image.`);
    };
    img.src = objectUrl;
    // Allow re-uploading the same file
    e.target.value = '';
  };

  const handleAnalyzeSample = () => {
    const sample = generateSamplePixelFrame(160, 100);
    runPixelAnalysis(sample, 'sample-scene-160x100');
  };

  const handleSendToChat = () => {
    if (!visionMetrics || !onAsk) return;
    const prompt = buildVisionChatPrompt(visionMetrics);
    onAsk(prompt);
    setSentNotice(`Sent pixel analysis for "${visionMetrics.sourceLabel}" to chat.`);
  };

  // Cleanup all hardware streams and timers on unmount
  useEffect(() => {
    return () => {
      stopSpeechPlayback();
      stopMicCapture();
      if (cameraStreamRef.current) {
        for (const track of cameraStreamRef.current.getTracks()) {
          track.stop();
        }
        cameraStreamRef.current = null;
      }
    };
  }, [stopMicCapture, stopSpeechPlayback]);

  // Scale RMS meter (0.00 -> 0.35 full scale for high visual sensitivity)
  const rmsScaleMax = 0.35;
  const rmsFillPct = Math.min(100, Math.round((voiceSnap.currentRms / rmsScaleMax) * 100));
  const thresholdMarkerPct = Math.min(100, Math.round((vadThreshold / rmsScaleMax) * 100));

  return (
    <div className="mc-grid-2">
      {/* =================================================================== */}
      {/* Section A: Realtime Full-Duplex Voice Studio                        */}
      {/* =================================================================== */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <Radio size={16} aria-hidden="true" />
            <h3>Realtime Full-Duplex Voice Studio</h3>
          </div>
          <span
            className="mc-badge"
            data-tone={voiceStateTone(voiceSnap.state)}
          >
            <Activity size={12} aria-hidden="true" />
            {voiceSnap.state}
          </span>
        </header>

        <p className="mc-card-desc">
          Low-latency Voice Activity Detection (RMS energy + silence hold), streaming sentence-chunk TTS playback, and instant barge-in interruption telemetry.
        </p>

        {/* Capability status badges */}
        <div className="mc-row" style={{ gap: '6px' }}>
          <span
            className="mc-badge"
            data-tone={voiceCapabilities.hasMediaDevices ? 'good' : 'warn'}
          >
            {voiceCapabilities.hasMediaDevices ? (
              <CheckCircle2 size={12} aria-hidden="true" />
            ) : (
              <AlertTriangle size={12} aria-hidden="true" />
            )}
            Mic API: {voiceCapabilities.hasMediaDevices ? 'Ready' : 'Fallback'}
          </span>
          <span
            className="mc-badge"
            data-tone={voiceCapabilities.hasAudioContext ? 'good' : 'warn'}
          >
            AudioContext: {voiceCapabilities.hasAudioContext ? 'Ready' : 'Unavailable'}
          </span>
          <span
            className="mc-badge"
            data-tone={voiceCapabilities.hasSpeechSynthesis ? 'good' : 'warn'}
          >
            TTS: {voiceCapabilities.hasSpeechSynthesis ? 'Ready' : 'Simulated'}
          </span>
          {micActive && (
            <span className="mc-badge" data-tone="accent">
              <Mic size={12} aria-hidden="true" /> Live Mic
            </span>
          )}
        </div>

        {/* Session controls */}
        <div className="mc-actions" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          <button
            type="button"
            className="mc-btn mc-btn-primary"
            disabled={voiceSnap.state === 'listening' || voiceSnap.state === 'speaking'}
            onClick={() => void handleStartVoice()}
          >
            <Play size={14} aria-hidden="true" />
            {voiceSnap.state === 'paused' ? 'Resume Session' : 'Start Session'}
          </button>
          <button
            type="button"
            className="mc-btn"
            disabled={voiceSnap.state === 'idle' || voiceSnap.state === 'paused'}
            onClick={handlePauseVoice}
          >
            <Pause size={14} aria-hidden="true" />
            Pause
          </button>
          <button
            type="button"
            className="mc-btn mc-btn-danger"
            disabled={voiceSnap.state === 'idle'}
            onClick={handleStopVoice}
          >
            <Square size={14} aria-hidden="true" />
            Stop
          </button>
          <button
            type="button"
            className="mc-btn"
            onClick={handleBargeInInterrupt}
          >
            <Zap size={14} aria-hidden="true" />
            Barge-In / Interrupt
          </button>
          <button
            type="button"
            className="mc-btn"
            onClick={handleSimulateSpeechBurst}
          >
            <Mic size={14} aria-hidden="true" />
            Pulse Mic VAD
          </button>
          <button
            type="button"
            className="mc-btn mc-btn-sm"
            onClick={handleResetVoice}
            title="Reset telemetry counters"
          >
            <RotateCcw size={13} aria-hidden="true" />
            Reset
          </button>
        </div>

        {/* VAD threshold & silence hold controls */}
        <div className="mc-row">
          <label className="mc-field">
            <span className="mc-label">
              VAD Energy Threshold:{' '}
              <strong className="mc-mono">{vadThreshold.toFixed(3)}</strong>
            </span>
            <input
              aria-label="VAD energy threshold"
              type="range"
              min="0.01"
              max="0.30"
              step="0.005"
              value={vadThreshold}
              onChange={(e) => handleVadChange(Number(e.target.value))}
            />
          </label>
          <label className="mc-field mc-field-sm">
            <span className="mc-label">
              Silence Hold:{' '}
              <strong className="mc-mono">{silenceHoldMs} ms</strong>
            </span>
            <input
              aria-label="Silence hold milliseconds"
              type="range"
              min="200"
              max="1800"
              step="50"
              value={silenceHoldMs}
              onChange={(e) => handleSilenceHoldChange(Number(e.target.value))}
            />
          </label>
        </div>

        {/* Live RMS Energy Meter Bar */}
        <div className="mc-stat">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '12px',
            }}
          >
            <span className="mc-stat-label">Live RMS Energy Meter</span>
            <span className="mc-mono" style={{ fontSize: '12px', color: 'var(--text-2)' }}>
              RMS {voiceSnap.currentRms.toFixed(4)} · Peak {voiceSnap.peakRms.toFixed(4)}{' '}
              {voiceSnap.speechActive ? '· SPEECH' : '· quiet'}
            </span>
          </div>
          <div
            role="meter"
            aria-label="Live RMS voice energy"
            aria-valuemin={0}
            aria-valuemax={1}
            aria-valuenow={voiceSnap.currentRms}
            style={{
              position: 'relative',
              height: '12px',
              borderRadius: '999px',
              background: 'var(--raised)',
              border: '1px solid var(--line-strong)',
              overflow: 'hidden',
              marginTop: '4px',
            }}
          >
            <div
              style={{
                width: `${rmsFillPct}%`,
                height: '100%',
                borderRadius: '999px',
                background: voiceSnap.speechActive ? 'var(--good)' : 'var(--accent-b)',
                transition: 'width 80ms linear, background 120ms ease',
              }}
            />
            <div
              title={`VAD threshold ${vadThreshold.toFixed(3)}`}
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: `${thresholdMarkerPct}%`,
                width: '2px',
                background: 'var(--warn)',
              }}
            />
          </div>
        </div>

        {/* Streaming TTS Queue Tester */}
        <div className="mc-form">
          <label className="mc-field">
            <span className="mc-label">Streaming TTS Sentence Queue Tester</span>
            <textarea
              className="mc-textarea"
              rows={3}
              value={ttsDraft}
              onChange={(e) => setTtsDraft(e.target.value)}
              placeholder="Enter multi-sentence text to split into streaming TTS chunks..."
            />
          </label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <button
              type="button"
              className="mc-btn mc-btn-primary"
              onClick={handleQueueAndStream}
            >
              <Volume2 size={14} aria-hidden="true" />
              Queue &amp; Stream TTS
            </button>
            <button
              type="button"
              className="mc-btn"
              disabled={
                voiceSnap.queuedChunks.length === 0 &&
                voiceSnap.activeSpeechChunk === null
              }
              onClick={handleStepNextChunk}
            >
              Step Next Chunk
            </button>
          </div>
        </div>

        {(voiceSnap.activeSpeechChunk || voiceSnap.queuedChunks.length > 0) && (
          <div className="mc-callout" data-tone="good">
            <strong>
              {voiceSnap.activeSpeechChunk
                ? `Speaking: "${voiceSnap.activeSpeechChunk}"`
                : 'Queued for playback'}
            </strong>
            <span>
              Remaining queued chunks: {voiceSnap.queuedChunks.length}
              {voiceSnap.queuedChunks.length > 0
                ? ` — Next: "${voiceSnap.queuedChunks[0]}"`
                : ''}
            </span>
          </div>
        )}

        {voiceNotice && (
          <div className="mc-callout" role="status">
            {voiceNotice}
          </div>
        )}

        {voiceCapabilities.fallbackReason && !micActive && !voiceNotice && (
          <div className="mc-callout" data-tone="warn">
            {voiceCapabilities.fallbackReason}
          </div>
        )}

        {/* Turn Latency & Barge-In Telemetry */}
        <div className="mc-grid-stats">
          <div className="mc-stat">
            <span className="mc-stat-label">Last Turn Latency</span>
            <span className="mc-stat-value">
              {voiceSnap.lastTurnLatencyMs !== null
                ? `${voiceSnap.lastTurnLatencyMs} ms`
                : '—'}
            </span>
          </div>
          <div className="mc-stat">
            <span className="mc-stat-label">Barge-In Interrupts</span>
            <span className="mc-stat-value">{voiceSnap.bargeInCount}</span>
          </div>
          <div className="mc-stat">
            <span className="mc-stat-label">Turns Completed</span>
            <span className="mc-stat-value">{voiceSnap.turnsCompleted}</span>
          </div>
          <div className="mc-stat">
            <span className="mc-stat-label">Queued Chunks</span>
            <span className="mc-stat-value">{voiceSnap.queuedChunks.length}</span>
          </div>
        </div>

        {voiceSnap.transcriptLog.length > 0 && (
          <div className="mc-callout">
            <strong>Recent Voice Transcript ({voiceSnap.transcriptLog.length})</strong>
            <ul
              className="mc-sublist"
              style={{
                maxHeight: '130px',
                overflowY: 'auto',
                margin: 0,
                paddingLeft: '16px',
              }}
            >
              {voiceSnap.transcriptLog.slice(-6).map((entry) => (
                <li key={entry.id}>
                  <strong className="mc-mono">{entry.role}:</strong> {entry.text}
                  {entry.interrupted && (
                    <>
                      {' '}
                      <span className="mc-badge" data-tone="warn">
                        interrupted
                      </span>
                    </>
                  )}
                  {typeof entry.turnLatencyMs === 'number' && (
                    <>
                      {' '}
                      <span className="mc-badge" data-tone="accent">
                        {entry.turnLatencyMs} ms
                      </span>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </article>

      {/* =================================================================== */}
      {/* Section B: Live Camera & Vision Frame Analyzer                      */}
      {/* =================================================================== */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <Camera size={16} aria-hidden="true" />
            <h3>Live Camera &amp; Vision Frame Analyzer</h3>
          </div>
          <span
            className="mc-badge"
            data-tone={
              cameraActive
                ? 'good'
                : liveSession.status === 'analyzing'
                  ? 'accent'
                  : undefined
            }
          >
            <Eye size={12} aria-hidden="true" />
            {liveSession.status}
          </span>
        </header>

        <p className="mc-card-desc">
          On-device webcam capture and offscreen canvas pixel inspection: Rec. 709 brightness, RMS contrast, dominant RGB palette, Laplacian sharpness, Sobel edge density, and Shannon luminance entropy.
        </p>

        {/* Camera capability status badges */}
        <div className="mc-row" style={{ gap: '6px' }}>
          <span
            className="mc-badge"
            data-tone={mediaCapabilities.hasCamera ? 'good' : 'warn'}
          >
            {mediaCapabilities.hasCamera ? (
              <CheckCircle2 size={12} aria-hidden="true" />
            ) : (
              <AlertTriangle size={12} aria-hidden="true" />
            )}
            Camera API: {mediaCapabilities.hasCamera ? 'Available' : 'Fallback'}
          </span>
          <span className="mc-badge">
            Frames Analyzed: {liveSession.analyses.length}
          </span>
        </div>

        {/* Camera & upload controls */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {!cameraActive ? (
            <button
              type="button"
              className="mc-btn mc-btn-primary"
              onClick={() => void handleStartCamera()}
            >
              <Camera size={14} aria-hidden="true" />
              Start Camera
            </button>
          ) : (
            <button
              type="button"
              className="mc-btn mc-btn-danger"
              onClick={stopCamera}
            >
              <CameraOff size={14} aria-hidden="true" />
              Stop Camera
            </button>
          )}

          <button
            type="button"
            className="mc-btn"
            disabled={!cameraActive}
            onClick={handleCaptureCameraFrame}
          >
            <Eye size={14} aria-hidden="true" />
            Capture Live Frame
          </button>

          <button
            type="button"
            className="mc-btn"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={14} aria-hidden="true" />
            Upload Image
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            aria-label="Upload image for pixel frame analysis"
            onChange={handleImageUpload}
            style={{ display: 'none' }}
          />

          <button
            type="button"
            className="mc-btn"
            onClick={handleAnalyzeSample}
          >
            <Sparkles size={14} aria-hidden="true" />
            Analyze Sample
          </button>

          <button
            type="button"
            className="mc-btn mc-btn-good"
            disabled={!visionMetrics || !onAsk}
            onClick={handleSendToChat}
            title={
              onAsk
                ? 'Send the pixel analysis summary into chat'
                : 'Chat handoff callback unavailable'
            }
          >
            <Send size={14} aria-hidden="true" />
            Send Analysis to Chat
          </button>
        </div>

        {cameraNotice && (
          <div
            className="mc-callout"
            data-tone={cameraActive ? 'good' : 'warn'}
            role="status"
          >
            {cameraNotice}
          </div>
        )}

        {!cameraActive && !cameraNotice && mediaCapabilities.fallbackReason && (
          <div className="mc-callout" data-tone="warn">
            {mediaCapabilities.fallbackReason}
          </div>
        )}

        {sentNotice && (
          <div className="mc-callout" data-tone="good" role="status">
            {sentNotice}
          </div>
        )}

        {/* Live Video + Annotated Offscreen Analysis Canvas */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: cameraActive ? 'repeat(auto-fit, minmax(180px, 1fr))' : '1fr',
            gap: '10px',
          }}
        >
          <video
            ref={videoRef}
            playsInline
            muted
            style={{
              display: cameraActive ? 'block' : 'none',
              width: '100%',
              maxHeight: '200px',
              objectFit: 'cover',
              borderRadius: '10px',
              border: '1px solid var(--line-strong)',
              background: 'var(--well)',
            }}
          />
          <canvas
            ref={previewCanvasRef}
            width={160}
            height={100}
            aria-label="Analyzed frame preview with detected object regions"
            style={{
              width: '100%',
              maxHeight: '200px',
              objectFit: 'contain',
              borderRadius: '10px',
              border: '1px solid var(--line-strong)',
              background: 'var(--well)',
            }}
          />
        </div>

        {/* Computed Pixel Telemetry */}
        {visionMetrics ? (
          <>
            <div className="mc-grid-stats">
              <div className="mc-stat">
                <span className="mc-stat-label">Brightness</span>
                <span className="mc-stat-value">
                  {(visionMetrics.analysis.brightness * 100).toFixed(1)}% ·{' '}
                  {visionMetrics.analysis.exposure}
                </span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">RMS Contrast</span>
                <span className="mc-stat-value">
                  {(visionMetrics.analysis.rmsContrast * 100).toFixed(1)}%
                </span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">Sharpness</span>
                <span className="mc-stat-value">
                  {(visionMetrics.analysis.sharpnessScore * 100).toFixed(0)}% ·{' '}
                  {visionMetrics.analysis.blurClass}
                </span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">Edge Density</span>
                <span className="mc-stat-value">
                  {(visionMetrics.edgeDensity * 100).toFixed(1)}%
                </span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">Luminance Entropy</span>
                <span className="mc-stat-value">
                  {visionMetrics.entropyBits.toFixed(2)} bits
                </span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">Salient Regions</span>
                <span className="mc-stat-value">
                  {visionMetrics.analysis.objects.length} ({visionMetrics.analysis.width}×
                  {visionMetrics.analysis.height})
                </span>
              </div>
            </div>

            {/* Dominant RGB Palette Swatches */}
            <div className="mc-callout">
              <strong>
                Dominant RGB Palette · Source:{' '}
                <span className="mc-mono">{visionMetrics.sourceLabel}</span>
              </strong>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '4px' }}>
                {visionMetrics.analysis.dominantPalette.map((swatch, idx) => (
                  <span
                    key={`${swatch.hex}-${idx}`}
                    className="mc-badge"
                    title={`RGB(${swatch.rgb.join(', ')}) — ${swatch.percent}%`}
                  >
                    <span
                      style={{
                        width: '12px',
                        height: '12px',
                        borderRadius: '3px',
                        background: swatch.hex,
                        border: '1px solid var(--line-strong)',
                        display: 'inline-block',
                      }}
                    />
                    <span className="mc-mono">{swatch.hex}</span>
                    <span>
                      ({swatch.rgb.join(',')}) · {swatch.percent}%
                    </span>
                  </span>
                ))}
              </div>
            </div>
          </>
        ) : (
          <div className="mc-callout">
            Start the camera, upload any image file, or click <strong>Analyze Sample</strong> to compute pixel brightness, contrast, dominant RGB swatches, edge density, and luminance entropy.
          </div>
        )}
      </article>
    </div>
  );
}
