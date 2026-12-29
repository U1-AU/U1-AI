import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Cpu, HardDrive, Laptop, Mic, Server, TriangleAlert } from 'lucide-react';
import type { AppSettings, SetupReport } from '../../shared/types';
import { api } from '../lib/api';
import { Halo } from './Halo';
import { ProgressBar } from './ProgressBar';
import { modelTags, tagsOfCatalog } from '../../shared/modelTags';
import { Tags } from './ModelTags';
import { WhatItIsLike } from './WhatItIsLike';

const CLOUD = 'cloud';
/** Free storage to keep after a download */
const SPARE_GB = 5;

interface Props {
  verifyInstalled: boolean;
  /** `model` is one to use or, if `download` is set, one to get first. Without a model, the person skipped. */
  onFinish: (choice: { settings: Partial<AppSettings>; download?: string; cloud?: boolean }) => Promise<void>;
}

function Finding({ icon: Icon, title, warn, order, children }: { icon: typeof Cpu; title: string; warn?: boolean; order: number; children: React.ReactNode }) {
  return (
    <motion.li data-warn={warn} initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: order * 0.16, duration: 0.35 }}>
      <Icon className="kind" />
      <span>
        <b>{title}</b>
        <small>{children}</small>
      </span>
      {warn ? <TriangleAlert aria-label="Needs attention" /> : <Check aria-label="Good" />}
    </motion.li>
  );
}

/** The first start: U1 looks at the computer, sets itself up for it, and suggests a model. */
export function Setup({ onFinish, verifyInstalled }: Props) {
  const [report, setReport] = useState<SetupReport | null>(null);
  const [choice, setChoice] = useState('');
  const [daily, setDaily] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const look = useCallback(async () => {
    try {
      const found = await api.getSetup();
      setReport(found);
      setError('');
      setChoice((now) => {
        if (now && (now === CLOUD || found.installed.includes(now) || now === found.best.id || now === found.quicker?.id)) return now;
        const roomy = found.computer.freeGb >= found.best.sizeGb + SPARE_GB;
        return found.installed.includes(found.best.id) ? found.best.id : (found.installed[0] ?? (roomy || !found.quicker ? found.best.id : found.quicker.id));
      });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }, []);
  useEffect(() => void look(), [look]);
  // Notice by itself when Ollama has been installed or opened.
  const waiting = report !== null && report.ollama !== 'running';
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => void look(), 3000);
    return () => window.clearInterval(timer);
  }, [waiting, look]);

  const finish = async (skip: boolean) => {
    setBusy(true);
    setError('');
    const local = !skip && choice !== CLOUD;
    try {
      const installed = local && report?.installed.includes(choice);
      if (installed && verifyInstalled) await api.probeSetupModel(choice);
      await onFinish({
        settings: { setupDone: true, dailyChecks: daily && !skip, ...(report && { maxParallelTurns: report.parallel }), ...(installed && { defaultModel: choice }) },
        download: local && !installed ? choice : undefined,
        cloud: !skip && choice === CLOUD,
      });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setBusy(false);
    }
  };
  const openOllama = () => void api.openOllama().catch((failure: Error) => setError(failure.message));

  if (!report) {
    return (
      <div className="first-start" role="dialog" aria-label="Set up U1">
        <Halo mood="thinking" />
        <h1>Looking at this computer</h1>
        {error ? <p role="alert">{error}</p> : <ProgressBar label="Looking at this computer" />}
      </div>
    );
  }
  const { computer, ollama, installed, best, quicker } = report;
  const suggested = [best, quicker].filter((model) => model !== undefined);
  const picked = suggested.find((model) => model.id === choice);
  const downloads = Boolean(picked && !installed.includes(picked.id));
  const tooFull = downloads && computer.freeGb < picked!.sizeGb + SPARE_GB;
  const blocked = choice !== CLOUD && (ollama !== 'running' || tooFull);

  return (
    <div className="first-start custom-scroll" role="dialog" aria-label="Set up U1">
      <div className="first-start-page">
        <Halo />
        <h1>Ready for this computer</h1>
        <div className="first-start-columns">
          <section>
            <h2>Environment check</h2>
            <ul>
              <Finding icon={Laptop} title={computer.name} order={0}>
                {computer.chip}, {computer.memoryGb} GB of memory
              </Finding>
              <Finding icon={Cpu} title={computer.fast ? 'Runs models on its graphics chip' : 'Runs models on its processor'} order={1}>
                {computer.fast ? 'Larger models answer quickly here.' : 'Suggested models stay responsive without a dedicated GPU.'}
              </Finding>
              <Finding icon={HardDrive} title={`${computer.freeGb} GB of storage free`} warn={tooFull} order={2}>
                {tooFull ? `${picked!.id} needs ${picked!.sizeGb} GB, and some room to spare.` : 'Enough for the model you picked.'}
              </Finding>
              <Finding icon={Server} title={{ running: 'Ollama is running', stopped: 'Ollama is not open', missing: 'Ollama is not installed' }[ollama]} warn={ollama !== 'running'} order={3}>
                {ollama === 'running' && 'It runs local models directly on this computer.'}
                {ollama === 'stopped' &&
                  (report.canOpenOllama ? (
                    <button type="button" className="link" onClick={openOllama}>
                      Open Ollama
                    </button>
                  ) : (
                    <>
                      Run <code>ollama serve</code> in a terminal — detected automatically.
                    </>
                  ))}
                {ollama === 'missing' && (
                  <>
                    <a className="link" href="https://ollama.com/download" target="_blank" rel="noreferrer">
                      Download the free Ollama app
                    </a>{' '}
                    and open it — detected automatically.
                  </>
                )}
              </Finding>
              <Finding icon={Mic} title={report.voice ? 'Voice chat is ready' : 'Voice readout is ready'} order={4}>
                {report.voice ? 'Your speech stays on this computer.' : 'Add whisper-cli and ffmpeg later to enable local dictation.'}
              </Finding>
            </ul>
          </section>

          <section>
            <h2>Pick a model to start with</h2>
            <div role="radiogroup" aria-label="Model">
              {suggested.map((model) => (
                <label key={model.id} data-checked={choice === model.id}>
                  <input type="radio" name="model" checked={choice === model.id} onChange={() => setChoice(model.id)} />
                  <span>
                    <b>{model.id}</b> <em>{model === best ? 'Best fit' : 'Answers sooner'}</em>
                    <small>{installed.includes(model.id) ? 'Already on this computer' : `${model.sizeGb} GB download`}</small>
                    <Tags tags={tagsOfCatalog(model)} />
                    {choice === model.id && <WhatItIsLike model={model.id} />}
                  </span>
                </label>
              ))}
              {installed
                .filter((name) => !suggested.some((model) => model.id === name))
                .slice(0, 3)
                .map((name) => (
                  <label key={name} data-checked={choice === name}>
                    <input type="radio" name="model" checked={choice === name} onChange={() => setChoice(name)} />
                    <span>
                      <b>{name}</b>
                      <small>Already on this computer</small>
                      <Tags tags={modelTags({ name })} />
                    </span>
                  </label>
                ))}
              <label data-checked={choice === CLOUD}>
                <input type="radio" name="model" checked={choice === CLOUD} onChange={() => setChoice(CLOUD)} />
                <span>
                  <b>Claude or ChatGPT</b>
                  <small>Uses your own API key. Messages go to Anthropic or OpenAI, and they charge you for use.</small>
                </span>
              </label>
            </div>
          </section>
        </div>
        <label className="first-start-daily">
          <input type="checkbox" checked={daily} onChange={(event) => setDaily(event.target.checked)} />
          <span>
            Check for updates and security problems once a day
            <small>U1 tells you what it found and changes nothing until you say yes.</small>
          </span>
        </label>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" className="btn primary" disabled={busy || blocked} onClick={() => void finish(false)}>
            {choice === CLOUD ? 'Continue to add a key' : downloads ? `Download ${choice}` : verifyInstalled ? (busy ? 'Checking model…' : 'Check and start') : 'Start'}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => void finish(true)}>
            Skip
          </button>
        </footer>
      </div>
    </div>
  );
}
