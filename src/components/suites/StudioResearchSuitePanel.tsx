import { useEffect, useState, type FormEvent } from 'react';
import {
  Archive,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  FileCheck2,
  FileText,
  GitBranch,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';

type ArtifactKind = 'html' | 'svg' | 'markdown' | 'code';

interface PreviewSafetyViolation {
  code: string;
  detail: string;
}

interface PreviewSafetyResult {
  safe: boolean;
  violations: PreviewSafetyViolation[];
}

interface ArtifactRevision {
  version: number;
  sha256: string;
  content: string;
  note: string;
  createdAt: string;
  restoredFromVersion?: number;
}

interface ArtifactListItem {
  id: string;
  title: string;
  kind: ArtifactKind;
  language: string;
  currentVersion: number;
  createdAt: string;
  updatedAt: string;
  revisionCount: number;
}

interface VersionedArtifact {
  id: string;
  title: string;
  kind: ArtifactKind;
  language: string;
  currentVersion: number;
  createdAt: string;
  updatedAt: string;
  revisions: ArtifactRevision[];
}

interface CitationResult {
  apa: string;
  bibtex: string;
}

interface ClaimMatrixRow {
  claimId: string;
  statement: string;
  status: 'supported' | 'contested' | 'unverified';
  supportingCitations: string[];
  contradictingCitations: string[];
  missingSourceIds: string[];
}

interface ClaimSourceMatrix {
  totalClaims: number;
  supportedCount: number;
  contestedCount: number;
  unverifiedCount: number;
  groundingRatio: number;
  rows: ClaimMatrixRow[];
}

interface ResearchReportResponse {
  matrix: ClaimSourceMatrix;
  markdown: string;
}

interface RepoDiagramResponse {
  mermaid: string;
  nodeCount: number;
  edgeCount: number;
  truncated: boolean;
}

const DEFAULT_CLAIMS_JSON = JSON.stringify(
  [
    {
      id: 'C1',
      statement: 'Sandboxed preview validation blocks inline event handlers and external script tags.',
      supportingSourceIds: ['S1'],
    },
    {
      id: 'C2',
      statement: 'Automated citation generation can infer missing publication years reliably.',
      supportingSourceIds: ['S2'],
      contradictingSourceIds: ['S1'],
    },
    {
      id: 'C3',
      statement: 'Zero-latency offline indexing requires hardware acceleration.',
      supportingSourceIds: [],
    },
  ],
  null,
  2,
);

const DEFAULT_SOURCES_JSON = JSON.stringify(
  [
    {
      id: 'S1',
      authors: ['Chen, L.', 'Patel, R.'],
      year: 2025,
      title: 'Deterministic Provenance Guards for Local AI Workspaces',
      venue: 'Proceedings of Reliable Systems Engineering',
      doi: '10.1000/rse.2025.104',
    },
    {
      id: 'S2',
      authors: ['Okonkwo, M.'],
      year: 2024,
      title: 'Evaluating Citation Completeness in Structured Reports',
      venue: 'Journal of Applied Knowledge Systems',
      url: 'https://example.org/papers/citation-completeness-2024',
    },
  ],
  null,
  2,
);

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function StudioResearchSuitePanel() {
  // --- a) Versioned Artifact Vault ---
  const [artifacts, setArtifacts] = useState<ArtifactListItem[]>([]);
  const [artifactsLoading, setArtifactsLoading] = useState(false);
  const [artifactTitle, setArtifactTitle] = useState('Workspace Telemetry Card');
  const [artifactKind, setArtifactKind] = useState<ArtifactKind>('html');
  const [artifactNote, setArtifactNote] = useState('Initial safe preview snapshot');
  const [artifactContent, setArtifactContent] = useState(
    '<section>\n  <h2>U1 Telemetry</h2>\n  <p>Local provenance checks active.</p>\n</section>',
  );
  const [enforceSafePreview, setEnforceSafePreview] = useState(true);
  const [artifactBusy, setArtifactBusy] = useState(false);
  const [artifactError, setArtifactError] = useState('');
  const [artifactViolations, setArtifactViolations] = useState<PreviewSafetyViolation[]>([]);

  const [previewCheckBusy, setPreviewCheckBusy] = useState(false);
  const [previewResult, setPreviewResult] = useState<PreviewSafetyResult | null>(null);

  const [selectedArtifact, setSelectedArtifact] = useState<VersionedArtifact | null>(null);
  const [reviseContent, setReviseContent] = useState('');
  const [reviseNote, setReviseNote] = useState('Updated copy and structure');
  const [reviseBusy, setReviseBusy] = useState(false);
  const [reviseError, setReviseError] = useState('');

  // --- b) Strict Citation Formatter ---
  const [citeId, setCiteId] = useState('vaswani2017');
  const [citeAuthors, setCiteAuthors] = useState('Vaswani, A.; Shazeer, N.; Parmar, N.');
  const [citeYear, setCiteYear] = useState('2017');
  const [citeTitle, setCiteTitle] = useState('Attention Is All You Need');
  const [citeVenue, setCiteVenue] = useState('Advances in Neural Information Processing Systems');
  const [citeDoi, setCiteDoi] = useState('10.48550/arXiv.1706.03762');
  const [citeUrl, setCiteUrl] = useState('');
  const [citeBusy, setCiteBusy] = useState(false);
  const [citeError, setCiteError] = useState('');
  const [citeMissingFields, setCiteMissingFields] = useState<string[]>([]);
  const [citeResult, setCiteResult] = useState<CitationResult | null>(null);
  const [copiedCiteKey, setCopiedCiteKey] = useState<'apa' | 'bibtex' | null>(null);

  // --- c) Claim-Source Research Report Generator ---
  const [reportTitle, setReportTitle] = useState('Local-First Provenance Verification Report');
  const [reportSummary, setReportSummary] = useState(
    'Cross-checks studio preview safety assertions and citation grounding against verified references.',
  );
  const [claimsJson, setClaimsJson] = useState(DEFAULT_CLAIMS_JSON);
  const [sourcesJson, setSourcesJson] = useState(DEFAULT_SOURCES_JSON);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState('');
  const [reportResult, setReportResult] = useState<ResearchReportResponse | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);

  // --- d) Live Repository Mermaid Architecture Diagram ---
  const [diagramDirection, setDiagramDirection] = useState<'LR' | 'TD'>('LR');
  const [diagramMaxNodes, setDiagramMaxNodes] = useState('28');
  const [diagramPrefix, setDiagramPrefix] = useState('server/');
  const [diagramBusy, setDiagramBusy] = useState(false);
  const [diagramError, setDiagramError] = useState('');
  const [diagramResult, setDiagramResult] = useState<RepoDiagramResponse | null>(null);
  const [copiedDiagram, setCopiedDiagram] = useState(false);

  const loadArtifacts = async () => {
    setArtifactsLoading(true);
    try {
      const res = await fetch('/api/studio-suite/artifacts');
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(String(data.error || `HTTP ${res.status}`));
      setArtifacts(Array.isArray(data.artifacts) ? (data.artifacts as ArtifactListItem[]) : []);
    } catch (err) {
      setArtifactError(err instanceof Error ? err.message : String(err));
    } finally {
      setArtifactsLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    (async () => {
      setArtifactsLoading(true);
      try {
        const res = await fetch('/api/studio-suite/artifacts');
        const data = await parseJsonSafe(res);
        if (active && res.ok && Array.isArray(data.artifacts)) {
          setArtifacts(data.artifacts as ArtifactListItem[]);
        }
      } catch {
        // Ignore initial load errors; user can retry via Refresh.
      } finally {
        if (active) setArtifactsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const selectArtifactForRevision = async (id: string) => {
    setReviseError('');
    try {
      const res = await fetch(`/api/studio-suite/artifacts/${encodeURIComponent(id)}`);
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(String(data.error || `HTTP ${res.status}`));
      const full = data.artifact as VersionedArtifact;
      setSelectedArtifact(full);
      const latest = full.revisions[full.revisions.length - 1];
      setReviseContent(latest?.content ?? '');
      setReviseNote(`Revision ${full.currentVersion + 1}`);
    } catch (err) {
      setReviseError(err instanceof Error ? err.message : String(err));
    }
  };

  const runPreviewCheck = async () => {
    setPreviewCheckBusy(true);
    setArtifactError('');
    setArtifactViolations([]);
    try {
      const res = await fetch('/api/studio-suite/preview-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: artifactKind,
          content: artifactContent,
          strictNoInlineHandlers: enforceSafePreview,
        }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(String(data.error || `HTTP ${res.status}`));
      setPreviewResult(data as unknown as PreviewSafetyResult);
    } catch (err) {
      setArtifactError(err instanceof Error ? err.message : String(err));
    } finally {
      setPreviewCheckBusy(false);
    }
  };

  const createArtifact = async (e: FormEvent) => {
    e.preventDefault();
    setArtifactBusy(true);
    setArtifactError('');
    setArtifactViolations([]);
    try {
      const res = await fetch('/api/studio-suite/artifacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: artifactTitle,
          kind: artifactKind,
          content: artifactContent,
          note: artifactNote.trim() || undefined,
          enforceSafePreview,
        }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        if (Array.isArray(data.violations)) {
          setArtifactViolations(data.violations as PreviewSafetyViolation[]);
        }
        throw new Error(String(data.error || `HTTP ${res.status}`));
      }
      const created = data.artifact as VersionedArtifact;
      setSelectedArtifact(created);
      setReviseContent(created.revisions[created.revisions.length - 1]?.content ?? artifactContent);
      setReviseNote(`Revision ${created.currentVersion + 1}`);
      await loadArtifacts();
    } catch (err) {
      setArtifactError(err instanceof Error ? err.message : String(err));
    } finally {
      setArtifactBusy(false);
    }
  };

  const reviseSelectedArtifact = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedArtifact) return;
    setReviseBusy(true);
    setReviseError('');
    try {
      const res = await fetch(`/api/studio-suite/artifacts/${encodeURIComponent(selectedArtifact.id)}/revise`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: reviseContent,
          note: reviseNote.trim() || undefined,
          enforceSafePreview,
        }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(String(data.error || `HTTP ${res.status}`));
      const updated = data.artifact as VersionedArtifact;
      setSelectedArtifact(updated);
      setReviseNote(`Revision ${updated.currentVersion + 1}`);
      await loadArtifacts();
    } catch (err) {
      setReviseError(err instanceof Error ? err.message : String(err));
    } finally {
      setReviseBusy(false);
    }
  };

  const formatCitation = async (e: FormEvent) => {
    e.preventDefault();
    setCiteBusy(true);
    setCiteError('');
    setCiteMissingFields([]);
    setCiteResult(null);
    try {
      const parsedAuthors = citeAuthors
        .split(';')
        .map((a) => a.trim())
        .filter(Boolean);
      const trimmedYear = citeYear.trim();
      const parsedYear = trimmedYear === '' ? undefined : Number(trimmedYear);
      const payload: Record<string, unknown> = {
        id: citeId.trim() || undefined,
        authors: parsedAuthors,
        title: citeTitle,
        venue: citeVenue.trim() || undefined,
        doi: citeDoi.trim() || undefined,
        url: citeUrl.trim() || undefined,
      };
      if (parsedYear !== undefined && Number.isFinite(parsedYear)) {
        payload.year = parsedYear;
      }

      const res = await fetch('/api/studio-suite/citations/format', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) {
        if (Array.isArray(data.missingFields)) {
          setCiteMissingFields(data.missingFields.map(String));
        }
        throw new Error(String(data.error || `HTTP ${res.status}`));
      }
      setCiteResult({
        apa: String(data.apa ?? ''),
        bibtex: String(data.bibtex ?? ''),
      });
    } catch (err) {
      setCiteError(err instanceof Error ? err.message : String(err));
    } finally {
      setCiteBusy(false);
    }
  };

  const generateReport = async (e: FormEvent) => {
    e.preventDefault();
    setReportBusy(true);
    setReportError('');
    try {
      let claims: unknown;
      let sources: unknown;
      try {
        claims = JSON.parse(claimsJson);
      } catch {
        throw new Error('Claims JSON is invalid. Please provide a valid JSON array.');
      }
      try {
        sources = JSON.parse(sourcesJson);
      } catch {
        throw new Error('Sources JSON is invalid. Please provide a valid JSON array.');
      }

      const res = await fetch('/api/studio-suite/research/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: reportTitle,
          summary: reportSummary,
          claims,
          sources,
        }),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(String(data.error || `HTTP ${res.status}`));
      setReportResult(data as unknown as ResearchReportResponse);
    } catch (err) {
      setReportError(err instanceof Error ? err.message : String(err));
    } finally {
      setReportBusy(false);
    }
  };

  const generateDiagram = async (e: FormEvent) => {
    e.preventDefault();
    setDiagramBusy(true);
    setDiagramError('');
    try {
      const payload: Record<string, unknown> = {
        direction: diagramDirection,
        maxNodes: Math.max(2, Math.min(200, Number(diagramMaxNodes) || 28)),
      };
      if (diagramPrefix.trim()) {
        payload.prefixFilter = diagramPrefix.trim();
      }
      const res = await fetch('/api/studio-suite/repo-diagram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await parseJsonSafe(res);
      if (!res.ok) throw new Error(String(data.error || `HTTP ${res.status}`));
      setDiagramResult(data as unknown as RepoDiagramResponse);
    } catch (err) {
      setDiagramError(err instanceof Error ? err.message : String(err));
    } finally {
      setDiagramBusy(false);
    }
  };

  const copyText = async (text: string, onCopied: () => void) => {
    try {
      await navigator.clipboard?.writeText(text);
      onCopied();
    } catch {
      // Clipboard API may be unavailable in restricted contexts.
    }
  };

  return (
    <div className="mc-grid mc-grid-2">
      {/* a) Versioned Artifact Vault */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <Archive size={16} aria-hidden="true" />
            <h3>Versioned Artifact Vault &amp; Preview Guard</h3>
          </div>
          <button
            type="button"
            className="mc-btn mc-btn-sm"
            disabled={artifactsLoading}
            onClick={() => void loadArtifacts()}
          >
            <RefreshCw size={13} aria-hidden="true" className={artifactsLoading ? 'mc-spin' : undefined} />
            Refresh ({artifacts.length})
          </button>
        </header>
        <p className="mc-hint">
          Create immutable SHA-256 versioned artifacts, run HTML/SVG sandbox safety checks, and append revisions.
        </p>

        <form className="mc-form" onSubmit={(e) => void createArtifact(e)}>
          <div className="mc-row">
            <label className="mc-field">
              <span className="mc-label">Title</span>
              <input
                className="mc-input"
                value={artifactTitle}
                onChange={(e) => setArtifactTitle(e.target.value)}
                required
              />
            </label>
            <label className="mc-field mc-field-sm">
              <span className="mc-label">Kind</span>
              <select
                className="mc-select"
                value={artifactKind}
                onChange={(e) => setArtifactKind(e.target.value as ArtifactKind)}
              >
                <option value="html">html</option>
                <option value="svg">svg</option>
                <option value="markdown">markdown</option>
                <option value="code">code</option>
              </select>
            </label>
          </div>
          <label className="mc-field">
            <span className="mc-label">Version note</span>
            <input
              className="mc-input"
              value={artifactNote}
              onChange={(e) => setArtifactNote(e.target.value)}
            />
          </label>
          <label className="mc-field">
            <span className="mc-label">Content</span>
            <textarea
              className="mc-textarea"
              rows={4}
              value={artifactContent}
              onChange={(e) => setArtifactContent(e.target.value)}
            />
          </label>
          <label className="mc-check">
            <input
              type="checkbox"
              checked={enforceSafePreview}
              onChange={(e) => setEnforceSafePreview(e.target.checked)}
            />
            <span>Enforce strict preview safety (block external scripts &amp; inline handlers)</span>
          </label>
          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={artifactBusy}>
              {artifactBusy ? 'Creating…' : 'Create Artifact'}
            </button>
            <button
              type="button"
              className="mc-btn"
              disabled={previewCheckBusy}
              onClick={() => void runPreviewCheck()}
            >
              <ShieldCheck size={14} aria-hidden="true" />
              {previewCheckBusy ? 'Checking…' : 'Check Preview Safety'}
            </button>
          </div>
        </form>

        {previewResult && (
          <div className="mc-callout" data-tone={previewResult.safe ? 'good' : 'bad'}>
            <strong>
              {previewResult.safe
                ? 'PREVIEW SAFE — zero sandbox escape patterns detected'
                : `PREVIEW BLOCKED — ${previewResult.violations.length} violation(s)`}
            </strong>
            {previewResult.violations.length > 0 && (
              <ul className="mc-sublist">
                {previewResult.violations.map((v, idx) => (
                  <li key={`${v.code}-${idx}`}>
                    <code className="mc-mono">{v.code}</code>: {v.detail}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {artifactError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            <strong>{artifactError}</strong>
            {artifactViolations.length > 0 && (
              <ul className="mc-sublist">
                {artifactViolations.map((v, idx) => (
                  <li key={`${v.code}-${idx}`}>
                    <code className="mc-mono">{v.code}</code>: {v.detail}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {artifacts.length > 0 ? (
          <ul className="mc-list">
            {artifacts.map((art) => (
              <li key={art.id} className="mc-item">
                <div className="mc-item-head">
                  <div className="mc-item-title">
                    <span>{art.title}</span>
                    <span className="mc-badge">{art.kind}</span>
                    <span className="mc-badge" data-tone="accent">
                      v{art.currentVersion}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="mc-btn mc-btn-sm"
                    onClick={() => void selectArtifactForRevision(art.id)}
                  >
                    Revise
                  </button>
                </div>
                <span className="mc-hint">
                  ID: <code className="mc-mono">{art.id.slice(0, 8)}</code> · {art.revisionCount} revision(s)
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mc-empty">No artifacts in vault yet. Create one above to start versioning.</div>
        )}

        {selectedArtifact && (
          <>
            <hr className="mc-divider" />
            <form className="mc-form" onSubmit={(e) => void reviseSelectedArtifact(e)}>
              <div className="mc-item-head">
                <strong className="mc-item-title">
                  Revise: {selectedArtifact.title}
                  <span className="mc-badge" data-tone="good">
                    current v{selectedArtifact.currentVersion}
                  </span>
                </strong>
                <button
                  type="button"
                  className="mc-btn mc-btn-sm"
                  onClick={() => setSelectedArtifact(null)}
                >
                  Close
                </button>
              </div>
              <label className="mc-field">
                <span className="mc-label">Revision note</span>
                <input
                  className="mc-input"
                  value={reviseNote}
                  onChange={(e) => setReviseNote(e.target.value)}
                />
              </label>
              <label className="mc-field">
                <span className="mc-label">Revised content</span>
                <textarea
                  className="mc-textarea"
                  rows={3}
                  value={reviseContent}
                  onChange={(e) => setReviseContent(e.target.value)}
                />
              </label>
              <div className="mc-actions">
                <button type="submit" className="mc-btn mc-btn-primary mc-btn-sm" disabled={reviseBusy}>
                  {reviseBusy ? 'Saving Revision…' : `Save as v${selectedArtifact.currentVersion + 1}`}
                </button>
              </div>
              {reviseError && (
                <div className="mc-callout" data-tone="bad" role="alert">
                  {reviseError}
                </div>
              )}
              <ul className="mc-sublist">
                {selectedArtifact.revisions.map((rev) => (
                  <li key={rev.version} className="mc-hint">
                    <strong>v{rev.version}</strong> — {rev.note} (
                    <code className="mc-mono">{rev.sha256.slice(0, 12)}</code>)
                  </li>
                ))}
              </ul>
            </form>
          </>
        )}
      </article>

      {/* b) Strict Citation Formatter (APA 7 / BibTeX) */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <BookOpen size={16} aria-hidden="true" />
            <h3>Strict Citation Formatter (APA 7 / BibTeX)</h3>
          </div>
          <span className="mc-badge" data-tone="accent">
            Zero Fabrication
          </span>
        </header>
        <p className="mc-hint">
          Formats verified references in APA 7 and BibTeX. Rejects incomplete metadata instead of inventing missing
          authors, years, titles, or identifiers.
        </p>

        <form className="mc-form" onSubmit={(e) => void formatCitation(e)}>
          <div className="mc-row">
            <label className="mc-field">
              <span className="mc-label">Authors (semicolon-separated)</span>
              <input
                className="mc-input"
                value={citeAuthors}
                onChange={(e) => setCiteAuthors(e.target.value)}
                placeholder="Surname, A.; Surname, B."
              />
            </label>
            <label className="mc-field mc-field-sm">
              <span className="mc-label">Year</span>
              <input
                className="mc-input"
                type="number"
                value={citeYear}
                onChange={(e) => setCiteYear(e.target.value)}
                placeholder="2025"
              />
            </label>
          </div>
          <label className="mc-field">
            <span className="mc-label">Title</span>
            <input
              className="mc-input"
              value={citeTitle}
              onChange={(e) => setCiteTitle(e.target.value)}
            />
          </label>
          <div className="mc-row">
            <label className="mc-field">
              <span className="mc-label">Venue</span>
              <input
                className="mc-input"
                value={citeVenue}
                onChange={(e) => setCiteVenue(e.target.value)}
              />
            </label>
            <label className="mc-field mc-field-sm">
              <span className="mc-label">Ref ID</span>
              <input
                className="mc-input"
                value={citeId}
                onChange={(e) => setCiteId(e.target.value)}
              />
            </label>
          </div>
          <div className="mc-row">
            <label className="mc-field">
              <span className="mc-label">DOI</span>
              <input
                className="mc-input"
                value={citeDoi}
                onChange={(e) => setCiteDoi(e.target.value)}
                placeholder="10.xxxx/..."
              />
            </label>
            <label className="mc-field">
              <span className="mc-label">URL</span>
              <input
                className="mc-input"
                value={citeUrl}
                onChange={(e) => setCiteUrl(e.target.value)}
                placeholder="https://..."
              />
            </label>
          </div>
          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={citeBusy}>
              {citeBusy ? 'Formatting…' : 'Format APA 7 & BibTeX'}
            </button>
            <button
              type="button"
              className="mc-btn"
              onClick={() => {
                setCiteYear('');
                setCiteVenue('');
                setCiteDoi('');
                setCiteUrl('');
                setCiteResult(null);
              }}
            >
              <ShieldAlert size={14} aria-hidden="true" />
              Clear Required Fields
            </button>
          </div>
        </form>

        {citeError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            <strong>{citeError}</strong>
            {citeMissingFields.length > 0 && (
              <div className="mc-actions">
                {citeMissingFields.map((field) => (
                  <span key={field} className="mc-badge" data-tone="bad">
                    Missing: {field}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {citeResult && (
          <div className="mc-form">
            <div className="mc-callout" data-tone="good">
              <div className="mc-item-head">
                <strong>APA 7</strong>
                <button
                  type="button"
                  className="mc-btn mc-btn-sm"
                  onClick={() =>
                    void copyText(citeResult.apa, () => {
                      setCopiedCiteKey('apa');
                      window.setTimeout(() => setCopiedCiteKey(null), 1500);
                    })
                  }
                >
                  {copiedCiteKey === 'apa' ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                  {copiedCiteKey === 'apa' ? 'Copied' : 'Copy APA'}
                </button>
              </div>
              <span>{citeResult.apa}</span>
            </div>
            <div>
              <div className="mc-item-head">
                <span className="mc-label">BibTeX</span>
                <button
                  type="button"
                  className="mc-btn mc-btn-sm"
                  onClick={() =>
                    void copyText(citeResult.bibtex, () => {
                      setCopiedCiteKey('bibtex');
                      window.setTimeout(() => setCopiedCiteKey(null), 1500);
                    })
                  }
                >
                  {copiedCiteKey === 'bibtex' ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                  {copiedCiteKey === 'bibtex' ? 'Copied' : 'Copy BibTeX'}
                </button>
              </div>
              <pre className="mc-code">{citeResult.bibtex}</pre>
            </div>
          </div>
        )}
      </article>

      {/* c) Claim-Source Research Report Generator */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <FileCheck2 size={16} aria-hidden="true" />
            <h3>Claim-Source Research Report Generator</h3>
          </div>
        </header>
        <p className="mc-hint">
          Builds a deterministic claim-source evidence matrix and exports a grounded Markdown report with APA 7
          references.
        </p>

        <form className="mc-form" onSubmit={(e) => void generateReport(e)}>
          <label className="mc-field">
            <span className="mc-label">Report Title</span>
            <input
              className="mc-input"
              value={reportTitle}
              onChange={(e) => setReportTitle(e.target.value)}
              required
            />
          </label>
          <label className="mc-field">
            <span className="mc-label">Executive Summary</span>
            <textarea
              className="mc-textarea"
              rows={2}
              value={reportSummary}
              onChange={(e) => setReportSummary(e.target.value)}
            />
          </label>
          <label className="mc-field">
            <span className="mc-label">Claims (JSON array)</span>
            <textarea
              className="mc-textarea"
              rows={5}
              value={claimsJson}
              onChange={(e) => setClaimsJson(e.target.value)}
            />
          </label>
          <label className="mc-field">
            <span className="mc-label">Sources (JSON array)</span>
            <textarea
              className="mc-textarea"
              rows={5}
              value={sourcesJson}
              onChange={(e) => setSourcesJson(e.target.value)}
            />
          </label>
          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={reportBusy}>
              <FileText size={14} aria-hidden="true" />
              {reportBusy ? 'Generating Report…' : 'Generate Verified Report'}
            </button>
          </div>
        </form>

        {reportError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {reportError}
          </div>
        )}

        {reportResult && (
          <div className="mc-form">
            <div className="mc-grid-stats">
              <div className="mc-stat">
                <span className="mc-stat-label">Grounding Ratio</span>
                <span className="mc-stat-value">
                  {Math.round(reportResult.matrix.groundingRatio * 100)}%
                </span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">Supported</span>
                <span className="mc-stat-value">{reportResult.matrix.supportedCount}</span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">Contested</span>
                <span className="mc-stat-value">{reportResult.matrix.contestedCount}</span>
              </div>
              <div className="mc-stat">
                <span className="mc-stat-label">Unverified</span>
                <span className="mc-stat-value">{reportResult.matrix.unverifiedCount}</span>
              </div>
            </div>

            <ul className="mc-list">
              {reportResult.matrix.rows.map((row) => (
                <li key={row.claimId} className="mc-item">
                  <div className="mc-item-head">
                    <span className="mc-item-title">
                      <code className="mc-mono">{row.claimId}</code>
                      <span
                        className="mc-badge"
                        data-tone={
                          row.status === 'supported'
                            ? 'good'
                            : row.status === 'contested'
                              ? 'warn'
                              : 'bad'
                        }
                      >
                        {row.status === 'supported' ? (
                          <CheckCircle2 size={11} aria-hidden="true" />
                        ) : (
                          <XCircle size={11} aria-hidden="true" />
                        )}
                        {row.status}
                      </span>
                    </span>
                    <span className="mc-hint">
                      +{row.supportingCitations.length} / -{row.contradictingCitations.length}
                    </span>
                  </div>
                  <span className="mc-hint">{row.statement}</span>
                </li>
              ))}
            </ul>

            <div className="mc-item-head">
              <span className="mc-label">Verified Markdown Output</span>
              <button
                type="button"
                className="mc-btn mc-btn-sm"
                onClick={() =>
                  void copyText(reportResult.markdown, () => {
                    setCopiedReport(true);
                    window.setTimeout(() => setCopiedReport(false), 1500);
                  })
                }
              >
                {copiedReport ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                {copiedReport ? 'Copied' : 'Copy Markdown'}
              </button>
            </div>
            <pre className="mc-code">{reportResult.markdown}</pre>
          </div>
        )}
      </article>

      {/* d) Live Repository Mermaid Architecture Diagram */}
      <article className="mc-card">
        <header className="mc-card-head">
          <div className="mc-card-title">
            <GitBranch size={16} aria-hidden="true" />
            <h3>Live Repository Mermaid Architecture Diagram</h3>
          </div>
        </header>
        <p className="mc-hint">
          Indexes live workspace imports with <code className="mc-mono">CodeIndexer</code> and emits a Mermaid
          dependency graph.
        </p>

        <form className="mc-form" onSubmit={(e) => void generateDiagram(e)}>
          <div className="mc-grid-stats">
            <label className="mc-field">
              <span className="mc-label">Direction</span>
              <select
                className="mc-select"
                value={diagramDirection}
                onChange={(e) => setDiagramDirection(e.target.value as 'LR' | 'TD')}
              >
                <option value="LR">LR (Left → Right)</option>
                <option value="TD">TD (Top → Down)</option>
              </select>
            </label>
            <label className="mc-field">
              <span className="mc-label">Max Nodes (2–200)</span>
              <input
                className="mc-input"
                type="number"
                min={2}
                max={200}
                value={diagramMaxNodes}
                onChange={(e) => setDiagramMaxNodes(e.target.value)}
              />
            </label>
            <label className="mc-field">
              <span className="mc-label">Prefix Filter</span>
              <input
                className="mc-input"
                value={diagramPrefix}
                onChange={(e) => setDiagramPrefix(e.target.value)}
                placeholder="e.g. server/ or src/"
              />
            </label>
          </div>
          <div className="mc-actions">
            <button type="submit" className="mc-btn mc-btn-primary" disabled={diagramBusy}>
              {diagramBusy ? 'Indexing Repo…' : 'Generate Mermaid Diagram'}
            </button>
            {diagramResult && (
              <button
                type="button"
                className="mc-btn"
                onClick={() =>
                  void copyText(diagramResult.mermaid, () => {
                    setCopiedDiagram(true);
                    window.setTimeout(() => setCopiedDiagram(false), 1500);
                  })
                }
              >
                {copiedDiagram ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                {copiedDiagram ? 'Copied Mermaid' : 'Copy Mermaid'}
              </button>
            )}
          </div>
        </form>

        {diagramError && (
          <div className="mc-callout" data-tone="bad" role="alert">
            {diagramError}
          </div>
        )}

        {diagramResult && (
          <div className="mc-form">
            <div className="mc-actions">
              <span className="mc-badge" data-tone="accent">
                {diagramResult.nodeCount} nodes
              </span>
              <span className="mc-badge" data-tone="good">
                {diagramResult.edgeCount} edges
              </span>
              {diagramResult.truncated && (
                <span className="mc-badge" data-tone="warn">
                  Truncated to maxNodes
                </span>
              )}
            </div>
            <pre className="mc-code">{diagramResult.mermaid}</pre>
          </div>
        )}
      </article>
    </div>
  );
}
