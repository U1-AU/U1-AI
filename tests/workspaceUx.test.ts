import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AdaptiveMediaController,
  ADAPTIVE_MEDIA_LADDER,
  selectAdaptiveMediaProfile,
} from '../src/lib/adaptiveMedia.js';
import {
  classifySwipeGesture,
  computePinchScale,
  createTouchGestureController,
  isAccessibleTouchTarget,
  MIN_TOUCH_TARGET_PX,
  type PinchResult,
  type SwipeResult,
} from '../src/lib/touchGestures.js';
import {
  buildPopoutUrl,
  openPopoutWindow,
  parsePopoutParams,
  UnifiedSessionManager,
  type BroadcastChannelLike,
  type BroadcastMessageEventLike,
  type StorageLike,
} from '../src/lib/unifiedSession.js';

function createMockStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

function createInMemoryBroadcastBus(): (name: string) => BroadcastChannelLike {
  const channelsByName = new Map<string, Set<{
    deliver: (data: unknown) => void;
    closed: boolean;
  }>>();

  return (name: string) => {
    let peers = channelsByName.get(name);
    if (!peers) {
      peers = new Set();
      channelsByName.set(name, peers);
    }

    const listeners = new Set<(event: BroadcastMessageEventLike) => void>();
    const peerRecord = {
      closed: false,
      deliver: (data: unknown) => {
        if (peerRecord.closed) return;
        const event: BroadcastMessageEventLike = { data: structuredClone(data) };
        for (const fn of listeners) fn(event);
        channel.onmessage?.(event);
      },
    };
    peers.add(peerRecord);

    const channel: BroadcastChannelLike = {
      onmessage: null,
      addEventListener: (_type, listener) => {
        listeners.add(listener);
      },
      removeEventListener: (_type, listener) => {
        listeners.delete(listener);
      },
      postMessage: (message) => {
        if (peerRecord.closed) return;
        for (const peer of peers!) {
          if (peer !== peerRecord && !peer.closed) {
            peer.deliver(message);
          }
        }
      },
      close: () => {
        peerRecord.closed = true;
        listeners.clear();
        peers!.delete(peerRecord);
      },
    };

    return channel;
  };
}

// ---------------------------------------------------------------------------
// 1. Unified Session Continuity & Multi-Window Registry (U1-0048, U1-0329)
// ---------------------------------------------------------------------------

test('UnifiedSessionManager syncs conversation, mode, and draft across simulated tabs and persists to storage', () => {
  let clock = 1_000_000;
  const now = () => clock;
  const storage = createMockStorage();
  const channelFactory = createInMemoryBroadcastBus();

  const tabA = new UnifiedSessionManager({
    windowId: 'win-a',
    panel: 'chat',
    label: 'Primary Chat',
    storage,
    channelFactory,
    now,
  });

  const tabB = new UnifiedSessionManager({
    windowId: 'win-b',
    panel: 'canvas',
    label: 'Canvas Pop-out',
    storage,
    channelFactory,
    now,
  });

  const receivedByB: Array<{ mode: string; conv: string | null; draft: string; source: string }> = [];
  tabB.subscribe((state, meta) => {
    receivedByB.push({
      mode: state.activeMode,
      conv: state.activeConversationId,
      draft: state.draftPreview,
      source: meta.source,
    });
  });

  clock += 500;
  tabA.updateSession({
    activeConversationId: 'conv-42',
    activeMode: 'voice',
    draftPreview: 'Summarize the Q4 architecture review',
  });

  assert.equal(tabB.getState().activeConversationId, 'conv-42');
  assert.equal(tabB.getState().activeMode, 'voice');
  assert.equal(tabB.getState().draftPreview, 'Summarize the Q4 architecture review');
  assert.equal(receivedByB.length, 1);
  assert.equal(receivedByB[0].source, 'broadcast');

  // Newly opened Tab C hydrates directly from persisted storage even without BroadcastChannel
  clock += 200;
  const tabC = new UnifiedSessionManager({
    windowId: 'win-c',
    panel: 'mission',
    storage,
    channelFactory: null,
    now,
  });
  assert.equal(tabC.getState().activeConversationId, 'conv-42');
  assert.equal(tabC.getState().activeMode, 'voice');
  assert.equal(tabC.getState().draftPreview, 'Summarize the Q4 architecture review');

  tabA.dispose();
  tabB.dispose();
  tabC.dispose();
});

test('UnifiedSessionManager tracks heartbeats, prunes stale sibling windows, and removes closed tabs', () => {
  let clock = 5_000_000;
  const now = () => clock;
  const storage = createMockStorage();
  const channelFactory = createInMemoryBroadcastBus();

  const mainWin = new UnifiedSessionManager({
    windowId: 'win-main',
    panel: 'chat',
    staleAfterMs: 10_000,
    storage,
    channelFactory,
    now,
  });

  const popoutWin = new UnifiedSessionManager({
    windowId: 'win-popout',
    panel: 'mission',
    staleAfterMs: 10_000,
    storage,
    channelFactory,
    now,
  });

  assert.equal(mainWin.getOpenWindows().length, 2);

  // Advance clock past stale threshold, refresh only mainWin
  clock += 12_000;
  mainWin.heartbeat(true);

  const openAfterPrune = mainWin.getOpenWindows();
  assert.equal(openAfterPrune.length, 1);
  assert.equal(openAfterPrune[0].windowId, 'win-main');

  // Pop-out comes back alive via heartbeat, then closes cleanly
  clock += 1_000;
  popoutWin.heartbeat(false);
  assert.equal(mainWin.getOpenWindows().length, 2);

  popoutWin.dispose();
  assert.equal(mainWin.getOpenWindows().length, 1);
  assert.equal(mainWin.getOpenWindows()[0].windowId, 'win-main');

  mainWin.dispose();
});

test('Pop-out URL builder enforces same-origin safety and SSR fallback does not throw', () => {
  const url = buildPopoutUrl('canvas', {
    baseUrl: 'https://u1.local/workspace',
    expectedOrigin: 'https://u1.local',
    conversationId: 'conv-99',
    mode: 'canvas',
  });
  assert.equal(url, 'https://u1.local/workspace?popout=canvas&conversationId=conv-99&mode=canvas');

  const parsed = parsePopoutParams(url);
  assert.deepEqual(parsed, { panel: 'canvas', conversationId: 'conv-99', mode: 'canvas' });

  // Cross-origin and unsafe protocol must be rejected
  assert.throws(() =>
    buildPopoutUrl('mission', {
      baseUrl: 'https://evil.example/workspace',
      expectedOrigin: 'https://u1.local',
    }),
  );
  assert.throws(() =>
    buildPopoutUrl('mission', {
      baseUrl: 'javascript:alert(1)',
      expectedOrigin: 'https://u1.local',
    }),
  );

  // Node/SSR graceful no-op when BroadcastChannel and window are absent
  const ssrManager = new UnifiedSessionManager({
    windowId: 'ssr-win',
    storage: null,
    channelFactory: null,
  });
  ssrManager.updateSession({ activeMode: 'mission', draftPreview: 'offline safe' });
  assert.equal(ssrManager.getState().activeMode, 'mission');
  const launch = openPopoutWindow('voice', {
    baseUrl: 'https://u1.local/',
    expectedOrigin: 'https://u1.local',
  });
  assert.equal(launch.ok, false);
  assert.equal(launch.blocked, false);
  assert.equal(launch.url, 'https://u1.local/?popout=voice');
  ssrManager.dispose();
});

// ---------------------------------------------------------------------------
// 2. Touch Gestures & Accessible Target Validation (U1-0330)
// ---------------------------------------------------------------------------

test('classifySwipeGesture recognizes edge-swipe-right, swipe-left, vertical pulls, and rejects noise', () => {
  const openSidebar = classifySwipeGesture({
    startX: 12,
    startY: 200,
    endX: 140,
    endY: 210,
    durationMs: 220,
  });
  assert.equal(openSidebar.gesture, 'edge-swipe-right');
  assert.equal(openSidebar.action, 'open-sidebar');
  assert.equal(openSidebar.fromLeftEdge, true);

  // Non-edge right swipe does NOT trigger open-sidebar
  const midRight = classifySwipeGesture({
    startX: 120,
    startY: 200,
    endX: 250,
    endY: 205,
    durationMs: 200,
  });
  assert.equal(midRight.gesture, 'swipe-right');
  assert.equal(midRight.action, 'none');
  assert.equal(midRight.fromLeftEdge, false);

  const closeSidebar = classifySwipeGesture({
    startX: 240,
    startY: 180,
    endX: 110,
    endY: 190,
    durationMs: 180,
  });
  assert.equal(closeSidebar.gesture, 'swipe-left');
  assert.equal(closeSidebar.action, 'close-sidebar');

  const pullDown = classifySwipeGesture({
    startX: 160,
    startY: 60,
    endX: 170,
    endY: 180,
    durationMs: 240,
  });
  assert.equal(pullDown.gesture, 'pull-down');
  assert.equal(pullDown.action, 'pull-refresh');

  const pullUp = classifySwipeGesture({
    startX: 160,
    startY: 320,
    endX: 155,
    endY: 190,
    durationMs: 210,
  });
  assert.equal(pullUp.gesture, 'pull-up');
  assert.equal(pullUp.action, 'dismiss-sheet');

  // Diagonal / ambiguous or short tap rejected
  const diagonal = classifySwipeGesture({
    startX: 10,
    startY: 10,
    endX: 90,
    endY: 90,
    durationMs: 150,
  });
  assert.equal(diagonal.gesture, 'none');

  const tooShort = classifySwipeGesture({
    startX: 10,
    startY: 100,
    endX: 35,
    endY: 102,
    durationMs: 100,
  });
  assert.equal(tooShort.gesture, 'none');
});

test('computePinchScale clamps zoom to 0.5x–3.0x and guards zero-distance inputs', () => {
  const zoomIn = computePinchScale({
    initialPoints: [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
    ],
    currentPoints: [
      { x: 50, y: 100 },
      { x: 250, y: 100 },
    ],
    baseScale: 1,
  });
  assert.equal(zoomIn.scale, 2);
  assert.equal(zoomIn.clamped, false);
  assert.deepEqual(zoomIn.midpoint, { x: 150, y: 100 });

  const clampedMax = computePinchScale({
    initialPoints: [
      { x: 100, y: 100 },
      { x: 150, y: 100 },
    ],
    currentPoints: [
      { x: 0, y: 100 },
      { x: 500, y: 100 },
    ],
    baseScale: 1,
  });
  assert.equal(clampedMax.scale, 3);
  assert.equal(clampedMax.clamped, true);

  const clampedMin = computePinchScale({
    initialPoints: [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
    ],
    currentPoints: [
      { x: 95, y: 0 },
      { x: 105, y: 0 },
    ],
    baseScale: 1,
  });
  assert.equal(clampedMin.scale, 0.5);
  assert.equal(clampedMin.clamped, true);

  // Zero initial distance should safely return baseScale without NaN/Infinity
  const zeroDist = computePinchScale({
    initialPoints: [
      { x: 50, y: 50 },
      { x: 50, y: 50 },
    ],
    currentPoints: [
      { x: 40, y: 50 },
      { x: 60, y: 50 },
    ],
    baseScale: 1.5,
  });
  assert.equal(zeroDist.scale, 1.5);
  assert.equal(zeroDist.clamped, false);
});

test('isAccessibleTouchTarget validates WCAG 2.2 / Apple HIG 44x44px minimum target size', () => {
  assert.equal(MIN_TOUCH_TARGET_PX, 44);

  const pass = isAccessibleTouchTarget({ width: 44, height: 44 });
  assert.equal(pass.accessible, true);
  assert.equal(pass.deficitWidth, 0);
  assert.equal(pass.deficitHeight, 0);

  const failWidth = isAccessibleTouchTarget({ width: 36, height: 48 });
  assert.equal(failWidth.accessible, false);
  assert.equal(failWidth.deficitWidth, 8);
  assert.equal(failWidth.deficitHeight, 0);

  const failBoth = isAccessibleTouchTarget({ width: 28, height: 32 });
  assert.equal(failBoth.accessible, false);
  assert.equal(failBoth.deficitWidth, 16);
  assert.equal(failBoth.deficitHeight, 12);

  const invalid = isAccessibleTouchTarget({ width: Number.NaN, height: 44 });
  assert.equal(invalid.accessible, false);
});

test('createTouchGestureController drives sidebar swipe callbacks and multi-touch pinch zoom', () => {
  const events: string[] = [];
  let lastPinch: PinchResult | null = null;
  let lastSwipe: SwipeResult | null = null;

  const ctrl = createTouchGestureController({
    onOpenSidebar: (r) => {
      events.push(`open:${r.gesture}`);
      lastSwipe = r;
    },
    onCloseSidebar: (r) => {
      events.push(`close:${r.gesture}`);
      lastSwipe = r;
    },
    onPinch: (p) => {
      lastPinch = p;
    },
  });

  // Edge swipe right -> open sidebar
  ctrl.onPointerDown({ pointerId: 1, x: 8, y: 120, timestamp: 100 });
  ctrl.onPointerUp({ pointerId: 1, x: 140, y: 128, timestamp: 280 });
  assert.deepEqual(events, ['open:edge-swipe-right']);
  assert.equal(lastSwipe?.action, 'open-sidebar');

  // Two-finger pinch zoom (should NOT fire a swipe when fingers lift)
  ctrl.onPointerDown({ pointerId: 10, x: 100, y: 200, timestamp: 500 });
  ctrl.onPointerDown({ pointerId: 11, x: 200, y: 200, timestamp: 510 });
  ctrl.onPointerMove({ pointerId: 11, x: 250, y: 200, timestamp: 560 });
  assert.equal(lastPinch?.scale, 1.5);
  assert.equal(ctrl.getState().scale, 1.5);

  ctrl.onPointerUp({ pointerId: 10, x: 100, y: 200, timestamp: 600 });
  ctrl.onPointerUp({ pointerId: 11, x: 350, y: 200, timestamp: 610 });
  assert.equal(events.length, 1);
  assert.equal(ctrl.getState().activePointerCount, 0);
});

// ---------------------------------------------------------------------------
// 3. Adaptive Audio/Video Quality Ladder & Hysteresis (U1-0535)
// ---------------------------------------------------------------------------

test('selectAdaptiveMediaProfile maps telemetry across all 5 quality tiers with concrete media parameters', () => {
  assert.deepEqual(ADAPTIVE_MEDIA_LADDER, [
    'ultra',
    'high',
    'balanced',
    'low-bandwidth',
    'audio-only',
  ]);

  const ultra = selectAdaptiveMediaProfile({
    effectiveType: '4g',
    downlinkMbps: 25,
    rttMs: 28,
    packetLossPct: 0,
    deviceMemoryGb: 16,
    saveData: false,
  });
  assert.equal(ultra.tier, 'ultra');
  assert.equal(ultra.videoWidth, 1920);
  assert.equal(ultra.videoHeight, 1080);
  assert.equal(ultra.videoFps, 60);
  assert.equal(ultra.audioSampleRate, 48_000);
  assert.equal(ultra.audioBitrateKbps, 128);

  const high = selectAdaptiveMediaProfile({
    effectiveType: '4g',
    downlinkMbps: 8,
    rttMs: 80,
    packetLossPct: 0.2,
    deviceMemoryGb: 8,
  });
  assert.equal(high.tier, 'high');
  assert.equal(high.videoHeight, 720);
  assert.equal(high.videoFps, 30);

  const balanced = selectAdaptiveMediaProfile({
    effectiveType: '3g',
    downlinkMbps: 3.5,
    rttMs: 180,
    packetLossPct: 1,
    deviceMemoryGb: 4,
  });
  assert.equal(balanced.tier, 'balanced');
  assert.equal(balanced.videoHeight, 480);
  assert.equal(balanced.chunkMs, 100);

  const lowBw = selectAdaptiveMediaProfile({
    effectiveType: '4g',
    downlinkMbps: 10,
    rttMs: 40,
    saveData: true,
  });
  assert.equal(lowBw.tier, 'low-bandwidth');
  assert.equal(lowBw.videoHeight, 270);
  assert.equal(lowBw.videoFps, 15);

  const audioOnly = selectAdaptiveMediaProfile({
    effectiveType: 'slow-2g',
    downlinkMbps: 0.25,
    rttMs: 850,
    packetLossPct: 12,
  });
  assert.equal(audioOnly.tier, 'audio-only');
  assert.equal(audioOnly.videoEnabled, false);
  assert.equal(audioOnly.videoWidth, 0);
  assert.equal(audioOnly.audioSampleRate, 16_000);
  assert.equal(audioOnly.audioBitrateKbps, 24);
});

test('AdaptiveMediaController hysteresis prevents single-sample thrashing and smoothly ramps upgrades/downgrades', () => {
  const controller = new AdaptiveMediaController({
    initialTier: 'high',
    downgradeSamples: 2,
    upgradeSamples: 3,
    cooldownMs: 4_000,
    maxStepUp: 1,
  });

  const poorSample = { effectiveType: '2g' as const, downlinkMbps: 1.0, rttMs: 420, packetLossPct: 5 };
  const ultraSample = {
    effectiveType: '4g' as const,
    downlinkMbps: 30,
    rttMs: 25,
    packetLossPct: 0,
    deviceMemoryGb: 16,
  };

  // Single jitter spike must NOT downgrade immediately
  const spike = controller.ingest(poorSample, 1_000);
  assert.equal(spike.changed, false);
  assert.equal(spike.status, 'holding-hysteresis');
  assert.equal(spike.currentTier, 'high');
  assert.equal(spike.pendingSamples, 1);

  // Recovery sample resets pending downgrade streak
  const recovered = controller.ingest(
    { effectiveType: '4g', downlinkMbps: 9, rttMs: 70, packetLossPct: 0.2, deviceMemoryGb: 8 },
    2_000,
  );
  assert.equal(recovered.status, 'stable');
  assert.equal(recovered.pendingSamples, 0);

  // Two consecutive poor samples trigger confirmed downgrade to low-bandwidth
  const d1 = controller.ingest(poorSample, 3_000);
  assert.equal(d1.changed, false);
  const d2 = controller.ingest(poorSample, 4_000);
  assert.equal(d2.changed, true);
  assert.equal(d2.status, 'downgraded');
  assert.equal(d2.currentTier, 'low-bandwidth');

  // Inside 4000ms cooldown window, even 3 ultra samples hold until cooldown expires
  controller.ingest(ultraSample, 5_000);
  controller.ingest(ultraSample, 6_000);
  const inCooldown = controller.ingest(ultraSample, 7_000);
  assert.equal(inCooldown.changed, false);
  assert.equal(inCooldown.status, 'holding-cooldown');
  assert.equal(inCooldown.currentTier, 'low-bandwidth');

  // Once cooldown (4000ms after t=4000 -> t>=8000) elapses, smooth step-up moves 1 tier (low-bandwidth -> balanced)
  const stepUp1 = controller.ingest(ultraSample, 8_500);
  assert.equal(stepUp1.changed, true);
  assert.equal(stepUp1.status, 'upgraded');
  assert.equal(stepUp1.previousTier, 'low-bandwidth');
  assert.equal(stepUp1.currentTier, 'balanced');

  // Data Saver flag forces immediate downgrade without waiting for hysteresis samples
  const saveDataDrop = controller.ingest(
    { effectiveType: '4g', downlinkMbps: 10, rttMs: 50, saveData: true },
    9_000,
  );
  assert.equal(saveDataDrop.changed, true);
  assert.equal(saveDataDrop.currentTier, 'low-bandwidth');

  // Manual override locks profile regardless of incoming telemetry
  controller.setManualOverride('audio-only', 10_000);
  const locked = controller.ingest(ultraSample, 20_000);
  assert.equal(locked.status, 'manual-override');
  assert.equal(locked.currentTier, 'audio-only');
});
