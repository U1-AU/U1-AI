import { lazy, Suspense, useCallback, useState } from 'react';
import { Boxes, Cloud, Download, GitCompare, HardDrive, PackagePlus, Network } from 'lucide-react';
import type { AppSettings } from '../../shared/types';
import { api } from '../lib/api';
import type { Library } from '../lib/useLibrary';
import { ComputerCheck } from './ComputerCheck';
import { CatalogFrame, Note } from './catalog/parts';
import { errorText } from './catalog/discover';
import { Downloads } from './catalog/models/Downloads';
import { Yours } from './catalog/models/Yours';
import { CompatibilityPacks } from './catalog/models/CompatibilityPacks';
import { AnyModel } from './catalog/models/AnyModel';

const OpenRouterModels = lazy(() => import('./OpenRouterModels').then(m=>({default:m.OpenRouterModels})));
const CloudModels = lazy(() => import('./CloudModels').then((m) => ({ default: m.CloudModels })));
const UnifiedPullModels = lazy(() => import('./UnifiedPullModels').then((m) => ({ default: m.UnifiedPullModels })));
const ModelComparisonView = lazy(() => import('./ModelComparisonView').then((m) => ({ default: m.ModelComparisonView })));
const ModelSourcesView = lazy(() => import('./ModelSourcesView').then((m) => ({ default: m.ModelSourcesView })));

const TABS = [
  { id: 'yours', label: 'On this computer', icon: HardDrive },
  { id: 'suggested', label: 'Get models', icon: Download },
  { id: 'compare', label: 'Compare', icon: GitCompare },
  { id: 'more', label: 'More sources', icon: Boxes },
  { id: 'openrouter', label: 'OpenRouter', icon: Network },
  { id: 'cloud', label: 'Cloud', icon: Cloud },
  { id: 'packs', label: 'Compatibility packs', icon: PackagePlus, Network },
] as const;

type TabId = (typeof TABS)[number]['id'];
type Toast = (message: string, kind?: 'info' | 'success' | 'error') => void;

interface Props {
  library: Library;
  firstTab?: TabId | 'hub';
  settings: AppSettings;
  activeModel: string;
  diskFreeBytes?: number;
  onSelectModel: (name: string) => void;
  onCompare: () => void;
  onUpdate: (patch: Partial<AppSettings>) => Promise<void>;
  onToast: Toast;
  onOpenPacksSection:(tab:'skills'|'connectors') => void;
}

/** Pick, download and compare the models on this computer, and connect cloud ones. */
export function ModelsPanel({ library, firstTab, settings, activeModel, diskFreeBytes, onSelectModel, onCompare, onUpdate, onToast, onOpenPacksSection }: Props) {
  const { downloads, modelUpdates, refreshModels, setDownloads, setModelUpdates } = library;
  const models = library.models.filter((model) => !model.cloud);
  const [tab, setTab] = useState<TabId>(firstTab === 'hub' ? 'suggested' : (firstTab ?? (models.length ? 'yours' : 'suggested')));
  const [compareIds, setCompareIds] = useState<string[] | undefined>(undefined);
  const memoryBytes = library.hardware?.totalRamBytes ?? 16 * 1024 ** 3;
  const installedNames = library.models.map((model) => model.name);
  const jobs = downloads.filter((job) => job.state !== 'completed');

  const handleCompareIds = useCallback((ids: string[]) => {
    setCompareIds(ids);
    setTab('compare');
  }, []);

  const pull = useCallback(
    async (model: string) => {
      try {
        const result = await api.startDownload(model);
        setDownloads(result.downloads ?? []);
        onToast(`Downloading ${result.job.model}. You can keep working.`, 'info');
      } catch (error) {
        onToast(errorText(error), 'error');
      }
    },
    [onToast, setDownloads],
  );

  const tabs = TABS.map((item) => (item.id === 'yours' ? { ...item, count: models.length } : item));

  return (
    <CatalogFrame className="cat-models" tabs={tabs} tab={tab} onTab={setTab} label="Models">
      <Downloads jobs={jobs} onChange={setDownloads} />
      {tab === 'yours' ? (
        <Yours
          models={models}
          activeModel={activeModel}
          settings={settings}
          diskFreeBytes={diskFreeBytes ?? library.hardware?.diskFreeBytes}
          modelUpdates={modelUpdates}
          onSelectModel={onSelectModel}
          onCompare={onCompare}
          onRefresh={refreshModels}
          onUpdates={setModelUpdates}
          onPull={pull}
          onGetModels={() => setTab('suggested')}
          onToast={onToast}
        />
      ) : (
        <Suspense fallback={<Note>Loading models…</Note>}>
          {tab === 'packs' ? (
            <CompatibilityPacks library={library} settings={settings} onCloud={()=>setTab('cloud')} onOpenRouter={()=>setTab('openrouter')} onSources={()=>setTab('more')} onPlugins={onOpenPacksSection} />
          ) : tab === 'compare' ? (
            <ModelComparisonView initialIds={compareIds} memoryBytes={memoryBytes} installed={installedNames} onPull={pull} />
          ) : tab === 'openrouter' ? (
            <OpenRouterModels settings={settings} models={library.models} onUpdate={onUpdate} onRefresh={refreshModels} onPaidSettings={()=>setTab('cloud')} />
          ) : tab === 'cloud' ? (
            <CloudModels onOpenRouter={()=>setTab('openrouter')} allowPaid={settings.allowPaidModels===true} onPaidChange={async allowPaidModels=>{await onUpdate({allowPaidModels});await refreshModels();}} models={library.models} blocked={settings.blockOutside} onRefresh={refreshModels} limits={{ day: settings.dailyLimit, month: settings.monthlyLimit }} onLimits={onUpdate} />
          ) : tab === 'more' ? (
            <ModelSourcesView settings={settings} onPull={pull} onUseServer={onUpdate} onRefreshModels={refreshModels} onToast={onToast} />
          ) : (
            <>
              <ComputerCheck hardware={library.hardware} installed={installedNames} downloads={downloads} onPull={(model) => void pull(model)} onUse={onSelectModel} />
              <UnifiedPullModels memoryBytes={memoryBytes} downloads={downloads} installed={installedNames} onPull={pull} onCompareIds={handleCompareIds} />
              {settings.provider === 'ollama' && <AnyModel library={library} pull={pull} />}
            </>
          )}
        </Suspense>
      )}
    </CatalogFrame>
  );
}
