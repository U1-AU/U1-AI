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
  const response = await request('https://api.github.com/repos/U1-AU/U1-AI/releases/tags/latest', {
    headers: { Accept: 'application/vnd.github+json' }, redirect: 'error', signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(`GitHub release check failed (HTTP ${response.status}).`);
  if (!response.body) throw new Error('GitHub release metadata was unavailable.');
  const reader=response.body.getReader();
  const pieces:Buffer[]=[];let size=0;
  let parsed:unknown;
  try {
    for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>1_500_000)throw new Error();pieces.push(Buffer.from(part.value));}
    parsed=JSON.parse(Buffer.concat(pieces).toString('utf8'));
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error();
  }catch{throw new Error('GitHub release metadata could not be verified.');}
  finally{await reader.cancel().catch(()=>{});}
  const data = parsed as {
    tag_name?: string; body?: string; draft?: boolean; prerelease?: boolean; assets?: { name: string; digest?: string; state?: string }[];
  };
  // A rolling tag is not necessarily what GitHub marks Latest, and ambiguous provenance is not a valid update.
  const provenance = typeof data.body === 'string' ? [...data.body.matchAll(/^Built from commit `([a-f0-9]{40})`\.$/gm)] : [];
  const latest = provenance.length === 1 ? provenance[0][1] : undefined;
  const name = `U1-Ai-macos-${local.arch}.zip`;
  const asset = Array.isArray(data.assets) && data.assets.find(item => item?.name === name && item.state === 'uploaded');
  if (data.tag_name !== 'latest' || !latest || data.draft || data.prerelease || !asset || !/^sha256:[0-9a-f]{64}$/.test(asset.digest ?? '')) {
    throw new Error('GitHub has no complete Mac release for this processor. Try again later.');
  }
  return { ...local, latest, digest: asset.digest };
}
