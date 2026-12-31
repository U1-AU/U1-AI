import { useEffect, useState } from 'react';
import { BarChart3, Check, FlaskConical, LoaderCircle, X } from 'lucide-react';
import type { InstalledModel, ModelPerformanceStat } from '../../shared/types';
import { searchesOnly, tagsOfInstalled } from '../../shared/modelTags';
import { getModelStats } from '../lib/local';
import { pullsApi } from '../lib/pulls';
import { formatDuration } from '../lib/utils';
import { Panel } from '../ui';
import { BrandIcon } from './BrandIcon';
import { errorText } from './catalog/discover';

type Toast = (message: string, kind?: 'info' | 'success' | 'error') => void;

const share = (good = 0, bad = 0) => (good + bad ? `${good} of ${good + bad}` : 'No data');

/** Tests a model on a small job with real files. U1 checks the files, not what the model says. */
function JobTest({ models, stats, onStats, onToast }: { models: InstalledModel[]; stats: ModelPerformanceStat[]; onStats: (stats: ModelPerformanceStat[]) => void; onToast: Toast }) {
  const local = models.filter((model) => !model.cloud && !searchesOnly(tagsOfInstalled(model)));
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const model = choice || local[0]?.name;
  if (!model) return null;
  const trial = stats.find((item) => item.model === model)?.trial;
  const done = trial?.parts.filter((part) => part.done).length ?? 0;
  const run = async () => {
    setBusy(true);
    try {
      onStats((await pullsApi.trial(model)).modelStats);
    } catch (error) {
      onToast(errorText(error), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel className="cat-job" title="Can it do a job?" icon={FlaskConical} live={busy}>
      <p className="cat-panel-text">The model changes a file, adds up some numbers and makes a new file. U1 then checks the files itself.</p>
      <div className="cat-job-run">
        <select className="cat-select" aria-label="Model to test" value={model} disabled={busy} onChange={(event) => setChoice(event.target.value)}>
          {local.map((item) => (
            <option key={item.name}>{item.name}</option>
          ))}
        </select>
        <button type="button" className={busy ? 'btn' : 'btn primary'} onClick={() => (busy ? void pullsApi.stopTrial(model) : void run())}>
          {busy && <LoaderCircle className="cat-spin" />}
          {busy ? 'Stop' : trial ? 'Test again' : 'Test it'}
        </button>
      </div>
      <div role="status" className="cat-job-result">
        {busy && <p>Working. This can take a few minutes on a large model.</p>}
        {!busy && trial && (
          <>
            <p>
              <b>{done === trial.parts.length ? 'It did the whole job' : done ? 'It did part of the job' : 'It could not do the job'}</b> in {formatDuration(trial.durationMs)}, with {trial.steps}{' '}
              {trial.steps === 1 ? 'action' : 'actions'}.
            </p>
            <ul className="cat-job-parts">
              {trial.parts.map((part) => (
                <li key={part.name} data-done={part.done}>
                  {part.done ? <Check aria-hidden="true" /> : <X aria-hidden="true" />}
                  {part.name}: {part.done ? 'yes' : 'no'}
                </li>
              ))}
            </ul>
            {trial.error && <p role="alert">{trial.error}</p>}
          </>
        )}
      </div>
    </Panel>
  );
}

/** What each model has done on this computer. These are counts, not estimates. */
export function ModelScores({ models, onToast }: { models: InstalledModel[]; onToast: Toast }) {
  const [stats, setStats] = useState<ModelPerformanceStat[]>([]);
  useEffect(() => void getModelStats().then(setStats, () => {}), []);
  const used = stats.filter((item) => item.turns > 0).sort((a, b) => b.turns - a.turns);
  return (
    <div className="cat-scores">
      <JobTest models={models} stats={stats} onStats={setStats} onToast={onToast} />
      <Panel className="cat-measured" title="Measured on this computer" icon={BarChart3}>
        {used.length ? (
          <div className="cat-table-wrap custom-scroll">
            <table className="cat-table" data-dense>
              <thead>
                <tr>
                  <th scope="col">Model</th>
                  <th scope="col" title="Edits you approved, out of all edits you decided on">
                    Edits kept
                  </th>
                  <th scope="col" title="Test runs that passed after the model changed files">
                    Tests passed
                  </th>
                  <th scope="col">Races won</th>
                  <th scope="col">Tokens a second</th>
                </tr>
              </thead>
              <tbody>
                {used.slice(0, 12).map((item) => (
                  <tr key={item.model}>
                    <th scope="row" title={`${item.model}, ${item.turns} answers`}>
                      <span className="cat-table-name">
                        <BrandIcon of={item.model} size={15} />
                        {item.model}
                      </span>
                    </th>
                    <td className="num">{share(item.editsKept, item.editsRejected)}</td>
                    <td className="num">{share(item.testsPassed, item.testsFailed)}</td>
                    <td className="num">{share(item.racesWon, item.racesLost)}</td>
                    <td className="num">{item.avgTokPerSec || 'No data'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="cat-panel-text">Use a model for a while, or race two in Code, and its results appear here.</p>
        )}
      </Panel>
    </div>
  );
}
