import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, Heart, LoaderCircle, Search } from 'lucide-react';
import type { DownloadJob, HuggingFaceDetails, HuggingFaceFile, HuggingFaceModel, HuggingFaceSort } from '../../shared/types';
import { fitsMemory } from '../../shared/models';
import { compressionWords, contextWords, HUB_FILTERS, licenceWords, tagById, tagsOfHub, type HubFilter } from '../../shared/modelTags';
import { api } from '../lib/api';
import { formatBytes } from '../lib/utils';
import { ModelFacts, Tags } from './ModelTags';
import { BrandIcon } from './BrandIcon';

const SORTS: Array<[HuggingFaceSort, string]> = [
  ['trending', 'Trending'],
  ['downloads', 'Most downloaded'],
  ['likes', 'Most liked'],
  ['newest', 'Newest'],
];
const FAMILIES = ['Qwen', 'Llama', 'Gemma', 'Mistral', 'DeepSeek', 'Phi'];
/** How many sizes a model shows before "Show all" */
const SHORT = 4;
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const languages = new Intl.DisplayNames('en', { type: 'language' });

function Ring({ percent }: { percent: number }) {
  return (
    <span className="ring" role="progressbar" aria-valuenow={Math.round(percent)} aria-valuemin={0} aria-valuemax={100} style={{ '--p': percent } as React.CSSProperties}>
      {Math.round(percent)}%
    </span>
  );
}

const parameters = (billions: number) => (billions < 1 ? `${Math.round(billions * 1000)} million` : `${billions} billion`);

function languageWords(codes: string[]): string {
  const names = codes.map((code) => languages.of(code)!);
  return names.length > 5 ? `${names.slice(0, 4).join(', ')} and ${names.length - 4} more` : names.join(', ');
}

/** The sizes to choose from, the best one first. */
export function Files({
  files,
  memoryBytes,
  downloads,
  onPull,
  bestWords = 'Best for this computer',
  nameOf,
}: {
  files: HuggingFaceFile[];
  memoryBytes: number;
  downloads: DownloadJob[];
  onPull: (ref: string) => Promise<void>;
  bestWords?: string;
  /** What to call a file, when its size alone says too little */
  nameOf?: (file: HuggingFaceFile) => string;
}) {
  const [all, setAll] = useState(false);
  const fits = (file: HuggingFaceFile) => fitsMemory(file.sizeBytes, memoryBytes);
  // The largest file that leaves room for the chat gives the best answers. Nothing is gained above 8 bits.
  const best = files.findLast((file) => file.sizeBytes > 0 && fits(file) && !/F16|F32/.test(file.quant)) ?? files.findLast(fits);
  const order = [...files].sort((a, b) => Number(b === best) - Number(a === best) || Number(fits(b)) - Number(fits(a)) || b.sizeBytes - a.sizeBytes);
  const shown = all || files.length <= SHORT + 1 ? order : order.slice(0, SHORT);
  if (!files.length) return <small>It has no files that Ollama can run.</small>;
  return (
    <>
      {shown.map((file) => {
        const job = downloads.find((item) => item.state === 'downloading' && item.model === file.pullRef);
        return (
          <div key={file.pullRef}>
            <span>
              {nameOf?.(file) ?? (file.sizeBytes ? formatBytes(file.sizeBytes) : file.quant)}
              {file === best && <b>{bestWords}</b>}
              <small>{[nameOf && formatBytes(file.sizeBytes), file.quant, compressionWords(file.quant), !fits(file) && 'probably too large for this computer'].filter(Boolean).join(', ')}</small>
            </span>
            {job ? (
              <Ring percent={job.percent} />
            ) : (
              <button type="button" className={file === best ? 'btn primary' : 'btn'} onClick={() => void onPull(file.pullRef)}>
                Pull
              </button>
            )}
          </div>
        );
      })}
      {shown.length < files.length && (
        <button type="button" className="link" onClick={() => setAll(true)}>
          Show all {files.length} versions
        </button>
      )}
    </>
  );
}

function Card({
  model: listed,
  index,
  memoryBytes,
  downloads,
  onPull,
}: {
  model: HuggingFaceModel;
  index: number;
  memoryBytes: number;
  downloads: DownloadJob[];
  onPull: (ref: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState<HuggingFaceDetails>();
  const [error, setError] = useState('');
  const model = details?.model ?? listed;
  const tags = tagsOfHub(model);
  const running = downloads.find((job) => job.state === 'downloading' && job.model.toLowerCase().startsWith(`hf.co/${model.id.toLowerCase()}`));

  const toggle = async () => {
    setOpen(!open);
    if (open || details) return;
    setError('');
    try {
      const found = await api.getHuggingFaceModel(model.id);
      if (found.model && found.files) setDetails({ model: found.model, files: found.files });
      else setError(found.error ?? 'The model catalog did not answer. Try again in a minute.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  };
  return (
    <article className="hub-card" data-open={open} style={{ '--i': Math.min(index, 12) } as React.CSSProperties}>
      <button type="button" aria-expanded={open} onClick={() => void toggle()}>
        <BrandIcon of={[model.name, model.author, 'huggingface']} size={22} className="hub-badge-logo" fallback={<span className="hub-badge" aria-hidden>{model.name[0]?.toUpperCase()}</span>} />
        <span>
          <b>{model.name.replace(/-GGUF$/i, '')}</b>
          <small>{model.author}</small>
        </span>
        {running && <Ring percent={running.percent} />}
      </button>
      {!open && <Tags tags={tags} max={5} />}
      <p>
        {model.sizeB && <span title={`${parameters(model.sizeB)} parameters`}>{model.sizeB < 1 ? `${Math.round(model.sizeB * 1000)}M` : `${model.sizeB}B`}</span>}
        <span title="Downloads in the last 30 days">
          <Download /> {compact.format(model.downloads)}
        </span>
        <span title="Likes">
          <Heart /> {compact.format(model.likes)}
        </span>
        <a href={`https://huggingface.co/${model.id}`} target="_blank" rel="noreferrer" aria-label={`Open ${model.name} at its source`}>
          <ExternalLink />
        </a>
      </p>
      {open && (
        <ModelFacts
          tags={tags}
          facts={[
            ['Size', model.sizeB && `${parameters(model.sizeB)} parameters`],
            ['Reads at once', model.maxContext && contextWords(model.maxContext)],
            ['Licence', model.licence && licenceWords(model.licence)],
            [
              'Made from',
              model.madeFrom && (
                <a className="link" href={`https://huggingface.co/${model.madeFrom}`} target="_blank" rel="noreferrer">
                  {model.madeFrom}
                </a>
              ),
            ],
            ['Languages', languageWords(model.languages)],
            ['Updated', model.updatedAt && new Date(model.updatedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })],
          ]}
        />
      )}
      {open && (
        <div className="hub-files">
          {!details && !error && (
            <small>
              <LoaderCircle className="animate-spin" /> Loading sizes…
            </small>
          )}
          {error && <small role="alert">{error}</small>}
          {details && <Files files={details.files} memoryBytes={memoryBytes} downloads={downloads} onPull={onPull} />}
        </div>
      )}
    </article>
  );
}

/** Browse Hugging Face and pull models from it, without leaving the app. */
export function HuggingFaceHub({
  memoryBytes,
  downloads,
  onPull,
}: {
  memoryBytes: number;
  downloads: DownloadJob[];
  onPull: (ref: string) => Promise<void>;
}) {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<HubFilter[]>([]);
  const [sort, setSort] = useState<HuggingFaceSort>('trending');
  const [fitsOnly, setFitsOnly] = useState(false);
  const [models, setModels] = useState<HuggingFaceModel[]>();
  const [error, setError] = useState('');
  const latest = useRef(0);

  const load = useCallback(async (text: string, tags: HubFilter[], by: HuggingFaceSort, fit: boolean) => {
    const request = ++latest.current;
    setModels(undefined);
    setError('');
    let result: HuggingFaceModel[] = [];
    let failure = '';
    try {
      const data = await api.searchHuggingFace(text, { fitsOnly: fit, sort: by, tags });
      result = data.models ?? [];
      failure = data.error ?? '';
    } catch (caught) {
      failure = caught instanceof Error ? caught.message : String(caught);
    }
    // A slow answer to an earlier search must not replace a newer one.
    if (request !== latest.current) return;
    setModels(result);
    setError(/fetch failed|network|timeout/i.test(failure) ? 'The model catalog could not be reached. Check your internet connection.' : failure);
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => void load(query.trim(), picked, sort, fitsOnly), query ? 350 : 0);
    return () => clearTimeout(timer);
  }, [query, picked, sort, fitsOnly, load]);

  return (
    <div className="hub">
      <label className="hub-search">
        <Search />
        <input aria-label="Search model catalog" spellCheck={false} placeholder="Search model catalog" value={query} onChange={(event) => setQuery(event.target.value)} />
        {!models && <LoaderCircle className="animate-spin" />}
      </label>
      <div className="chips" role="group" aria-label="Kind">
        {HUB_FILTERS.map((id) => (
          <button
            key={id}
            type="button"
            data-kind={tagById(id)!.kind}
            aria-pressed={picked.includes(id)}
            onClick={() => setPicked(picked.includes(id) ? picked.filter((item) => item !== id) : [...picked, id])}
          >
            {tagById(id)!.label}
          </button>
        ))}
      </div>
      <div className="chips" role="group" aria-label="Family">
        {FAMILIES.map((family) => (
          <button key={family} type="button" aria-pressed={query === family} onClick={() => setQuery(query === family ? '' : family)}>
            {family}
          </button>
        ))}
      </div>
      {picked.length > 0 && (
        <ul className="hub-about">
          {picked.map((id) => (
            <li key={id}>
              <b>{tagById(id)!.label}:</b> {tagById(id)!.about}
            </li>
          ))}
        </ul>
      )}
      <div className="hub-filter">
        <select aria-label="Order" value={sort} onChange={(event) => setSort(event.target.value as HuggingFaceSort)}>
          {SORTS.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
        <label>
          <input type="checkbox" role="switch" checked={fitsOnly} onChange={(event) => setFitsOnly(event.target.checked)} />
          Fits this computer
        </label>
      </div>
      {error && (
        <p role="alert" className="muted">
          {error}{' '}
          <button type="button" className="link" onClick={() => void load(query.trim(), picked, sort, fitsOnly)}>
            Try again
          </button>
        </p>
      )}
      <div className="hub-grid" aria-busy={!models}>
        {models
          ? models.map((model, index) => (
              <Card key={model.id} model={model} index={index} memoryBytes={memoryBytes} downloads={downloads} onPull={onPull} />
            ))
          : Array.from({ length: 6 }, (_, index) => <div key={index} className="hub-card skeleton" />)}
      </div>
      {models?.length === 0 && !error && (
        <p className="muted">
          Nothing found. {picked.length > 1 ? 'Try fewer tags' : fitsOnly ? 'Turn off “Fits this computer” to see larger models' : 'Try a shorter name'}.
        </p>
      )}
    </div>
  );
}
