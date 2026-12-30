import { useEffect, useState, type ComponentProps } from 'react';
import type { CloudProvider, CloudProviderId, InstalledModel, Spending } from '../../shared/types';
import { noteFor } from '../../shared/modelNotes';
import { money } from '../../shared/prices';
import { api } from '../lib/api';
import { pullsApi } from '../lib/pulls';
import { BrandIcon } from './BrandIcon';
import { BrandLogo } from './BrandLogo';

const KEY_PAGES: Record<CloudProviderId, string> = {
  anthropic: 'https://platform.claude.com/settings/keys',
  openai: 'https://platform.openai.com/api-keys',
  google: 'https://aistudio.google.com/apikey',
  openrouter: 'https://openrouter.ai/settings/keys',
};

const ABOUT: Record<CloudProviderId, string> = {
  anthropic: 'From Anthropic',
  openai: 'From OpenAI',
  google: 'From Google',
  openrouter: 'Hundreds of models from many companies, with one key',
};

function Provider({
  provider,
  models,
  blocked,
  onChange,
}: {
  provider: CloudProvider;
  models: InstalledModel[];
  blocked: boolean;
  onChange: (providers: CloudProvider[]) => Promise<void>;
}) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (work: () => Promise<CloudProvider[]>) => {
    setBusy(true);
    setError('');
    try {
      await onChange(await work());
      setKey('');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="cloud-card" data-provider={provider.id} data-connected={Boolean(provider.keyEnding)}>
      <header>
        <span className="brand-tile"><BrandIcon of={[provider.id, provider.name]} size={20} fallback={<i data-cloud={provider.id} />} /></span>
        <b>{provider.name}</b>
        <small>{provider.keyEnding ? `Connected, key ending ${provider.keyEnding}` : ABOUT[provider.id]}</small>
      </header>
      {provider.keyEnding ? (
        <>
          <p>{blocked ? 'Outside connections are blocked in Settings, so these models are hidden.' : `${models.length} models are ready in the model picker.`}</p>
          {!blocked && (
            <ul>
              {models.slice(0, 5).map((model) => (
                <li key={model.name} className="like">
                  <BrandIcon of={[model.name, model.label]} size={15} /> <b>{model.label ?? model.name}</b> {noteFor(model.name)?.about}
                </li>
              ))}
            </ul>
          )}
          {provider.error && <p role="alert">{provider.error}</p>}
          <button type="button" className="btn" disabled={busy} onClick={() => void run(() => api.removeProviderKey(provider.id))}>
            Remove key
          </button>
        </>
      ) : (
        <form
          className="stack-form"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => api.setProviderKey(provider.id, key.trim()));
          }}
        >
          <label>
            API key
            <input type="password" autoComplete="off" spellCheck={false} required value={key} onChange={(event) => setKey(event.target.value)} />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="form-actions">
            <button className="btn primary" disabled={busy || !key.trim()}>
              {busy ? 'Checking…' : 'Connect'}
            </button>
            <a className="btn quiet" href={KEY_PAGES[provider.id]} target="_blank" rel="noreferrer">
              Get a key
            </a>
          </div>
        </form>
      )}
    </section>
  );
}

/** What cloud models cost, and where they have to stop. */
function Limits({ day, month, onSave }: { day: number; month: number; onSave: (limits: { dailyLimit: number; monthlyLimit: number }) => Promise<void> }) {
  const [spent, setSpent] = useState<Spending>();
  const [today, setToday] = useState(day ? String(day) : '');
  const [whole, setWhole] = useState(month ? String(month) : '');
  const [error, setError] = useState('');
  useEffect(() => void pullsApi.spending().then(setSpent, () => {}), []);
  const wanted = { dailyLimit: Number(today || 0), monthlyLimit: Number(whole || 0) };
  const field = (label: string, value: string, set: (value: string) => void) => (
    <label>
      {label}
      <input type="number" min="0" max="10000" step="0.01" placeholder="No limit" value={value} onChange={(event) => set(event.target.value)} />
    </label>
  );
  return (
    <form
      className="stack-form monthly-limit"
      onSubmit={(event) => {
        event.preventDefault();
        setError('');
        onSave(wanted).catch((failure) => setError(failure instanceof Error ? failure.message : String(failure)));
      }}
    >
      <div>
        {field('US dollars a day', today, setToday)}
        {field('US dollars a month', whole, setWhole)}
        <button className="btn" disabled={wanted.dailyLimit === day && wanted.monthlyLimit === month}>
          Save limits
        </button>
      </div>
      <small>
        {spent && (spent.cost ? `About ${money(spent.today)} spent today and ${money(spent.cost)} this month, from the companies’ list prices. ` : 'Nothing spent this month. ')}
        At a limit, cloud model requests pause automatically. One answer can go a little over.
      </small>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

/** Connects cloud models with the person's own keys. */
export function CloudModels({
  models,
  blocked,
  onRefresh,
  limits,
  onLimits,
}: {
  models: InstalledModel[];
  blocked: boolean;
  onRefresh: () => Promise<void>;
  limits: { day: number; month: number };
  onLimits: ComponentProps<typeof Limits>['onSave'];
}) {
  const [providers, setProviders] = useState<CloudProvider[]>([]);
  useEffect(() => {
    void api.getProviders().then(setProviders, () => {});
  }, []);
  return (
    <div className="cloud">
      <p className="muted">
        These models run on the provider’s servers. They receive your messages, attached files, and saved memory context, and bill your account for each
        answer. A Claude, ChatGPT or Gemini subscription doesn’t include API usage. Your key stays stored locally on this computer.
      </p>
      {providers.map((provider) => (
        <Provider
          key={provider.id}
          provider={provider}
          models={models.filter((model) => model.cloud === provider.id)}
          blocked={blocked}
          onChange={async (next) => {
            setProviders(next);
            await onRefresh();
          }}
        />
      ))}
      <Limits {...limits} onSave={onLimits} />
    </div>
  );
}
