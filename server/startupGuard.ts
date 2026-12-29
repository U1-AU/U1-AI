import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import { sandboxAvailable } from './sandbox.js';

// ---------------------------------------------------------------------------
// 1. Loopback Port Preflight & Port Discovery
// ---------------------------------------------------------------------------

export interface PortProbeResult {
  port: number;
  available: boolean;
  errorCode?: string;
}

export function probeLoopbackPort(port: number): Promise<PortProbeResult> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', (err: NodeJS.ErrnoException) => {
      resolve({ port, available: false, errorCode: err.code ?? 'ERR_BIND' });
    });
    server.once('listening', () => {
      const addr = server.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : port;
      server.close(() => resolve({ port: boundPort, available: true }));
    });
    server.listen(port, '127.0.0.1');
  });
}

export async function findAvailableLoopbackPort(
  preferredPort: number,
  maxAttempts = 20,
): Promise<{ port: number; fallbackUsed: boolean; attempts: number }> {
  const start = Math.max(1024, Math.min(65500, Math.floor(preferredPort)));
  for (let i = 0; i < maxAttempts; i += 1) {
    const candidate = start + i;
    const probe = await probeLoopbackPort(candidate);
    if (probe.available) {
      return { port: probe.port, fallbackUsed: i > 0, attempts: i + 1 };
    }
  }
  const ephemeral = await probeLoopbackPort(0);
  if (!ephemeral.available) {
    throw new Error('Unable to allocate an available 127.0.0.1 loopback port.');
  }
  return { port: ephemeral.port, fallbackUsed: true, attempts: maxAttempts + 1 };
}

// ---------------------------------------------------------------------------
// 2. Sandbox & Platform Capability Preflight
// ---------------------------------------------------------------------------

export interface SandboxCapabilities {
  platform: NodeJS.Platform;
  arch: string;
  seatbeltAvailable: boolean;
  sandboxEnforceable: boolean;
  failClosedBehavior: 'enforced';
  notes: string[];
}

export function detectSandboxCapabilities(): SandboxCapabilities {
  const platform = process.platform;
  const seatbeltAvailable = sandboxAvailable();
  const notes: string[] = [];

  if (platform === 'darwin' && seatbeltAvailable) {
    notes.push('macOS Seatbelt (/usr/bin/sandbox-exec) is available for workspace-scoped execution.');
  } else if (platform === 'linux') {
    const hasUnprivilegedNs = fs.existsSync('/proc/self/ns/user');
    notes.push(
      hasUnprivilegedNs
        ? 'Linux host detected: macOS Seatbelt unavailable; executable plugin hooks fail closed.'
        : 'Linux container detected: macOS Seatbelt unavailable; executable plugin hooks fail closed.',
    );
  } else {
    notes.push(`Platform ${platform}: macOS Seatbelt unavailable; executable plugin hooks fail closed.`);
  }

  return {
    platform,
    arch: os.arch(),
    seatbeltAvailable,
    sandboxEnforceable: seatbeltAvailable,
    failClosedBehavior: 'enforced',
    notes,
  };
}

// ---------------------------------------------------------------------------
// 3. Idempotent Offline Sync Queue with Exponential Backoff & Low-Bandwidth Guard
// ---------------------------------------------------------------------------

export type OfflineActionStatus = 'pending' | 'retrying' | 'deferred_bandwidth' | 'completed' | 'dead_letter';

export interface OfflineActionItem {
  id: string;
  idempotencyKey: string;
  kind: string;
  payload: unknown;
  payloadBytes: number;
  status: OfflineActionStatus;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: number;
  createdAt: number;
  lastError?: string;
}

export interface OfflineQueueOptions {
  baseDelayMs?: number;
  maxDelayMs?: number;
  maxAttempts?: number;
  maxPayloadBytesForLowBandwidth?: number;
}

export interface FlushOptions {
  online: boolean;
  lowBandwidth?: boolean;
  nowMs?: number;
}

export interface FlushSummary {
  processed: number;
  succeeded: number;
  deferredBandwidth: number;
  retrying: number;
  deadLettered: number;
  remaining: number;
}

export class OfflineActionQueue {
  private readonly items = new Map<string, OfflineActionItem>();
  private readonly keyToId = new Map<string, string>();
  private readonly baseDelayMs: number;
  private readonly maxDelayMs: number;
  private readonly defaultMaxAttempts: number;
  private readonly maxLowBandwidthBytes: number;

  constructor(options: OfflineQueueOptions = {}) {
    this.baseDelayMs = Math.max(10, options.baseDelayMs ?? 1_000);
    this.maxDelayMs = Math.max(this.baseDelayMs, options.maxDelayMs ?? 60_000);
    this.defaultMaxAttempts = Math.max(1, options.maxAttempts ?? 5);
    this.maxLowBandwidthBytes = Math.max(256, options.maxPayloadBytesForLowBandwidth ?? 32 * 1024);
  }

  enqueue(
    input: { idempotencyKey: string; kind: string; payload: unknown; maxAttempts?: number },
    nowMs = Date.now(),
  ): { item: OfflineActionItem; deduplicated: boolean } {
    const key = input.idempotencyKey.trim();
    if (!key) throw new Error('idempotencyKey is required.');
    const existingId = this.keyToId.get(key);
    if (existingId) {
      const existing = this.items.get(existingId);
      if (existing) {
        return { item: { ...existing }, deduplicated: true };
      }
    }

    const payloadBytes = Buffer.byteLength(JSON.stringify(input.payload ?? null), 'utf8');
    const item: OfflineActionItem = {
      id: crypto.randomUUID(),
      idempotencyKey: key,
      kind: input.kind.trim() || 'generic',
      payload: input.payload,
      payloadBytes,
      status: 'pending',
      attempts: 0,
      maxAttempts: Math.max(1, input.maxAttempts ?? this.defaultMaxAttempts),
      nextAttemptAt: nowMs,
      createdAt: nowMs,
    };
    this.items.set(item.id, item);
    this.keyToId.set(key, item.id);
    return { item: { ...item }, deduplicated: false };
  }

  list(): OfflineActionItem[] {
    return Array.from(this.items.values()).map((i) => ({ ...i }));
  }

  computeBackoffDelay(attemptNumber: number): number {
    const exp = this.baseDelayMs * 2 ** Math.max(0, attemptNumber - 1);
    return Math.min(this.maxDelayMs, exp);
  }

  async flush(
    executor: (item: OfflineActionItem) => Promise<void>,
    options: FlushOptions,
  ): Promise<FlushSummary> {
    const nowMs = options.nowMs ?? Date.now();
    let processed = 0;
    let succeeded = 0;
    let deferredBandwidth = 0;
    let retrying = 0;
    let deadLettered = 0;

    if (!options.online) {
      const remaining = Array.from(this.items.values()).filter(
        (i) => i.status !== 'completed' && i.status !== 'dead_letter',
      ).length;
      return { processed, succeeded, deferredBandwidth, retrying, deadLettered, remaining };
    }

    for (const item of this.items.values()) {
      if (item.status === 'completed' || item.status === 'dead_letter') continue;
      if (item.nextAttemptAt > nowMs) continue;

      if (options.lowBandwidth && item.payloadBytes > this.maxLowBandwidthBytes) {
        item.status = 'deferred_bandwidth';
        deferredBandwidth += 1;
        continue;
      }

      processed += 1;
      item.attempts += 1;
      try {
        await executor({ ...item });
        item.status = 'completed';
        item.lastError = undefined;
        succeeded += 1;
      } catch (err) {
        item.lastError = err instanceof Error ? err.message : String(err);
        if (item.attempts >= item.maxAttempts) {
          item.status = 'dead_letter';
          deadLettered += 1;
        } else {
          item.status = 'retrying';
          item.nextAttemptAt = nowMs + this.computeBackoffDelay(item.attempts);
          retrying += 1;
        }
      }
    }

    const remaining = Array.from(this.items.values()).filter(
      (i) => i.status !== 'completed' && i.status !== 'dead_letter',
    ).length;

    return { processed, succeeded, deferredBandwidth, retrying, deadLettered, remaining };
  }
}
