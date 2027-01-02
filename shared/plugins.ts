import type { SuggestedConnector } from './connectors.js';

/** A connector inside a plugin. Its command and fixed values stay on the server. */
export interface PluginConnector extends SuggestedConnector {
  added: boolean;
  /** Why U1 can't start it */
  problem?: string;
}

/** A program that a plugin runs by itself at a certain moment */
export interface PluginHook {
  event: string;
  matcher?: string;
  command: string;
  /** U1 has no such moment, or can't run this kind */
  unused?: boolean;
}

export interface PluginPart {
  name: string;
  about: string;
}

/** A plugin for Claude Code or Codex, installed with all its files. */
export interface InstalledPlugin {
  id: string;
  name: string;
  title: string;
  version?: string;
  about: string;
  /** Where it was pulled from, or the folder that it was copied from */
  from: string;
  /** The folders that belong to it, when it is a part of a larger repository */
  parts?: string[];
  madeFor: 'Claude' | 'Codex' | 'both';
  enabled: boolean;
  /** The person read what its hooks run, and switched them on */
  hooksOn: boolean;
  installedAt: number;
  reviewedSource?: {repository:string;commit:string;license:string};
  skills: PluginPart[];
  commands: PluginPart[];
  agents: PluginPart[];
  connectors: PluginConnector[];
  hooks: PluginHook[];
  /** Parts that U1 has no use for */
  unused: string[];
}

/** A plugin that Claude Code or Codex keeps on this computer */
export interface PluginOnDisk {
  path: string;
  name: string;
  app: 'Claude' | 'Codex';
}

/** Reviewed, text-only source preview. No connector, hook or program is installed. */
export interface PluginSourcePreview {
  token: string;
  name: string;
  description: string;
  repository: string;
  commit: string;
  license: string;
  madeFor: 'Claude' | 'Codex';
  manifest: string;
  skills: Array<{path:string;text:string}>;
}
