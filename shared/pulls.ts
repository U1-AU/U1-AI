import type { SuggestedConnector } from './connectors.js';

/** One version of a model on ollama.com, as something to pull. */
export interface ModelOption {
  /** The full name, such as "qwen3.5:9b" */
  name: string;
  sizeBytes: number;
  /** How it is compressed, when the name says so */
  quant?: string;
  context?: string;
}

/** A plugin that others share on GitHub, in the format that Claude Code uses. */
export interface StorePlugin {
  id: string;
  name: string;
  about: string;
  by: string;
  group: string;
  link: string;
  /** Folders of the skills that belong to it, when the repository holds more */
  parts?: string[];
}

export interface PackItem {
  kind: 'skill' | 'bot' | 'command';
  name: string;
  link: string;
}

/** What a plugin holds that U1 can use. */
export interface Pack {
  items: PackItem[];
  connectors: SuggestedConnector[];
  /** It also has programs that run by themselves in other apps. U1 leaves them out. */
  leftOut: boolean;
}

/** Where a skill or bot was pulled from, so that it can be updated. */
export interface PulledFrom {
  link: string;
  /** The plugin that it came with */
  pack?: string;
}
