import express from 'express';
import { z } from 'zod';
import type { AppSettings, UpkeepReport } from '../shared/types.js';
import { store } from './store.js';
import * as upkeep from './upkeep.js';

export type AutoUpdateLiveState =
  | 'idle'
  | 'checking'
  | 'up_to_date'
  | 'update_available'
  | 'review_required'
  | 'blocked'
  | 'offline'
  | 'error';

export type AutoUpdateTrigger = 'startup' | 'poll' | 'online_reconnect' | 'manual';

export interface AutoUpdateStatusSnapshot {
  enabled: boolean;
  autoInstallSafeOnQuit: boolean;
  blockedOutside: boolean;
  state: AutoUpdateLiveState;
  lastTrigger: AutoUpdateTrigger | null;
  lastCheckedAt: string | null;
  newsCount: number;
  latestNews: string[];
  hasSensitiveChanges: boolean;
  busyWithActiveTurns: boolean;
  message: string;
  error?: string;
}

export interface GithubAutoUpdaterDeps {
  getSettings: () => Pick<AppSettings, 'blockOutside' | 'autoUpdateFromGithub' | 'autoInstallUpdates'>;
  hasActiveTurns: () => boolean;
  runCheck: () => Promise<void>;
  getReport: () => UpkeepReport;
  prepareUpdate?: () => void;
  pollIntervalMs?: number;
  startupDelayMs?: number;
}

type SseListener = (snapshot: AutoUpdateStatusSnapshot) => void;

export class GithubAutoUpdater {
  private status: AutoUpdateStatusSnapshot;
  private readonly listeners = new Set<SseListener>();
  private pollTimer: NodeJS.Timeout | undefined;
  private startupTimer: NodeJS.Timeout | undefined;
  private checkingPromise: Promise<AutoUpdateStatusSnapshot> | undefined;
  private readonly pollIntervalMs: number;
  private readonly startupDelayMs: number;

  constructor(private readonly deps: GithubAutoUpdaterDeps) {
    this.pollIntervalMs = Math.max(60_000, deps.pollIntervalMs ?? 15 * 60 * 1000);
    this.startupDelayMs = Math.max(1_000, deps.startupDelayMs ?? 30_000);
    this.status = this.buildBaselineSnapshot('idle', null, 'Waiting to check GitHub for updates.');
  }

  private buildBaselineSnapshot(
    state: AutoUpdateLiveState,
    lastTrigger: AutoUpdateTrigger | null,
    message: string,
    extra: Partial<AutoUpdateStatusSnapshot> = {},
  ): AutoUpdateStatusSnapshot {
    const settings = this.deps.getSettings();
    return {
      enabled: settings.autoUpdateFromGithub !== false,
      autoInstallSafeOnQuit: Boolean(settings.autoInstallUpdates),
      blockedOutside: Boolean(settings.blockOutside),
      state,
      lastTrigger,
      lastCheckedAt: this.status?.lastCheckedAt ?? null,
      newsCount: this.status?.newsCount ?? 0,
      latestNews: this.status?.latestNews ?? [],
      hasSensitiveChanges: this.status?.hasSensitiveChanges ?? false,
      busyWithActiveTurns: this.deps.hasActiveTurns(),
      message,
      ...extra,
    };
  }

  getStatus(): AutoUpdateStatusSnapshot {
    const settings = this.deps.getSettings();
    return {
      ...this.status,
      enabled: settings.autoUpdateFromGithub !== false,
      autoInstallSafeOnQuit: Boolean(settings.autoInstallUpdates),
      blockedOutside: Boolean(settings.blockOutside),
      busyWithActiveTurns: this.deps.hasActiveTurns(),
      latestNews: [...this.status.latestNews],
    };
  }

  subscribe(listener: SseListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private publish(next: AutoUpdateStatusSnapshot): AutoUpdateStatusSnapshot {
    this.status = next;
    const copy = this.getStatus();
    for (const listener of this.listeners) {
      try {
        listener(copy);
      } catch {
        // Ignore disconnected client callback errors
      }
    }
    return copy;
  }

  start(): void {
    if (this.pollTimer || this.startupTimer) return;
    this.startupTimer = setTimeout(() => {
      this.startupTimer = undefined;
      void this.checkNow('startup').catch(() => {});
    }, this.startupDelayMs);
    this.startupTimer.unref();

    this.pollTimer = setInterval(() => {
      void this.checkNow('poll').catch(() => {});
    }, this.pollIntervalMs);
    this.pollTimer.unref();
  }

  stop(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = undefined;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = undefined;
    }
  }

  async checkNow(trigger: AutoUpdateTrigger = 'manual'): Promise<AutoUpdateStatusSnapshot> {
    if (this.checkingPromise) return this.checkingPromise;

    const settings = this.deps.getSettings();
    if (settings.blockOutside) {
      return this.publish(
        this.buildBaselineSnapshot(
          'blocked',
          trigger,
          'Outside connections are blocked; GitHub update checks are paused.',
        ),
      );
    }

    if (trigger !== 'manual' && settings.autoUpdateFromGithub === false) {
      return this.publish(
        this.buildBaselineSnapshot(
          'idle',
          trigger,
          'Automatic GitHub update checks are turned off.',
        ),
      );
    }

    this.publish(
      this.buildBaselineSnapshot(
        'checking',
        trigger,
        trigger === 'online_reconnect'
          ? 'Back online — checking GitHub for updates…'
          : 'Checking GitHub for updates…',
        { error: undefined },
      ),
    );

    this.checkingPromise = (async () => {
      try {
        await this.deps.runCheck();
        const report = this.deps.getReport();
        const checkedAt = new Date().toISOString();
        const latestNews = (report.news ?? []).slice(0, 10);
        const newsCount = report.news?.length ?? 0;
        const hasSensitiveChanges = (report.changes ?? []).some(
          (c) => Array.isArray(c.sensitive) && c.sensitive.length > 0 && c.state !== 'installed',
        );
        const busy = this.deps.hasActiveTurns();

        if (report.release) {
          return this.publish(this.buildBaselineSnapshot(
            newsCount ? 'update_available' : 'up_to_date', trigger,
            latestNews[0] ?? 'Your Mac build matches the latest published release.',
            { lastCheckedAt: checkedAt, newsCount, latestNews, hasSensitiveChanges: false },
          ));
        }
        if (!report.source && report.problem) {
          return this.publish(
            this.buildBaselineSnapshot('idle', trigger, report.problem, {
              lastCheckedAt: checkedAt,
              newsCount: 0,
              latestNews: [],
              hasSensitiveChanges: false,
            }),
          );
        }

        if (report.missed?.some((m) => /network|offline|fetch|connect|github/i.test(m)) && newsCount === 0) {
          return this.publish(
            this.buildBaselineSnapshot('offline', trigger, report.missed[0] ?? 'Could not reach GitHub while offline.', {
              lastCheckedAt: checkedAt,
              newsCount: 0,
              latestNews: [],
              hasSensitiveChanges,
            }),
          );
        }

        if (hasSensitiveChanges) {
          return this.publish(
            this.buildBaselineSnapshot(
              'review_required',
              trigger,
              'Update includes code, security, or installer changes — review before installing.',
              {
                lastCheckedAt: checkedAt,
                newsCount,
                latestNews,
                hasSensitiveChanges: true,
              },
            ),
          );
        }

        if (newsCount > 0) {
          const alreadyPrepared = (report.changes ?? []).some(
            (c) => c.kind === 'update' && c.state !== 'installed',
          );
          if (!alreadyPrepared && !busy && settings.autoUpdateFromGithub !== false && this.deps.prepareUpdate) {
            try {
              this.deps.prepareUpdate();
            } catch {
              // Non-fatal: user can still prepare manually in Upkeep
            }
          }
          return this.publish(
            this.buildBaselineSnapshot(
              'update_available',
              trigger,
              busy
                ? `${newsCount} update(s) found on GitHub; waiting for active chat turns to finish.`
                : `${newsCount} update(s) available from GitHub.`,
              {
                lastCheckedAt: checkedAt,
                newsCount,
                latestNews,
                hasSensitiveChanges: false,
              },
            ),
          );
        }

        return this.publish(
          this.buildBaselineSnapshot('up_to_date', trigger, 'U1 AI is up to date with GitHub.', {
            lastCheckedAt: checkedAt,
            newsCount: 0,
            latestNews: [],
            hasSensitiveChanges: false,
          }),
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const isOffline = /enotfound|econnrefused|etimedout|network|offline|fetch failed/i.test(message);
        return this.publish(
          this.buildBaselineSnapshot(
            isOffline ? 'offline' : 'error',
            trigger,
            isOffline ? 'Offline — will re-check GitHub automatically when reconnected.' : `Update check failed: ${message}`,
            {
              lastCheckedAt: new Date().toISOString(),
              error: message,
            },
          ),
        );
      } finally {
        this.checkingPromise = undefined;
      }
    })();

    return this.checkingPromise;
  }
}

const triggerSchema = z.object({
  trigger: z.enum(['manual', 'online_reconnect', 'poll', 'startup']).optional(),
});

export function createAutoUpdateRoutes(updater: GithubAutoUpdater): express.Router {
  const router = express.Router();

  router.get('/api/upkeep/auto-update', (_req, res) => {
    res.json(updater.getStatus());
  });

  router.post('/api/upkeep/auto-update/check-now', async (req, res) => {
    const parsed = triggerSchema.safeParse(req.body ?? {});
    const trigger = parsed.success && parsed.data.trigger ? parsed.data.trigger : 'manual';
    const snapshot = await updater.checkNow(trigger);
    res.json(snapshot);
  });

  router.get('/api/upkeep/auto-update/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const send = (snapshot: AutoUpdateStatusSnapshot) => {
      res.write(`event: status\ndata: ${JSON.stringify(snapshot)}\n\n`);
    };

    send(updater.getStatus());
    const unsubscribe = updater.subscribe(send);
    const keepalive = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 25_000);
    keepalive.unref();

    req.on('close', () => {
      clearInterval(keepalive);
      unsubscribe();
    });
  });

  return router;
}

/** The normal desktop sets AETHER_DATA_DIR too. Only explicitly identified installed profiles
 * may poll when an override is present; fixtures and custom data folders remain offline. */
export function shouldStartGithubMonitor(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV !== 'test' && (!env.AETHER_DATA_DIR || env.U1_NATIVE_PROFILE === 'installed');
}

export function createDefaultGithubAutoUpdater(hasActiveTurns: () => boolean): GithubAutoUpdater {
  return new GithubAutoUpdater({
    getSettings: () => store.getSettings(),
    hasActiveTurns,
    runCheck: () => upkeep.check(),
    getReport: () => upkeep.report(),
  });
}
