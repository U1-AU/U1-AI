import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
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
