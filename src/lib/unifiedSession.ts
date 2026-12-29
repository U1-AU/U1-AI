/**
 * Unified Session Continuity & Multi-Window State Manager (U1-0048, U1-0329).
 *
 * Keeps active conversation, workspace mode, draft preview, and the live
 * registry of open windows synchronized across browser tabs/pop-outs using
 * BroadcastChannel + localStorage, with graceful no-op fallback in Node/SSR.
 */

export type WorkspaceMode = 'chat' | 'voice' | 'canvas' | 'mission';

export type PopoutPanel = 'mission' | 'canvas' | 'voice' | 'chat' | 'annotate';

export interface WindowRegistryEntry {
  windowId: string;
  panel: PopoutPanel;
  label: string;
  mode: WorkspaceMode;
  conversationId: string | null;
  lastSeenAt: number;
  focused: boolean;
}

export interface UnifiedSessionState {
  activeConversationId: string | null;
  activeMode: WorkspaceMode;
  draftPreview: string;
  openWindows: Record<string, WindowRegistryEntry>;
  updatedAt: number;
  updatedBy: string;
}

export interface SessionChangeMeta {
  source: 'local' | 'broadcast' | 'storage' | 'prune' | 'init';
  senderId: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface BroadcastMessageEventLike {
  data: unknown;
}

export interface BroadcastChannelLike {
  postMessage(message: unknown): void;
  close(): void;
  addEventListener?(type: 'message', listener: (event: BroadcastMessageEventLike) => void): void;
  removeEventListener?(type: 'message', listener: (event: BroadcastMessageEventLike) => void): void;
  onmessage: ((event: BroadcastMessageEventLike) => void) | null;
}

export interface PopoutLaunchResult {
  ok: boolean;
  url: string;
  panel: PopoutPanel;
  blocked: boolean;
  reason?: string;
  windowRef?: Window | null;
}

export interface UnifiedSessionOptions {
  channelName?: string;
  storageKey?: string;
  windowId?: string;
  panel?: PopoutPanel;
  label?: string;
  staleAfterMs?: number;
  heartbeatIntervalMs?: number;
  autoHeartbeat?: boolean;
  storage?: StorageLike | null;
  channelFactory?: ((name: string) => BroadcastChannelLike) | null;
  now?: () => number;
}

type SessionWireMessage =
  | {
      type: 'state_sync';
      senderId: string;
      sentAt: number;
      state: UnifiedSessionState;
    }
  | {
      type: 'heartbeat';
      senderId: string;
      sentAt: number;
      entry: WindowRegistryEntry;
    }
  | {
      type: 'window_close';
      senderId: string;
      sentAt: number;
      windowId: string;
    }
  | {
      type: 'sync_request';
      senderId: string;
      sentAt: number;
    };

export const DEFAULT_CHANNEL_NAME = 'u1-ai:unified-session:v1';
export const DEFAULT_STORAGE_KEY = 'u1-ai:unified-session:state:v1';
export const DEFAULT_STALE_AFTER_MS = 15_000;
export const DEFAULT_HEARTBEAT_INTERVAL_MS = 5_000;

const VALID_MODES = new Set<WorkspaceMode>(['chat', 'voice', 'canvas', 'mission']);
const VALID_PANELS = new Set<PopoutPanel>(['mission', 'canvas', 'voice', 'chat', 'annotate']);

export function isWorkspaceMode(value: unknown): value is WorkspaceMode {
  return typeof value === 'string' && VALID_MODES.has(value as WorkspaceMode);
}

export function isPopoutPanel(value: unknown): value is PopoutPanel {
  return typeof value === 'string' && VALID_PANELS.has(value as PopoutPanel);
}

export function generateWindowId(prefix = 'win'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}-${ts}-${rand}`;
}

/**
 * Safely constructs a same-origin pop-out URL with `?popout=<panel>`.
 * Rejects cross-origin or unsafe protocols (e.g. `javascript:`, `data:`).
 */
export function buildPopoutUrl(
  panel: PopoutPanel,
  options: {
    baseUrl?: string;
    expectedOrigin?: string;
    conversationId?: string | null;
    mode?: WorkspaceMode;
  } = {},
): string {
  if (!isPopoutPanel(panel)) {
    throw new Error(`Unsupported pop-out panel: ${String(panel)}`);
  }

  const fallbackBase =
    typeof window !== 'undefined' && window.location?.href
      ? window.location.href
      : 'http://localhost:5173/';

  const rawBase = options.baseUrl ?? fallbackBase;
  let parsed: URL;
  try {
    parsed = new URL(rawBase);
  } catch {
    throw new Error(`Invalid base URL for pop-out: ${rawBase}`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Blocked unsafe pop-out protocol: ${parsed.protocol}`);
  }

  const expectedOrigin =
    options.expectedOrigin ??
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : parsed.origin);

  if (parsed.origin !== expectedOrigin) {
    throw new Error(`Cross-origin pop-out URL rejected (${parsed.origin} !== ${expectedOrigin})`);
  }

  const out = new URL(parsed.pathname || '/', parsed.origin);
  out.searchParams.set('popout', panel);
  if (options.conversationId && options.conversationId.trim().length > 0) {
    out.searchParams.set('conversationId', options.conversationId.trim());
  }
  if (options.mode && isWorkspaceMode(options.mode)) {
    out.searchParams.set('mode', options.mode);
  }
  return out.toString();
}

/**
 * Extracts validated pop-out query parameters from a URL or query string.
 */
export function parsePopoutParams(searchOrUrl: string): {
  panel: PopoutPanel | null;
  conversationId: string | null;
  mode: WorkspaceMode | null;
} {
  let params: URLSearchParams;
  if (searchOrUrl.includes('://')) {
    try {
      params = new URL(searchOrUrl).searchParams;
    } catch {
      return { panel: null, conversationId: null, mode: null };
    }
  } else {
    params = new URLSearchParams(searchOrUrl.startsWith('?') ? searchOrUrl.slice(1) : searchOrUrl);
  }

  const rawPanel = params.get('popout');
  const rawMode = params.get('mode');
  const rawConv = params.get('conversationId');

  return {
    panel: isPopoutPanel(rawPanel) ? rawPanel : null,
    conversationId: rawConv && rawConv.trim().length > 0 ? rawConv.trim() : null,
    mode: isWorkspaceMode(rawMode) ? rawMode : null,
  };
}

/**
 * Opens a validated same-origin pop-out window when running in a browser.
 */
export function openPopoutWindow(
  panel: PopoutPanel,
  options: {
    baseUrl?: string;
    expectedOrigin?: string;
    conversationId?: string | null;
    mode?: WorkspaceMode;
    width?: number;
    height?: number;
  } = {},
): PopoutLaunchResult {
  let url: string;
  try {
    url = buildPopoutUrl(panel, options);
  } catch (err) {
    return {
      ok: false,
      url: '',
      panel,
      blocked: true,
      reason: err instanceof Error ? err.message : String(err),
    };
  }

  if (typeof window === 'undefined' || typeof window.open !== 'function') {
    return {
      ok: false,
      url,
      panel,
      blocked: false,
      reason: 'Browser window.open is unavailable in this runtime.',
    };
  }

  const width = Math.max(360, Math.min(1440, options.width ?? 520));
  const height = Math.max(420, Math.min(1080, options.height ?? 720));
  const features = `popup=yes,width=${width},height=${height},resizable=yes,scrollbars=yes`;
  const ref = window.open(url, `u1-ai-popout-${panel}`, features);
  if (!ref) {
    return {
      ok: false,
      url,
      panel,
      blocked: true,
      reason: 'Pop-up window was blocked by the browser.',
      windowRef: null,
    };
  }

  return {
    ok: true,
    url,
    panel,
    blocked: false,
    windowRef: ref,
  };
}

function resolveDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // localStorage can throw SecurityError in restricted iframes
  }
  return null;
}

function resolveDefaultChannelFactory(): ((name: string) => BroadcastChannelLike) | null {
  if (typeof BroadcastChannel === 'function') {
    return (name: string): BroadcastChannelLike => {
      const native = new BroadcastChannel(name);
      let currentHandler: ((event: BroadcastMessageEventLike) => void) | null = null;
      return {
        postMessage: (message: unknown) => native.postMessage(message),
        close: () => native.close(),
        addEventListener: (_type, listener) => {
          native.addEventListener('message', (ev: MessageEvent) => {
            listener({ data: ev.data });
          });
        },
        get onmessage() {
          return currentHandler;
        },
        set onmessage(handler: ((event: BroadcastMessageEventLike) => void) | null) {
          currentHandler = handler;
          native.onmessage = handler ? (ev: MessageEvent) => handler({ data: ev.data }) : null;
        },
      };
    };
  }
  return null;
}

function cloneState(state: UnifiedSessionState): UnifiedSessionState {
  const openWindows: Record<string, WindowRegistryEntry> = {};
  for (const [id, entry] of Object.entries(state.openWindows)) {
    openWindows[id] = { ...entry };
  }
  return {
    activeConversationId: state.activeConversationId,
    activeMode: state.activeMode,
    draftPreview: state.draftPreview,
    openWindows,
    updatedAt: state.updatedAt,
    updatedBy: state.updatedBy,
  };
}

function sanitizePersistedState(raw: unknown): Partial<UnifiedSessionState> | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const openWindows: Record<string, WindowRegistryEntry> = {};

  if (record.openWindows && typeof record.openWindows === 'object') {
    for (const [id, val] of Object.entries(record.openWindows as Record<string, unknown>)) {
      if (!val || typeof val !== 'object') continue;
      const e = val as Record<string, unknown>;
      if (typeof e.windowId !== 'string' || typeof e.lastSeenAt !== 'number') continue;
      openWindows[id] = {
        windowId: e.windowId,
        panel: isPopoutPanel(e.panel) ? e.panel : 'chat',
        label: typeof e.label === 'string' ? e.label : e.windowId,
        mode: isWorkspaceMode(e.mode) ? e.mode : 'chat',
        conversationId: typeof e.conversationId === 'string' ? e.conversationId : null,
        lastSeenAt: e.lastSeenAt,
        focused: Boolean(e.focused),
      };
    }
  }

  return {
    activeConversationId:
      typeof record.activeConversationId === 'string' ? record.activeConversationId : null,
    activeMode: isWorkspaceMode(record.activeMode) ? record.activeMode : 'chat',
    draftPreview: typeof record.draftPreview === 'string' ? record.draftPreview : '',
    openWindows,
    updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : 0,
    updatedBy: typeof record.updatedBy === 'string' ? record.updatedBy : '',
  };
}

export class UnifiedSessionManager {
  readonly windowId: string;
  readonly channelName: string;
  readonly storageKey: string;
  readonly panel: PopoutPanel;
  readonly label: string;

  private readonly staleAfterMs: number;
  private readonly heartbeatIntervalMs: number;
  private readonly now: () => number;
  private readonly storage: StorageLike | null;
  private channel: BroadcastChannelLike | null = null;
  private state: UnifiedSessionState;
  private listeners = new Set<(state: UnifiedSessionState, meta: SessionChangeMeta) => void>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private storageEventHandler: ((ev: StorageEvent) => void) | null = null;
  private unloadHandler: (() => void) | null = null;
  private disposed = false;

  constructor(options: UnifiedSessionOptions = {}) {
    this.windowId = options.windowId ?? generateWindowId(options.panel ?? 'win');
    this.channelName = options.channelName ?? DEFAULT_CHANNEL_NAME;
    this.storageKey = options.storageKey ?? DEFAULT_STORAGE_KEY;
    this.panel = options.panel ?? 'chat';
    this.label = options.label ?? `Window (${this.panel})`;
    this.staleAfterMs = options.staleAfterMs ?? DEFAULT_STALE_AFTER_MS;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
    this.now = options.now ?? (() => Date.now());
    this.storage = options.storage !== undefined ? options.storage : resolveDefaultStorage();

    const ts = this.now();
    this.state = {
      activeConversationId: null,
      activeMode: this.panel === 'mission' || this.panel === 'canvas' || this.panel === 'voice' ? this.panel : 'chat',
      draftPreview: '',
      openWindows: {},
      updatedAt: 0,
      updatedBy: this.windowId,
    };

    // Hydrate from persisted localStorage if present
    this.hydrateFromStorage();

    // Register this window in the shared registry
    this.registerSelf(ts, false);

    // Connect BroadcastChannel if available
    const factory =
      options.channelFactory !== undefined ? options.channelFactory : resolveDefaultChannelFactory();
    if (factory) {
      try {
        this.channel = factory(this.channelName);
        const onMessage = (event: BroadcastMessageEventLike) => {
          this.handleWireMessage(event.data);
        };
        if (typeof this.channel.addEventListener === 'function') {
          this.channel.addEventListener('message', onMessage);
        } else {
          this.channel.onmessage = onMessage;
        }
      } catch {
        this.channel = null;
      }
    }

    // Listen for cross-tab storage events in browser environments
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      this.storageEventHandler = (ev: StorageEvent) => {
        if (ev.key !== this.storageKey || !ev.newValue) return;
        this.applySerializedStorage(ev.newValue);
      };
      window.addEventListener('storage', this.storageEventHandler);

      this.unloadHandler = () => {
        this.dispose();
      };
      window.addEventListener('beforeunload', this.unloadHandler);
    }

    // Persist our registration and ask existing tabs to broadcast their latest state
    this.persistToStorage();
    this.postWire({
      type: 'heartbeat',
      senderId: this.windowId,
      sentAt: ts,
      entry: this.state.openWindows[this.windowId],
    });
    this.postWire({
      type: 'sync_request',
      senderId: this.windowId,
      sentAt: ts,
    });

    if (options.autoHeartbeat) {
      this.startHeartbeat();
    }
  }

  getState(): UnifiedSessionState {
    return cloneState(this.state);
  }

  getOpenWindows(staleAfterMs = this.staleAfterMs): WindowRegistryEntry[] {
    const cutoff = this.now() - staleAfterMs;
    return Object.values(this.state.openWindows)
      .filter((entry) => entry.lastSeenAt >= cutoff)
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
      .map((entry) => ({ ...entry }));
  }

  subscribe(listener: (state: UnifiedSessionState, meta: SessionChangeMeta) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  updateSession(
    patch: Partial<Pick<UnifiedSessionState, 'activeConversationId' | 'activeMode' | 'draftPreview'>>,
  ): UnifiedSessionState {
    if (this.disposed) return this.getState();

    const ts = this.now();
    const nextMode = patch.activeMode !== undefined && isWorkspaceMode(patch.activeMode)
      ? patch.activeMode
      : this.state.activeMode;
    const nextConversationId =
      patch.activeConversationId !== undefined
        ? patch.activeConversationId
        : this.state.activeConversationId;
    const nextDraft =
      patch.draftPreview !== undefined ? patch.draftPreview.slice(0, 500) : this.state.draftPreview;

    this.state = {
      ...this.state,
      activeConversationId: nextConversationId,
      activeMode: nextMode,
      draftPreview: nextDraft,
      updatedAt: Math.max(ts, this.state.updatedAt + 1),
      updatedBy: this.windowId,
    };

    this.registerSelf(ts, false);
    this.persistToStorage();
    this.postWire({
      type: 'state_sync',
      senderId: this.windowId,
      sentAt: ts,
      state: this.getState(),
    });
    this.emit({ source: 'local', senderId: this.windowId });
    return this.getState();
  }

  heartbeat(focused?: boolean): WindowRegistryEntry {
    const ts = this.now();
    const entry = this.registerSelf(ts, false, focused);
    this.pruneStaleWindows(this.staleAfterMs, false);
    this.persistToStorage();
    this.postWire({
      type: 'heartbeat',
      senderId: this.windowId,
      sentAt: ts,
      entry,
    });
    return { ...entry };
  }

  pruneStaleWindows(staleAfterMs = this.staleAfterMs, notify = true): string[] {
    const cutoff = this.now() - staleAfterMs;
    const removed: string[] = [];
    for (const [id, entry] of Object.entries(this.state.openWindows)) {
      if (id !== this.windowId && entry.lastSeenAt < cutoff) {
        delete this.state.openWindows[id];
        removed.push(id);
      }
    }
    if (removed.length > 0) {
      this.persistToStorage();
      if (notify) {
        this.emit({ source: 'prune', senderId: this.windowId });
      }
    }
    return removed;
  }

  openPopout(
    panel: PopoutPanel,
    options: { baseUrl?: string; expectedOrigin?: string; width?: number; height?: number } = {},
  ): PopoutLaunchResult {
    return openPopoutWindow(panel, {
      ...options,
      conversationId: this.state.activeConversationId,
      mode: this.state.activeMode,
    });
  }

  startHeartbeat(): void {
    if (this.heartbeatTimer || this.disposed) return;
    this.heartbeatTimer = setInterval(() => {
      this.heartbeat();
    }, this.heartbeatIntervalMs);
  }

  stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopHeartbeat();

    delete this.state.openWindows[this.windowId];
    this.persistToStorage();
    this.postWire({
      type: 'window_close',
      senderId: this.windowId,
      sentAt: this.now(),
      windowId: this.windowId,
    });

    if (this.channel) {
      try {
        this.channel.close();
      } catch {
        // ignore close error
      }
      this.channel = null;
    }

    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      if (this.storageEventHandler) {
        window.removeEventListener('storage', this.storageEventHandler);
        this.storageEventHandler = null;
      }
      if (this.unloadHandler) {
        window.removeEventListener('beforeunload', this.unloadHandler);
        this.unloadHandler = null;
      }
    }

    this.listeners.clear();
  }

  private registerSelf(ts: number, notify: boolean, focused?: boolean): WindowRegistryEntry {
    const existing = this.state.openWindows[this.windowId];
    const isFocused =
      focused !== undefined
        ? focused
        : existing
          ? existing.focused
          : typeof document !== 'undefined' && typeof document.hasFocus === 'function'
            ? document.hasFocus()
            : true;

    const entry: WindowRegistryEntry = {
      windowId: this.windowId,
      panel: this.panel,
      label: this.label,
      mode: this.state.activeMode,
      conversationId: this.state.activeConversationId,
      lastSeenAt: ts,
      focused: isFocused,
    };
    this.state.openWindows[this.windowId] = entry;
    if (notify) {
      this.emit({ source: 'local', senderId: this.windowId });
    }
    return entry;
  }

  private hydrateFromStorage(): void {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return;
      const parsed = sanitizePersistedState(JSON.parse(raw));
      if (!parsed) return;
      this.state = {
        activeConversationId: parsed.activeConversationId ?? this.state.activeConversationId,
        activeMode: parsed.activeMode ?? this.state.activeMode,
        draftPreview: parsed.draftPreview ?? this.state.draftPreview,
        openWindows: { ...(parsed.openWindows ?? {}) },
        updatedAt: parsed.updatedAt ?? 0,
        updatedBy: parsed.updatedBy ?? this.windowId,
      };
      this.pruneStaleWindows(this.staleAfterMs, false);
    } catch {
      // ignore corrupted or restricted storage
    }
  }

  private persistToStorage(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(this.state));
    } catch {
      // ignore quota / privacy errors
    }
  }

  private applySerializedStorage(serialized: string): void {
    try {
      const parsed = sanitizePersistedState(JSON.parse(serialized));
      if (!parsed) return;
      const changed = this.mergeIncomingState(parsed);
      if (changed) {
        this.emit({ source: 'storage', senderId: parsed.updatedBy || 'storage' });
      }
    } catch {
      // ignore malformed storage value
    }
  }

  private handleWireMessage(raw: unknown): void {
    if (this.disposed || !raw || typeof raw !== 'object') return;
    const msg = raw as SessionWireMessage;
    if (typeof msg.senderId !== 'string' || msg.senderId === this.windowId) return;

    if (msg.type === 'state_sync' && msg.state) {
      const sanitized = sanitizePersistedState(msg.state);
      if (!sanitized) return;
      const changed = this.mergeIncomingState(sanitized);
      if (changed) {
        this.persistToStorage();
        this.emit({ source: 'broadcast', senderId: msg.senderId });
      }
      return;
    }

    if (msg.type === 'heartbeat' && msg.entry && typeof msg.entry.windowId === 'string') {
      const incoming = msg.entry;
      const existing = this.state.openWindows[incoming.windowId];
      if (!existing || incoming.lastSeenAt >= existing.lastSeenAt) {
        this.state.openWindows[incoming.windowId] = {
          windowId: incoming.windowId,
          panel: isPopoutPanel(incoming.panel) ? incoming.panel : 'chat',
          label: typeof incoming.label === 'string' ? incoming.label : incoming.windowId,
          mode: isWorkspaceMode(incoming.mode) ? incoming.mode : 'chat',
          conversationId:
            typeof incoming.conversationId === 'string' ? incoming.conversationId : null,
          lastSeenAt: typeof incoming.lastSeenAt === 'number' ? incoming.lastSeenAt : this.now(),
          focused: Boolean(incoming.focused),
        };
        this.persistToStorage();
        this.emit({ source: 'broadcast', senderId: msg.senderId });
      }
      return;
    }

    if (msg.type === 'window_close' && typeof msg.windowId === 'string') {
      if (this.state.openWindows[msg.windowId]) {
        delete this.state.openWindows[msg.windowId];
        this.persistToStorage();
        this.emit({ source: 'broadcast', senderId: msg.senderId });
      }
      return;
    }

    if (msg.type === 'sync_request') {
      const ts = this.now();
      this.registerSelf(ts, false);
      this.postWire({
        type: 'state_sync',
        senderId: this.windowId,
        sentAt: ts,
        state: this.getState(),
      });
    }
  }

  private mergeIncomingState(incoming: Partial<UnifiedSessionState>): boolean {
    let changed = false;

    const incomingUpdatedAt = incoming.updatedAt ?? 0;
    if (incomingUpdatedAt >= this.state.updatedAt && incomingUpdatedAt > 0) {
      if (
        incoming.activeConversationId !== undefined &&
        incoming.activeConversationId !== this.state.activeConversationId
      ) {
        this.state.activeConversationId = incoming.activeConversationId;
        changed = true;
      }
      if (incoming.activeMode !== undefined && incoming.activeMode !== this.state.activeMode) {
        this.state.activeMode = incoming.activeMode;
        changed = true;
      }
      if (
        incoming.draftPreview !== undefined &&
        incoming.draftPreview !== this.state.draftPreview
      ) {
        this.state.draftPreview = incoming.draftPreview;
        changed = true;
      }
      if (incomingUpdatedAt > this.state.updatedAt) {
        this.state.updatedAt = incomingUpdatedAt;
        this.state.updatedBy = incoming.updatedBy ?? this.state.updatedBy;
      }
    }

    if (incoming.openWindows) {
      for (const [id, entry] of Object.entries(incoming.openWindows)) {
        if (id === this.windowId) continue;
        const current = this.state.openWindows[id];
        if (!current || entry.lastSeenAt > current.lastSeenAt) {
          this.state.openWindows[id] = { ...entry };
          changed = true;
        }
      }
    }

    return changed;
  }

  private postWire(message: SessionWireMessage): void {
    if (!this.channel) return;
    try {
      this.channel.postMessage(message);
    } catch {
      // ignore closed or detached channel errors
    }
  }

  private emit(meta: SessionChangeMeta): void {
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      try {
        listener(snapshot, meta);
      } catch {
        // isolate subscriber errors
      }
    }
  }
}
