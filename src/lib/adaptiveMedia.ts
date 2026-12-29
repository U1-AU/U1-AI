/**
 * Adaptive Audio/Video Quality Ladder & Hysteresis Controller (U1-0535).
 *
 * Maps live network & device telemetry (`effectiveType`, `downlinkMbps`,
 * `rttMs`, `saveData`, `deviceMemoryGb`, `packetLossPct`) onto concrete
 * audio/video capture & streaming profiles with anti-thrash hysteresis.
 */

export type EffectiveConnectionType = '4g' | '3g' | '2g' | 'slow-2g' | 'unknown';

export type AdaptiveMediaTier =
  | 'ultra'
  | 'high'
  | 'balanced'
  | 'low-bandwidth'
  | 'audio-only';

export interface NetworkMediaTelemetry {
  effectiveType?: EffectiveConnectionType;
  downlinkMbps?: number;
  rttMs?: number;
  saveData?: boolean;
  deviceMemoryGb?: number;
  packetLossPct?: number;
}

export interface AdaptiveMediaProfile {
  tier: AdaptiveMediaTier;
  label: string;
  videoEnabled: boolean;
  audioSampleRate: number;
  audioBitrateKbps: number;
  chunkMs: number;
  videoWidth: number;
  videoHeight: number;
  videoFps: number;
  videoBitrateKbps: number;
  reason: string;
}

export interface AdaptiveMediaControllerOptions {
  initialTier?: AdaptiveMediaTier;
  downgradeSamples?: number;
  upgradeSamples?: number;
  cooldownMs?: number;
  maxStepUp?: number;
  immediateOnSaveData?: boolean;
  maxHistory?: number;
  now?: () => number;
}

export interface AdaptiveMediaTransition {
  timestamp: number;
  changed: boolean;
  previousTier: AdaptiveMediaTier;
  currentTier: AdaptiveMediaTier;
  targetTier: AdaptiveMediaTier;
  profile: AdaptiveMediaProfile;
  status: 'stable' | 'upgraded' | 'downgraded' | 'holding-hysteresis' | 'holding-cooldown' | 'manual-override';
  pendingSamples: number;
  requiredSamples: number;
}

/** Ordered highest quality (index 0) to lowest quality (index 4). */
export const ADAPTIVE_MEDIA_LADDER: readonly AdaptiveMediaTier[] = [
  'ultra',
  'high',
  'balanced',
  'low-bandwidth',
  'audio-only',
] as const;

type BaseProfileSpec = Omit<AdaptiveMediaProfile, 'reason'>;

export const ADAPTIVE_MEDIA_PROFILES: Record<AdaptiveMediaTier, BaseProfileSpec> = {
  ultra: {
    tier: 'ultra',
    label: 'Ultra HD + Studio Audio',
    videoEnabled: true,
    audioSampleRate: 48_000,
    audioBitrateKbps: 128,
    chunkMs: 40,
    videoWidth: 1920,
    videoHeight: 1080,
    videoFps: 60,
    videoBitrateKbps: 4500,
  },
  high: {
    tier: 'high',
    label: 'HD 720p + Wideband Audio',
    videoEnabled: true,
    audioSampleRate: 48_000,
    audioBitrateKbps: 96,
    chunkMs: 60,
    videoWidth: 1280,
    videoHeight: 720,
    videoFps: 30,
    videoBitrateKbps: 2200,
  },
  balanced: {
    tier: 'balanced',
    label: 'SD 480p + Clear Voice',
    videoEnabled: true,
    audioSampleRate: 32_000,
    audioBitrateKbps: 64,
    chunkMs: 100,
    videoWidth: 854,
    videoHeight: 480,
    videoFps: 24,
    videoBitrateKbps: 1000,
  },
  'low-bandwidth': {
    tier: 'low-bandwidth',
    label: 'Low-Bandwidth 270p + Compact Voice',
    videoEnabled: true,
    audioSampleRate: 24_000,
    audioBitrateKbps: 32,
    chunkMs: 160,
    videoWidth: 480,
    videoHeight: 270,
    videoFps: 15,
    videoBitrateKbps: 380,
  },
  'audio-only': {
    tier: 'audio-only',
    label: 'Audio-Only Resilience Mode',
    videoEnabled: false,
    audioSampleRate: 16_000,
    audioBitrateKbps: 24,
    chunkMs: 200,
    videoWidth: 0,
    videoHeight: 0,
    videoFps: 0,
    videoBitrateKbps: 0,
  },
};

export function tierRank(tier: AdaptiveMediaTier): number {
  return ADAPTIVE_MEDIA_LADDER.indexOf(tier);
}

export function getProfileForTier(tier: AdaptiveMediaTier, reason = 'Selected profile'): AdaptiveMediaProfile {
  return {
    ...ADAPTIVE_MEDIA_PROFILES[tier],
    reason,
  };
}

/**
 * Pure selector mapping network & device telemetry to an AdaptiveMediaProfile.
 */
export function selectAdaptiveMediaProfile(
  telemetry: NetworkMediaTelemetry = {},
): AdaptiveMediaProfile {
  const effectiveType = telemetry.effectiveType ?? 'unknown';
  const downlinkMbps =
    telemetry.downlinkMbps !== undefined && Number.isFinite(telemetry.downlinkMbps)
      ? Math.max(0, telemetry.downlinkMbps)
      : undefined;
  const rttMs =
    telemetry.rttMs !== undefined && Number.isFinite(telemetry.rttMs)
      ? Math.max(0, telemetry.rttMs)
      : undefined;
  const packetLossPct =
    telemetry.packetLossPct !== undefined && Number.isFinite(telemetry.packetLossPct)
      ? Math.max(0, telemetry.packetLossPct)
      : 0;
  const deviceMemoryGb =
    telemetry.deviceMemoryGb !== undefined && Number.isFinite(telemetry.deviceMemoryGb)
      ? Math.max(0, telemetry.deviceMemoryGb)
      : undefined;
  const saveData = Boolean(telemetry.saveData);

  // Tier 5: audio-only under severe congestion, loss, or slow-2g
  if (
    effectiveType === 'slow-2g' ||
    (downlinkMbps !== undefined && downlinkMbps < 0.5) ||
    (rttMs !== undefined && rttMs >= 650) ||
    packetLossPct >= 8 ||
    (saveData &&
      (effectiveType === '2g' ||
        (downlinkMbps !== undefined && downlinkMbps < 1.2) ||
        (rttMs !== undefined && rttMs >= 400)))
  ) {
    const reasons: string[] = [];
    if (effectiveType === 'slow-2g') reasons.push('slow-2g connection');
    if (downlinkMbps !== undefined && downlinkMbps < 0.5) reasons.push(`downlink ${downlinkMbps} Mbps`);
    if (rttMs !== undefined && rttMs >= 650) reasons.push(`RTT ${rttMs} ms`);
    if (packetLossPct >= 8) reasons.push(`packet loss ${packetLossPct}%`);
    if (saveData) reasons.push('Data Saver active on constrained link');
    return getProfileForTier('audio-only', `Audio-only fallback (${reasons.join(', ')})`);
  }

  // Tier 4: low-bandwidth for Data Saver, 2g, constrained downlink/RTT, high loss, or <= 2 GB RAM
  if (
    saveData ||
    effectiveType === '2g' ||
    (downlinkMbps !== undefined && downlinkMbps < 1.8) ||
    (rttMs !== undefined && rttMs >= 320) ||
    packetLossPct >= 4 ||
    (deviceMemoryGb !== undefined && deviceMemoryGb <= 2)
  ) {
    const reasons: string[] = [];
    if (saveData) reasons.push('Data Saver enabled');
    if (effectiveType === '2g') reasons.push('2g connection');
    if (downlinkMbps !== undefined && downlinkMbps < 1.8) reasons.push(`downlink ${downlinkMbps} Mbps`);
    if (rttMs !== undefined && rttMs >= 320) reasons.push(`RTT ${rttMs} ms`);
    if (packetLossPct >= 4) reasons.push(`packet loss ${packetLossPct}%`);
    if (deviceMemoryGb !== undefined && deviceMemoryGb <= 2) reasons.push(`low memory ${deviceMemoryGb} GB`);
    return getProfileForTier('low-bandwidth', `Low-bandwidth ladder (${reasons.join(', ')})`);
  }

  // Tier 3: balanced for 3g, moderate downlink/RTT, moderate loss, or <= 4 GB RAM
  if (
    effectiveType === '3g' ||
    (downlinkMbps !== undefined && downlinkMbps < 5) ||
    (rttMs !== undefined && rttMs >= 160) ||
    packetLossPct >= 1.5 ||
    (deviceMemoryGb !== undefined && deviceMemoryGb <= 4)
  ) {
    const reasons: string[] = [];
    if (effectiveType === '3g') reasons.push('3g connection');
    if (downlinkMbps !== undefined && downlinkMbps < 5) reasons.push(`downlink ${downlinkMbps} Mbps`);
    if (rttMs !== undefined && rttMs >= 160) reasons.push(`RTT ${rttMs} ms`);
    if (packetLossPct >= 1.5) reasons.push(`packet loss ${packetLossPct}%`);
    if (deviceMemoryGb !== undefined && deviceMemoryGb <= 4) reasons.push(`device memory ${deviceMemoryGb} GB`);
    return getProfileForTier('balanced', `Balanced quality (${reasons.join(', ')})`);
  }

  // Tier 2: high for solid 4g connections below ultra thresholds
  if (
    downlinkMbps === undefined ||
    downlinkMbps < 12 ||
    (rttMs !== undefined && rttMs >= 65) ||
    packetLossPct >= 0.5 ||
    (deviceMemoryGb !== undefined && deviceMemoryGb < 8)
  ) {
    return getProfileForTier('high', 'HD profile for strong broadband link');
  }

  // Tier 1: ultra for abundant bandwidth, low latency, near-zero packet loss, and ample memory
  return getProfileForTier(
    'ultra',
    `Ultra profile (${downlinkMbps} Mbps, RTT ${rttMs ?? 0} ms, loss ${packetLossPct}%)`,
  );
}

/**
 * Reads live browser Network Information & Device Memory telemetry when available.
 * Safe in Node/SSR where `navigator` lacks these properties.
 */
export function readBrowserNetworkTelemetry(): NetworkMediaTelemetry {
  if (typeof navigator === 'undefined') {
    return { effectiveType: '4g', downlinkMbps: 10, rttMs: 50, saveData: false, packetLossPct: 0 };
  }

  const nav = navigator as Navigator & {
    connection?: {
      effectiveType?: string;
      downlink?: number;
      rtt?: number;
      saveData?: boolean;
    };
    deviceMemory?: number;
  };

  const conn = nav.connection;
  const rawType = conn?.effectiveType;
  const effectiveType: EffectiveConnectionType =
    rawType === '4g' || rawType === '3g' || rawType === '2g' || rawType === 'slow-2g'
      ? rawType
      : 'unknown';

  return {
    effectiveType,
    downlinkMbps: typeof conn?.downlink === 'number' ? conn.downlink : 8,
    rttMs: typeof conn?.rtt === 'number' ? conn.rtt : 60,
    saveData: Boolean(conn?.saveData),
    deviceMemoryGb: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : undefined,
    packetLossPct: 0,
  };
}

/**
 * Stateful adaptive media controller with consecutive-sample hysteresis and
 * cooldown timers to prevent oscillation on single-sample network jitter.
 */
export class AdaptiveMediaController {
  private readonly downgradeSamples: number;
  private readonly upgradeSamples: number;
  private readonly cooldownMs: number;
  private readonly maxStepUp: number;
  private readonly immediateOnSaveData: boolean;
  private readonly maxHistory: number;
  private readonly now: () => number;

  private currentProfile: AdaptiveMediaProfile;
  private manualOverride: AdaptiveMediaTier | null = null;
  private lastTransitionAt = -Infinity;
  private pendingDirection: 'up' | 'down' | null = null;
  private pendingCount = 0;
  private history: AdaptiveMediaTransition[] = [];
  private listeners = new Set<(transition: AdaptiveMediaTransition) => void>();

  constructor(options: AdaptiveMediaControllerOptions = {}) {
    this.downgradeSamples = Math.max(1, options.downgradeSamples ?? 2);
    this.upgradeSamples = Math.max(1, options.upgradeSamples ?? 3);
    this.cooldownMs = Math.max(0, options.cooldownMs ?? 4_000);
    this.maxStepUp = Math.max(1, options.maxStepUp ?? 1);
    this.immediateOnSaveData = options.immediateOnSaveData ?? true;
    this.maxHistory = Math.max(5, options.maxHistory ?? 50);
    this.now = options.now ?? (() => Date.now());

    const initialTier = options.initialTier ?? 'balanced';
    this.currentProfile = getProfileForTier(initialTier, 'Initial baseline profile');
  }

  getProfile(): AdaptiveMediaProfile {
    return { ...this.currentProfile };
  }

  getHistory(): AdaptiveMediaTransition[] {
    return this.history.map((item) => ({
      ...item,
      profile: { ...item.profile },
    }));
  }

  getManualOverride(): AdaptiveMediaTier | null {
    return this.manualOverride;
  }

  subscribe(listener: (transition: AdaptiveMediaTransition) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setManualOverride(tier: AdaptiveMediaTier | null, timestampMs?: number): AdaptiveMediaProfile {
    this.manualOverride = tier;
    this.pendingDirection = null;
    this.pendingCount = 0;
    if (tier) {
      const ts = timestampMs ?? this.now();
      const prev = this.currentProfile.tier;
      this.currentProfile = getProfileForTier(tier, 'Manual quality override');
      this.lastTransitionAt = ts;
      const transition: AdaptiveMediaTransition = {
        timestamp: ts,
        changed: prev !== tier,
        previousTier: prev,
        currentTier: tier,
        targetTier: tier,
        profile: this.getProfile(),
        status: 'manual-override',
        pendingSamples: 0,
        requiredSamples: 0,
      };
      this.record(transition);
    }
    return this.getProfile();
  }

  reset(tier: AdaptiveMediaTier = 'balanced'): AdaptiveMediaProfile {
    this.manualOverride = null;
    this.lastTransitionAt = -Infinity;
    this.pendingDirection = null;
    this.pendingCount = 0;
    this.history = [];
    this.currentProfile = getProfileForTier(tier, 'Controller reset');
    return this.getProfile();
  }

  ingest(telemetry: NetworkMediaTelemetry, timestampMs?: number): AdaptiveMediaTransition {
    const ts = timestampMs ?? this.now();
    const target = selectAdaptiveMediaProfile(telemetry);
    const previousTier = this.currentProfile.tier;

    if (this.manualOverride) {
      const transition: AdaptiveMediaTransition = {
        timestamp: ts,
        changed: false,
        previousTier,
        currentTier: this.manualOverride,
        targetTier: target.tier,
        profile: this.getProfile(),
        status: 'manual-override',
        pendingSamples: 0,
        requiredSamples: 0,
      };
      return transition;
    }

    const currentRank = tierRank(previousTier);
    const targetRank = tierRank(target.tier);

    // Already at target tier -> clear any pending streaks
    if (targetRank === currentRank) {
      this.pendingDirection = null;
      this.pendingCount = 0;
      this.currentProfile = { ...target };
      return {
        timestamp: ts,
        changed: false,
        previousTier,
        currentTier: previousTier,
        targetTier: target.tier,
        profile: this.getProfile(),
        status: 'stable',
        pendingSamples: 0,
        requiredSamples: 0,
      };
    }

    const direction: 'down' | 'up' = targetRank > currentRank ? 'down' : 'up';
    const requiredSamples = direction === 'down' ? this.downgradeSamples : this.upgradeSamples;

    // Immediate downgrade when Data Saver is explicitly enabled
    if (direction === 'down' && telemetry.saveData && this.immediateOnSaveData) {
      this.pendingDirection = null;
      this.pendingCount = 0;
      this.currentProfile = { ...target };
      this.lastTransitionAt = ts;
      const transition: AdaptiveMediaTransition = {
        timestamp: ts,
        changed: true,
        previousTier,
        currentTier: target.tier,
        targetTier: target.tier,
        profile: this.getProfile(),
        status: 'downgraded',
        pendingSamples: 0,
        requiredSamples,
      };
      this.record(transition);
      return transition;
    }

    // Track consecutive samples in the same direction
    if (this.pendingDirection === direction) {
      this.pendingCount += 1;
    } else {
      this.pendingDirection = direction;
      this.pendingCount = 1;
    }

    // Wait until consecutive sample threshold is satisfied
    if (this.pendingCount < requiredSamples) {
      return {
        timestamp: ts,
        changed: false,
        previousTier,
        currentTier: previousTier,
        targetTier: target.tier,
        profile: this.getProfile(),
        status: 'holding-hysteresis',
        pendingSamples: this.pendingCount,
        requiredSamples,
      };
    }

    // Respect cooldown between actual transitions
    if (ts - this.lastTransitionAt < this.cooldownMs) {
      return {
        timestamp: ts,
        changed: false,
        previousTier,
        currentTier: previousTier,
        targetTier: target.tier,
        profile: this.getProfile(),
        status: 'holding-cooldown',
        pendingSamples: this.pendingCount,
        requiredSamples,
      };
    }

    // Commit transition: step up smoothly by maxStepUp, or drop cleanly on confirmed degradation
    const nextRank =
      direction === 'up'
        ? Math.max(targetRank, currentRank - this.maxStepUp)
        : targetRank;
    const nextTier = ADAPTIVE_MEDIA_LADDER[nextRank];

    this.currentProfile =
      nextTier === target.tier
        ? { ...target }
        : getProfileForTier(
            nextTier,
            `Stepping up smoothly toward ${target.tier} (${target.reason})`,
          );

    this.lastTransitionAt = ts;
    this.pendingDirection = null;
    this.pendingCount = 0;

    const transition: AdaptiveMediaTransition = {
      timestamp: ts,
      changed: true,
      previousTier,
      currentTier: nextTier,
      targetTier: target.tier,
      profile: this.getProfile(),
      status: direction === 'down' ? 'downgraded' : 'upgraded',
      pendingSamples: 0,
      requiredSamples,
    };
    this.record(transition);
    return transition;
  }

  private record(transition: AdaptiveMediaTransition): void {
    this.history.push(transition);
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }
    for (const listener of this.listeners) {
      try {
        listener(transition);
      } catch {
        // isolate subscriber errors
      }
    }
  }
}
