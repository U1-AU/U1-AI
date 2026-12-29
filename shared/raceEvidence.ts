import type { RaceEntry, RaceTestResult } from './types.js';

export type EvidenceVerdict = 'not-run' | 'incomplete' | 'timeout' | 'failed' | 'regression' | 'review-verification' | 'improved' | 'passed' | 'baseline-unknown';

export const evidenceLabels: Record<EvidenceVerdict, string> = {
  'not-run': 'Not evaluated',
  incomplete: 'Incomplete result',
  timeout: 'Check timed out',
  failed: 'Candidate check failed',
  regression: 'Regression detected',
  'review-verification': 'Review changed verification',
  improved: 'Fail → pass',
  passed: 'Pass → pass',
  'baseline-unknown': 'Pass; baseline unknown',
};

function passed(test: RaceTestResult): boolean {
  return test.exitCode === 0 && !test.timedOut;
}

/** Heuristic, not a security boundary: test and build control surfaces merit review. */
export function verificationPaths(files: RaceEntry['files']): string[] {
  return files.map(({ path }) => path).filter((file) =>
    /(?:^|\/)(?:tests?|__tests__|specs?|fixtures?|__mocks__|\.github\/workflows)(?:\/|$)/i.test(file) ||
    /(?:^|\/)(?:test_[^/]+|[^/]+[._-](?:test|spec)(?:\.[^/]+)?|package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|pyproject\.toml|pytest\.ini|tox\.ini|Cargo\.(?:toml|lock)|go\.(?:mod|sum)|Makefile|(?:vitest|jest|playwright|cypress|vite|webpack|tsconfig|eslint)(?:[.-][^/]+)?)$/i.test(file)
  );
}

export function raceEvidence(entry: RaceEntry, testCommand: string): { verdict: EvidenceVerdict; verificationFiles: string[] } {
  const verificationFiles = verificationPaths(entry.files);
  const result = (verdict: EvidenceVerdict) => ({ verdict, verificationFiles });
  if (entry.state !== 'done' || entry.omittedFiles) return result('incomplete');
  if (!testCommand || !entry.test || !entry.files.length) return result('not-run');
  if (entry.test.timedOut) return result('timeout');
  if (!passed(entry.test)) return result(entry.baselineTest && passed(entry.baselineTest) ? 'regression' : 'failed');
  if (verificationFiles.length) return result('review-verification');
  if (!entry.baselineTest || entry.baselineTest.timedOut) return result('baseline-unknown');
  return result(passed(entry.baselineTest) ? 'passed' : 'improved');
}
