import type { AppSettings, WorkloadProfile } from './types.js';
import { runsOnline } from './models.js';

export function workloadProfile(value: unknown): WorkloadProfile {
  return value === 'quiet' || value === 'balanced' || value === 'focused' ? value : 'custom';
}
export function workloadParallelLimit(settings: Pick<AppSettings, 'workloadProfile' | 'maxParallelTurns'>): number {
  const chosen = Number.isInteger(settings.maxParallelTurns) ? Math.max(1, Math.min(4, settings.maxParallelTurns)) : 2;
  const profile = workloadProfile(settings.workloadProfile);
  return profile === 'quiet' || profile === 'focused' ? 1 : profile === 'balanced' ? Math.min(2, chosen) : chosen;
}
/** Reversible overlay. Never modifies the saved settings, permissions, prices or OS hardware. */
export function effectiveWorkload(settings: AppSettings, model: string): AppSettings {
  const profile = workloadProfile(settings.workloadProfile);
  if (profile === 'custom') return settings;
  const localOllama = settings.provider === 'ollama' && !runsOnline(model);
  return {
    ...settings,
    maxParallelTurns: workloadParallelLimit(settings),
    ...(profile === 'quiet' && {
      selfCritiqueEnabled: false,
      ...(localOllama && { contextLimit: 4096 as const, enableThinking: false }),
    }),
    // These are caps, not promises to speed up a device or a remote provider.
    ...(profile === 'balanced' && { selfCritiqueEnabled: false }),
  };
}
