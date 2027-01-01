import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { DownloadJob } from '../../../../shared/types';
import type { ModelOption } from '../../../../shared/pulls';
import { pullsApi } from '../../../lib/pulls';
import type { Library } from '../../../lib/useLibrary';
import { Panel } from '../../../ui';
import { Files } from '../../HuggingFaceHub';
import { RecommendedModels } from '../../RecommendedModels';
import { errorText } from '../discover';
import { LogoTile, Note, SearchField, Section } from '../parts';

/** Every version of one model on ollama.com. */
function Versions({ model, memoryBytes, downloads, pull }: { model: string; memoryBytes: number; downloads: DownloadJob[]; pull: (model: string) => Promise<void> }) {
  const [options, setOptions] = useState<ModelOption[]>();
  const [error, setError] = useState('');
  const [everything, setEverything] = useState(false);
  useEffect(() => {
    let alive = true;
    setOptions(undefined);
    setError('');
    pullsApi.modelOptions(model).then(
      (found) => alive && setOptions(found),
      (failure) => alive && setError(errorText(failure)),
    );
    return () => {
      alive = false;
    };
  }, [model]);
  // The plain names are the maker's own choice of compression for each size.
  const plain = options?.filter((option) => !option.quant) ?? [];
  const others = (options?.length ?? 0) - plain.length;
  const listed = (everything || !plain.length ? (options ?? []) : plain).sort((a, b) => a.sizeBytes - b.sizeBytes);
  return (
    <>
      {error && <Note alert>{error}</Note>}
      {!options && !error && <Note>Looking up the versions…</Note>}
      {options && (
        <Files
          files={listed.map((option) => ({ pullRef: option.name, sizeBytes: option.sizeBytes, quant: option.quant ?? '' }))}
          nameOf={(file) => file.pullRef.slice(file.pullRef.indexOf(':') + 1)}
          bestWords="Largest that fits"
          memoryBytes={memoryBytes}
          downloads={downloads}
          onPull={pull}
        />
      )}
      {plain.length > 0 && others > 0 && !everything && (
        <button type="button" className="link" onClick={() => setEverything(true)}>
          Also show {others} other compressions
        </button>
      )}
    </>
  );
}

/** Any model by its name, with every version of it to choose from, and the picks for this computer. */
export function AnyModel({ library, pull }: { library: Library; pull: (model: string) => Promise<void> }) {
  const [name, setName] = useState('');
  const [open, setOpen] = useState('');
  const memoryBytes = library.hardware?.totalRamBytes ?? 16 * 1024 ** 3;
  const typed = name.trim();
  const page = typed.match(/^(?:https?:\/\/)?(?:hf\.co|huggingface\.co)\/([^/\s]+\/[^/\s?#]+)/);
  const exact = Boolean(page) || typed.includes(':');
  return (
    <>
      <Section title="Any model by name" note="Type a name from ollama.com to see every version of it, or a full name with a version to get it at once.">
        <SearchField
          label="Model name"
          placeholder="Such as qwen3.5 or qwen3.5:9b"
          value={name}
          onChange={setName}
          onSubmit={() => {
            if (!typed) return;
            // Without a version there is something to choose.
            if (exact) void pull(page && !/^https?:/i.test(typed) ? `https://${typed}` : typed).then(() => setName(''));
            else setOpen(typed);
          }}
        >
          <button className="btn primary" disabled={!typed}>
            {exact || !typed ? 'Get' : 'See versions'}
          </button>
        </SearchField>
        {open && (
          <Panel
            className="cat-versions"
            title={
              <span className="cat-versions-title">
                <LogoTile of={[open]} size="s" /> {open}
              </span>
            }
            action={
              <button type="button" className="cat-icon-btn" aria-label="Close the versions" onClick={() => setOpen('')}>
                <X />
              </button>
            }
          >
            <Versions model={open} memoryBytes={memoryBytes} downloads={library.downloads} pull={pull} />
          </Panel>
        )}
      </Section>
      {library.hardware && <RecommendedModels computer={library.hardware.computer} installed={library.models.map((model) => model.name)} downloads={library.downloads} onPull={pull} />}
    </>
  );
}
