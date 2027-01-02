import fs from 'node:fs';
import path from 'node:path';
import type { AppSettings, DownloadJob } from '../shared/types.js';
import { normalizeModelPullRef, pullOllamaModel } from './providers.js';
import { DATA_DIR, store } from './store.js';

const DOWNLOADS_FILE = path.join(DATA_DIR, 'downloads.json');

interface ManagedJob {
  job: DownloadJob;
  controller: AbortController;
  lastSampleBytes: number;
  lastSampleAt: number;
}

class DownloadManager {
  private jobs = new Map<string, ManagedJob>();
  private lastPersistAt = 0;

  constructor() {
    this.hydrate();
  }

  private hydrate(): void {
    try {
      if (!fs.existsSync(DOWNLOADS_FILE)) return;
      const saved = JSON.parse(fs.readFileSync(DOWNLOADS_FILE, 'utf8'));
      if (!Array.isArray(saved)) return;
      for (const raw of saved as DownloadJob[]) {
        if (!raw || typeof raw.id !== 'string') continue;
        const job: DownloadJob = {
          ...raw,
          // Any download that was in-flight when the backend restarted is marked paused/cancelled so the tray keeps it visible for 1-click resume
          state: raw.state === 'downloading' ? 'cancelled' : raw.state,
          status: raw.state === 'downloading' ? 'paused (restart) — click Resume' : raw.status,
          bytesPerSec: 0,
        };
        this.jobs.set(job.id, {
          job,
          controller: new AbortController(),
          lastSampleBytes: job.completed,
          lastSampleAt: Date.now(),
        });
      }
    } catch {
      // ignore corrupt persisted queue
    }
  }

  private persist(force = false): void {
    const now = Date.now();
    if (!force && now - this.lastPersistAt < 1200) return;
    this.lastPersistAt = now;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const queue = this.list();
      const recentCompleted = new Set(queue.filter((job) => job.state === 'completed').sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 20).map((job) => job.id));
      const items = queue.filter((job) => job.state !== 'completed' || recentCompleted.has(job.id));
      const tmp = `${DOWNLOADS_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(items, null, 2), 'utf8');
      fs.renameSync(tmp, DOWNLOADS_FILE);
    } catch {
      // ignore disk errors
    }
  }

  list(): DownloadJob[] {
    // Map insertion order is stable across progress updates and retries.
    return Array.from(this.jobs.values(), (m) => ({ ...m.job }));
  }

  hasActive(): boolean {
    for (const m of this.jobs.values()) {
      if (m.job.state === 'downloading') return true;
    }
    return false;
  }

  start(settings: AppSettings, rawModel: string, quant?: string, starter?: { engine: string; preflight: (signal: AbortSignal) => Promise<void> }): DownloadJob {
    if (settings.blockOutside) throw new Error('Outside connections are blocked. Allow them to download models.');
    if (settings.provider !== 'ollama') {
      throw new Error('Model pulling is only available with the Ollama engine.');
    }
    const normalized = normalizeModelPullRef(rawModel, quant);
    const existing = this.jobs.get(normalized);
    if (existing && existing.job.state === 'downloading') {
      return { ...existing.job };
    }

    const now = Date.now();
    const controller = new AbortController();
    const job: DownloadJob = {
      id: normalized,
      model: normalized,
      status: starter ? 'Checking the reviewed model…' : 'starting…',
      state: 'downloading',
      completed: 0,
      total: 0,
      percent: 0,
      bytesPerSec: 0,
      startedAt: now,
      updatedAt: now,
      ...(starter && { purpose: 'starter' as const, starterEngine: starter.engine }),
    };

    const managed: ManagedJob = {
      job,
      controller,
      lastSampleBytes: 0,
      lastSampleAt: now,
    };
    this.jobs.set(normalized, managed);
    this.persist(true);

    // Run fully detached from any HTTP request lifecycle so switching tabs/views NEVER cancels it
    void (async () => {
      try {
        if (starter) await starter.preflight(controller.signal);
        controller.signal.throwIfAborted();
        await pullOllamaModel(
          settings,
          normalized,
          (ev) => {
            if (this.jobs.get(normalized) !== managed || controller.signal.aborted) return;
            const t = Date.now();
            if (typeof ev.total === 'number' && ev.total > 0) {
              job.total = ev.total;
            }
            if (typeof ev.completed === 'number') {
              const clampedCompleted =
                job.total > 0 ? Math.min(Math.max(0, ev.completed), job.total) : Math.max(0, ev.completed);
              const dt = (t - managed.lastSampleAt) / 1000;
              if (dt >= 0.45 && clampedCompleted >= managed.lastSampleBytes) {
                const inst = (clampedCompleted - managed.lastSampleBytes) / dt;
                job.bytesPerSec = job.bytesPerSec > 0
                  ? Math.round(job.bytesPerSec * 0.6 + inst * 0.4)
                  : Math.round(inst);
                managed.lastSampleBytes = clampedCompleted;
                managed.lastSampleAt = t;
              } else if (clampedCompleted < managed.lastSampleBytes) {
                managed.lastSampleBytes = clampedCompleted;
                managed.lastSampleAt = t;
              }
              job.completed = clampedCompleted;
            }
            if (typeof ev.percent === 'number') {
              job.percent = Math.min(100, Math.max(0, ev.percent));
            }
            job.status = ev.status || 'downloading';
            job.updatedAt = t;
            this.persist(false);
          },
          controller.signal,
          Boolean(starter),
        );
        if (this.jobs.get(normalized) !== managed || controller.signal.aborted) return;
        job.state = 'completed';
        job.status = 'ready';
        if (job.total > 0) job.completed = job.total;
        job.percent = 100;
        job.bytesPerSec = 0;
        job.updatedAt = Date.now();
        this.persist(true);
      } catch (err) {
        if (this.jobs.get(normalized) !== managed) return;
        if (controller.signal.aborted) {
          job.state = 'cancelled';
          job.status = 'cancelled';
          job.bytesPerSec = 0;
          job.updatedAt = Date.now();
        } else {
          job.state = 'failed';
          job.status = 'error';
          job.bytesPerSec = 0;
          job.error = err instanceof Error ? err.message : String(err);
          job.updatedAt = Date.now();
        }
        this.persist(true);
      }
    })();

    return { ...job };
  }

  cancel(id: string): boolean {
    const entry = this.jobs.get(id);
    if (!entry) return false;
    if (entry.job.state === 'downloading') {
      entry.controller.abort();
      entry.job.state = 'cancelled';
      entry.job.status = 'cancelled';
      entry.job.bytesPerSec = 0;
      entry.job.updatedAt = Date.now();
      this.persist(true);
      return true;
    }
    return false;
  }

  // Cancelling first-run setup also records a durable opt-out before a concurrent
  // health check can schedule a pull; a manual download is never touched.
  cancelStarter(id: string, engine?: string): boolean {
    const entry = this.jobs.get(id);
    if (entry && entry.job.purpose !== 'starter') return false;
    if (!entry) {
      if (!engine) return false;
      const now = Date.now();
      this.jobs.set(id, { job:{id,model:id,status:'cancelled',state:'cancelled',completed:0,total:0,percent:0,bytesPerSec:0,
        startedAt:now,updatedAt:now,purpose:'starter',starterEngine:engine},controller:new AbortController(),lastSampleBytes:0,lastSampleAt:now });
    } else if (entry.job.state === 'downloading') return this.cancel(id);
    else {
      entry.job.state = 'cancelled'; entry.job.status = 'cancelled'; entry.job.bytesPerSec = 0; entry.job.updatedAt = Date.now();
    }
    this.persist(true);
    return true;
  }

  starterCheckFailed(id: string, startedAt: number, message: string): void {
    const job = this.jobs.get(id)?.job;
    if (!job || job.purpose !== 'starter' || job.state !== 'completed' || job.startedAt !== startedAt) return;
    job.error = message;
    job.updatedAt = Date.now();
    this.persist(true);
  }

  dismiss(id: string): boolean {
    const entry = this.jobs.get(id);
    if (!entry) return false;
    if (entry.job.state === 'downloading' || (entry.job.purpose === 'starter' && !store.getSettings().setupDone)) return false;
    this.jobs.delete(id);
    this.persist(true);
    return true;
  }
}

export const downloadManager = new DownloadManager();
