import { createHash } from 'node:crypto';
import { raceEvidence } from '../shared/raceEvidence.js';
import { cloudProviderOf } from '../shared/models.js';
import type { Race, RaceTestResult } from '../shared/types.js';

/** Deterministic JSON serialization so SHA-256 verification never depends on key insertion order. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

const digest = (text: string) => createHash('sha256').update(text).digest('hex');

function check(result?: RaceTestResult) {
  if (!result) return null;
  return {
    exitCode: result.exitCode,
    durationMs: result.durationMs,
    timedOut: result.timedOut ?? null,
    retainedOutputSha256: digest(result.output),
  };
}

export interface EvidencePassportDocument {
  manifestFormat: 'u1-evidence-passport';
  schemaVersion: 1;
  evidence: {
    version: 1;
    id: string;
    createdAt: number;
    commit: string;
    taskSha256: string;
    commandSha256: string | null;
    environment: Race['environment'] | null;
    isolation: 'macos-seatbelt' | 'none' | 'unknown';
    keptIndex: number | null;
    independentReview: null;
    securityScan: null;
    verificationNotice: string;
    candidates: Array<{
      model: string;
      provider: string | null;
      state: Race['entries'][number]['state'];
      verdict: ReturnType<typeof raceEvidence>['verdict'];
      verificationFiles: string[];
      baseline: ReturnType<typeof check>;
      candidate: ReturnType<typeof check>;
      attempts: Race['entries'][number]['attempts'] | null;
      durationMs: number | null;
      actualCostUSD: null;
      omittedFiles: number | null;
      files: Array<{
        path: string;
        status: Race['entries'][number]['files'][number]['status'];
        added: number;
        removed: number;
        contentSha256: string | null;
      }>;
    }>;
  };
  sha256: string;
}

/** Project paths, model names and commit IDs are disclosed. Keep free text, prompts and logs out of the export. */
export function passport(race: Race, contents: Record<string, string | null>[]): EvidencePassportDocument {
  const evidence: EvidencePassportDocument['evidence'] = {
    version: 1,
    id: race.id,
    createdAt: race.createdAt,
    commit: race.base,
    taskSha256: digest(race.task),
    commandSha256: race.testCommand ? digest(race.testCommand) : null,
    environment: race.environment ?? null,
    isolation: race.environment?.isolation ?? 'unknown',
    keptIndex: race.kept ?? null,
    independentReview: null,
    securityScan: null,
    verificationNotice:
      'A passing test command is evidence, not proof of correctness. Verification-file detection is heuristic.',
    candidates: race.entries.map((entry, i) => ({
      model: entry.model,
      provider: cloudProviderOf(entry.model) ?? race.environment?.provider ?? null,
      state: entry.state,
      ...raceEvidence(entry, race.testCommand),
      baseline: check(entry.baselineTest),
      candidate: check(entry.test),
      attempts: entry.attempts ?? null,
      durationMs: entry.durationMs ?? null,
      actualCostUSD: null,
      omittedFiles: entry.omittedFiles ?? null,
      files: entry.files.map(({ path, status, added, removed }) => {
        const content = contents[i]?.[path];
        return { path, status, added, removed, contentSha256: typeof content === 'string' ? digest(content) : null };
      }),
    })),
  };
  return {
    manifestFormat: 'u1-evidence-passport',
    schemaVersion: 1,
    evidence,
    sha256: digest(canonicalJson(evidence)),
  };
}

/** Verifies that an exported Evidence Passport's SHA-256 matches its canonical evidence payload. */
export function verifyPassport(doc: Partial<EvidencePassportDocument>): boolean {
  if (!doc || typeof doc !== 'object' || !doc.evidence || typeof doc.sha256 !== 'string') return false;
  return digest(canonicalJson(doc.evidence)) === doc.sha256;
}
