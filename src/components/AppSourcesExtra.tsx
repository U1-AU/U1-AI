import { useCallback, useEffect, useState } from 'react';
import { Copy, ExternalLink, FolderOpen, GitBranch, LoaderCircle, RefreshCw } from 'lucide-react';
import { sourcesApi, type CompanionAppInfo } from '../lib/sources';
import { Badge } from '../ui';
import { errorText } from './catalog/discover';
import { Card, Grid, LogoTile, Note, Placeholders, SearchField, Toolbar } from './catalog/parts';

type Toast = (message: string, kind?: 'info' | 'success' | 'error') => void;

/** Downloads a public GitHub repository into U1 Projects, to open in Code. */
export function GitCloneBar({ onOpenFolder, onToast }: { onOpenFolder?: (dirPath: string) => Promise<void>; onToast?: Toast }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [cloned, setCloned] = useState<{ path: string; repo: string; alreadyExists: boolean } | null>(null);

  const clone = async () => {
    if (!url.trim()) return;
    setBusy(true);
    try {
      const result = await sourcesApi.cloneGithubRepo(url.trim());
      setCloned(result);
      onToast?.(result.alreadyExists ? `${result.repo} is already in U1 Projects` : `Downloaded ${result.repo} to U1 Projects`, 'success');
      setUrl('');
    } catch (err) {
      onToast?.(errorText(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="cat-clone">
      <SearchField label="GitHub repository to download" placeholder="A public repository: owner/repo or https://github.com/owner/repo" value={url} onChange={setUrl} onSubmit={() => void clone()}>
        <button className="btn primary" disabled={busy || !url.trim()}>
          {busy ? <LoaderCircle className="cat-spin" /> : <GitBranch />}
          Download
        </button>
      </SearchField>
      {cloned && (
        <p className="cat-clone-done">
          <span>
            {cloned.alreadyExists ? 'Already saved at' : 'Saved to'} <code>{cloned.path.replace(/^\/Users\/[^/]+/, '~')}</code>
          </span>
          {onOpenFolder && (
            <button type="button" className="btn" onClick={() => void onOpenFolder(cloned.path)}>
              <FolderOpen /> Open in Code
            </button>
          )}
        </p>
      )}
    </div>
  );
}

/** AI and creative apps on this Mac, to open, or to get. */
export function MacCompanionAppsView({ onToast }: { onToast?: Toast }) {
  const [apps, setApps] = useState<CompanionAppInfo[]>();
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setApps(await sourcesApi.companionApps());
    } catch (err) {
      onToast?.(errorText(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const openApp = async (app: CompanionAppInfo) => {
    try {
      await sourcesApi.openCompanionApp(app.id);
      onToast?.(`Opened ${app.name}`, 'success');
    } catch (err) {
      onToast?.(errorText(err), 'error');
    }
  };

  return (
    <div className="cat-apps">
      <Toolbar>
        <Note>
          Looks in <code>/Applications</code> and <code>~/Applications</code> for AI and creative apps.
        </Note>
        <button type="button" className="btn" disabled={loading} onClick={() => void load()}>
          {loading ? <LoaderCircle className="cat-spin" /> : <RefreshCw />}
          Look again
        </button>
      </Toolbar>
      <Grid busy={!apps} label="Apps">
        {apps
          ? apps.map((app, index) => (
              <Card
                key={app.id}
                index={index}
                on={app.installed}
                logo={<LogoTile of={[app.id, app.name]} size="l" />}
                title={app.name}
                by={app.category}
                side={
                  app.installed ? (
                    <Badge tone="aqua" dot>
                      Installed
                    </Badge>
                  ) : (
                    <Badge>Not installed</Badge>
                  )
                }
                facts={app.intelNote && <small className="cat-quiet">{app.intelNote}</small>}
                actions={
                  app.installed ? (
                    <button type="button" className="btn primary" onClick={() => void openApp(app)}>
                      Open
                    </button>
                  ) : (
                    <>
                      <a className="btn" href={app.downloadUrl} target="_blank" rel="noreferrer">
                        Get it <ExternalLink />
                      </a>
                      {app.brewCmd && (
                        <button
                          type="button"
                          className="btn quiet"
                          onClick={() => {
                            void navigator.clipboard?.writeText(app.brewCmd!);
                            onToast?.(`Copied: ${app.brewCmd}`, 'success');
                          }}
                        >
                          <Copy /> Copy brew command
                        </button>
                      )}
                    </>
                  )
                }
              >
                {app.description && <p className="cat-clamp">{app.description}</p>}
              </Card>
            ))
          : <Placeholders />}
      </Grid>
    </div>
  );
}
