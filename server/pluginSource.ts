import crypto from 'node:crypto';
import type { PluginSourcePreview } from '../shared/plugins.js';
import { installReviewedSkills } from './plugins.js';
import { projectPrivacy } from './projectPrivacy.js';
import { store } from './store.js';

const sha = /^[a-f0-9]{40}$/;
const skillPath = /^skills\/[A-Za-z0-9][A-Za-z0-9_-]{0,79}\/SKILL\.md$/;
const manifests = ['.claude-plugin/plugin.json', '.codex-plugin/plugin.json', 'plugin.json'];
const maxSkills = 8;
const maxFile = 60_000;
const expiresMs = 10 * 60_000;
type Json = Record<string, unknown>;
function obj(value: unknown): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid GitHub metadata.');
  return value as Json;
}

/** A root public repository, or a root tree at an exact full commit. No arbitrary URLs. */
export function parsePluginSource(link: string) {
  const match = /^https:\/\/github\.com\/([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9][A-Za-z0-9_.-]{0,99})(?:\/tree\/([a-f0-9]{40}))?\/?$/.exec(link.trim());
  if (!match || match[2].endsWith('.git') || match[2].includes('..')) throw new Error('Use a public GitHub repository link or its root tree at a full commit SHA.');
  return { owner: match[1], repo: match[2], commit: match[3] };
}

export function assertPluginSourceAllowed(conversationId?: string) {
  const settings = store.getSettings();
  const conversation = conversationId ? store.getConversation(conversationId) : undefined;
  const privacy = projectPrivacy(conversation?.projectId, settings.projects);
  if (settings.blockOutside || (conversationId && !conversation) || privacy.localOnly || privacy.isolated) throw new Error('Source pulls are unavailable while outside connections are blocked or this project is private.');
}

async function github(path: string, fetcher: typeof fetch, limit: number, allowed: () => void): Promise<Json> {
  allowed();
  const response = await fetcher('https://api.github.com' + path, {
    redirect: 'error', signal: AbortSignal.timeout(12_000), headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'U1-AI-source-preview' },
  });
  if (!response.ok || !response.body) { await response.body?.cancel(); throw new Error('GitHub source unavailable (' + response.status + ').'); }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new Error('Repository metadata is too large for a safe preview.');
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => {}); }
  allowed();
  return obj(JSON.parse(Buffer.concat(chunks).toString('utf8')));
}

async function blob(base: string, hash: string, fetcher: typeof fetch, allowed: () => void) {
  if (!sha.test(hash)) throw new Error('Invalid source blob.');
  const data = await github(base + '/git/blobs/' + hash, fetcher, 100_000, allowed);
  if (data.encoding !== 'base64' || typeof data.content !== 'string' || typeof data.size !== 'number' || data.size < 1 || data.size > maxFile) throw new Error('Only bounded text instruction files are supported.');
  const bytes = Buffer.from(data.content,'base64');
  if (bytes.length !== data.size || crypto.createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex') !== hash) throw new Error('Source blob integrity check failed.');
  const text = new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  if (text.includes('\0')) throw new Error('Binary content is not supported.');
  return text;
}

export async function inspectPluginSource(link: string, fetcher = fetch, allowed = () => {}) {
  const place = parsePluginSource(link);
  const full = place.owner + '/' + place.repo;
  const base = '/repos/' + full;
  const repository = await github(base,fetcher,100_000,allowed);
  if (repository.private !== false || typeof repository.full_name !== 'string' || repository.full_name.toLowerCase() !== full.toLowerCase()) throw new Error('Repository identity could not be confirmed.');
  const license = obj(repository.license).spdx_id;
  if (typeof license !== 'string' || !/^[A-Za-z0-9.+-]{1,60}$/.test(license) || license === 'NOASSERTION' || license === 'NONE') throw new Error('The repository must declare a recognized license.');
  const ref = place.commit ?? repository.default_branch;
  if (typeof ref !== 'string' || !ref || ref.length > 200) throw new Error('Invalid source branch.');
  const commitData = await github(base + '/commits/' + encodeURIComponent(ref),fetcher,500_000,allowed);
  const commit = String(commitData.sha);
  const treeHash = String(obj(obj(commitData.commit).tree).sha);
  if (!sha.test(commit) || (place.commit && commit !== place.commit) || !sha.test(treeHash)) throw new Error('Could not pin this source to an exact commit.');
  const tree = await github(base + '/git/trees/' + treeHash + '?recursive=1',fetcher,1_000_000,allowed);
  if (tree.truncated !== false || !Array.isArray(tree.tree)) throw new Error('The source tree is too large to inspect safely.');
  const files = tree.tree.map(obj).filter(item => item.type === 'blob' && item.mode === '100644' && typeof item.path === 'string' && typeof item.sha === 'string');
  const manifest = manifests.map(path => files.find(file => file.path === path)).find(Boolean);
  if (!manifest) throw new Error('No supported root Claude or Codex plugin manifest was found.');
  const manifestText = await blob(base,String(manifest.sha),fetcher,allowed);
  const descriptor = obj(JSON.parse(manifestText));
  const name = typeof descriptor.name === 'string' ? descriptor.name.trim() : '';
  if (!/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,79}$/.test(name)) throw new Error('The plugin manifest has no valid name.');
  const description = typeof descriptor.description === 'string' ? descriptor.description.slice(0,400) : '';
  const skillFiles = files.filter(file => skillPath.test(String(file.path)));
  if (!skillFiles.length || skillFiles.length > maxSkills) throw new Error('Choose a root plugin with 1–8 standard skills/<name>/SKILL.md text files.');
  const skills: PluginSourcePreview['skills'] = [];
  for (const file of skillFiles) skills.push({ path:String(file.path), text:await blob(base,String(file.sha),fetcher,allowed) });
  const madeFor = manifest.path === '.claude-plugin/plugin.json' ? 'Claude' : 'Codex';
  return { name,description,repository:repository.full_name,commit,license,madeFor,manifest:manifestText,skills } satisfies Omit<PluginSourcePreview,'token'>;
}

const previews = new Map<string,{preview: Omit<PluginSourcePreview,'token'>; conversationId?:string; expires:number}>();
export async function previewPluginSource(link:string,conversationId?:string) {
  assertPluginSourceAllowed(conversationId);
  const preview=await inspectPluginSource(link,fetch,()=>assertPluginSourceAllowed(conversationId));
  const token=crypto.randomUUID();
  for (const [key,value] of previews) if(value.expires<Date.now())previews.delete(key);
  while(previews.size>=10)previews.delete(previews.keys().next().value!);
  previews.set(token,{preview,conversationId,expires:Date.now()+expiresMs});
  return {...preview,token};
}

export function approvePluginSource(token:string,conversationId?:string) {
  assertPluginSourceAllowed(conversationId);
  const entry=previews.get(token);
  if(!entry||entry.expires<Date.now()||entry.conversationId!==conversationId)throw new Error('Review this source again before installing.');
  previews.delete(token);
  return installReviewedSkills(entry.preview);
}
