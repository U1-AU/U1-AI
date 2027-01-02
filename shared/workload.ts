import type { AppSettings, WorkloadProfile } from './types.js';
import { runsOnline } from './models.js';

export function workloadProfile(value: unknown): WorkloadProfile {
  return value === 'adaptive' || value === 'quiet' || value === 'balanced' || value === 'focused' ? value : 'custom';
}
export interface DeviceLoad { totalMemoryBytes:number; freeMemoryBytes:number; cores:number; powerSource?:'AC'|'Battery'|'Unknown'; cpuSpeedLimit?:number }
/** Device evidence only; unknown load defaults conservatively. */
export function automaticParallelLimit(device?:DeviceLoad):number {
  const gb=1024**3;
  if(!device || !Number.isFinite(device.totalMemoryBytes)||!Number.isFinite(device.freeMemoryBytes)||!Number.isFinite(device.cores))return 1;
  if(device.totalMemoryBytes<16*gb||device.freeMemoryBytes<3*gb||device.cores<6||device.powerSource==='Battery'||(device.cpuSpeedLimit!==undefined&&device.cpuSpeedLimit<90))return 1;
  if(device.totalMemoryBytes>=32*gb&&device.freeMemoryBytes>=12*gb&&device.cores>=12&&device.powerSource==='AC')return 4;
  return 2;
}
export function workloadParallelLimit(settings: Pick<AppSettings, 'workloadProfile' | 'maxParallelTurns'>,device?:DeviceLoad): number {
  const chosen = Number.isInteger(settings.maxParallelTurns) ? Math.max(1, Math.min(4, settings.maxParallelTurns)) : 2;
  const profile = workloadProfile(settings.workloadProfile);
  if(profile==='adaptive')return Math.min(chosen,automaticParallelLimit(device));
  return profile === 'quiet' || profile === 'focused' ? 1 : profile === 'balanced' ? Math.min(2, chosen) : chosen;
}
/** Reversible overlay. Never modifies the saved settings, permissions, prices or OS hardware. */
export function effectiveWorkload(settings: AppSettings, model: string,device?:DeviceLoad): AppSettings {
  const profile = workloadProfile(settings.workloadProfile);
  if (profile === 'custom') return settings;
  const localOllama = settings.provider === 'ollama' && !runsOnline(model);
  return {
    ...settings,
    maxParallelTurns: workloadParallelLimit(settings,device),
    ...(profile === 'quiet' && {
      selfCritiqueEnabled: false,
      ...(localOllama && { contextLimit: 4096 as const, enableThinking: false }),
    }),
    // These are caps, not promises to speed up a device or a remote provider.
    ...(profile === 'balanced' && { selfCritiqueEnabled: false }),
  };
}
