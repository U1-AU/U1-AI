import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { ModelPerformanceStat } from '../shared/types.js';
import { summarizeBrainLearning, type BrainLearningSummary } from './autoSwitch.js';
import { writePrivate } from './secrets.js';
import { DATA_DIR, store } from './store.js';

export interface BrainProfile {
  id: string;
  name: string;
  description: string;
  version: string;
  createdAt: string;
  updatedAt: string;
  systemInstructions: string;
  chatbotModel: string;
  codingModel: string;
  autoSwitchModels: boolean;
  selfImprove: boolean;
  temperature: number;
  memoryRules: string[];
  tags: string[];
  syncedAt?: string;
  checksum: string;
}

export interface BrainProfileInput {
  id?: string;
  name: string;
  description?: string;
  version?: string;
  systemInstructions: string;
  chatbotModel?: string;
  codingModel?: string;
  autoSwitchModels?: boolean;
  selfImprove?: boolean;
  temperature?: number;
  memoryRules?: string[];
  tags?: string[];
  createdAt?: string;
  updatedAt?: string;
  syncedAt?: string;
}

export interface BrainBundle {
  schemaVersion: '1.0';
  profile: BrainProfile;
  learnedStats: BrainLearningSummary;
  exportedAt: string;
  sha256: string;
}

export interface BrainSyncResult {
  profile: BrainProfile;
  mergedChanges: string[];
  syncedAt: string;
}

interface PersistedBrainData {
  version: 1;
  activeId: string;
  profiles: BrainProfile[];
}

const SECRET_PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
  /\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{12,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{16,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{10,}\b/gi,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /\b(api[_-]?key|access[_-]?token|secret[_-]?key|client[_-]?secret)\s*[:=]\s*["']?[A-Za-z0-9._~+/=-]{16,}["']?/gi,
];

/** Redacts accidental API keys, bearer tokens, and private keys before saving or exporting. */
export function redactBrainSecrets(text: string): string {
  let clean = text;
  for (const pattern of SECRET_PATTERNS) {
    clean = clean.replace(pattern, '[REDACTED]');
  }
  return clean;
}

function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalize(item)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((k) => record[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalize(record[k])}`).join(',')}}`;
}

export function computeProfileChecksum(profile: Omit<BrainProfile, 'checksum'>): string {
  return crypto.createHash('sha256').update(canonicalize(profile)).digest('hex');
}

export function computeBundleSha256(bundle: Omit<BrainBundle, 'sha256'>): string {
  return crypto.createHash('sha256').update(canonicalize(bundle)).digest('hex');
}

export function verifyBundleChecksum(bundle: BrainBundle): boolean {
  if (!bundle || typeof bundle.sha256 !== 'string' || !bundle.sha256) return false;
  const { sha256, ...rest } = bundle;
  const expected = computeBundleSha256(rest);
  return sha256 === expected;
}

function slugifyId(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || `brain-${crypto.randomBytes(4).toString('hex')}`;
}

function dedupeStrings(items: string[], maxItems = 40): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of items) {
    const cleaned = redactBrainSecrets(raw).trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= maxItems) break;
  }
  return result;
}

function finalizeProfile(raw: Omit<BrainProfile, 'checksum'>): BrainProfile {
  const sanitized: Omit<BrainProfile, 'checksum'> = {
    id: raw.id.trim(),
    name: redactBrainSecrets(raw.name).trim(),
    description: redactBrainSecrets(raw.description).trim(),
    version: raw.version.trim() || '1.0.0',
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    systemInstructions: redactBrainSecrets(raw.systemInstructions).trim(),
    chatbotModel: redactBrainSecrets(raw.chatbotModel).trim() || 'gemma3:12b',
    codingModel: redactBrainSecrets(raw.codingModel).trim() || 'qwen2.5-coder:14b',
    autoSwitchModels: Boolean(raw.autoSwitchModels),
    selfImprove: Boolean(raw.selfImprove),
    temperature: Math.max(0, Math.min(2, Number(raw.temperature.toFixed(2)))),
    memoryRules: dedupeStrings(raw.memoryRules),
    tags: dedupeStrings(raw.tags, 20),
    ...(raw.syncedAt ? { syncedAt: raw.syncedAt } : {}),
  };
  return {
    ...sanitized,
    checksum: computeProfileChecksum(sanitized),
  };
}

const PRESET_TIMESTAMP = '2026-01-01T00:00:00.000Z';

export const BUILTIN_BRAIN_PRESETS: BrainProfile[] = [
  finalizeProfile({
    id: 'adaptive-everyday-coder',
    name: 'Adaptive Everyday + Coder Brain',
    description:
      'Friendly everyday help and careful coding. Works with your selected model and existing model-approval preferences.',
    version: '1.0.0',
    createdAt: PRESET_TIMESTAMP,
    updatedAt: PRESET_TIMESTAMP,
    systemInstructions:
      'You are U1 AI running the Adaptive Everyday + Coder Brain. Give clear, natural answers for everyday questions, and switch seamlessly into disciplined, test-backed engineering when working on code or workspace tasks. Adapt to user preferences and past outcomes.',
    chatbotModel: 'gemma3:12b',
    codingModel: 'qwen2.5-coder:14b',
    autoSwitchModels: true,
    selfImprove: true,
    temperature: 0.4,
    memoryRules: [
      'Follow existing approval and routing settings when switching models or tools.',
      'Boost models with proven test passes, kept edits, and positive user feedback.',
      'Keep answers concise, practical, and free of filler.',
    ],
    tags: ['adaptive', 'chatbot', 'coding', 'self-improving'],
  }),
  finalizeProfile({
    id: 'deep-research-analyst',
    name: 'Deep Research & Evidence Brain',
    description:
      'Citation-first research and structured synthesis with strict zero-fabrication discipline and explicit uncertainty tracking.',
    version: '1.0.0',
    createdAt: PRESET_TIMESTAMP,
    updatedAt: PRESET_TIMESTAMP,
    systemInstructions:
      'You are U1 AI running the Deep Research & Evidence Brain. Never fabricate facts, citations, or numbers. Structure complex answers into Executive Summary, Verified Evidence (with citations), Uncertainties/Conflicts, and Next Steps. Clearly distinguish verified facts from inference.',
    chatbotModel: 'qwen3:14b',
    codingModel: 'deepseek-r1:14b',
    autoSwitchModels: true,
    selfImprove: true,
    temperature: 0.2,
    memoryRules: [
      'Always cite concrete sources or state when evidence is unavailable.',
      'Separate verified observations from hypotheses and assumptions.',
      'Prefer structured comparisons and tables for multi-source synthesis.',
    ],
    tags: ['research', 'citations', 'zero-fabrication', 'analysis'],
  }),
  finalizeProfile({
    id: 'fast-local-laptop',
    name: 'Ultra-Fast Local Laptop Brain',
    description:
      'Concise responses and compact-model suggestions for everyday use. Actual speed depends on your hardware and chosen model.',
    version: '1.0.0',
    createdAt: PRESET_TIMESTAMP,
    updatedAt: PRESET_TIMESTAMP,
    systemInstructions:
      'You are U1 AI running the Ultra-Fast Local Laptop Brain. Deliver crisp, direct answers immediately with minimal overhead. Favor small, clean edits and concise explanations optimized for fast local inference.',
    chatbotModel: 'gemma3:4b',
    codingModel: 'qwen2.5-coder:7b',
    autoSwitchModels: true,
    selfImprove: false,
    temperature: 0.3,
    memoryRules: [
      'Prefer compact local models when the user authorizes a change.',
      'Keep responses brief and directly actionable.',
    ],
    tags: ['local', 'fast', 'low-ram', 'offline'],
  }),
  finalizeProfile({
    id: 'autonomous-builder',
    name: 'Autonomous Full-Stack Builder Brain',
    description:
      'Verification-first full-stack engineering brain with strict typecheck, build, and test-before-done discipline.',
    version: '1.0.0',
    createdAt: PRESET_TIMESTAMP,
    updatedAt: PRESET_TIMESTAMP,
    systemInstructions:
      'You are U1 AI running the Autonomous Full-Stack Builder Brain. Plan before editing, keep changes modular and type-safe, enforce input validation and secret hygiene, and always verify with typecheck, build, and automated tests before declaring work complete.',
    chatbotModel: 'qwen3:14b',
    codingModel: 'qwen2.5-coder:14b',
    autoSwitchModels: true,
    selfImprove: true,
    temperature: 0.2,
    memoryRules: [
      'Never mark a coding task done without running typecheck and tests.',
      'Validate all external inputs and keep secrets out of logs and exports.',
      'Prefer minimal, well-tested diffs over speculative rewrites.',
    ],
    tags: ['autonomous', 'full-stack', 'verification-first', 'tdd'],
  }),
  finalizeProfile({
    id: "science-literature",
    name: "Science & Literature",
    description: "Research methods, literature reviews, and evidence quality.",
    version: '1.0.0',
    createdAt: PRESET_TIMESTAMP,
    updatedAt: PRESET_TIMESTAMP,
    systemInstructions: "Separate established findings from hypotheses. Cite only sources actually inspected, identify study limitations, and avoid treating preprints as consensus.",
    chatbotModel: 'gemma3:4b',
    codingModel: 'qwen2.5-coder:7b',
    autoSwitchModels: false,
    selfImprove: false,
    temperature: 0.3,
    memoryRules: [],
    tags: ["science", "research"],
  }),
  finalizeProfile({
    id: "australian-business-data",
    name: "Australian Business & Data",
    description: "Australian statistics, business questions, and structured comparisons.",
    version: '1.0.0',
    createdAt: PRESET_TIMESTAMP,
    updatedAt: PRESET_TIMESTAMP,
    systemInstructions: "Distinguish Australia-specific rules and dates, verify current statistics using official sources when allowed, and clearly label assumptions. Avoid definitive financial or legal advice.",
    chatbotModel: 'gemma3:4b',
    codingModel: 'qwen2.5-coder:7b',
    autoSwitchModels: false,
    selfImprove: false,
    temperature: 0.3,
    memoryRules: [],
    tags: ["business", "australia"],
  }),
  finalizeProfile({
    id: "privacy-security",
    name: "Privacy & Security",
    description: "Practical risk reviews, security engineering, and safer defaults.",
    version: '1.0.0',
    createdAt: PRESET_TIMESTAMP,
    updatedAt: PRESET_TIMESTAMP,
    systemInstructions: "Identify threat models, verify findings with evidence, preserve user permissions and secrets, and use reversible tests with synthetic fixtures.",
    chatbotModel: 'gemma3:4b',
    codingModel: 'qwen2.5-coder:7b',
    autoSwitchModels: false,
    selfImprove: false,
    temperature: 0.3,
    memoryRules: [],
    tags: ["security", "privacy"],
  }),
  finalizeProfile({
    id: "learning-writing",
    name: "Learning & Writing",
    description: "Clear explanations, study guides, drafting, and revision.",
    version: '1.0.0',
    createdAt: PRESET_TIMESTAMP,
    updatedAt: PRESET_TIMESTAMP,
    systemInstructions: "Adapt explanations to the learner, teach concepts using examples, distinguish facts from suggestions, and preserve the user’s voice.",
    chatbotModel: 'gemma3:4b',
    codingModel: 'qwen2.5-coder:7b',
    autoSwitchModels: false,
    selfImprove: false,
    temperature: 0.3,
    memoryRules: [],
    tags: ["learning", "writing"],
  }),
];

const BrainProfileSchema = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  name: z.string().trim().min(1).max(120),
  description: z.string().max(600).default(''),
  version: z.string().trim().min(1).max(40).default('1.0.0'),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  systemInstructions: z.string().trim().min(1).max(12_000),
  chatbotModel: z.string().trim().min(1).max(120).default('gemma3:12b'),
  codingModel: z.string().trim().min(1).max(120).default('qwen2.5-coder:14b'),
  autoSwitchModels: z.boolean().default(true),
  selfImprove: z.boolean().default(true),
  temperature: z.number().min(0).max(2).default(0.4),
  memoryRules: z.array(z.string().max(400)).max(50).default([]),
  tags: z.array(z.string().max(60)).max(30).default([]),
  syncedAt: z.string().optional(),
  checksum: z.string().optional(),
});

const BrainBundleSchema = z.object({
  schemaVersion: z.literal('1.0'),
  profile: BrainProfileSchema,
  learnedStats: z.record(z.string(), z.unknown()).optional(),
  exportedAt: z.string().optional(),
  sha256: z.string().optional(),
});

export class BrainProfileStore {
  private readonly customDataDir?: string;
  private activeId: string;
  private customProfiles: BrainProfile[];

  constructor(dataDir?: string) {
    this.customDataDir = dataDir ? path.resolve(dataDir) : undefined;
    this.activeId = BUILTIN_BRAIN_PRESETS[0].id;
    this.customProfiles = [];
    this.load();
  }

  getDataDir(): string {
    if (this.customDataDir) return this.customDataDir;
    if (process.env.AETHER_DATA_DIR) return path.resolve(process.env.AETHER_DATA_DIR);
    return DATA_DIR;
  }

  private getFilePath(): string {
    return path.join(this.getDataDir(), 'brain-profiles.json');
  }

  private load(): void {
    const file = this.getFilePath();
    if (!fs.existsSync(file)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<PersistedBrainData>;
      if (Array.isArray(parsed.profiles)) {
        this.customProfiles = parsed.profiles
          .filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string')
          .map((p) =>
            finalizeProfile({
              id: p.id,
              name: p.name,
              description: p.description ?? '',
              version: p.version ?? '1.0.0',
              createdAt: p.createdAt ?? new Date().toISOString(),
              updatedAt: p.updatedAt ?? new Date().toISOString(),
              systemInstructions: p.systemInstructions ?? '',
              chatbotModel: p.chatbotModel ?? 'gemma3:12b',
              codingModel: p.codingModel ?? 'qwen2.5-coder:14b',
              autoSwitchModels: p.autoSwitchModels ?? true,
              selfImprove: p.selfImprove ?? true,
              temperature: typeof p.temperature === 'number' ? p.temperature : 0.4,
              memoryRules: Array.isArray(p.memoryRules) ? p.memoryRules : [],
              tags: Array.isArray(p.tags) ? p.tags : [],
              syncedAt: p.syncedAt,
            }),
          );
      }
      if (typeof parsed.activeId === 'string' && this.getById(parsed.activeId)) {
        this.activeId = parsed.activeId;
      }
    } catch {
      this.customProfiles = [];
      this.activeId = BUILTIN_BRAIN_PRESETS[0].id;
    }
  }

  private persist(): void {
    const payload: PersistedBrainData = {
      version: 1,
      activeId: this.activeId,
      profiles: this.customProfiles,
    };
    writePrivate(this.getFilePath(), JSON.stringify(payload, null, 2));
  }

  getById(id: string): BrainProfile | undefined {
    const custom = this.customProfiles.find((p) => p.id === id);
    if (custom) return { ...custom, memoryRules: [...custom.memoryRules], tags: [...custom.tags] };
    const builtin = BUILTIN_BRAIN_PRESETS.find((p) => p.id === id);
    if (builtin) return { ...builtin, memoryRules: [...builtin.memoryRules], tags: [...builtin.tags] };
    return undefined;
  }

  list(): BrainProfile[] {
    const byId = new Map<string, BrainProfile>();
    for (const preset of BUILTIN_BRAIN_PRESETS) {
      byId.set(preset.id, { ...preset, memoryRules: [...preset.memoryRules], tags: [...preset.tags] });
    }
    for (const custom of this.customProfiles) {
      byId.set(custom.id, { ...custom, memoryRules: [...custom.memoryRules], tags: [...custom.tags] });
    }
    return [...byId.values()];
  }

  getActiveId(): string {
    return this.activeId;
  }

  getActive(): BrainProfile {
    return this.getById(this.activeId) ?? { ...BUILTIN_BRAIN_PRESETS[0] };
  }

  createOrUpdate(input: BrainProfileInput): BrainProfile {
    const now = new Date().toISOString();
    const id = input.id?.trim() ? input.id.trim() : slugifyId(input.name);
    const existing = this.customProfiles.find((p) => p.id === id);

    const profile = finalizeProfile({
      id,
      name: input.name,
      description: input.description ?? existing?.description ?? '',
      version: input.version ?? existing?.version ?? '1.0.0',
      createdAt: input.createdAt ?? existing?.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
      systemInstructions: input.systemInstructions,
      chatbotModel: input.chatbotModel ?? existing?.chatbotModel ?? 'gemma3:12b',
      codingModel: input.codingModel ?? existing?.codingModel ?? 'qwen2.5-coder:14b',
      autoSwitchModels: input.autoSwitchModels ?? existing?.autoSwitchModels ?? true,
      selfImprove: input.selfImprove ?? existing?.selfImprove ?? true,
      temperature: input.temperature ?? existing?.temperature ?? 0.4,
      memoryRules: input.memoryRules ?? existing?.memoryRules ?? [],
      tags: input.tags ?? existing?.tags ?? [],
      syncedAt: input.syncedAt ?? existing?.syncedAt,
    });

    const idx = this.customProfiles.findIndex((p) => p.id === id);
    if (idx >= 0) {
      this.customProfiles[idx] = profile;
    } else {
      this.customProfiles.unshift(profile);
    }
    this.persist();
    return { ...profile, memoryRules: [...profile.memoryRules], tags: [...profile.tags] };
  }

  activate(id: string): BrainProfile {
    const profile = this.getById(id);
    if (!profile) {
      throw new Error(`Brain profile not found: ${id}`);
    }
    this.activeId = profile.id;
    this.persist();

    // Profiles configure behavior, not model routing or background maintenance.
    store.updateSettings({
      systemPrompt: profile.systemInstructions,
      temperature: profile.temperature,
    });

    return profile;
  }

  delete(id: string): boolean {
    const before = this.customProfiles.length;
    this.customProfiles = this.customProfiles.filter((p) => p.id !== id);
    const removed = this.customProfiles.length !== before;
    if (!removed) return false;
    if (this.activeId === id) {
      this.activeId = BUILTIN_BRAIN_PRESETS[0].id;
    }
    this.persist();
    return true;
  }

  exportBundle(id: string, modelStats?: ModelPerformanceStat[]): BrainBundle {
    const found = this.getById(id);
    if (!found) {
      throw new Error(`Brain profile not found: ${id}`);
    }
    // Re-sanitize defensively to guarantee exported bundle is strictly secret-free
    const { checksum: _ignored, ...rest } = found;
    const cleanProfile = finalizeProfile(rest);
    const stats = modelStats ?? store.getModelStats();
    const learnedStats = summarizeBrainLearning(stats, cleanProfile.selfImprove);
    const exportedAt = new Date().toISOString();
    const unsignedBundle: Omit<BrainBundle, 'sha256'> = {
      schemaVersion: '1.0',
      profile: cleanProfile,
      learnedStats,
      exportedAt,
    };
    return {
      ...unsignedBundle,
      sha256: computeBundleSha256(unsignedBundle),
    };
  }

  importBundle(rawJson: string | unknown): BrainProfile {
    let parsed: unknown;
    if (typeof rawJson === 'string') {
      try {
        parsed = JSON.parse(rawJson);
      } catch {
        throw new Error('Invalid JSON in brain bundle.');
      }
    } else {
      parsed = rawJson;
    }

    let rawProfile: z.infer<typeof BrainProfileSchema>;

    const asBundle = BrainBundleSchema.safeParse(parsed);
    if (asBundle.success) {
      // Verify checksum if present; if user edited the JSON, we still accept after sanitizing & recomputing checksum.
      if (asBundle.data.sha256 && asBundle.data.exportedAt && asBundle.data.learnedStats) {
        const candidate = parsed as BrainBundle;
        verifyBundleChecksum(candidate);
      }
      rawProfile = asBundle.data.profile;
    } else {
      const asProfile = BrainProfileSchema.safeParse(parsed);
      if (!asProfile.success) {
        throw new Error('Invalid .u1brain.json schema: missing required brain profile fields.');
      }
      rawProfile = asProfile.data;
    }

    return this.createOrUpdate({
      id: rawProfile.id,
      name: rawProfile.name,
      description: rawProfile.description,
      version: rawProfile.version,
      createdAt: rawProfile.createdAt,
      updatedAt: rawProfile.updatedAt ?? new Date().toISOString(),
      systemInstructions: rawProfile.systemInstructions,
      chatbotModel: rawProfile.chatbotModel,
      codingModel: rawProfile.codingModel,
      autoSwitchModels: rawProfile.autoSwitchModels,
      selfImprove: rawProfile.selfImprove,
      temperature: rawProfile.temperature,
      memoryRules: rawProfile.memoryRules,
      tags: rawProfile.tags,
      syncedAt: rawProfile.syncedAt,
    });
  }

  syncBrain(id: string, remoteBundle?: string | unknown): BrainSyncResult {
    const local = this.getById(id);
    if (!local) {
      throw new Error(`Brain profile not found: ${id}`);
    }

    const syncedAt = new Date().toISOString();
    const mergedChanges: string[] = [];

    if (remoteBundle === undefined || remoteBundle === null) {
      const refreshed = this.createOrUpdate({
        ...local,
        syncedAt,
      });
      mergedChanges.push('Refreshed local sync snapshot');
      return { profile: refreshed, mergedChanges, syncedAt };
    }

    let parsedRemote: unknown = remoteBundle;
    if (typeof remoteBundle === 'string') {
      try {
        parsedRemote = JSON.parse(remoteBundle);
      } catch {
        throw new Error('Invalid JSON in remote brain bundle.');
      }
    }

    const bundleCheck = BrainBundleSchema.safeParse(parsedRemote);
    const remoteRaw = bundleCheck.success
      ? bundleCheck.data.profile
      : BrainProfileSchema.parse(parsedRemote);

    const remoteClean = finalizeProfile({
      id: remoteRaw.id ?? local.id,
      name: remoteRaw.name,
      description: remoteRaw.description,
      version: remoteRaw.version,
      createdAt: remoteRaw.createdAt ?? local.createdAt,
      updatedAt: remoteRaw.updatedAt ?? syncedAt,
      systemInstructions: remoteRaw.systemInstructions,
      chatbotModel: remoteRaw.chatbotModel,
      codingModel: remoteRaw.codingModel,
      autoSwitchModels: remoteRaw.autoSwitchModels,
      selfImprove: remoteRaw.selfImprove,
      temperature: remoteRaw.temperature,
      memoryRules: remoteRaw.memoryRules,
      tags: remoteRaw.tags,
      syncedAt: remoteRaw.syncedAt,
    });

    const localTime = Date.parse(local.updatedAt) || 0;
    const remoteTime = Date.parse(remoteClean.updatedAt) || 0;
    const remoteIsNewer = remoteTime > localTime;

    const nextInstructions = remoteIsNewer ? remoteClean.systemInstructions : local.systemInstructions;
    if (remoteIsNewer && remoteClean.systemInstructions !== local.systemInstructions) {
      mergedChanges.push('Updated systemInstructions from newer remote brain');
    }

    const nextDescription = remoteIsNewer && remoteClean.description ? remoteClean.description : local.description;
    if (remoteIsNewer && nextDescription !== local.description) {
      mergedChanges.push('Updated description from newer remote brain');
    }

    const nextChatbotModel = remoteIsNewer ? remoteClean.chatbotModel : local.chatbotModel;
    if (remoteIsNewer && nextChatbotModel !== local.chatbotModel) {
      mergedChanges.push(`Updated chatbotModel to ${nextChatbotModel}`);
    }

    const nextCodingModel = remoteIsNewer ? remoteClean.codingModel : local.codingModel;
    if (remoteIsNewer && nextCodingModel !== local.codingModel) {
      mergedChanges.push(`Updated codingModel to ${nextCodingModel}`);
    }

    const nextAutoSwitch = remoteIsNewer ? remoteClean.autoSwitchModels : local.autoSwitchModels;
    const nextSelfImprove = remoteIsNewer ? remoteClean.selfImprove : local.selfImprove;
    const nextTemp = remoteIsNewer ? remoteClean.temperature : local.temperature;
    const nextVersion = remoteIsNewer ? remoteClean.version : local.version;

    const mergedRules = dedupeStrings([...local.memoryRules, ...remoteClean.memoryRules]);
    const addedRulesCount = mergedRules.length - local.memoryRules.length;
    if (addedRulesCount > 0) {
      mergedChanges.push(`Merged ${addedRulesCount} memory rule${addedRulesCount === 1 ? '' : 's'}`);
    }

    const mergedTags = dedupeStrings([...local.tags, ...remoteClean.tags], 20);
    const addedTagsCount = mergedTags.length - local.tags.length;
    if (addedTagsCount > 0) {
      mergedChanges.push(`Merged ${addedTagsCount} tag${addedTagsCount === 1 ? '' : 's'}`);
    }

    if (mergedChanges.length === 0) {
      mergedChanges.push('Brain already up to date; refreshed sync timestamp');
    }

    const nextUpdatedAt = remoteIsNewer ? remoteClean.updatedAt : local.updatedAt;
    const mergedProfile = this.createOrUpdate({
      id: local.id,
      name: remoteIsNewer ? remoteClean.name : local.name,
      description: nextDescription,
      version: nextVersion,
      createdAt: local.createdAt,
      updatedAt: nextUpdatedAt,
      systemInstructions: nextInstructions,
      chatbotModel: nextChatbotModel,
      codingModel: nextCodingModel,
      autoSwitchModels: nextAutoSwitch,
      selfImprove: nextSelfImprove,
      temperature: nextTemp,
      memoryRules: mergedRules,
      tags: mergedTags,
      syncedAt,
    });

    return {
      profile: mergedProfile,
      mergedChanges,
      syncedAt,
    };
  }
}

export const brainProfileStore = new BrainProfileStore();
