import fs from 'node:fs';
import path from 'node:path';
import type { UpkeepReport } from '../shared/types.js';

type Release = NonNullable<UpkeepReport['release']>;
const commit = /^[0-9a-f]{40}$/;

export function installedRelease(root: string, arch: string = process.arch): Release | undefined {
  if (arch !== 'x64' && arch !== 'arm64') return;
  try {
    const stamp = JSON.parse(fs.readFileSync(path.join(root, 'build-stamp.json'), 'utf8'));
    if (stamp.kind !== 'electron-release' || typeof stamp.sourceCommit !== 'string' || !commit.test(stamp.sourceCommit)) return;
    return { installed: stamp.sourceCommit, arch };
  } catch {
    return;
  }
}

// The rolling tag can stay on the same commit while GitHub replaces its assets.
// Compare the build provenance from mac-package.yml, never the tag or version string.
export async function checkRelease(local: Release, request: typeof fetch = fetch): Promise<Release> {
  const response = await request('https://api.github.com/repos/U1-AU/U1-AI/releases/latest', {
    headers: { Accept: 'application/vnd.github+json' }, redirect: 'error', signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(`GitHub release check failed (HTTP ${response.status}).`);
  const data = await response.json() as {
    body?: string; draft?: boolean; prerelease?: boolean; assets?: { name: string; digest?: string; state?: string }[];
  };
  const latest = typeof data.body === 'string' && /^Built from commit `([a-f0-9]{40})`\.$/m.exec(data.body)?.[1];
  const name = `U1-Ai-macos-${local.arch}.zip`;
  const asset = Array.isArray(data.assets) && data.assets.find(item => item?.name === name && item.state === 'uploaded');
  if (!latest || data.draft || data.prerelease || !asset || !/^sha256:[0-9a-f]{64}$/.test(asset.digest ?? '')) {
    throw new Error('GitHub has no complete Mac release for this processor. Try again later.');
  }
  return { ...local, latest, digest: asset.digest };
}
