import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { z } from 'zod';
import { runsOnline } from '../../shared/models.js';
import { searchesOnly, tagsOfInstalled } from '../../shared/modelTags.js';
import type { SetupReport } from '../../shared/types.js';
import { pickModels } from '../catalog.js';
import { checkEngineHealth, listInstalledModels } from '../providers.js';
import { store } from '../store.js';
import { getHardwareProfile } from '../system.js';
import { getVoiceStatus } from '../voice.js';

export const setupRoutes = express.Router();

const GB = 1024 ** 3;
const OLLAMA_APPS = ['/Applications/Ollama.app', path.join(os.homedir(), 'Applications/Ollama.app')];
const OLLAMA_COMMANDS = ['/usr/local/bin/ollama', '/opt/homebrew/bin/ollama', '/usr/bin/ollama'];
const ollamaApp = () => (process.platform === 'darwin' ? OLLAMA_APPS.find((app) => fs.existsSync(app)) : undefined);

/** What U1 found on this computer, and what it suggests for it. */
setupRoutes.get('/api/setup', async (_req, res) => {
  const settings = store.getSettings();
  const hardware = getHardwareProfile();
  const health = await checkEngineHealth(settings);
  const computer = {
    name: hardware.modelName,
    chip: hardware.cpuModel,
    memoryGb: hardware.computer.memoryGb,
    graphics: hardware.gpuSummary.at(-1)?.name,
    freeGb: Math.round(hardware.diskFreeBytes / GB),
    fast: hardware.computer.fast,
  };
  const report: SetupReport = {
    computer,
    ollama: health.online ? 'running' : ollamaApp() || OLLAMA_COMMANDS.some((file) => fs.existsSync(file)) ? 'stopped' : 'missing',
    canOpenOllama: Boolean(ollamaApp()),
    voice: getVoiceStatus().available,
    // A model that only searches can't answer, so it is never offered to start with.
    installed: health.online ? (await listInstalledModels(settings)).filter((model) => !model.cloud && !searchesOnly(tagsOfInstalled(model))).map((model) => model.name) : [],
    ...pickModels(hardware.computer),
    parallel: computer.memoryGb >= 32 ? 2 : 1,
  };
  res.json(report);
});

setupRoutes.post('/api/setup/open-ollama', (_req, res) => {
  const app = ollamaApp();
  if (!app) {
    res.status(404).json({ error: 'The Ollama app was not found on this computer.' });
    return;
  }
  execFile('/usr/bin/open', ['-a', app], (error) => {
    if (error) res.status(500).json({ error: 'Ollama did not open. Open it from your Applications folder.' });
    else res.json({ ok: true });
  });
});

let probing = false;

/** Run a small synthetic prompt before setup activates an installed local Ollama model. */
setupRoutes.post('/api/setup/probe-model', async (req, res) => {
  const input = z.object({ model: z.string().trim().min(1).max(240) }).safeParse(req.body);
  if (!input.success || runsOnline(input.data.model)) {
    res.status(400).json({ error: 'Select an installed local model.' });
    return;
  }
  const settings = store.getSettings();
  const url = URL.parse(settings.ollamaUrl);
  if (settings.provider !== 'ollama' || !url || !['http:', 'https:'].includes(url.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.username || url.password) {
    res.status(400).json({ error: 'The setup check requires Ollama running on this device.' });
    return;
  }
  if (probing) {
    res.status(409).json({ error: 'A model check is already running.' });
    return;
  }
  probing = true;
  try {
    const model = (await listInstalledModels(settings)).find((entry) => entry.name === input.data.model);
    if (!model || model.remote || model.cloud || (model.capabilities?.includes('embedding') && !model.capabilities?.some((capability) => capability === 'completion' || capability === 'chat'))) {
      res.status(409).json({ error: 'This model must be installed locally and support chat.' });
      return;
    }
    const start = Date.now();
    const output = await fetch(new URL('/api/generate', url), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: model.name, prompt: 'Reply with OK.', stream: false,
        options: { num_predict: 16, num_ctx: 2048, temperature: 0 } }),
      signal: AbortSignal.timeout(60000),
      redirect: 'error',
    });
    if (!output.ok) throw new Error();
    const result = z.object({ response: z.string().max(4096), done: z.literal(true) }).safeParse(await output.json());
    if (!result.success || !result.data.response.trim()) throw new Error();
    res.json({ ok: true, elapsedMs: Date.now() - start });
  } catch {
    res.status(502).json({ error: 'The model could not complete the local setup check. Your current model is still selected. Try again or choose a smaller model.' });
  } finally {
    probing = false;
  }
});
