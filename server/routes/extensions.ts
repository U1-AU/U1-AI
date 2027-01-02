import crypto from 'node:crypto';
import express from 'express';
import { z } from 'zod';
import { pluginStore, readPack } from '../pulls.js';
import { store } from '../store.js';
import { startsProgram } from '../../shared/connectors.js';
import { finishSignIn, startSignIn } from '../connector-login.js';
import { closeConnector, findConnectors, forgetConnector, readTarget, saveConnectorKeys, testConnector } from '../connectors.js';
import { downloadSkill, searchRegistry } from '../directory.js';
import { clonePublicGithubRepo, detectCompanionApps, openCompanionApp, searchHfDatasets } from '../sources.js';
import { authorizedGithubProjects, githubProjectAccess } from '../githubProjects.js';
import { fetchPageText, searchWeb } from '../web.js';

export const extensionsRoutes = express.Router();
const router = extensionsRoutes;


router.post('/api/web/search', async (req, res) => {
  const schema = z.object({
    query: z.string().min(1).max(300),
    limit: z.number().int().min(1).max(10).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Search query is required' });
    return;
  }
  try {
    const result = await searchWeb(parsed.data.query, parsed.data.limit ?? 6);
    res.json(result);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err), sources: [] });
  }
});

router.post('/api/web/fetch', async (req, res) => {
  const schema = z.object({
    url: z.string().url().max(1000),
    maxChars: z.number().int().min(500).max(20000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid public URL is required' });
    return;
  }
  try {
    const page = await fetchPageText(parsed.data.url, parsed.data.maxChars ?? 8000);
    res.json(page);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get('/api/extensions', (_req, res) => {
  res.json({
    plugins: store.getPlugins(),
    mcpServers: store.getMcpServers(),
  });
});

// Live Hugging Face Spaces (apps) & GitHub Trending Repos with lightweight 15-min caching
const hfSpacesCache = new Map<string, { fetchedAt: number; payload: unknown }>();
const ghTrendingCache = new Map<string, { fetchedAt: number; payload: unknown }>();

router.get('/api/discover/hf-spaces', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const sort = req.query.sort === 'likes' ? 'likes' : 'trendingScore';
  const cacheKey = `${sort}:${q.toLowerCase()}`;
  const now = Date.now();
  const cached = hfSpacesCache.get(cacheKey);
  if (cached && now - cached.fetchedAt < 15 * 60 * 1000) {
    res.json(cached.payload);
    return;
  }
  try {
    const qs = new URLSearchParams({
      sort,
      direction: '-1',
      limit: '14',
    });
    if (q) qs.set('search', q);
    const hfRes = await fetch(`https://huggingface.co/api/spaces?${qs.toString()}`, {
      headers: { 'User-Agent': 'U1AiLocalStudio/1.0' },
      signal: AbortSignal.timeout(9000),
    });
    if (!hfRes.ok) throw new Error(`Hugging Face HTTP ${hfRes.status}`);
    const data = (await hfRes.json()) as Array<{
      id: string;
      author?: string;
      likes?: number;
      trendingScore?: number;
      sdk?: string;
      tags?: string[];
      lastModified?: string;
      cardData?: { title?: string; short_description?: string; sdk?: string };
    }>;
    const spaces = (Array.isArray(data) ? data : []).slice(0, 14).map((s) => {
      const [owner, ...rest] = s.id.split('/');
      return {
        id: s.id,
        title: s.cardData?.title || rest.join('/') || s.id,
        author: s.author || owner || 'community',
        description: (s.cardData?.short_description || '').slice(0, 140),
        sdk: s.sdk || s.cardData?.sdk || 'app',
        likes: s.likes ?? 0,
        trendingScore: s.trendingScore ?? 0,
        url: `https://huggingface.co/spaces/${s.id}`,
        lastModified: s.lastModified,
      };
    });
    const payload = { spaces, live: true, sort };
    hfSpacesCache.set(cacheKey, { fetchedAt: now, payload });
    res.json(payload);
  } catch (err) {
    res.json({
      spaces: [],
      live: false,
      sort,
      error: err instanceof Error ? err.message : 'Hugging Face Spaces unavailable right now.',
    });
  }
});

router.get('/api/discover/github-trending', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const filter = typeof req.query.filter === 'string' ? req.query.filter : 'trending-ai';
  const cacheKey = `${filter}:${q.toLowerCase()}`;
  const now = Date.now();
  const cached = ghTrendingCache.get(cacheKey);
  if (cached && now - cached.fetchedAt < 15 * 60 * 1000) {
    res.json(cached.payload);
    return;
  }

  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  let searchQ = q;
  if (!searchQ) {
    if (filter === 'local-ai') searchQ = 'local llm ollama gguf';
    else if (filter === 'agents') searchQ = 'ai agent mcp';
    else if (filter === 'web-ui') searchQ = 'react typescript ui dashboard';
    else if (filter === 'all-time') searchQ = 'stars:>50000';
    else searchQ = `ai created:>${thirtyDaysAgo}`;
  } else if (filter === 'trending-ai') {
    searchQ = `${searchQ} created:>${thirtyDaysAgo}`;
  }

  try {
    const qs = new URLSearchParams({
      q: searchQ,
      sort: 'stars',
      order: 'desc',
      per_page: '14',
    });
    const ghRes = await fetch(`https://api.github.com/search/repositories?${qs.toString()}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'U1AiLocalStudio/1.0',
      },
      signal: AbortSignal.timeout(9000),
    });
    if (!ghRes.ok) throw new Error(`GitHub HTTP ${ghRes.status}`);
    const data = (await ghRes.json()) as {
      items?: Array<{
        id: number;
        full_name: string;
        description: string | null;
        stargazers_count: number;
        forks_count: number;
        language: string | null;
        html_url: string;
        updated_at: string;
      }>;
    };
    const repos = (data.items ?? []).slice(0, 14).map((r) => ({
      id: r.id,
      fullName: r.full_name,
      description: (r.description || 'No description provided.').slice(0, 150),
      stars: r.stargazers_count,
      forks: r.forks_count,
      language: r.language || 'Code',
      url: r.html_url,
      updatedAt: r.updated_at,
    }));
    const payload = { repos, live: true, filter };
    ghTrendingCache.set(cacheKey, { fetchedAt: now, payload });
    res.json(payload);
  } catch (err) {
    res.json({
      repos: [],
      live: false,
      filter,
      error: err instanceof Error ? err.message : 'GitHub API unavailable right now.',
    });
  }
});

router.post('/api/extensions/plugins', (req, res) => {
  const schema = z.object({
    name: z.string().min(2).max(60),
    description: z.string().min(2).max(200),
    category: z.enum(['research', 'coding', 'design', 'data', 'security', 'productivity', 'custom']).optional().default('custom'),
    instruction: z.string().min(4).max(2400),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Name, description, and instruction are required' });
    return;
  }
  const plugin = store.addPlugin({
    id: `custom-${crypto.randomUUID()}`,
    name: parsed.data.name.trim(),
    description: parsed.data.description.trim(),
    category: parsed.data.category,
    instruction: parsed.data.instruction.trim(),
    enabled: true,
    builtin: false,
    createdAt: Date.now(),
  });
  res.status(201).json({ plugin, plugins: store.getPlugins() });
});

router.patch('/api/extensions/plugins/:id', (req, res) => {
  const schema = z.object({
    enabled: z.boolean().optional(),
    name: z.string().min(2).max(60).optional(),
    description: z.string().min(2).max(200).optional(),
    instruction: z.string().min(4).max(2400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid plugin update' });
    return;
  }
  const plugin = store.toggleOrUpdatePlugin(req.params.id, parsed.data);
  if (!plugin) {
    res.status(404).json({ error: 'Plugin not found' });
    return;
  }
  res.json({ plugin, plugins: store.getPlugins(), settings: store.getSettings() });
});

router.delete('/api/extensions/plugins/:id', (req, res) => {
  const ok = store.deletePlugin(req.params.id);
  if (!ok) {
    res.status(400).json({ error: 'Built-in plugins cannot be deleted (toggle them off instead)' });
    return;
  }
  res.json({ ok: true, plugins: store.getPlugins() });
});

const keysSchema = z.record(z.string().regex(/^[\w-]{1,80}$/), z.string().max(4000).regex(/^[^\r\n\0]*$/));

export function addConnector(name: string, target: string, keys: Record<string, string>) {
  const given = Object.fromEntries(Object.entries(keys).filter(([, value]) => value));
  const id = crypto.randomUUID();
  // Checked before anything is saved.
  const where = readTarget(target);
  saveConnectorKeys(id, given);
  return store.addMcpServer({
    id,
    name: name.trim(),
    ...where,
    keyNames: Object.keys(given),
    enabled: true,
    status: 'untested',
    createdAt: Date.now(),
  });
}

router.post('/api/extensions/mcp', (req, res) => {
  const parsed = z
    .object({
      name: z.string().trim().min(1).max(60),
      target: z.string().trim().min(1).max(2000),
      keys: keysSchema.default({}),
      /** The person saw the command and said that it may run */
      trusted: z.boolean().default(false),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Give the connector a name, and an address or a command.' });
    return;
  }
  const { name, target, keys, trusted } = parsed.data;
  if (startsProgram(target) && !trusted) {
    res.status(400).json({ error: 'Confirm that this program may run on your computer.' });
    return;
  }
  try {
    const server = addConnector(name, target, keys);
    res.status(201).json({ server, mcpServers: store.getMcpServers() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

/** Connectors in the settings of Claude, Codex and other apps. Key values never leave the server. */
router.get('/api/extensions/mcp/found', (_req, res) => {
  res.json({ found: findConnectors().map(({ app, name, target, keyNames }) => ({ app, name, target, keyNames })) });
});

router.post('/api/extensions/mcp/found', (req, res) => {
  const parsed = z.object({ app: z.string(), target: z.string(), trusted: z.literal(true) }).safeParse(req.body);
  const found = parsed.success && findConnectors().find((item) => item.app === parsed.data.app && item.target === parsed.data.target);
  if (!found) {
    res.status(404).json({ error: 'This connector is no longer there. Look again.' });
    return;
  }
  try {
    const server = addConnector(found.name.slice(0, 60), found.target, found.keys);
    res.status(201).json({ server, mcpServers: store.getMcpServers() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

/** The public directory of connectors. Its entries are written by their makers, and nobody checks what they do. */
router.get('/api/extensions/mcp/directory', async (req, res) => {
  const query = z.string().trim().min(2).max(80).safeParse(req.query.q);
  if (!query.success) {
    res.status(400).json({ error: 'Type at least two letters.' });
    return;
  }
  try {
    res.json({ found: await searchRegistry(query.data) });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

/** The browser comes back here after a sign-in. The value in `state` proves that U1 started it. */
router.get('/api/extensions/mcp/signed-in', async (req, res) => {
  const page = (title: string, text: string) =>
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title><style>body{display:grid;place-content:center;min-height:90vh;margin:0;padding:20px;text-align:center;font:16px system-ui;color:#ecebf3;background:#0c0c10}h1{font-weight:550;letter-spacing:-.03em}p{color:#b3b2bf;max-width:46ch}</style><div><img src="/u1-logo.svg" width="110" alt=""><h1>${title}</h1><p>${text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`)}</p></div></html>`;
  res.setHeader('Cache-Control', 'no-store');
  try {
    const id = await finishSignIn(new URL(req.originalUrl, 'http://127.0.0.1').searchParams);
    closeConnector(id);
    const server = store.getMcpServers().find((item) => item.id === id);
    const tested = server && (await testConnector(server));
    res.type('html').send(
      tested?.status === 'online'
        ? page('You are signed in', `${tested.name} is ready. You can close this page and go back to U1.`)
        : page('Signed in, but it does not answer', `${tested?.lastError ?? 'The connector was removed.'} Go back to U1 and press Check.`),
    );
  } catch (err) {
    res.status(400).type('html').send(page('Not signed in', err instanceof Error ? err.message : String(err)));
  }
});

router.post('/api/extensions/mcp/:id/sign-in', async (req, res) => {
  const server = store.getMcpServers().find((item) => item.id === req.params.id);
  if (!server) {
    res.status(404).json({ error: 'This connector no longer exists.' });
    return;
  }
  try {
    res.json({ page: await startSignIn(server) });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

/** Reads a skill from GitHub. The person sees its text before it is saved. */
router.get('/api/extensions/skill', async (req, res) => {
  try {
    res.json(await downloadSkill(z.string().max(500).parse(req.query.link)));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

/** Plugins that others share on GitHub. */
router.get('/api/extensions/store', async (_req, res) => {
  try {
    res.json({ plugins: await pluginStore() });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

/** What one plugin holds. Nothing is added yet. */
router.post('/api/extensions/pack', async (req, res) => {
  const parsed = z.object({ link: z.string().min(1).max(500), parts: z.array(z.string().max(300)).max(200).optional() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Paste a link to a plugin or a repository on GitHub.' });
    return;
  }
  try {
    res.json(await readPack(parsed.data.link, parsed.data.parts));
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.patch('/api/extensions/mcp/:id', (req, res) => {
  const parsed = z
    .object({ enabled: z.boolean().optional(), allowed: z.array(z.string().max(200)).max(200).optional() })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'This change to the connector is not valid.' });
    return;
  }
  const server = store.updateMcpServer(req.params.id, parsed.data);
  if (!server) {
    res.status(404).json({ error: 'This connector no longer exists.' });
    return;
  }
  if (!server.enabled) closeConnector(server.id);
  res.json({ server, mcpServers: store.getMcpServers() });
});

router.delete('/api/extensions/mcp/:id', (req, res) => {
  forgetConnector(req.params.id);
  store.deleteMcpServer(req.params.id);
  res.json({ ok: true, mcpServers: store.getMcpServers() });
});

router.post('/api/extensions/mcp/:id/test', async (req, res) => {
  const target = store.getMcpServers().find((item) => item.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'This connector no longer exists.' });
    return;
  }
  const server = await testConnector(target);
  res.json({ server, mcpServers: store.getMcpServers() });
});

router.get('/api/discover/hf-datasets', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  const rawSort = req.query.sort;
  const sort = rawSort === 'likes' || rawSort === 'trendingScore' ? rawSort : 'downloads';
  res.json(await searchHfDatasets(q, sort));
});

router.get('/api/discover/companion-apps', (_req, res) => {
  res.json({ apps: detectCompanionApps() });
});

router.post('/api/discover/companion-apps/open', async (req, res) => {
  const schema = z.object({ id: z.string().min(1).max(40) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'App id is required.' });
    return;
  }
  try {
    res.json(await openCompanionApp(parsed.data.id));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/api/apps/github-projects', async (req,res) => {
  const parsed = z.object({conversationId:z.string().min(1).max(160).optional()}).strict().safeParse(req.body);
  if (!parsed.success) { res.status(400).json({error:'Invalid GitHub project request.'}); return; }
  res.setHeader('Cache-Control','no-store');
  res.json(await authorizedGithubProjects(parsed.data.conversationId));
});

router.post('/api/apps/git-clone', async (req, res) => {
  const schema = z.object({ url: z.string().min(3).max(240), conversationId:z.string().min(1).max(160).optional() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Public GitHub URL or owner/repo is required.' });
    return;
  }
  try {
    if (!githubProjectAccess(parsed.data.conversationId)) { res.status(403).json({error:'Outside connections are blocked here.'}); return; }
    res.json(await clonePublicGithubRepo(parsed.data.url));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});
