import type { BuildInfo } from '../../shared/types.js';

/** A stamp is only evidence of a changed local build, not of a signed or trusted release. */
export function nextBuildNotice(loaded: string | undefined, info: BuildInfo): { loaded?: string; pending?: BuildInfo } {
  if (typeof info.buildId !== 'string' || !info.buildId.trim()) return { loaded };
  if (!loaded) return { loaded: info.buildId };
  // The server falls back to "initial" if the stamp is absent/malformed during a build.
  if (info.buildId === 'initial' || info.buildId === loaded) return { loaded };
  return { loaded, pending: info };
}

export function canReloadUI(work: {
  turns: boolean; downloads: boolean; queued: boolean; approvals: boolean;
  voice: boolean; taskRunning: boolean; temporary: boolean; compacting: boolean;
}): boolean {
  return !Object.values(work).some(Boolean);
}
