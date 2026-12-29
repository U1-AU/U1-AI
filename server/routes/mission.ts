import fs from 'node:fs';
import express, { type Router } from 'express';
import { z } from 'zod';
import { evidenceLabels, raceEvidence } from '../../shared/raceEvidence.js';
import { analyticsReport } from '../analytics.js';
import { listCloudModels } from '../cloud.js';
import { listConnections } from '../connections.js';
import { detectMemoryConflicts } from '../cortex.js';
import { downloadManager } from '../downloads.js';
import { buildFusionPlan, recommendModels, ROUTER_MODES, type FusionRole } from '../fusion.js';
import { getGitStatus } from '../git.js';
import { spending } from '../limits.js';
import { checkEngineHealth, listInstalledModels } from '../providers.js';
import { listAllRaces } from '../races.js';
import { sandboxAvailable } from '../sandbox.js';
import { store } from '../store.js';
import { buildTelemetrySnapshot, getHardwareProfile, measure } from '../system.js';
import type { TurnManager } from '../turns.js';
import type { LocalTask } from '../../shared/types.js';

interface TaskListLike {
  list: () => LocalTask[];
}

export function missionRoutes(deps: { turns: TurnManager; tasks: TaskListLike }): Router {
  const router = express.Router();

  router.get('/overview', async (_req, res) => {
    const settings = store.getSettings();
    const [health, cloudModels, installedLocal] = await Promise.all([
      checkEngineHealth(settings),
      listCloudModels().catch(() => []),
      listInstalledModels(settings).catch(() => []),
      measure(),
    ]);
    const allModels = [...installedLocal, ...cloudModels];
    const hardware = getHardwareProfile();
    const telemetry = buildTelemetrySnapshot({
      online: health.online,
      provider: settings.provider,
      version: health.version,
      runningModels: health.runningModels,
      lastOutside: listConnections().find((entry) => entry.result === 'ok'),
    });

    // Real workspace status across recent folders (bounded to 8 folders).
    const workspaces = settings.recentWorkspaces.slice(0, 8).map((folder) => {
      const exists = fs.existsSync(folder);
      const git = exists ? getGitStatus(folder) : null;
      return {
        path: folder,
        name: folder.split('/').filter(Boolean).pop() ?? folder,
        exists,
        isRepo: Boolean(git?.isRepo),
        branch: git?.branch || null,
        dirtyCount: git?.dirtyCount ?? 0,
        lastCommit: git?.commits?.[0]?.subject ?? null,
      };
    });

    const memories = store.getMemories();
    const conflicts = detectMemoryConflicts(memories);
    const connections = listConnections();
    const mcpServers = store.getMcpServers();

    const evidence = listAllRaces()
      .slice(0, 12)
      .map((race) => ({
        id: race.id,
        root: race.root,
        projectName: race.root.split('/').filter(Boolean).pop() ?? race.root,
        task: race.task.slice(0, 120),
        base: race.base,
        createdAt: race.createdAt,
        isolation: race.environment?.isolation ?? 'unknown',
        kept: race.kept ?? null,
        entries: race.entries.map((entry) => {
          const ev = raceEvidence(entry, race.testCommand);
          return {
            model: entry.model,
            state: entry.state,
            verdict: ev.verdict,
            label: evidenceLabels[ev.verdict],
            verificationFiles: ev.verificationFiles,
            durationMs: entry.durationMs ?? null,
            fileCount: entry.files.length,
          };
        }),
      }));

    const routerRecommendations = ROUTER_MODES.map((mode) =>
      recommendModels(mode, {
        installed: allModels,
        stats: store.getModelStats(),
        hardware,
        settings,
      }),
    );

    const analytics = analyticsReport('30');

    res.json({
      generatedAt: Date.now(),
      workspaces,
      projects: settings.projects ?? [],
      activeTurns: deps.turns.list().length,
      pendingApprovals: store.getPendingApprovals().length,
      scheduledTasks: deps.tasks.list().slice(0, 12).map((task) => ({
        id: task.id,
        title: task.name,
        enabled: task.enabled,
        running: Boolean(task.running),
        lastRunAt: task.lastRun,
        lastError: task.error,
        nextRunAt: task.nextRun,
      })),
      activeDownloads: downloadManager.list().filter((d) => d.state === 'downloading').length,
      evidence,
      privacy: {
        blockOutside: settings.blockOutside,
        autoLearnMemory: settings.autoLearnMemory,
        commandSandbox: settings.commandSandbox,
        sandboxAvailable: sandboxAvailable(),
        connectionsTotal: connections.length,
        connectionsBlocked: connections.filter((c) => c.result === 'blocked').length,
        connectionsAllowed: connections.filter((c) => c.result === 'ok').length,
        recentConnections: connections.slice(0, 15),
        mcpTotal: mcpServers.length,
        mcpEnabled: mcpServers.filter((s) => s.enabled).length,
        mcpOnline: mcpServers.filter((s) => s.status === 'online').length,
        memoryCount: memories.length,
        conflictCount: conflicts.length,
        conflicts: conflicts.slice(0, 10),
      },
      usage: {
        spending: spending(),
        totals30d: analytics.total,
      },
      hardware: {
        chip: hardware.cpuModel || hardware.modelName,
        totalRamBytes: hardware.totalRamBytes,
        thermalThrottledPct:
          telemetry.thermal && telemetry.thermal.cpuSpeedLimit < 100
            ? telemetry.thermal.cpuSpeedLimit
            : null,
        engineOnline: health.online,
        provider: settings.provider,
      },
      router: routerRecommendations,
    });
  });

  const fusionSchema = z.object({
    goal: z.string().trim().min(3).max(500),
    projectId: z.string().nullable().optional(),
    includeFiles: z.boolean().default(true),
    includeMemory: z.boolean().default(false),
    stages: z
      .array(
        z.object({
          role: z.enum(['research', 'plan', 'implement', 'security-review', 'verify']),
          model: z.string().max(240).optional(),
        }),
      )
      .min(1)
      .max(5),
  });

  router.post('/fusion-plan', async (req, res) => {
    const parsed = fusionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a task goal and at least one valid stage.' });
      return;
    }
    const settings = store.getSettings();
    const project = parsed.data.projectId
      ? (settings.projects?.find((p) => p.id === parsed.data.projectId) ?? null)
      : null;
    const [cloudModels, installedLocal] = await Promise.all([
      listCloudModels().catch(() => []),
      listInstalledModels(settings).catch(() => []),
    ]);
    const plan = buildFusionPlan({
      goal: parsed.data.goal,
      stages: parsed.data.stages as Array<{ role: FusionRole; model?: string }>,
      settings,
      project,
      installed: [...installedLocal, ...cloudModels],
      stats: store.getModelStats(),
      hardware: getHardwareProfile(),
      includeFiles: parsed.data.includeFiles,
      includeMemory: parsed.data.includeMemory,
    });
    res.json(plan);
  });

  return router;
}
