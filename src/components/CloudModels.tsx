import { useEffect, useState, type ComponentProps } from 'react';
import { motion } from 'framer-motion';
import { ExternalLink, KeyRound, ShieldCheck, Wallet } from 'lucide-react';
import type { CloudProvider, CloudProviderId, InstalledModel, Spending } from '../../shared/types';
import { displayModelName } from '../../shared/models';
import { noteFor } from '../../shared/modelNotes';
import { money } from '../../shared/prices';
import { api } from '../lib/api';
import { pullsApi } from '../lib/pulls';
import { Badge, Panel } from '../ui';
import { BrandIcon } from './BrandIcon';
import { errorText } from './catalog/discover';
import { LogoTile, Note } from './catalog/parts';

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
  openrouter: 'Optional cloud connection · free and paid models',
};

export function Provider({ provider, index, models, blocked, onChange }: { provider: CloudProvider; index: number; models: InstalledModel[]; blocked: boolean; onChange: (providers: CloudProvider[]) => Promise<void> }) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const connected = Boolean(provider.keyEnding);
  const [authorization,setAuthorization] = useState<{id:string;url:string}>();
  useEffect(() => {
    if (!authorization) return;
    let stopped = false;
    let checking = false;
    const check = async () => {
      if (checking || stopped) return;
      checking = true;
      try {
        const status = await api.openRouterAuthorizationStatus(authorization.id);
        if (stopped) return;
        if (status === 'connected') { stopped = true; setAuthorization(undefined); await onChange(await api.getProviders()); }
        else if (status === 'failed' || status === 'cancelled') { stopped = true; setAuthorization(undefined); setError('Authorization did not finish. You can try again.'); }
      } catch { if (!stopped) setError('Unable to check authorization yet.'); }
      finally { checking = false; }
    };
    const timer = window.setInterval(() => void check(), 1000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [authorization]);
  const run = async (work: () => Promise<CloudProvider[]>) => {
    setBusy(true);
    setError('');
    try {
      await onChange(await work());
      setKey('');
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <motion.section
      className="cat-provider ui-panel"
      data-provider={provider.id}
      data-connected={connected}
      aria-label={provider.name}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 440, damping: 34, delay: index * 0.05 }}
    >
      <header className="cat-provider-head">
        <LogoTile of={[provider.id, provider.name]} size="xl" />
        <span>
          <b>{provider.name}</b>
          <small>{connected ? `Key ending ${provider.keyEnding}` : ABOUT[provider.id]}</small>
        </span>
        {connected && (
          <Badge tone={provider.error ? 'bad' : 'aqua'} dot>
            {provider.error ? 'Needs a look' : 'Connected'}
          </Badge>
        )}
      </header>
      {connected ? (
        <>
          <p className="cat-panel-text">{blocked ? 'Outside connections are blocked in Settings, so these models are hidden.' : `${models.length} models are ready in the model picker.`}</p>
          {!blocked && models.length > 0 && (
            <ul className="cat-provider-models">
              {models.slice(0, 5).map((model) => (
                <li key={model.name}>
                  <BrandIcon of={[model.name, model.label]} size={15} />
                  <b>{displayModelName(model)}</b>
                  {model.usageCost && <Badge tone={model.usageCost === 'free' ? 'aqua' : 'neutral'}>{model.usageCost === 'free' ? 'Free inference' : model.usageCost === 'paid' ? 'Paid' : model.usageCost === 'zero-listed' ? '$0 listed' : 'Price unknown'}</Badge>}
                  {noteFor(model.name)?.about && <small>{noteFor(model.name)?.about}</small>}
                </li>
              ))}
            </ul>
          )}
          {provider.error && <Note alert>{provider.error}</Note>}
          {error && <Note alert>{error}</Note>}
          <div className="cat-form-actions">
            <button type="button" className="btn quiet danger" disabled={busy} onClick={() => void run(() => api.removeProviderKey(provider.id))}>
              Remove key
            </button>
          </div>
        </>
      ) : (
        <form
          className="cat-form"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => api.setProviderKey(provider.id, key.trim()));
          }}
        >
          {provider.id === 'openrouter' && (
            <div className="cat-form-actions">
              {authorization ? <>
                <a className="btn primary" href={authorization.url} target="_blank" rel="noreferrer">Authorize in OpenRouter <ExternalLink /></a>
                <button type="button" className="btn quiet" onClick={() => { void api.cancelOpenRouterAuthorization(authorization.id); setAuthorization(undefined); }}>Cancel</button>
                <small>After you approve, U1 configures the connection automatically.</small>
              </> : <button type="button" className="btn primary" disabled={busy || blocked} onClick={async () => {
                setBusy(true); setError('');
                try { setAuthorization(await api.startOpenRouterAuthorization()); }
                catch (failure) { setError(errorText(failure)); }
                finally { setBusy(false); }
              }}>Sign in with OpenRouter</button>}
            </div>
          )}
          {provider.id === 'openrouter' && <small>Free variants are rate-limited. Paid models are optional. Your personal key is stored locally, not bundled.</small>}
          <label>
            API key
            <span className="cat-key-field">
              <KeyRound aria-hidden="true" />
              <input className="cat-field" type="password" autoComplete="off" spellCheck={false} required value={key} onChange={(event) => setKey(event.target.value)} />
            </span>
          </label>
          {error && <Note alert>{error}</Note>}
          <div className="cat-form-actions">
            <button className="btn primary" disabled={busy || !key.trim()}>
              {busy ? 'Checking…' : 'Connect'}
            </button>
            <a className="btn quiet" href={KEY_PAGES[provider.id]} target="_blank" rel="noreferrer">
              Get a key <ExternalLink />
            </a>
          </div>
        </form>
      )}
    </motion.section>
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
      <span className="cat-money-field">
        <span aria-hidden="true">$</span>
        <input className="cat-field num" type="number" min="0" max="10000" step="0.01" placeholder="No limit" value={value} onChange={(event) => set(event.target.value)} />
      </span>
    </label>
  );
  return (
    <Panel className="cat-limits" title="Spending limits" icon={Wallet}>
      {spent && (
        <dl className="cat-spent">
          <div>
            <dt>Today</dt>
            <dd className="num">{money(spent.today)}</dd>
          </div>
          <div>
            <dt>This month</dt>
            <dd className="num">{money(spent.cost)}</dd>
          </div>
        </dl>
      )}
      <form
        className="cat-form"
        onSubmit={(event) => {
          event.preventDefault();
          setError('');
          onSave(wanted).catch((failure) => setError(errorText(failure)));
        }}
      >
        <div className="cat-form-pair">
          {field('US dollars a day', today, setToday)}
          {field('US dollars a month', whole, setWhole)}
        </div>
        <small>
          {spent && (spent.cost ? 'Worked out from the companies’ list prices. ' : 'Nothing spent this month. ')}
          At a limit, cloud model requests pause automatically. One answer can go a little over.
        </small>
        {error && <Note alert>{error}</Note>}
        <div className="cat-form-actions">
          <button className="btn" disabled={wanted.dailyLimit === day && wanted.monthlyLimit === month}>
            Save limits
          </button>
        </div>
      </form>
    </Panel>
  );
}

/** Connects cloud models with the person's own keys. */
export function CloudModels({
  models,
  blocked,
  onRefresh,
  limits,
  onLimits, allowPaid, onPaidChange, onOpenRouter,
}: {
  allowPaid:boolean;
  onOpenRouter:()=>void;
  onPaidChange:(enabled:boolean)=>Promise<void>;
  models: InstalledModel[];
  blocked: boolean;
  onRefresh: () => Promise<void>;
  limits: { day: number; month: number };
  onLimits: ComponentProps<typeof Limits>['onSave'];
}) {
  const [providers, setProviders] = useState<CloudProvider[]>([]);
  const [confirmPaid,setConfirmPaid]=useState(false);
  const [policyError,setPolicyError]=useState('');
  useEffect(() => {
    void api.getProviders().then(setProviders, () => {});
  }, []);
  return (
    <div className="cat-cloud">
      <div className="cat-callout">
        <ShieldCheck aria-hidden="true" />
        <p>
          These models run on the provider’s servers. They receive your permitted messages, attached files, and saved memory context. Some models have free inference subject to limits; paid models bill your account. A Claude, ChatGPT or Gemini
          subscription doesn’t include API usage. Your key stays stored locally on this computer.
        </p>
      </div>
      <Panel title="Model spending" action={<Badge tone={allowPaid?'ember':'aqua'}>{allowPaid?'Paid enabled':'Free only'}</Badge>}>
        <p className="cat-panel-text">Local and verified free OpenRouter models are the default. Connecting a key does not authorize paid inference. A personal subscription is not the same as API credits.</p>
        {!allowPaid && confirmPaid && <Note alert>Paid requests can bill your API account. Enable this only if you accept those charges. This is not required to use U1.</Note>}
        <button className="btn" type="button" onClick={async()=>{try{setPolicyError('');if(!allowPaid&&!confirmPaid){setConfirmPaid(true);return;}await onPaidChange(!allowPaid);setConfirmPaid(false);}catch(e){setPolicyError(errorText(e));}}}>{allowPaid?'Return to free-only mode':confirmPaid?'Confirm paid model access':'Enable optional paid models'}</button>
        {confirmPaid&&!allowPaid&&<button type="button" className="btn quiet" onClick={()=>setConfirmPaid(false)}>Cancel</button>}
        {policyError&&<Note alert>{policyError}</Note>}
      </Panel>
      <button className="btn" type="button" onClick={onOpenRouter}>Configure built-in OpenRouter models</button>
      <div className="cat-providers">
        {providers.filter(provider=>provider.id!=='openrouter').map((provider, index) => (
          <Provider
            key={provider.id}
            index={index}
            provider={provider}
            models={models.filter((model) => model.cloud === provider.id)}
            blocked={blocked}
            onChange={async (next) => {
              setProviders(next);
              await onRefresh();
            }}
          />
        ))}
      </div>
      <Limits {...limits} onSave={onLimits} />
    </div>
  );
}
