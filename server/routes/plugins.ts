import express, { type Response } from 'express';
import { z } from 'zod';
import { closeConnector, forgetConnector } from '../connectors.js';
import { changePlugin, connectorOf, copyPlugin, installedPlugins, installPlugin, pluginsOnDisk, removePlugin, sourceOf } from '../plugins.js';
import { commandRules, forgetCommand } from '../rules.js';
import { forgetSearchKey, saveSearch, searchState, searchWithService } from '../searchService.js';
import { skillsIn } from '../skills.js';
import { store } from '../store.js';
import { validateWorkspaceRoot } from '../workspace.js';
import { forPerson } from '../plugins.js';
import { addConnector } from './extensions.js';
import { sandboxAvailable } from '../sandbox.js';
import { recentCommunityPacks, recentSkillPacks } from '../skillRadar.js';
import { approvePluginSource, previewPluginSource } from '../pluginSource.js';
import { projectPrivacy } from '../projectPrivacy.js';
import { isCommunityRadarKind, isCommunityPeriod, isCommunityScope } from '../../shared/skillRadar.js';

/** Plugins with all their files, the skills of a project, commands that need no question, and the search service. */
export const pluginRoutes = express.Router();
const router = pluginRoutes;

const everything = () => ({ installed: installedPlugins(), extras: store.getExtras(), mcpServers: store.getMcpServers() });
const fail = (res: Response, error: unknown, status = 400) => res.status(status).json({ error: error instanceof Error ? error.message : String(error) });

router.get('/api/plugins', (_req, res) => {
  res.json({ ...everything(), onDisk: pluginsOnDisk() });
});

router.post('/api/plugins/source/preview', async (req,res)=>{
  const body=z.object({link:z.string().max(500),conversationId:z.string().max(120).optional()}).strict().safeParse(req.body);
  if(!body.success)return void fail(res,'Paste a public GitHub source link.');
  try{res.json(await previewPluginSource(body.data.link,body.data.conversationId));}catch(error){fail(res,error);}
});
router.post('/api/plugins/source/install',(req,res)=>{
  const body=z.object({token:z.string().uuid(),approved:z.literal(true),conversationId:z.string().max(120).optional()}).strict().safeParse(req.body);
  if(!body.success)return void fail(res,'Review and explicitly approve this source first.');
  try{const plugin=approvePluginSource(body.data.token,body.data.conversationId);res.status(201).json({plugin,...everything()});}catch(error){fail(res,error);}
});

router.post('/api/plugins', async (req, res) => {
  const body = z
    .union([
      z.object({ link: z.string().min(1).max(500), name: z.string().trim().min(1).max(120), approved:z.literal(true), conversationId:z.string().max(120).optional(), parts: z.array(z.string().max(300)).max(200).optional() }),
      z.object({ path: z.string().min(1).max(1000), approved:z.literal(true), conversationId:z.string().max(120).optional() }),
    ])
    .safeParse(req.body);
  if (!body.success) return void fail(res, 'Review and explicitly approve the plugin import first.');
  try {
    const conversation=body.data.conversationId?store.getConversation(body.data.conversationId):undefined;
    if((body.data.conversationId&&!conversation)||projectPrivacy(conversation?.projectId,store.getSettings().projects).isolated)throw new Error('Import plugins outside a private project.');
    const plugin = 'path' in body.data ? copyPlugin(body.data.path) : await installPlugin(body.data.link, body.data.name, body.data.parts);
    for(const server of store.getMcpServers().filter(item=>item.pluginId===plugin.id)){store.updateMcpServer(server.id,{enabled:false});closeConnector(server.id);}
    res.status(201).json({ plugin, ...everything() });
  } catch (error) {
    fail(res, error, 502);
  }
});

/** Gets the newest files. The hooks stay off until the person agrees again, when anything changed. */
router.post('/api/plugins/:id/update', async (req, res) => {
  const decision=z.object({approved:z.literal(true),conversationId:z.string().max(120).optional()}).strict().safeParse(req.body);
  if(!decision.success)return void fail(res,'Review and approve the update first.');
  const conversation=decision.data.conversationId?store.getConversation(decision.data.conversationId):undefined;
  if((decision.data.conversationId&&!conversation)||projectPrivacy(conversation?.projectId,store.getSettings().projects).isolated)return void fail(res,'Update plugins outside a private project.');
  const source = sourceOf(req.params.id);
  if (!source) return void fail(res, 'This plugin is no longer here.', 404);
  if(source.reviewedSource)return void fail(res,'Pull from source and review the pinned instructions again to update this plugin.');
  try {
    const plugin = source.from.startsWith('/') ? copyPlugin(source.from) : await installPlugin(source.from, source.id, source.parts);
    for (const server of store.getMcpServers()) if (server.pluginId === source.id) {store.updateMcpServer(server.id,{enabled:false});closeConnector(server.id);}
    res.json({ plugin, ...everything() });
  } catch (error) {
    fail(res, error, 502);
  }
});

router.patch('/api/plugins/:id', (req, res) => {
  const body = z.object({ enabled: z.boolean().optional(), hooksOn: z.boolean().optional() }).safeParse(req.body);
  if (body.success && body.data.hooksOn === true && !sandboxAvailable()) {
    return void fail(res, 'Executable plugin hooks require a supported command sandbox. Skills and connectors remain available.');
  }
  const plugin = body.success && changePlugin(req.params.id, body.data);
  if (!plugin) return void fail(res, 'This plugin is no longer here.', 404);
  if (body.data!.enabled === false) {
    for (const server of store.getMcpServers().filter((item) => item.pluginId === plugin.id)) {
      store.updateMcpServer(server.id, { enabled: false });
      closeConnector(server.id);
    }
  }
  res.json({ plugin, ...everything() });
});

router.delete('/api/plugins/:id', (req, res) => {
  if (!removePlugin(req.params.id)) return void fail(res, 'This plugin is no longer here.', 404);
  for (const server of store.getMcpServers().filter((item) => item.pluginId === req.params.id)) {
    forgetConnector(server.id);
    store.deleteMcpServer(server.id);
  }
  res.json(everything());
});

router.post('/api/plugins/:id/connectors', (req, res) => {
  // The person saw the command or the address first.
  const body = z.object({ name: z.string().max(60), keys: z.record(z.string().regex(/^[\w-]{1,80}$/), z.string().max(4000).regex(/^[^\r\n\0]*$/)).default({}), trusted: z.literal(true) }).safeParse(req.body);
  const found = body.success && connectorOf(req.params.id, body.data.name);
  if (!found) return void fail(res, 'This connector can’t be added.');
  try {
    const old = store.getMcpServers().find((server) => server.pluginId === req.params.id && server.name === body.data!.name);
    if (old) {
      forgetConnector(old.id);
      store.deleteMcpServer(old.id);
    }
    const server = addConnector(body.data!.name, found.target, { ...found.fixed, ...body.data!.keys });
    store.updateMcpServer(server.id, { pluginId: req.params.id });
    res.status(201).json(everything());
  } catch (error) {
    fail(res, error);
  }
});

/** Skills and commands that a project, or the person, keeps for Claude Code and Codex. Those of plugins are in the library. */
router.get('/api/skills/trends',async(_req,res)=>{try{res.json(await recentSkillPacks());}catch(error){fail(res,error,502);}});
router.get('/api/community/trends/:kind',async(req,res)=>{
  if(!isCommunityRadarKind(req.params.kind))return void fail(res,'Unknown community category.');
  const period=req.query.period??'month',scope=req.query.scope??'updated';
  if(!isCommunityPeriod(period)||!isCommunityScope(scope))return void fail(res,'Unknown community date scope.');
  const id=req.query.conversationId;
  if(id!==undefined&&typeof id!=='string')return void fail(res,'Invalid conversation.');
  const allowed=()=>{
    const settings=store.getSettings(),conversation=id?store.getConversation(id):undefined;
    if(settings.blockOutside||(id&&!conversation)||projectPrivacy(conversation?.projectId,settings.projects).isolated)throw new Error('Outside connections are blocked or this project is private.');
  };
  try{allowed();res.json(await recentCommunityPacks(req.params.kind,{period,scope,allowed}));}catch(error){fail(res,error,502);}
});

router.get('/api/skills', (req, res) => {
  try {
    const root = typeof req.query.root === 'string' && req.query.root ? validateWorkspaceRoot(req.query.root) : null;
    res.json({ skills: skillsIn(root).filter((skill) => !skill.hidden && !('plugin' in skill)).map((skill) => ({ id: `file/${skill.name}`, name: skill.name, description: skill.about.slice(0, 200), instructions: forPerson(skill) })) });
  } catch (error) {
    fail(res, error);
  }
});

router.get('/api/command-rules', (_req, res) => {
  res.json({ rules: commandRules() });
});
router.post('/api/command-rules/forget', (req, res) => {
  const body = z.object({ root: z.string().max(2000), command: z.string().max(4000) }).safeParse(req.body);
  if (body.success) forgetCommand(body.data.root, body.data.command);
  res.json({ rules: commandRules() });
});

router.get('/api/search-service', (_req, res) => {
  res.json(searchState());
});
router.put('/api/search-service', async (req, res) => {
  const body = z.object({ service: z.enum(['free', 'brave', 'tavily', 'searxng']), address: z.string().max(500).optional(), key: z.string().trim().max(500).regex(/^\S*$/, 'A key has no spaces.').optional() }).safeParse(req.body);
  if (!body.success) return void fail(res, body.error.issues[0].message);
  try {
    const state = saveSearch(body.data);
    let problem: string | undefined;
    try {
      const found = await searchWithService('weather', 3);
      if (found && !found.sources.length) problem = 'It answers, but it found nothing for a test search.';
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
    res.json({ ...state, problem });
  } catch (error) {
    fail(res, error);
  }
});
router.delete('/api/search-service/:service', (req, res) => {
  const service = z.enum(['brave', 'tavily']).safeParse(req.params.service);
  if (!service.success) return void fail(res, 'There is no such key.', 404);
  res.json(forgetSearchKey(service.data));
});
