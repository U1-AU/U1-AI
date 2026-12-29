// The policy is deliberately separate from Git and the installer. Callers must collect
// fresh local/ref/worktree evidence immediately before invoking the trusted installer.
import type { UpkeepChange } from '../shared/types.js';

type TestedChange = Pick<UpkeepChange, 'kind' | 'state' | 'base' | 'commit' | 'percent' | 'sensitive'>;

export interface AutoUpdateEvidence {
  optIn?: boolean;
  blockOutside?: boolean;
  installed?: boolean;
  idle?: boolean;
  sourceClean?: boolean;
  candidateClean?: boolean;
  /** Full origin URL, not parsed display text or a user-supplied repository name. */
  originUrl?: string;
  /** Checked-out local branch (git symbolic-ref --short HEAD). */
  sourceBranch?: string;
  /** Fully qualified ref fetched from the canonical remote. */
  remoteRef?: string;
  sourceHead?: string;
  /** Exact source commit recorded in the running installed build stamp. */
  installedCommit?: string;
  remoteHead?: string;
  candidateHead?: string;
  /** Success of git merge-base --is-ancestor SOURCE REMOTE, not merely unequal SHAs. */
  fastForward?: boolean;
  /** A successful canonical fetch made for this exact decision; not a cached ref. */
  freshRemote?: boolean;
  /** The raw diff reports only regular non-executable files (100644; 000000 for additions/deletions). */
  regularFilesOnly?: boolean;
  change?: TestedChange;
  /** Fresh git diff --name-only --no-renames -z SOURCE REMOTE; both sides of a rename. */
  changedPaths?: readonly string[];
}

export type AutoUpdateDecision = { allowed: true } | { allowed: false; reason: string };

/** Only standard, credential-free forms of the intended remote. Exact host/owner/repository. */
export function isCanonicalUpdateOrigin(url: string | undefined): boolean {
  return typeof url === 'string' && url === url.trim() && /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)U1-AU\/U1-AI(?:\.git)?\/?$/i.test(url);
}

/** Very narrow auto-install scope. Executable code, SVG/HTML, configuration, npm, CI,
 *  tests, updater, permissions and unknown file types remain manually reviewed. */
export function requiresManualReview(file: string): boolean {
  if (typeof file !== 'string' || /[\\:\u0000-\u001f\u007f\ufffd]/.test(file)) return true;
  const parts = file.split('/');
  if (parts.some((part) => !part || part.startsWith('.'))) return true;
  return !(
    /^docs\/.+\.(?:md|txt|tsv)$/i.test(file) ||
    /^src\/.+\.css$/i.test(file) ||
    /^public\/.+\.(?:png|jpe?g|webp|ico|avif)$/i.test(file) ||
    /^(?:README|CHANGELOG)\.md$/i.test(file)
  );
}

const commit = (value: unknown): value is string => typeof value === 'string' && value.length === 40 && /^[a-f0-9]{40}$/.test(value);
const deny = (reason: string): AutoUpdateDecision => ({ allowed: false, reason });

/** No guessing and no treating a passed local check as authority to merge a development branch.
 *  This policy relies on a trusted fetched canonical origin, not an independently signed release. */
export function evaluateAutoUpdate(evidence: AutoUpdateEvidence): AutoUpdateDecision {
  const e = evidence;
  if (e.optIn !== true) return deny('Automatic installation is not enabled.');
  if (e.blockOutside !== false) return deny('Outside connections are blocked or unknown.');
  if (e.installed !== true) return deny('Automatic installation is only for installed copies.');
  if (e.idle !== true) return deny('The workspace is busy or could not be confirmed idle.');
  if (e.sourceClean !== true || e.candidateClean !== true) return deny('The source or tested worktree has uncommitted changes.');
  if (!isCanonicalUpdateOrigin(e.originUrl) || e.sourceBranch !== 'main' || e.remoteRef !== 'refs/remotes/origin/main') {
    return deny('Only the canonical U1-AU/U1-AI main branch is eligible.');
  }
  const c = e.change;
  if (!c || c.kind !== 'update' || c.state !== 'ready' || c.percent !== 100) return deny('No update has passed every check.');
  if (![e.sourceHead, e.installedCommit, e.remoteHead, e.candidateHead, c.base, c.commit].every(commit)) return deny('The exact tested commit cannot be verified.');
  if (e.installedCommit !== e.sourceHead) return deny('The installed build is not bound to the current source commit.');
  if (e.freshRemote !== true) return deny('The canonical main branch must be fetched again before installation.');
  if (e.sourceHead === e.remoteHead || e.fastForward !== true) return deny('The remote main branch is not a fast-forward update.');
  if (c.base !== e.sourceHead || c.commit !== e.remoteHead || c.commit !== e.candidateHead) {
    return deny('The source or tested commit changed since it passed the checks.');
  }
  if (e.regularFilesOnly !== true || !Array.isArray(c.sensitive) || c.sensitive.length !== 0 || !Array.isArray(e.changedPaths) || !e.changedPaths.length) {
    return deny('The file review evidence is absent or requires manual review.');
  }
  if (e.changedPaths.some(requiresManualReview)) return deny('An executable, sensitive, or unknown file needs manual review.');
  return { allowed: true };
}

/** Parse the NUL-delimited output of git diff --raw --no-abbrev --no-renames -z.
 *  Do not trim its contents: path bytes and regular file modes are part of the evidence. */
export function readAutoUpdateDiff(raw: string): { changedPaths: string[]; regularFilesOnly: boolean } {
  const invalid = { changedPaths: [], regularFilesOnly: false };
  if (!raw || !raw.endsWith('\0')) return invalid;
  const records = raw.slice(0, -1).split('\0');
  if (!records.length || records.length % 2) return invalid;
  const changedPaths: string[] = [];
  for (let i = 0; i < records.length; i += 2) {
    const meta = records[i].match(/^:(100644|000000) (100644|000000) ([a-f0-9]{40}) ([a-f0-9]{40}) ([AMD])$/);
    if (!meta || !records[i + 1]) return invalid;
    const [, from, to, , , status] = meta;
    if (status === 'M' && (from !== '100644' || to !== '100644') ||
        status === 'A' && (from !== '000000' || to !== '100644') ||
        status === 'D' && (from !== '100644' || to !== '000000')) return invalid;
    if (changedPaths.includes(records[i + 1])) return invalid;
    changedPaths.push(records[i + 1]);
  }
  return { changedPaths, regularFilesOnly: true };
}
