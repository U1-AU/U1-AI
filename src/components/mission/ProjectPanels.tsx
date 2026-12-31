/** Code checks: read a project so U1 can find things in it, and search what it read. */
import { useId, useState, type FormEvent } from 'react';
import { FolderSearch, Search } from 'lucide-react';
import {
  indexWorkspace,
  searchEvidenceIndex,
  type IndexWorkspaceResponse,
  type SearchEvidenceResponse,
} from '../../lib/missionApi';
import { formatErr, shortHash, type Notify } from './format';
import { Card } from './parts';

/** Read a project, then search it. Both cards share the folder you typed. */
export function ProjectPanels({ notify }: { notify: Notify }) {
  const uid = useId();
  const [evRoot, setEvRoot] = useState('');
  const [evIndexBusy, setEvIndexBusy] = useState(false);
  const [evIndexError, setEvIndexError] = useState<string | null>(null);
  const [evIndexResult, setEvIndexResult] = useState<IndexWorkspaceResponse | null>(null);

  const [evQuery, setEvQuery] = useState('');
  const [evSearchBusy, setEvSearchBusy] = useState(false);
  const [evSearchError, setEvSearchError] = useState<string | null>(null);
  const [evSearchResult, setEvSearchResult] = useState<SearchEvidenceResponse | null>(null);

  const handleIndexWorkspace = async (event: FormEvent) => {
    event.preventDefault();
    const root = evRoot.trim();
    if (!root) {
      setEvIndexError('Enter the folder that holds your project.');
      return;
    }
    setEvIndexBusy(true);
    setEvIndexError(null);
    try {
      const res = await indexWorkspace(root, { topSymbolsLimit: 20 });
      setEvIndexResult(res);
      notify(
        `Read ${res.stats.fileCount} files.`,
        'success',
      );
    } catch (err) {
      const msg = formatErr(err);
      setEvIndexError(msg);
      notify(`Could not read the project: ${msg}`, 'error');
    } finally {
      setEvIndexBusy(false);
    }
  };

  const handleSearchEvidence = async (event: FormEvent) => {
    event.preventDefault();
    const query = evQuery.trim();
    if (!query) {
      setEvSearchError('Type a word or a name to look for.');
      return;
    }
    setEvSearchBusy(true);
    setEvSearchError(null);
    try {
      const res = await searchEvidenceIndex(query, evRoot.trim() || undefined, {
        limit: 20,
        includeContext: true,
        maxChars: 8000,
      });
      setEvSearchResult(res);
      notify(`Found ${res.symbols.length} match(es) for "${query}".`, 'info');
    } catch (err) {
      const msg = formatErr(err);
      setEvSearchError(msg);
      notify(`Search did not work: ${msg}`, 'error');
    } finally {
      setEvSearchBusy(false);
    }
  };

  return (
      <div className="mc-grid-2">
        <Card
          icon={FolderSearch}
          title="Read a project"
          desc={<>U1 reads your project&rsquo;s code so it can find things and back up what it says.</>}
        >
          <form className="mc-form" onSubmit={(e) => void handleIndexWorkspace(e)}>
            <div className="mc-field">
              <label className="mc-label" htmlFor={`${uid}-ev-root`}>
                Project folder
              </label>
              <input
                id={`${uid}-ev-root`}
                className="mc-input mc-mono"
                placeholder="For example, /Users/you/Projects/my-app"
                value={evRoot}
                onChange={(e) => setEvRoot(e.target.value)}
                required
              />
            </div>
            <div className="mc-actions">
              <button type="submit" className="mc-btn mc-btn-primary" disabled={evIndexBusy}>
                <FolderSearch size={14} aria-hidden="true" />
                {evIndexBusy ? 'Reading…' : 'Read project'}
              </button>
            </div>
          </form>

          {evIndexError && (
            <div className="mc-callout" data-tone="bad" role="alert">
              {evIndexError}
            </div>
          )}

          {evIndexResult ? (
            <div className="mc-form">
              <div className="mc-grid-stats">
                <div className="mc-stat">
                  <span className="mc-stat-label">Files read</span>
                  <span className="mc-stat-value">{evIndexResult.stats.fileCount}</span>
                </div>
                <div className="mc-stat">
                  <span className="mc-stat-label">Names found</span>
                  <span className="mc-stat-value">{evIndexResult.stats.symbolCount}</span>
                </div>
                <div className="mc-stat">
                  <span className="mc-stat-label">Took</span>
                  <span className="mc-stat-value">{(evIndexResult.sync.durationMs / 1000).toFixed(1)} s</span>
                </div>
              </div>
              <span className="mc-hint">
                {evIndexResult.sync.added} new, {evIndexResult.sync.updated} changed, {evIndexResult.sync.removed} removed
              </span>
              <details className="mc-advanced">
                <summary>Advanced</summary>
                <div className="mc-advanced-body mc-mono">
                  <span>Folder: {evIndexResult.root}</span>
                  <span>Links between files: {evIndexResult.stats.edgeCount}</span>
                  <span>
                    Unchanged {evIndexResult.sync.unchanged} · skipped {evIndexResult.sync.skipped} · {evIndexResult.sync.durationMs} ms
                  </span>
                </div>
              </details>
              {evIndexResult.topSymbols.length > 0 && (
                <div>
                  <span className="mc-label">Most used names ({evIndexResult.topSymbols.length})</span>
                  <ul className="mc-list">
                    {evIndexResult.topSymbols.slice(0, 8).map((sym, i) => (
                      <li key={`${sym.file}:${sym.line}:${sym.name}:${i}`} className="mc-item">
                        <div className="mc-item-head">
                          <span className="mc-item-title">
                            <span className="mc-mono">{sym.name}</span>
                            <span className="mc-badge">{sym.kind}</span>
                            {sym.exported && <span className="mc-badge" data-tone="accent">shared</span>}
                          </span>
                          <span className="mc-hint mc-mono">
                            {sym.file}:{sym.line}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            !evIndexError && (
              <div className="mc-empty">
                <span>No project read yet. Enter a project folder above.</span>
              </div>
            )
          )}
        </Card>

        {/* Symbol Search */}
        <Card
          icon={Search}
          title="Search the project"
          desc="Find a name or word in the project you read, with the lines of code around it."
        >
          <form className="mc-form" onSubmit={(e) => void handleSearchEvidence(e)}>
            <div className="mc-row">
              <div className="mc-field">
                <label className="mc-label" htmlFor={`${uid}-ev-query`}>
                  What to look for
                </label>
                <input
                  id={`${uid}-ev-query`}
                  className="mc-input"
                  placeholder="For example, EmergencyStopController"
                  value={evQuery}
                  onChange={(e) => setEvQuery(e.target.value)}
                  required
                />
              </div>
              <button type="submit" className="mc-btn mc-btn-primary" disabled={evSearchBusy}>
                <Search size={14} aria-hidden="true" />
                {evSearchBusy ? 'Searching…' : 'Search'}
              </button>
            </div>
          </form>

          {evSearchError && (
            <div className="mc-callout" data-tone="bad" role="alert">
              {evSearchError}
            </div>
          )}

          {evSearchResult ? (
            <div className="mc-form">
              <span className="mc-hint mc-mono">
                {evSearchResult.symbols.length} match(es)
              </span>

              {evSearchResult.symbols.length === 0 ? (
                <div className="mc-empty">Nothing found for &ldquo;{evSearchResult.query}&rdquo;.</div>
              ) : (
                <ul className="mc-list">
                  {evSearchResult.symbols.map((sym, i) => (
                    <li key={`${sym.file}:${sym.line}:${sym.name}:${i}`} className="mc-item">
                      <div className="mc-item-head">
                        <span className="mc-item-title">
                          <span className="mc-mono">{sym.name}</span>
                          <span className="mc-badge">{sym.kind}</span>
                          {sym.exported && <span className="mc-badge" data-tone="accent">shared</span>}
                        </span>
                      </div>
                      <span className="mc-hint mc-mono">
                        {sym.file}:{sym.line}
                      </span>
                      {sym.signature && <pre className="mc-code">{sym.signature}</pre>}
                      <details className="mc-advanced">
                        <summary>Advanced</summary>
                        <div className="mc-advanced-body mc-mono">
                          <span>Match score {sym.score.toFixed(1)}</span>
                          <span>File fingerprint {shortHash(sym.fileHash)}</span>
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              )}

              {evSearchResult.contextPack && evSearchResult.contextPack.snippets.length > 0 && (
                <>
                  <hr className="mc-divider" />
                  <div className="mc-item-head">
                    <strong className="mc-label">
                      Code around the matches ({evSearchResult.contextPack.snippets.length})
                    </strong>
                    {evSearchResult.contextPack.truncated && (
                      <span className="mc-hint">Some was left out to keep it short</span>
                    )}
                  </div>
                  <ul className="mc-list">
                    {evSearchResult.contextPack.snippets.map((sn, i) => (
                      <li key={`${sn.file}:${sn.startLine}-${sn.endLine}:${i}`} className="mc-item">
                        <div className="mc-item-head">
                          <span className="mc-mono mc-strong">
                            {sn.file}:{sn.startLine}-{sn.endLine}
                          </span>
                          <span className="mc-hint mc-mono" title={`Fingerprint ${sn.hash}`}>{shortHash(sn.hash, 8)}</span>
                        </div>
                        {sn.matchedSymbols.length > 0 && (
                          <span className="mc-hint">Matches: {sn.matchedSymbols.join(', ')}</span>
                        )}
                        <pre className="mc-code">{sn.snippet}</pre>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          ) : (
            !evSearchError && (
              <div className="mc-empty">
                <span>Read a project, then search it here.</span>
              </div>
            )
          )}
        </Card>
      </div>
  );
}
