import { useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Camera,
  Database,
  Globe,
  KeyRound,
  Music,
  Palette,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  analyzePixelFrame,
  createLiveSessionState,
  detectLiveMediaCapabilities,
  generateSamplePixelFrame,
  reduceLiveSessionState,
  type PixelFrameAnalysis,
} from '../../lib/visionAnalyzer';

interface SyntheticResponse {
  seed: number;
  checksum: string;
  rows: Array<Record<string, unknown>>;
}

interface ValidationResponse {
  rowCount: number;
  duplicateCount: number;
  leakageCount: number;
  piiFindings: Array<{ rowIndex: number; field: string; kind: string }>;
  valid: boolean;
}

interface DpQueryResponse {
  kind: string;
  noisyValue: unknown;
  budget: {
    maxEpsilon: number;
    spentEpsilon: number;
    remainingEpsilon: number;
    maxDelta: number;
    spentDelta: number;
  };
}

interface CvssResponse {
  baseScore: number;
  severity: string;
  vectorString: string;
}

interface LiveAuthResponse {
  authorized: boolean;
  mode: 'dry-run' | 'live-leased';
  reason: string;
  leaseId?: string;
  expiresAt?: string;
}

interface RegulationResponse {
  disclaimer: string;
  obligations: Array<{ jurisdiction: string; framework: string; requirement: string; priority: string }>;
}

interface ColorGradeResponse {
  gradedSamples: Array<{ input: [number, number, number]; output: [number, number, number] }>;
  lut?: { title: string; size: number; cubeText: string; entryCount: number };
}

interface AudioSynthResponse {
  progression: { scale: string; bpm: number; notes: Array<{ midi: number; startBeat: number; durationBeats: number }> };
  wav: { mimeType: string; sampleRate: number; durationSeconds: number; byteLength: number; base64: string };
  midi: { mimeType: string; byteLength: number; trackEvents: number; base64: string };
}

interface WorldGenResponse {
  seed: number;
  width: number;
  height: number;
  biomeCounts: Record<string, number>;
  svgPreview: string;
}

function rgbFloatToHex(rgb: [number, number, number]): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0');
  return `#${c(rgb[0])}${c(rgb[1])}${c(rgb[2])}`;
}

export function MediaDataGovernancePanel() {
  // Card A: Dataset Lab & Differential Privacy
  const [seed, setSeed] = useState('42');
  const [rowCount, setRowCount] = useState('12');
  const [epsilon, setEpsilon] = useState('0.5');
  const [synth, setSynth] = useState<SyntheticResponse | null>(null);
  const [validation, setValidation] = useState<ValidationResponse | null>(null);
  const [dpRes, setDpRes] = useState<DpQueryResponse | null>(null);
  const [dataBusy, setDataBusy] = useState(false);
  const [dataError, setDataError] = useState('');

  // Card B: Security Governance, CVSS, Explicit Live Auth & Regulation
  const [av, setAv] = useState<'N' | 'A' | 'L' | 'P'>('N');
  const [pr, setPr] = useState<'N' | 'L' | 'H'>('N');
  const [impact, setImpact] = useState<'N' | 'L' | 'H'>('H');
  const [cvss, setCvss] = useState<CvssResponse | null>(null);
  const [confirmPhrase, setConfirmPhrase] = useState('I AUTHORIZE LIVE DEPLOY');
  const [liveModeRequested, setLiveModeRequested] = useState(false);
  const [liveAuth, setLiveAuth] = useState<LiveAuthResponse | null>(null);
  const [regRes, setRegRes] = useState<RegulationResponse | null>(null);
  const [govError, setGovError] = useState('');

  // Card C: Media Studio (.cube LUT, Audio Synth, Procedural World)
  const [exposure, setExposure] = useState('0.35');
  const [saturation, setSaturation] = useState('1.15');
  const [gradeRes, setGradeRes] = useState<ColorGradeResponse | null>(null);
  const [scale, setScale] = useState<'major' | 'minor' | 'dorian' | 'pentatonic'>('pentatonic');
  const [bpm, setBpm] = useState('108');
  const [audioRes, setAudioRes] = useState<AudioSynthResponse | null>(null);
  const [worldSeed, setWorldSeed] = useState('1337');
  const [worldRes, setWorldRes] = useState<WorldGenResponse | null>(null);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [mediaError, setMediaError] = useState('');

  // Card D: Live Multimodal & Local Vision Object Analyzer
  const capabilities = useMemo(() => detectLiveMediaCapabilities(), []);
  const [liveState, setLiveState] = useState(() => createLiveSessionState({ capabilities }));
  const [vision, setVision] = useState<PixelFrameAnalysis | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const runSyntheticAndValidate = async (e: FormEvent) => {
    e.preventDefault();
    setDataBusy(true);
    setDataError('');
    try {
      const sRes = await fetch('/api/data-privacy/synthetic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seed: Number(seed) || 42,
          count: Math.min(200, Math.max(2, Number(rowCount) || 12)),
          schema: [
            { name: 'category', type: 'category', options: ['code', 'research', 'ops', 'creative'] },
            { name: 'score', type: 'number', min: 0, max: 100 },
            { name: 'verified', type: 'boolean' },
            { name: 'prompt', type: 'qa' },
          ],
        }),
      });
      const sData = await sRes.json();
      if (!sRes.ok) throw new Error(sData.error || `HTTP ${sRes.status}`);
      setSynth(sData as SyntheticResponse);

      const vRes = await fetch('/api/data-privacy/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rows: sData.rows,
          requiredFields: ['category', 'score', 'verified', 'prompt'],
          labelField: 'category',
        }),
      });
      const vData = await vRes.json();
      if (!vRes.ok) throw new Error(vData.error || `HTTP ${vRes.status}`);
      setValidation(vData as ValidationResponse);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : String(err));
    } finally {
      setDataBusy(false);
    }
  };

  const runDpQuery = async () => {
    setDataBusy(true);
    setDataError('');
    try {
      const values = synth?.rows.map((r) => Number(r.score) || 0) ?? [72, 85, 91, 64, 88, 79];
      const res = await fetch('/api/data-privacy/dp/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'mean',
          values,
          epsilon: Math.max(0.05, Number(epsilon) || 0.5),
          lower: 0,
          upper: 100,
          mechanism: 'laplace',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setDpRes(data as DpQueryResponse);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : String(err));
    } finally {
      setDataBusy(false);
    }
  };

  const runCvss = async () => {
    setGovError('');
    try {
      const res = await fetch('/api/governance/disclosure/cvss', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ av, ac: 'L', pr, ui: 'N', s: 'U', c: impact, i: impact, a: 'L' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setCvss(data as CvssResponse);
    } catch (err) {
      setGovError(err instanceof Error ? err.message : String(err));
    }
  };

  const runLiveAuth = async () => {
    setGovError('');
    try {
      const res = await fetch('/api/governance/live-auth/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'deploy-release',
          scope: { env: 'staging', dryRunDefault: true },
          requestedBy: 'local-operator',
          confirmationPhrase: confirmPhrase,
          ttlSeconds: 120,
          liveModeRequested,
        }),
      });
      const data = await res.json();
      setLiveAuth(data as LiveAuthResponse);
    } catch (err) {
      setGovError(err instanceof Error ? err.message : String(err));
    }
  };

  const revokeAllLeases = async () => {
    setGovError('');
    try {
      await fetch('/api/governance/live-auth/revoke-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Operator kill-switch triggered' }),
      });
      setLiveAuth({ authorized: false, mode: 'dry-run', reason: 'All live leases revoked by operator kill-switch.' });
    } catch (err) {
      setGovError(err instanceof Error ? err.message : String(err));
    }
  };

  const runRegulation = async () => {
    setGovError('');
    try {
      const res = await fetch('/api/governance/regulation/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jurisdictions: ['AU', 'EU', 'US-CA', 'UK', 'JP'],
          processesPersonalData: true,
          crossBorderTransfer: true,
          highRiskAiUseCase: false,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setRegRes(data as RegulationResponse);
    } catch (err) {
      setGovError(err instanceof Error ? err.message : String(err));
    }
  };

  const runColorGrade = async () => {
    setMediaBusy(true);
    setMediaError('');
    try {
      const res = await fetch('/api/media-studio/color/grade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          exposure: Number(exposure) || 0,
          saturation: Number(saturation) || 1,
          contrast: 1.08,
          generateLut: true,
          lutTitle: 'U1 Cinema Grade',
          lutSize: 5,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setGradeRes(data as ColorGradeResponse);
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : String(err));
    } finally {
      setMediaBusy(false);
    }
  };

  const runAudioSynth = async () => {
    setMediaBusy(true);
    setMediaError('');
    try {
      const res = await fetch('/api/media-studio/audio/synthesize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rootMidi: 60,
          scale,
          bars: 2,
          bpm: Number(bpm) || 108,
          waveform: 'triangle',
          sampleRate: 22050,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setAudioRes(data as AudioSynthResponse);
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : String(err));
    } finally {
      setMediaBusy(false);
    }
  };

  const runWorldGen = async () => {
    setMediaBusy(true);
    setMediaError('');
    try {
      const res = await fetch('/api/media-studio/world/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seed: Number(worldSeed) || 1337,
          width: 32,
          height: 20,
          scale: 7,
          seaLevel: 0.42,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setWorldRes(data as WorldGenResponse);
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : String(err));
    } finally {
      setMediaBusy(false);
    }
  };

  const runLocalVisionSample = () => {
    const sample = generateSamplePixelFrame(160, 100);
    const analysis = analyzePixelFrame(sample);
    setVision(analysis);
    setLiveState((prev) =>
      reduceLiveSessionState(
        reduceLiveSessionState(prev, { type: 'BEGIN_ANALYSIS' }),
        { type: 'COMPLETE_ANALYSIS', analysis, label: 'sample-scene' },
      ),
    );
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.width = sample.width;
      canvas.height = sample.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const img = ctx.createImageData(sample.width, sample.height);
        img.data.set(sample.rgba);
        ctx.putImageData(img, 0, 0);
        ctx.strokeStyle = '#22c55e';
        ctx.lineWidth = 2;
        for (const box of analysis.objects) {
          ctx.strokeRect(box.x, box.y, box.width, box.height);
        }
      }
    }
  };

  return (
    <div className="mc-grid">
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <Database size={16} aria-hidden="true" />
            <h3>Dataset Lab, Validation &amp; Differential Privacy</h3>
          </div>
        </header>
        <p className="mc-hint">Deterministic zero-PII synthetic data, duplicate/leakage auditing, and fail-closed (ε, δ) Laplace/Gaussian privacy budgeting.</p>
        <form className="mc-form" onSubmit={(e) => void runSyntheticAndValidate(e)}>
          <div className="mc-grid-stats">
            <label className="mc-field">
              <span>Seed</span>
              <input className="mc-input" type="number" value={seed} onChange={(e) => setSeed(e.target.value)} />
            </label>
            <label className="mc-field">
              <span>Rows</span>
              <input className="mc-input" type="number" min="2" max="200" value={rowCount} onChange={(e) => setRowCount(e.target.value)} />
            </label>
            <label className="mc-field">
              <span>DP ε</span>
              <input className="mc-input" type="number" step="0.05" min="0.05" value={epsilon} onChange={(e) => setEpsilon(e.target.value)} />
            </label>
          </div>
          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={dataBusy}>
              {dataBusy ? 'Running…' : 'Generate & Validate Dataset'}
            </button>
            <button type="button" className="mc-btn" disabled={dataBusy} onClick={() => void runDpQuery()}>
              Run DP Noisy Mean
            </button>
          </div>
        </form>
        {dataError && <div className="mc-callout" data-tone="bad" role="alert">{dataError}</div>}
        {synth && validation && (
          <div className="mc-callout" data-tone={validation.valid ? 'good' : 'warn'}>
            <strong>{synth.rows.length} synthetic rows · SHA-256 {synth.checksum.slice(0, 12)}…</strong>
            <span>Duplicates: {validation.duplicateCount} · Leakage: {validation.leakageCount} · PII findings: {validation.piiFindings.length}</span>
          </div>
        )}
        {dpRes && (
          <div className="mc-callout" data-tone="good">
            <strong>DP Noisy Mean: {typeof dpRes.noisyValue === 'number' ? dpRes.noisyValue.toFixed(2) : String(dpRes.noisyValue)}</strong>
            <span>Remaining ε budget: {dpRes.budget.remainingEpsilon.toFixed(2)} / {dpRes.budget.maxEpsilon}</span>
          </div>
        )}
      </article>

      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <KeyRound size={16} aria-hidden="true" />
            <h3>Security Governance, CVSS &amp; Live-Auth Gate</h3>
          </div>
        </header>
        <p className="mc-hint">CVSS v3.1 triage, fail-closed explicit live-action authorisation leases, and global regulatory policy matrix (informational only).</p>
        <div className="mc-form">
          <div className="mc-grid-stats">
            <label className="mc-field">
              <span>Attack Vector</span>
              <select className="mc-input" value={av} onChange={(e) => setAv(e.target.value as 'N' | 'A' | 'L' | 'P')}>
                <option value="N">Network (N)</option>
                <option value="A">Adjacent (A)</option>
                <option value="L">Local (L)</option>
                <option value="P">Physical (P)</option>
              </select>
            </label>
            <label className="mc-field">
              <span>Privileges</span>
              <select className="mc-input" value={pr} onChange={(e) => setPr(e.target.value as 'N' | 'L' | 'H')}>
                <option value="N">None (N)</option>
                <option value="L">Low (L)</option>
                <option value="H">High (H)</option>
              </select>
            </label>
            <label className="mc-field">
              <span>Impact</span>
              <select className="mc-input" value={impact} onChange={(e) => setImpact(e.target.value as 'N' | 'L' | 'H')}>
                <option value="H">High (H)</option>
                <option value="L">Low (L)</option>
                <option value="N">None (N)</option>
              </select>
            </label>
          </div>
          <label className="mc-field">
            <span>Confirmation Phrase</span>
            <input className="mc-input" value={confirmPhrase} onChange={(e) => setConfirmPhrase(e.target.value)} />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
            <input type="checkbox" checked={liveModeRequested} onChange={(e) => setLiveModeRequested(e.target.checked)} />
            <span>Request time-bounded live lease (otherwise fail-closed dry-run)</span>
          </label>
          <div className="mc-actions">
            <button type="button" className="mc-btn mc-btn-primary" onClick={() => void runCvss()}>Score CVSS</button>
            <button type="button" className="mc-btn" onClick={() => void runLiveAuth()}>Test Live-Auth Gate</button>
            <button type="button" className="mc-btn" onClick={() => void revokeAllLeases()}>
              <ShieldAlert size={14} aria-hidden="true" /> Kill-Switch
            </button>
            <button type="button" className="mc-btn" onClick={() => void runRegulation()}>
              <Globe size={14} aria-hidden="true" /> Global Policy
            </button>
          </div>
        </div>
        {govError && <div className="mc-callout" data-tone="bad" role="alert">{govError}</div>}
        {cvss && (
          <div className="mc-callout" data-tone={cvss.baseScore >= 7 ? 'bad' : 'warn'}>
            <strong>CVSS v3.1: {cvss.baseScore} ({cvss.severity.toUpperCase()})</strong>
            <span className="mc-mono">{cvss.vectorString}</span>
          </div>
        )}
        {liveAuth && (
          <div className="mc-callout" data-tone={liveAuth.authorized ? 'good' : 'warn'}>
            <strong>Mode: {liveAuth.mode.toUpperCase()} ({liveAuth.authorized ? 'AUTHORIZED' : 'BLOCKED'})</strong>
            <span>{liveAuth.reason}</span>
          </div>
        )}
        {regRes && (
          <div className="mc-callout">
            <strong>{regRes.obligations.length} regulatory obligations across AU/EU/US-CA/UK/JP</strong>
            <span>{regRes.disclaimer}</span>
          </div>
        )}
      </article>

      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <Palette size={16} aria-hidden="true" />
            <h3>Colour .cube LUT, Audio Synth &amp; Procedural World</h3>
          </div>
        </header>
        <p className="mc-hint">Deterministic Rec.709 grading + Adobe .cube 3D LUT export, playable 16-bit PCM WAV + MIDI synth, and seeded biome terrain.</p>
        <div className="mc-form">
          <div className="mc-grid-stats">
            <label className="mc-field">
              <span>Exposure EV</span>
              <input className="mc-input" type="number" step="0.1" value={exposure} onChange={(e) => setExposure(e.target.value)} />
            </label>
            <label className="mc-field">
              <span>Saturation</span>
              <input className="mc-input" type="number" step="0.1" value={saturation} onChange={(e) => setSaturation(e.target.value)} />
            </label>
            <label className="mc-field">
              <span>Scale / BPM</span>
              <div style={{ display: 'flex', gap: '4px' }}>
                <select className="mc-input" value={scale} onChange={(e) => setScale(e.target.value as 'major' | 'minor' | 'dorian' | 'pentatonic')}>
                  <option value="pentatonic">Pentatonic</option>
                  <option value="major">Major</option>
                  <option value="minor">Minor</option>
                  <option value="dorian">Dorian</option>
                </select>
                <input className="mc-input" type="number" style={{ width: '64px' }} value={bpm} onChange={(e) => setBpm(e.target.value)} />
              </div>
            </label>
          </div>
          <div className="mc-actions">
            <button type="button" className="mc-btn mc-btn-primary" disabled={mediaBusy} onClick={() => void runColorGrade()}>
              Generate .cube LUT
            </button>
            <button type="button" className="mc-btn" disabled={mediaBusy} onClick={() => void runAudioSynth()}>
              <Music size={14} aria-hidden="true" /> Synth WAV + MIDI
            </button>
            <button type="button" className="mc-btn" disabled={mediaBusy} onClick={() => void runWorldGen()}>
              <Sparkles size={14} aria-hidden="true" /> Generate World ({worldSeed})
            </button>
            <input
              aria-label="World seed"
              className="mc-input"
              type="number"
              style={{ width: '80px' }}
              value={worldSeed}
              onChange={(e) => setWorldSeed(e.target.value)}
            />
          </div>
        </div>
        {mediaError && <div className="mc-callout" data-tone="bad" role="alert">{mediaError}</div>}
        {gradeRes && (
          <div className="mc-callout" data-tone="good">
            <strong>{gradeRes.lut?.title ?? 'Graded'} ({gradeRes.lut?.entryCount ?? 0} LUT entries)</strong>
            <div style={{ display: 'flex', gap: '6px', marginTop: '6px' }}>
              {gradeRes.gradedSamples.map((s, i) => (
                <span
                  key={i}
                  title={rgbFloatToHex(s.output)}
                  style={{ width: '20px', height: '20px', borderRadius: '4px', background: rgbFloatToHex(s.output), border: '1px solid rgba(255,255,255,0.2)' }}
                />
              ))}
            </div>
          </div>
        )}
        {audioRes && (
          <div className="mc-callout" data-tone="good">
            <strong>{audioRes.progression.scale} @ {audioRes.progression.bpm} BPM · {audioRes.wav.durationSeconds.toFixed(1)}s WAV + {audioRes.midi.byteLength}B MIDI</strong>
            <audio controls style={{ width: '100%', marginTop: '6px' }} src={`data:${audioRes.wav.mimeType};base64,${audioRes.wav.base64}`} />
          </div>
        )}
        {worldRes && (
          <div className="mc-callout">
            <strong>Seed {worldRes.seed} ({worldRes.width}×{worldRes.height})</strong>
            <span>{Object.entries(worldRes.biomeCounts).map(([b, c]) => `${b}: ${c}`).join(' · ')}</span>
            <img
              alt={`Procedural biome map for seed ${worldRes.seed}`}
              src={`data:image/svg+xml;utf8,${encodeURIComponent(worldRes.svgPreview)}`}
              style={{ width: '100%', maxHeight: '140px', objectFit: 'contain', borderRadius: '6px', marginTop: '6px' }}
            />
          </div>
        )}
      </article>

      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <Camera size={16} aria-hidden="true" />
            <h3>Live Multimodal Mode &amp; Local Vision Analyzer</h3>
          </div>
          <button type="button" className="mc-btn mc-btn-primary" onClick={runLocalVisionSample}>
            Analyze Sample Scene
          </button>
        </header>
        <p className="mc-hint">
          On-device pixel brightness, Laplacian sharpness, dominant color palette, and connected-component salient object bounding boxes.
          Session status: <strong className="mc-mono">{liveState.status}</strong> · Frames analyzed: {liveState.analyses.length}
        </p>
        <canvas
          ref={canvasRef}
          width={160}
          height={100}
          style={{ width: '100%', maxWidth: '320px', height: 'auto', borderRadius: '6px', border: '1px solid rgba(255,255,255,0.12)', background: '#111' }}
        />
        {vision && (
          <div className="mc-callout" data-tone="good">
            <strong>
              {vision.objects.length} objects detected · {vision.exposure} · {vision.blurClass} (sharpness {(vision.sharpnessScore * 100).toFixed(0)}%)
            </strong>
            <span>
              Brightness {(vision.brightness * 100).toFixed(0)}% · RMS contrast {(vision.rmsContrast * 100).toFixed(0)}% · Palette:{' '}
              {vision.dominantPalette.slice(0, 4).map((p) => `${p.hex} (${p.percent}%)`).join(', ')}
            </span>
          </div>
        )}
      </article>
    </div>
  );
}
