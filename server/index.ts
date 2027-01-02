import { execFile as launchBrowser } from 'node:child_process';
import { turns } from './answers.js';
import { cloudRoutes } from './routes/cloud.js';
import { botsRoutes } from './routes/bots.js';
import { chatRoutes } from './routes/chat.js';
import { compareRoutes } from './routes/compare.js';
import { conversationsRoutes } from './routes/conversations.js';
import { pluginRoutes } from './routes/plugins.js';
import { extensionsRoutes } from './routes/extensions.js';
import { imagesRoutes } from './routes/images.js';
import { knowledgeRoutes } from './routes/knowledge.js';
import { modelsRoutes } from './routes/models.js';
import { setupRoutes } from './routes/setup.js';
import { systemRoutes } from './routes/system.js';
import { analyticsRoutes } from './routes/analytics.js';
import { upkeepRoutes } from './routes/upkeep.js';
import { dailyCheck, automaticCheck, installOnQuit, setUpdateIdleCheck } from './upkeep.js';
import { runningJobs } from './jobs.js';
import { downloadManager } from './downloads.js';
import { hasRunningCommands } from './workspace.js';
import { workspaceRoutes } from './routes/workspace.js';
import { routerRoutes } from './routes/router.js';
import { collectiveRoutes } from './routes/collective.js';
import { evidenceRoutes } from './routes/evidence.js';
import { trustRoutes } from './routes/trust.js';
import { emergencyStop } from './trustCenter.js';
import { emergencyGate, installEmergencyHalt } from './emergencyHalt.js';
import { intelligenceRoutes } from './routes/intelligence.js';
import { opsRoutes } from './routes/ops.js';
import { workspaceOpsRoutes } from './routes/workspaceOps.js';
import { securitySuiteRoutes } from './routes/securitySuite.js';
import { enterpriseRoutes } from './routes/enterprise.js';
import { studioSuiteRoutes } from './routes/studioSuite.js';
import { opsIntelligenceRoutes } from './routes/opsIntelligence.js';
import { lifeSuiteRoutes } from './routes/lifeSuite.js';
import { businessCreativeRoutes } from './routes/businessCreative.js';
import { deviceWorkspaceRoutes } from './routes/deviceWorkspace.js';
import { ecosystemResilienceRoutes } from './routes/ecosystemResilience.js';
import { datasetPrivacyRoutes } from './routes/datasetPrivacy.js';
import { securityGovernanceRoutes } from './routes/securityGovernance.js';
import { mediaStudioRoutes } from './routes/mediaStudio.js';
import { modelDiscoveryRoutes } from './routes/modelDiscovery.js';
import { hardwareBridgesRoutes } from './routes/hardwareBridges.js';
import { mediaMeshRoutes } from './routes/mediaMeshEngine.js';
import { ecosystemAdaptersRoutes } from './routes/ecosystemAdapters.js';
import { appOptimizerRoutes } from './routes/appOptimizer.js';
import { codingAssistantRoutes } from './routes/codingAssistant.js';
import { brainProfilesRoutes } from './routes/brainProfiles.js';
import { createAutoUpdateRoutes, createDefaultGithubAutoUpdater, shouldStartGithubMonitor } from './githubAutoUpdate.js';
import { cardRoutes } from './cards.js';
import { backupRoutes } from './backup.js';
import { practiceRoutes } from './practice.js';
import { inboxRoutes, readInbox } from './inbox.js';
import { createPhone } from './phone.js';
import { studioRoutes } from './studio.js';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { store } from './store.js';
import { getHardwareProfile } from './system.js';
import { ensureFirstBenchmark } from './firstBenchmark.js';
import { startLaunchHealth } from './launchHealth.js';
import { runAutoUpdatePass } from './updates.js';
import { runDiscoveryScan } from './evolution.js';
import {
    applySecurityHeaders, isAllowedHostHeader,
    isAllowedOrigin
} from './security.js';
import {
    stopAllCommands
} from './workspace.js';
import { installConnectionGuard } from './connections.js';
import { killConnectors } from './connectors.js';
import { handsRoutes, startHands } from './hands.js';
import { raceRoutes } from './races.js';
import { guardDoor, saveDoorKey } from './door.js';
import { terminalRoutes } from './terminal.js';

const PORT = Number(process.env.PORT || 4321);
const HOST = '127.0.0.1';

installConnectionGuard();
startHands((conversationId) => void turns.stop(conversationId));
process.on('exit', () => {
  store.flush();
  stopAllCommands();
  killConnectors();
});
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => process.exit(0));

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '20mb' }));

// Security headers + DNS-rebinding Host guard + strict localhost origin guard
app.use((req, res, next) => {
  applySecurityHeaders(res);
  if (!isAllowedHostHeader(req.headers.host, PORT)) {
    res.status(403).json({ error: 'Forbidden host header' });
    return;
  }
  const origin = req.headers.origin;
  if (origin) {
    const allowed = isAllowedOrigin(origin, PORT);
    if (!allowed) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});
app.use(guardDoor);
// Emergency stop: engaging it ends running answers and commands, and blocks new work until released.
installEmergencyHalt(emergencyStop, {
  stopTurns: () => turns.stopAll(),
  stopJobs: () => { for (const job of runningJobs()) job.controller.abort(); },
  stopCommands: stopAllCommands,
  stopDownloads: () => { for (const job of downloadManager.list()) downloadManager.cancel(job.id); },
  stopTasks: () => { studio.tasks.stop(); },
}, (report) => console.warn(`Emergency stop engaged: ${report.reason}${report.failures.length ? ` (failed: ${report.failures.join('; ')})` : ''}`));
app.use(emergencyGate(emergencyStop));
const studio = studioRoutes(turns);
setUpdateIdleCheck(() => !turns.size && !studio.tasks.list().some((task) => task.running)
  && !runningJobs().length && !hasRunningCommands() && !downloadManager.hasActive() && !store.getPendingApprovals().length);
// Only the owning native process can send this IPC message, not the browser or HTTP API.
if (process.send) process.on('message', (message) => {
  const request = message as { u1?: string; id?: string };
  if (request?.u1 !== 'upkeep-quit' || typeof request.id !== 'string') return;
  void installOnQuit().then((scheduled) => { if (process.connected) process.send?.({ u1: 'upkeep-quit-ready', id: request.id, scheduled }, () => {}); });
});
app.use('/api/studio', studio.router);
app.use('/api/practice', practiceRoutes());
app.use('/api/cards', cardRoutes());
app.use('/api/backup', backupRoutes());
app.use(inboxRoutes(turns, studio.tasks));
const phone = createPhone({
  turns,
  port: PORT,
  dist: path.join(store.getProjectRoot(), 'dist'),
  inbox: () => readInbox(studio.tasks.list(), turns.list().map((turn) => turn.conversationId)),
});
app.use('/api/phone', phone.router);
app.use('/api/races', raceRoutes(turns));
app.use('/api/terminal', terminalRoutes());
const githubAutoUpdater = createDefaultGithubAutoUpdater(() => Boolean(turns.size));
for (const routes of [
  botsRoutes,
  chatRoutes,
  cloudRoutes,
  compareRoutes,
  conversationsRoutes,
  extensionsRoutes,
  handsRoutes,
  imagesRoutes,
  knowledgeRoutes,
  modelsRoutes,
  pluginRoutes,
  setupRoutes,
  systemRoutes,
  upkeepRoutes,
  analyticsRoutes,
  workspaceRoutes,
  routerRoutes,
  collectiveRoutes,
  evidenceRoutes,
  trustRoutes,
  intelligenceRoutes,
  opsRoutes,
  workspaceOpsRoutes,
  securitySuiteRoutes,
  enterpriseRoutes,
  studioSuiteRoutes,
  opsIntelligenceRoutes,
  lifeSuiteRoutes,
  businessCreativeRoutes,
  deviceWorkspaceRoutes,
  ecosystemResilienceRoutes,
  datasetPrivacyRoutes(),
  securityGovernanceRoutes(),
  mediaStudioRoutes(),
  modelDiscoveryRoutes(),
  hardwareBridgesRoutes(),
  mediaMeshRoutes(),
  ecosystemAdaptersRoutes(),
  appOptimizerRoutes(),
  codingAssistantRoutes(),
  brainProfilesRoutes(),
  createAutoUpdateRoutes(githubAutoUpdater),
]) {
  app.use(routes);
}

// Serve built frontend in production
const distDir = path.join(store.getProjectRoot(), 'dist');
if (fs.existsSync(distDir)) {
  // Only the dedicated HTTPS companion may install its root-scoped worker.
  app.get('/phone-sw.js', (_req, res) => { res.sendStatus(404); });
  app.use(express.static(distDir));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.locals.server = app.listen(PORT, HOST, (error) => {
  // Another U1 may already run here. Its key must stay as it is.
  if (error) {
    console.error(`U1 AI can’t use port ${PORT}: ${error.message}`);
    process.exit(1);
  }
  saveDoorKey();
  startLaunchHealth();
  if (process.platform === 'win32' && process.env.U1_OPEN_BROWSER === '1') {
    launchBrowser(process.execPath, [path.join(store.getProjectRoot(), 'u1.mjs'), 'open'], { env: { ...process.env, U1_PORT: String(PORT) } }, (error) => {
      if (error) console.warn('Could not open a browser. Run node u1.mjs open from the project folder.');
    });
  }
  void phone.start();
  const hw = getHardwareProfile();
  console.log(`\nU1 AI is running. The app opens it by itself. For a browser, run: node u1.mjs open`);
  console.log(`  Hardware: ${hw.modelName} · ${hw.cpuCores} cores · ${Math.round(hw.totalRamBytes / 1024 ** 3)} GB RAM`);
  console.log(`  Security: Bound strictly to ${HOST} (workspace access OFF by default)\n`);

  // First launch: short local-only sample, outside the initial startup path.
  setTimeout(() => { try {ensureFirstBenchmark();} catch {console.warn('First-launch benchmark unavailable; see System settings.');} }, 3000).unref();

  // Safe background model update check (runs quietly shortly after startup, then every 12h)
  setTimeout(() => {
    void runAutoUpdatePass(store.getSettings()).catch(() => {});
  }, 45_000).unref();
  setInterval(() => {
    void runAutoUpdatePass(store.getSettings()).catch(() => {});
  }, 12 * 60 * 60 * 1000).unref();

  // Looks after U1 itself once a day, when the person turned that on.
  const lookAfter = () => void dailyCheck().catch((error) => console.error('The daily check failed:', error));
  setTimeout(lookAfter, 120_000).unref();
  setInterval(lookAfter, 60 * 60 * 1000).unref();
  const autoUpdate = () => void automaticCheck().catch(() => {});
  setTimeout(autoUpdate, 125_000).unref();
  setInterval(autoUpdate, 15 * 60 * 1000).unref();

  // Live online GitHub update monitor (disabled in isolated test sandboxes)
  if (shouldStartGithubMonitor()) {
    githubAutoUpdater.start();
  }

  // Looks for new models every 6 hours, when the person turned that on.
  setTimeout(() => {
    const s = store.getSettings();
    if (s.autoDiscoveryEnabled) void runDiscoveryScan(s).catch(() => {});
  }, 90_000).unref();
  setInterval(() => {
    const s = store.getSettings();
    if (s.autoDiscoveryEnabled) void runDiscoveryScan(s).catch(() => {});
  }, 6 * 60 * 60 * 1000).unref();
});
