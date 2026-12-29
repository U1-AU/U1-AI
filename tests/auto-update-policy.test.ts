import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAutoUpdate, isCanonicalUpdateOrigin, requiresManualReview, readAutoUpdateDiff, type AutoUpdateEvidence } from '../server/autoUpdatePolicy.js';

const before = 'a'.repeat(40);
const after = 'b'.repeat(40);
const other = 'c'.repeat(40);
const base: AutoUpdateEvidence = {
  optIn: true, blockOutside: false, installed: true, idle: true,
  originUrl: 'https://github.com/U1-AU/U1-AI.git', sourceBranch: 'main',
  remoteRef: 'refs/remotes/origin/main',
  sourceHead: before, installedCommit: before, remoteHead: after, candidateHead: after,
  sourceClean: true, candidateClean: true, fastForward: true, freshRemote: true, regularFilesOnly: true,
  change: { kind: 'update', state: 'ready', base: before, commit: after, percent: 100, sensitive: [] },
  changedPaths: ['docs/engineering/notes.md', 'src/shell.css', 'public/icon.webp'],
};

const check = (patch: Partial<AutoUpdateEvidence>) => evaluateAutoUpdate({ ...base, ...patch });
const deny = (patch: Partial<AutoUpdateEvidence>) => {
  const result = check(patch);
  assert.equal(result.allowed, false, JSON.stringify(patch));
  assert.ok('reason' in result && result.reason);
};

test('eligible installed main fast-forward has exact tested and clean commit', () => {
  assert.deepEqual(check({}), { allowed: true });
});

test('canonical repository URL accepts standard git transports only', () => {
  for (const url of [
    'https://github.com/U1-AU/U1-AI.git', 'https://github.com/u1-au/u1-ai',
    'git@github.com:U1-AU/U1-AI.git', 'ssh://git@github.com/U1-AU/U1-AI.git',
  ]) assert.equal(isCanonicalUpdateOrigin(url), true, url);
  for (const url of [
    undefined, 'http://github.com/U1-AU/U1-AI', 'https://github.com.evil.test/U1-AU/U1-AI',
    'https://github.com/U1-AU/other', 'https://github.com/fork/U1-AI',
    'https://token@github.com/U1-AU/U1-AI', 'https://github.com:443/U1-AU/U1-AI',
    'https://github.com/U1-AU/U1-AI.git?ref=main', 'https://github.com/U1-AU/U1-AI.git#main',
    'https://github.com/U1-AU/U1-AI/pull/1', 'file:///tmp/repo', 'git@other.test:U1-AU/U1-AI', 'https://github.com/U1-AU/U1-AI\n',
  ]) assert.equal(isCanonicalUpdateOrigin(url), false, String(url));
});

test('opt-in, installed app, network policy, idle state, and clean worktrees are required', () => {
  for (const key of ['optIn', 'installed', 'idle', 'sourceClean', 'candidateClean', 'fastForward', 'freshRemote', 'regularFilesOnly'] as const) {
    deny({ [key]: false }); deny({ [key]: undefined });
  }
  deny({ blockOutside: true }); deny({ blockOutside: undefined });
  assert.equal(evaluateAutoUpdate({}).allowed, false);
});

test('drafts, arbitrary branches and detached source are never automatically applied', () => {
  for (const sourceBranch of [undefined, 'master', 'codex/new-feature', 'HEAD', 'refs/pull/23/head']) deny({ sourceBranch });
  for (const remoteRef of [undefined, 'main', 'refs/remotes/origin/HEAD', 'refs/pull/23/head']) deny({ remoteRef });
  deny({ originUrl: 'https://github.com/other/U1-AI.git' });
  deny({ change: { ...base.change!, state: 'draft' } });
  deny({ change: { ...base.change!, state: 'failed' } });
  deny({ change: { ...base.change!, state: 'testing' } });
  deny({ change: { ...base.change!, kind: 'improve' } });
  deny({ change: { ...base.change!, percent: 99 } });
});

test('stale test, changed upstream tip, missing ancestry and invalid commit references are denied', () => {
  deny({ remoteHead: other });
  deny({ candidateHead: other });
  deny({ sourceHead: other });
  deny({ installedCommit: other });
  deny({ installedCommit: undefined });
  deny({ remoteHead: before });
  deny({ candidateHead: 'HEAD' });
  deny({ sourceHead: 'abc' }); deny({ sourceHead: before + '\n' });
  deny({ change: { ...base.change!, commit: undefined } });
  deny({ change: { ...base.change!, base: other } });
  deny({ change: { ...base.change!, commit: other } });
});

test('sensitive, executable, unknown, malformed or missing path evidence requires a human', () => {
  for (const file of [
    'package-lock.json', 'package.json', 'install-app.sh', 'apply-update.sh', 'server/upkeep.ts',
    'server/security.ts', 'server/routes/system.ts', 'server/autoUpdatePolicy.ts', 'electron/main.cjs',
    'scripts/rebuild.ts', '.github/workflows/tests.yml', 'shared/types.ts', 'tests/upkeep.test.ts',
    'src/App.tsx', 'src/lib/door.ts', 'public/untrusted.svg', 'public/index.html', 'docs/script.sh',
    '../src/a.css', '/src/a.css', 'src//a.css', 'docs/.git/hooks/script.md', 'src/../../a.css',
    'src\\fake.css', 'src/a\u0000.css',
  ]) {
    assert.equal(requiresManualReview(file), true, JSON.stringify(file));
    deny({ changedPaths: [...base.changedPaths!, file] });
  }
  for (const file of base.changedPaths!) assert.equal(requiresManualReview(file), false);
  deny({ changedPaths: [] });
  deny({ changedPaths: undefined });
  deny({ change: { ...base.change!, sensitive: ['server/upkeep.ts'] } });
  deny({ change: { ...base.change!, sensitive: undefined } });
});

test('raw diff checks regular file modes and rejects symlinks, executable files and malformed records', () => {
  const raw = `:${'100644'} 100644 ${before} ${after} M\0src/style.css\0:000000 100644 ${'0'.repeat(40)} ${after} A\0public/image.png\0`;
  assert.deepEqual(readAutoUpdateDiff(raw), { changedPaths: ['src/style.css', 'public/image.png'], regularFilesOnly: true });
  assert.equal(readAutoUpdateDiff(raw.replace('100644 100644', '100644 120000')).regularFilesOnly, false);
  assert.equal(readAutoUpdateDiff(raw.replace('100644 100644', '100644 100755')).regularFilesOnly, false);
  assert.equal(readAutoUpdateDiff(raw.slice(0, -1)).regularFilesOnly, false);
  assert.equal(readAutoUpdateDiff('').regularFilesOnly, false);
});
