import { useEffect, useState } from 'react';
import type { InstalledModel, ModelPerformanceStat } from '../../shared/types';
import { searchesOnly, tagsOfInstalled } from '../../shared/modelTags';
import { getModelStats } from '../lib/local';
import { pullsApi } from '../lib/pulls';
import { formatDuration } from '../lib/utils';

const share = (good = 0, bad = 0) => (good + bad ? `${good} of ${good + bad}` : 'No data');

/** Tests a model on a small job with real files. U1 checks the files, not what the model says. */
function JobTest({ models, stats, onStats, onToast }: { models: InstalledModel[]; stats: ModelPerformanceStat[]; onStats: (stats: ModelPerformanceStat[]) => void; onToast: (message: string, kind?: 'info' | 'success' | 'error') => void }) {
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
      onToast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="job-test">
      <h3>Can it do a job?</h3>
      <p>The model changes a file, adds up some numbers and makes a new file. U1 then checks the files itself.</p>
      <div>
        <select aria-label="Model to test" value={model} disabled={busy} onChange={(event) => setChoice(event.target.value)}>
          {local.map((item) => (
            <option key={item.name}>{item.name}</option>
          ))}
        </select>
        <button type="button" className="btn" onClick={() => (busy ? void pullsApi.stopTrial(model) : void run())}>
          {busy ? 'Stop' : trial ? 'Test again' : 'Test it'}
        </button>
      </div>
      <div role="status">
        {busy && <p>Working. This can take a few minutes on a large model.</p>}
        {!busy && trial && (
          <>
            <p>
              <b>{done === trial.parts.length ? 'It did the whole job' : done ? 'It did part of the job' : 'It could not do the job'}</b> in {formatDuration(trial.durationMs)}, with {trial.steps}{' '}
              {trial.steps === 1 ? 'action' : 'actions'}.
            </p>
            <ul>
              {trial.parts.map((part) => (
                <li key={part.name} data-done={part.done}>
                  {part.name}: {part.done ? 'yes' : 'no'}
                </li>
              ))}
            </ul>
            {trial.error && <p role="alert">{trial.error}</p>}
          </>
        )}
      </div>
    </div>
  );
}

/** What each model has done on this computer. These are counts, not estimates. */
export function ModelScores({ models, onToast }: { models: InstalledModel[]; onToast: (message: string, kind?: 'info' | 'success' | 'error') => void }) {
  const [stats, setStats] = useState<ModelPerformanceStat[]>([]);
  useEffect(() => void getModelStats().then(setStats, () => {}), []);
  const used = stats.filter((item) => item.turns > 0).sort((a, b) => b.turns - a.turns);
  return (
    <section className="scores">
      <JobTest models={models} stats={stats} onStats={setStats} onToast={onToast} />
      <h3>Measured on this computer</h3>
      {used.length ? (
        <table>
          <thead>
            <tr>
              <th>Model</th>
              <th title="Edits you approved, out of all edits you decided on">Edits kept</th>
              <th title="Test runs that passed after the model changed files">Tests passed</th>
              <th>Races won</th>
              <th>Tokens/s</th>
            </tr>
          </thead>
          <tbody>
            {used.slice(0, 12).map((item) => (
              <tr key={item.model}>
                <th scope="row" title={`${item.model}, ${item.turns} answers`}>
                  {item.model}
                </th>
                <td>{share(item.editsKept, item.editsRejected)}</td>
                <td>{share(item.testsPassed, item.testsFailed)}</td>
                <td>{share(item.racesWon, item.racesLost)}</td>
                <td>{item.avgTokPerSec || 'No data'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>Use a model for a while, or race two in Code, and its results appear here.</p>
      )}
    </section>
  );
}
