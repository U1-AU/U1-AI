import fs from 'node:fs';
import path from 'node:path';

/**
 * Wave 13 ledger audit (U1-0646, U1-0193).
 *
 * The traceability ledger records every requirement as "implemented", but a status is only a claim.
 * This audit measures what stands behind each claim, from the repository itself:
 * - whether a test names the requirement, or the requirement only shares a broad test file with many others;
 * - whether the only "implementation" is documentation;
 * - whether the requirement needs a physical device or an outside approval (store review, payment
 *   merchant, notarisation account) that no code in this repository can supply;
 * - whether the ledger contradicts itself or the Codex feature ledger.
 * Nothing here changes a status. It reports the evidence so that the next wave knows where to work.
 */

export type EvidenceClass =
  | 'id-tested'
  | 'shared-test'
  | 'docs-only'
  | 'needs-device'
  | 'needs-outside-approval';

export const EVIDENCE_CLASS_LABELS: Record<EvidenceClass, string> = {
  'id-tested': 'A test names this requirement',
  'shared-test': 'Covered only by a broad test file shared with other requirements',
  'docs-only': 'Only documentation or configuration is listed as the implementation',
  'needs-device': 'Software bridge or simulation; a real device has not been connected',
  'needs-outside-approval': 'Readiness logic only; needs an outside account, review or approval',
};

export interface TraceabilityRow {
  id: string;
  title: string;
  phase: string;
  priority: string;
  status: string;
  implementationFiles: string[];
  testFiles: string[];
  blockers: string[];
}

export interface AuditedRequirement {
  id: string;
  title: string;
  priority: string;
  evidenceClass: EvidenceClass;
  /** The largest number of requirements that share one of this requirement's test files. */
  widestTestShare: number;
  codexStatus: string | null;
}

export interface IntegrityFinding {
  id: string;
  problem: string;
}

export interface LedgerAuditReport {
  schemaVersion: '1.0.0';
  total: number;
  byEvidenceClass: Record<EvidenceClass, number>;
  p0ByEvidenceClass: Record<EvidenceClass, number>;
  codexStatusOfImplemented: Record<string, number>;
  integrity: IntegrityFinding[];
  requirements: AuditedRequirement[];
}

const DOC_FILE = /\.(md|json|tsv|txt|ya?ml)$|^\.agents\/|^AGENTS\.md$|^GEMINI\.md$|^CLAUDE\.md$/i;
const DEVICE_MODULES = ['server/hardwareBridges.ts'];
const OUTSIDE_APPROVAL_MODULES = ['server/ecosystemAdapters.ts'];
const TEST_GLOB = /^tests\/[^/]+\.test\.ts$/;

const CODE_FILE = /^(server|src|shared)\/.*\.tsx?$/;
/** Files that start the app or a tool, so nothing else imports them. */
const ENTRY_POINTS = new Set(['server/index.ts', 'src/main.tsx', 'src/phone/main.tsx']);
const moduleName = (file: string) => path.basename(file).replace(/\.tsx?$/, '');

/** Names of the modules that some file of the app imports. */
export function loadedModules(appSources: Map<string, string>): Set<string> {
  const names = new Set<string>();
  for (const source of appSources.values()) {
    for (const match of source.matchAll(/(?:from\s*|import\(\s*)['"]([^'"]+)['"]/g)) {
      names.add(path.basename(match[1]).replace(/\.(js|ts|tsx|cjs|mjs)$/, ''));
    }
  }
  return names;
}

const splitList = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

export function parseTraceabilityTsv(text: string): TraceabilityRow[] {
  const [header, ...lines] = text.trimEnd().split('\n');
  const columns = header.split('\t');
  const at = (cells: string[], name: string) => cells[columns.indexOf(name)] ?? '';
  return lines.map((line) => {
    const cells = line.split('\t');
    return {
      id: at(cells, 'id'),
      title: at(cells, 'title'),
      phase: at(cells, 'phase'),
      priority: at(cells, 'priority'),
      status: at(cells, 'status'),
      implementationFiles: splitList(at(cells, 'implementationFiles')),
      testFiles: splitList(at(cells, 'testFiles')),
      blockers: at(cells, 'blockers').trim() ? [at(cells, 'blockers').trim()] : [],
    };
  });
}

export function parseCodexStatuses(text: string): Map<string, string> {
  const [header, ...lines] = text.trimEnd().split('\n');
  const columns = header.split('\t');
  const idAt = columns.indexOf('id');
  const statusAt = columns.indexOf('status');
  return new Map(lines.map((line) => line.split('\t')).map((cells) => [cells[idAt], cells[statusAt]]));
}

/** Requirement IDs that each test file names in its own text. */
export function citedIdsByTestFile(testSources: Map<string, string>): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>();
  for (const [file, source] of testSources) result.set(file, new Set(source.match(/U1-\d{4}/g) ?? []));
  return result;
}

export function classifyRequirement(
  row: TraceabilityRow,
  cited: Map<string, Set<string>>,
): EvidenceClass {
  if ([...cited.values()].some((ids) => ids.has(row.id))) return 'id-tested';
  const code = row.implementationFiles.filter((file) => !DOC_FILE.test(file));
  if (code.length === 0) return 'docs-only';
  if (code.some((file) => DEVICE_MODULES.includes(file))) return 'needs-device';
  if (code.some((file) => OUTSIDE_APPROVAL_MODULES.includes(file))) return 'needs-outside-approval';
  return 'shared-test';
}

const emptyCounts = (): Record<EvidenceClass, number> => ({
  'id-tested': 0,
  'shared-test': 0,
  'docs-only': 0,
  'needs-device': 0,
  'needs-outside-approval': 0,
});

export function auditLedger(input: {
  rows: TraceabilityRow[];
  codexStatuses: Map<string, string>;
  testSources: Map<string, string>;
  fileExists: (relPath: string) => boolean;
  /** Source of the app itself (not its tests). When given, modules that nothing loads are reported. */
  appSources?: Map<string, string>;
}): LedgerAuditReport {
  const { rows, codexStatuses, testSources, fileExists, appSources } = input;
  const loaded = appSources ? loadedModules(appSources) : undefined;
  const cited = citedIdsByTestFile(testSources);
  const share = new Map<string, number>();
  for (const row of rows) for (const file of row.testFiles) share.set(file, (share.get(file) ?? 0) + 1);

  const integrity: IntegrityFinding[] = [];
  const byEvidenceClass = emptyCounts();
  const p0ByEvidenceClass = emptyCounts();
  const codexStatusOfImplemented: Record<string, number> = {};
  const requirements: AuditedRequirement[] = [];

  for (const row of rows) {
    for (const file of [...row.implementationFiles, ...row.testFiles]) {
      if (!fileExists(file)) integrity.push({ id: row.id, problem: `lists a file that does not exist: ${file}` });
    }
    for (const file of row.testFiles) {
      if (!TEST_GLOB.test(file)) {
        integrity.push({ id: row.id, problem: `lists a test file that npm test never runs: ${file}` });
      }
    }
    if (loaded) {
      for (const file of row.implementationFiles) {
        if (CODE_FILE.test(file) && !ENTRY_POINTS.has(file) && !loaded.has(moduleName(file))) {
          integrity.push({ id: row.id, problem: `lists a module that the app never loads: ${file}` });
        }
      }
    }
    if (row.status === 'implemented' && row.blockers.length) {
      integrity.push({ id: row.id, problem: `is implemented but still records a blocker: ${row.blockers[0]}` });
    }
    const evidenceClass = classifyRequirement(row, cited);
    byEvidenceClass[evidenceClass] += 1;
    if (row.priority === 'P0') p0ByEvidenceClass[evidenceClass] += 1;
    const codexStatus = codexStatuses.get(row.id) ?? null;
    if (row.status === 'implemented') {
      const key = codexStatus ?? 'not in Codex ledger';
      codexStatusOfImplemented[key] = (codexStatusOfImplemented[key] ?? 0) + 1;
    }
    requirements.push({
      id: row.id,
      title: row.title,
      priority: row.priority,
      evidenceClass,
      widestTestShare: Math.max(0, ...row.testFiles.map((file) => share.get(file) ?? 0)),
      codexStatus,
    });
  }

  return {
    schemaVersion: '1.0.0',
    total: rows.length,
    byEvidenceClass,
    p0ByEvidenceClass,
    codexStatusOfImplemented,
    integrity,
    requirements,
  };
}

export function readLedgerAudit(root: string): LedgerAuditReport {
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
  const testDir = path.join(root, 'tests');
  const testSources = new Map(
    fs
      .readdirSync(testDir)
      .filter((name) => name.endsWith('.ts'))
      .sort()
      .map((name) => [`tests/${name}`, fs.readFileSync(path.join(testDir, name), 'utf8')] as const),
  );
  const appSources = new Map<string, string>();
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else if (/\.(ts|tsx|cjs|mjs|js)$/.test(entry.name)) appSources.set(rel, fs.readFileSync(path.join(root, rel), 'utf8'));
    }
  };
  for (const dir of ['server', 'src', 'shared', 'electron', 'scripts']) if (fs.existsSync(path.join(root, dir))) walk(dir);
  return auditLedger({
    rows: parseTraceabilityTsv(read('docs/phase0/traceability-ledger.tsv')),
    codexStatuses: parseCodexStatuses(read('docs/engineering/feature-ledger.tsv')),
    testSources,
    fileExists: (rel) => fs.existsSync(path.join(root, rel)),
    appSources,
  });
}

export function renderLedgerAuditMarkdown(report: LedgerAuditReport): string {
  const classes = Object.keys(EVIDENCE_CLASS_LABELS) as EvidenceClass[];
  const lines = [
    '# Ledger audit',
    '',
    'Generated by `node --import tsx scripts/ledger-audit.ts`. Do not edit by hand; `tests/ledgerAudit.test.ts` fails when it is out of date.',
    '',
    `The traceability ledger lists ${report.total} requirements. This audit sorts each one by the evidence that stands behind its status. It changes no status.`,
    '',
    '## Evidence behind each requirement',
    '',
    '| Evidence | All | P0 |',
    '| --- | ---: | ---: |',
    ...classes.map((c) => `| ${EVIDENCE_CLASS_LABELS[c]} | ${report.byEvidenceClass[c]} | ${report.p0ByEvidenceClass[c]} |`),
    '',
    '## How the Codex feature ledger rates the requirements marked implemented',
    '',
    '| Codex status | Count |',
    '| --- | ---: |',
    ...Object.entries(report.codexStatusOfImplemented)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([status, count]) => `| ${status} | ${count} |`),
    '',
    '## Integrity findings',
    '',
    ...(report.integrity.length
      ? report.integrity.map((f) => `- ${f.id} ${f.problem}`)
      : ['None. Every listed file exists and is loaded by the app, and no implemented requirement still records a blocker.']),
    '',
    '## P0 requirements without a test that names them',
    '',
    '| ID | Title | Evidence | Widest shared test file |',
    '| --- | --- | --- | ---: |',
    ...report.requirements
      .filter((r) => r.priority === 'P0' && r.evidenceClass !== 'id-tested')
      .map((r) => `| ${r.id} | ${r.title.replace(/\|/g, '/').slice(0, 80)} | ${r.evidenceClass} | ${r.widestTestShare} |`),
    '',
  ];
  return lines.join('\n');
}
