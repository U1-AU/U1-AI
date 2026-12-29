import type { CodeIndexer } from './codeIndex.js';

// ---------------------------------------------------------------------------
// 1. Non-Fabricating Citation Formatters (APA 7 & BibTeX)
// ---------------------------------------------------------------------------

export interface CitationMetadata {
  id: string;
  authors: string[];
  year: number;
  title: string;
  venue?: string;
  url?: string;
  doi?: string;
}

export class IncompleteCitationError extends Error {
  constructor(public readonly missingFields: string[]) {
    super(
      `Cannot format citation without fabricating metadata; missing required fields: ${missingFields.join(', ')}.`,
    );
    this.name = 'IncompleteCitationError';
  }
}

function validateCitation(citation: Partial<CitationMetadata>): CitationMetadata {
  const missing: string[] = [];
  const authors = (citation.authors ?? []).map((a) => a.trim()).filter(Boolean);
  if (authors.length === 0) missing.push('authors');
  if (typeof citation.year !== 'number' || !Number.isInteger(citation.year) || citation.year < 1400 || citation.year > 2100) {
    missing.push('year');
  }
  const title = String(citation.title ?? '').trim();
  if (!title) missing.push('title');
  const venue = citation.venue?.trim() || undefined;
  const url = citation.url?.trim() || undefined;
  const doi = citation.doi?.trim() || undefined;
  if (!venue && !url && !doi) missing.push('venue|url|doi');

  if (missing.length > 0) {
    throw new IncompleteCitationError(missing);
  }
  return {
    id: (citation.id ?? '').trim() || `ref_${citation.year}`,
    authors,
    year: citation.year!,
    title,
    venue,
    url,
    doi,
  };
}

export function formatApaCitation(citation: Partial<CitationMetadata>): string {
  const valid = validateCitation(citation);
  const authorText =
    valid.authors.length === 1
      ? valid.authors[0]
      : valid.authors.length === 2
        ? `${valid.authors[0]}, & ${valid.authors[1]}`
        : `${valid.authors.slice(0, -1).join(', ')}, & ${valid.authors.at(-1)}`;
  const parts = [`${authorText} (${valid.year}).`, `${valid.title}.`];
  if (valid.venue) parts.push(`${valid.venue}.`);
  if (valid.doi) parts.push(`https://doi.org/${valid.doi.replace(/^https?:\/\/doi\.org\//i, '')}`);
  else if (valid.url) parts.push(valid.url);
  return parts.join(' ');
}

function escapeBibtex(value: string): string {
  return value.replace(/[{}]/g, '');
}

export function formatBibtexCitation(citation: Partial<CitationMetadata>): string {
  const valid = validateCitation(citation);
  const firstSurname = valid.authors[0].split(/[,\s]+/)[0].replace(/[^A-Za-z0-9]/g, '').toLowerCase() || 'ref';
  const citeKey = `${firstSurname}${valid.year}_${valid.id.replace(/[^A-Za-z0-9_]/g, '').slice(0, 16) || 'src'}`;
  const lines = [
    `@misc{${citeKey},`,
    `  author = {${escapeBibtex(valid.authors.join(' and '))}},`,
    `  title = {${escapeBibtex(valid.title)}},`,
    `  year = {${valid.year}},`,
  ];
  if (valid.venue) lines.push(`  howpublished = {${escapeBibtex(valid.venue)}},`);
  if (valid.doi) lines.push(`  doi = {${escapeBibtex(valid.doi)}},`);
  if (valid.url) lines.push(`  url = {${escapeBibtex(valid.url)}},`);
  lines.push('}');
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// 2. Claim-Source Evidence Matrix & Markdown Report Exporter
// ---------------------------------------------------------------------------

export interface ResearchClaim {
  id: string;
  statement: string;
  supportingSourceIds: string[];
  contradictingSourceIds?: string[];
}

export interface ClaimMatrixRow {
  claimId: string;
  statement: string;
  status: 'supported' | 'contested' | 'unverified';
  supportingCitations: string[];
  contradictingCitations: string[];
  missingSourceIds: string[];
}

export interface ClaimSourceMatrix {
  totalClaims: number;
  supportedCount: number;
  contestedCount: number;
  unverifiedCount: number;
  groundingRatio: number;
  rows: ClaimMatrixRow[];
}

export function buildClaimSourceMatrix(
  claims: ResearchClaim[],
  sources: CitationMetadata[],
): ClaimSourceMatrix {
  const sourceById = new Map(sources.map((s) => [s.id, s]));
  const rows: ClaimMatrixRow[] = claims.map((claim) => {
    const supportingCitations: string[] = [];
    const contradictingCitations: string[] = [];
    const missingSourceIds: string[] = [];

    for (const sid of claim.supportingSourceIds) {
      const src = sourceById.get(sid);
      if (src) supportingCitations.push(src.id);
      else missingSourceIds.push(sid);
    }
    for (const sid of claim.contradictingSourceIds ?? []) {
      const src = sourceById.get(sid);
      if (src) contradictingCitations.push(src.id);
      else missingSourceIds.push(sid);
    }

    const status: ClaimMatrixRow['status'] =
      supportingCitations.length === 0
        ? 'unverified'
        : contradictingCitations.length > 0
          ? 'contested'
          : 'supported';

    return {
      claimId: claim.id,
      statement: claim.statement,
      status,
      supportingCitations,
      contradictingCitations,
      missingSourceIds,
    };
  });

  const supportedCount = rows.filter((r) => r.status === 'supported').length;
  const contestedCount = rows.filter((r) => r.status === 'contested').length;
  const unverifiedCount = rows.filter((r) => r.status === 'unverified').length;
  const groundingRatio = rows.length === 0 ? 0 : Number(((supportedCount + contestedCount) / rows.length).toFixed(4));

  return {
    totalClaims: rows.length,
    supportedCount,
    contestedCount,
    unverifiedCount,
    groundingRatio,
    rows,
  };
}

export interface ResearchReportInput {
  title: string;
  summary: string;
  claims: ResearchClaim[];
  sources: CitationMetadata[];
}

export function exportResearchReportMarkdown(report: ResearchReportInput): string {
  const matrix = buildClaimSourceMatrix(report.claims, report.sources);
  const references = report.sources.map((src) => `- [${src.id}] ${formatApaCitation(src)}`);
  const escapePipe = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

  const lines = [
    `# ${report.title.trim() || 'Research Report'}`,
    '',
    `> Grounded claims: ${matrix.supportedCount + matrix.contestedCount}/${matrix.totalClaims} (Unverified: ${matrix.unverifiedCount})`,
    '',
    '## Executive Summary',
    '',
    report.summary.trim() || '_No summary provided._',
    '',
    '## Claim-Source Evidence Matrix',
    '',
    '| Claim ID | Statement | Status | Supporting | Contradicting |',
    '| --- | --- | --- | --- | --- |',
    ...matrix.rows.map(
      (row) =>
        `| ${escapePipe(row.claimId)} | ${escapePipe(row.statement)} | ${row.status} | ${row.supportingCitations.join(', ') || '—'} | ${row.contradictingCitations.join(', ') || '—'} |`,
    ),
    '',
    '## Verified References (APA 7)',
    '',
    ...(references.length > 0 ? references : ['_No verified references supplied._']),
    '',
  ];
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// 3. Mermaid Repository Dependency Diagram Generator (Consumes CodeIndexer)
// ---------------------------------------------------------------------------

export interface RepoDiagramOptions {
  maxNodes?: number;
  direction?: 'LR' | 'TD';
  prefixFilter?: string;
}

export interface RepoDiagramResult {
  mermaid: string;
  nodeCount: number;
  edgeCount: number;
  truncated: boolean;
}

function escapeMermaidLabel(label: string): string {
  return label.replace(/["<>]/g, '').replace(/\\/g, '/');
}

export function generateMermaidRepoDiagram(
  indexer: CodeIndexer,
  options: RepoDiagramOptions = {},
): RepoDiagramResult {
  const maxNodes = Math.max(2, Math.min(200, options.maxNodes ?? 40));
  const direction = options.direction ?? 'LR';
  const prefix = options.prefixFilter?.trim().replace(/^\/+/, '');

  const allFiles = indexer
    .listFiles()
    .filter((f) => (!prefix ? true : f.relPath.startsWith(prefix)));

  const truncated = allFiles.length > maxNodes;
  const selected = allFiles.slice(0, maxNodes);
  const idByPath = new Map<string, string>();
  selected.forEach((f, idx) => idByPath.set(f.relPath, `n${idx}`));

  const lines: string[] = [`flowchart ${direction}`];
  for (const file of selected) {
    const id = idByPath.get(file.relPath)!;
    lines.push(`  ${id}["${escapeMermaidLabel(file.relPath)}"]`);
  }

  let edgeCount = 0;
  const seenEdges = new Set<string>();
  for (const file of selected) {
    const fromId = idByPath.get(file.relPath)!;
    for (const imp of file.imports) {
      if (!imp.resolved) continue;
      const toId = idByPath.get(imp.resolved);
      if (!toId || toId === fromId) continue;
      const key = `${fromId}->${toId}`;
      if (seenEdges.has(key)) continue;
      seenEdges.add(key);
      lines.push(`  ${fromId} --> ${toId}`);
      edgeCount += 1;
    }
  }

  return {
    mermaid: lines.join('\n'),
    nodeCount: selected.length,
    edgeCount,
    truncated,
  };
}
