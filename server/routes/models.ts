import express from 'express';
import { runsOnline } from '../../shared/models.js';
import { z } from 'zod';
import type { ModelTrial } from '../../shared/types.js';
import { turns } from '../answers.js';
import { modelOptions } from '../pulls.js';
import { runTrial } from '../trial.js';
import { store } from '../store.js';
import {
    copyOllamaModel,
    createOllamaCustomModel,
    listInstalledModels,
    normalizeModelPullRef,
    setOllamaModelKeepAlive,
    showOllamaModel
} from '../providers.js';
import { listCloudModels } from '../cloud.js';
import { checkModelUpdates, runAutoUpdatePass } from '../updates.js';
import { readHub, searchHub } from '../huggingface.js';
import {
  detectLocalInferenceServers,
  HF_MEDIA_TASKS,
  importLocalGguf,
  searchHfMediaModels,
  searchOllamaLibrary,
  type HfMediaTask,
} from '../sources.js';
import { HUB_FILTERS } from '../../shared/modelTags.js';
import { downloadManager } from '../downloads.js';
import { modelStorageFreeBytes } from '../system.js';

export const modelsRoutes = express.Router();
const router = modelsRoutes;


router.get('/api/models/updates', async (req, res) => {
  const force = req.query.force === '1';
  const result = await checkModelUpdates(store.getSettings(), force);
  res.json(result);
});

router.post('/api/models/auto-update', async (_req, res) => {
  const updated = await runAutoUpdatePass(store.getSettings());
  const status = await checkModelUpdates(store.getSettings(), true);
  res.json({ updated, ...status });
});

router.get('/api/models', async (_req, res) => {
  const settings = store.getSettings();
  const cloud = await listCloudModels();
  try {
    const models = await listInstalledModels(settings);
    res.json({ models: [...models.filter(model=>settings.allowPaidModels===true||(!model.remote&&!runsOnline(model.name))), ...cloud], online: true });
  } catch (err) {
    res.json({
      models: cloud,
      online: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

const HubSearch = z.object({
  q: z.string().max(200).catch(''),
  fit: z.enum(['0', '1']).catch('1'),
  sort: z.enum(['trending', 'downloads', 'likes', 'newest']).catch('trending'),
  // "uncensored,vision". Hugging Face lists the models that have every one of them.
  tags: z
    .string()
    .catch('')
    .transform((text) => HUB_FILTERS.filter((id) => text.split(',').includes(id))),
});

router.get('/api/hf/search', async (req, res) => {
  const { q, fit, sort, tags } = HubSearch.parse(req.query);
  try {
    res.json({ models: await searchHub({ query: q, fitsOnly: fit === '1', sort, filters: tags }) });
  } catch (err) {
    res.status(502).json({ models: [], error: err instanceof Error ? err.message : String(err) });
  }
});

router.get('/api/hf/model', async (req, res) => {
  try {
    res.json(await readHub(String(req.query.repo ?? '')));
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

/** The versions of a model on ollama.com, to choose from before pulling. */
router.get('/api/models/options', async (req, res) => {
  try {
    res.json({ options: await modelOptions(String(req.query.model ?? '')) });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.get('/api/models/downloads', (_req, res) => {
  // Reuse existing download polling for fresh model-volume storage; null explicitly means unavailable.
  res.json({ downloads: downloadManager.list(), modelStorageFreeBytes: modelStorageFreeBytes() ?? null });
});

router.post('/api/models/pull/start', (req, res) => {
  const schema = z.object({
    model: z.string().min(1).max(240),
    quant: z.string().max(40).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid model name' });
    return;
  }
  try {
    const job = downloadManager.start(store.getSettings(), parsed.data.model, parsed.data.quant);
    res.status(202).json({ job, downloads: downloadManager.list() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/api/models/downloads/cancel', (req, res) => {
  const id = typeof req.body?.id === 'string' ? req.body.id : '';
  const ok = downloadManager.cancel(id);
  res.json({ ok, downloads: downloadManager.list() });
});

router.post('/api/models/downloads/dismiss', (req, res) => {
  const id = typeof req.body?.id === 'string' ? req.body.id : '';
  const ok = downloadManager.dismiss(id);
  res.json({ ok, downloads: downloadManager.list() });
});

router.post('/api/models/pull', async (req, res) => {
  const schema = z.object({
    model: z.string().min(1).max(240),
    quant: z.string().max(40).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid model name' });
    return;
  }
  const settings = store.getSettings();
  let normalizedModel: string;
  try {
    normalizedModel = normalizeModelPullRef(parsed.data.model, parsed.data.quant);
    downloadManager.start(settings, parsed.data.model, parsed.data.quant);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    return;
  }

  // Stream progress as a read-only observer — client disconnect NEVER cancels the background download!
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let closed = false;
  res.on('close', () => {
    closed = true;
  });

  const interval = setInterval(() => {
    if (closed || res.writableEnded) {
      clearInterval(interval);
      return;
    }
    const job = downloadManager.list().find((j) => j.id === normalizedModel);
    if (!job) {
      clearInterval(interval);
      res.end();
      return;
    }
    res.write(
      `data: ${JSON.stringify({
        status: job.state === 'completed' ? 'success' : job.status,
        percent: job.percent,
        completed: job.completed,
        total: job.total,
        error: job.error,
        model: job.model,
      })}\n\n`,
    );
    if (job.state !== 'downloading') {
      clearInterval(interval);
      res.end();
    }
  }, 450);
});

router.post('/api/models/load', async (req, res) => {
  const schema = z.object({ model: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid model name' });
    return;
  }
  try {
    await setOllamaModelKeepAlive(store.getSettings(), parsed.data.model, '15m');
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/api/models/unload', async (req, res) => {
  const schema = z.object({ model: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid model name' });
    return;
  }
  if (turns.list().some(turn => turn.model === parsed.data.model)) { res.status(409).json({ error: 'This model has a running or queued chat. Stop or finish it first.' }); return; }
  try {
    await setOllamaModelKeepAlive(store.getSettings(), parsed.data.model, 0);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/api/models/delete', async (req, res) => {
  const parsed=z.object({model:z.string().trim().min(1).max(240),confirm:z.string().min(1).max(240)}).safeParse(req.body);
  if(!parsed.success || parsed.data.model!==parsed.data.confirm) {res.status(400).json({error:'Confirm the exact installed model name before deleting.'});return;}
  const name=parsed.data.model;
  const settings=store.getSettings();
  const url=URL.parse(settings.ollamaUrl);
  if(settings.provider!=='ollama'||!url||!['http:','https:'].includes(url.protocol)||!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.username||url.password||url.search||url.hash||url.pathname!=='/') {res.status(409).json({error:'Deletion is supported only by Ollama on this computer.'});return;}
  const busy=()=>turns.list().some(turn=>turn.model===name)||downloadManager.list().some(job=>job.model===name&&job.state==='downloading');
  if(busy()){res.status(409).json({error:'Stop or finish work with this model before deleting it.'});return;}
  try{
    const model=(await listInstalledModels(settings)).find(entry=>entry.name===name);
    if(!model){res.status(404).json({error:'This exact model is not installed.'});return;}
    if(model.remote||model.cloud){res.status(409).json({error:'Cloud and remote models cannot be deleted here.'});return;}
    if(model.loaded||busy()||store.getSettings().ollamaUrl!==settings.ollamaUrl||store.getSettings().provider!=='ollama'){res.status(409).json({error:'Unload the model and finish active work before deleting it.'});return;}
    const response=await fetch(new URL('/api/delete',url),{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:name}),signal:AbortSignal.timeout(15000),redirect:'error'});
    if(!response.ok){res.status(502).json({error:'Ollama did not delete the model. It may still be installed.'});return;}
    res.json({ok:true,model:name});
  }catch{res.status(502).json({error:'The local model engine could not confirm deletion. Refresh the catalogue before trying again.'});}
});

router.post('/api/models/inspect', async (req, res) => {
  const schema = z.object({ model: z.string().min(1).max(240) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid model name' });
    return;
  }
  try {
    const info = await showOllamaModel(store.getSettings(), parsed.data.model);
    res.json(info);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

/** Gives a model a small job with real files. The answer comes when the job is finished. */
router.post('/api/models/trial', async (req, res) => {
  const model = typeof req.body?.model === 'string' ? req.body.model.trim() : '';
  if (!model || model.length > 240) {
    res.status(400).json({ error: 'Invalid model name' });
    return;
  }
  const id = `trial:${model}`;
  if (turns.has(id)) {
    res.status(409).json({ error: 'This model is already doing the test job.' });
    return;
  }
  let trial: ModelTrial | undefined;
  let error = 'The test job was stopped.';
  turns.start(id, model, async (_emit, signal) => {
    try {
      trial = await runTrial(model, signal);
    } catch (failure) {
      if (!signal.aborted) error = failure instanceof Error ? failure.message : String(failure);
    }
  });
  await turns.subscribe(id, () => {})?.finished;
  if (trial) res.json({ trial, modelStats: store.getModelStats() });
  else res.status(500).json({ error });
});

router.post('/api/models/trial/stop', (req, res) => {
  void turns.stop(`trial:${String(req.body?.model ?? '')}`);
  res.json({ ok: true });
});

router.post('/api/models/copy', async (req, res) => {
  const schema = z.object({
    source: z.string().min(1).max(240),
    destination: z.string().min(1).max(160),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Source and destination names are required' });
    return;
  }
  try {
    await copyOllamaModel(store.getSettings(), parsed.data.source, parsed.data.destination);
    res.json({ ok: true, destination: parsed.data.destination.trim() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.post('/api/models/rename', (_req, res) => {
  res.status(405).json({ error: 'Use Save a copy to preserve the original model.' });
});

router.post('/api/models/save-custom', async (req, res) => {
  const schema = z.object({
    model: z.string().min(1).max(160),
    from: z.string().min(1).max(240),
    system: z.string().max(8000).optional(),
    temperature: z.number().min(0).max(2).optional(),
    topP: z.number().min(0.05).max(1).optional(),
    numCtx: z.number().int().min(1024).max(65536).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid model settings' });
    return;
  }
  try {
    await createOllamaCustomModel(store.getSettings(), parsed.data);
    res.json({ ok: true, model: parsed.data.model.trim() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

router.delete('/api/models/:name', (_req, res) => {
  res.status(405).json({ error: 'Use the confirmed deletion control in Models.' });
});

router.get('/api/discover/ollama-library', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  const c = typeof req.query.c === 'string' ? req.query.c : '';
  res.json(await searchOllamaLibrary(q, c));
});

router.get('/api/discover/hf-media', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  const rawTask = typeof req.query.task === 'string' ? req.query.task : 'text-to-image';
  const task: HfMediaTask = HF_MEDIA_TASKS.includes(rawTask as HfMediaTask) ? (rawTask as HfMediaTask) : 'text-to-image';
  res.json(await searchHfMediaModels(q, task));
});

router.get('/api/providers/detect', async (_req, res) => {
  const servers = await detectLocalInferenceServers();
  res.json({ servers });
});

router.post('/api/models/import-gguf', async (req, res) => {
  const schema = z.object({
    filePath: z.string().min(1).max(600),
    name: z.string().min(1).max(64),
    system: z.string().max(4000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'File path and model name are required.' });
    return;
  }
  try {
    const result = await importLocalGguf(parsed.data.filePath, parsed.data.name, parsed.data.system);
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});
