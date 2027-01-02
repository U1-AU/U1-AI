import type { Inbox, ToolCallRecord } from './types.js';

export interface PhoneDevice {
  id: string;
  name: string;
  addedAt: number;
  seenAt: number;
}
/** What the Mac shows about phones */
export interface PhoneState {
  on: boolean;
  /** The addresses to type, best first */
  addresses: string[];
  /** SHA-256 of the certificate currently served by the nearby phone listener. */
  certificateFingerprint?: string;
  /** Shown once, for a few minutes */
  code?: { text: string; until: number };
  devices: PhoneDevice[];
  /** What was done from a phone, newest first */
  log: Array<{ at: number; device: string; what: string }>;
  problem?: string;
}

export type PhoneCall = Pick<ToolCallRecord, 'id' | 'name' | 'summary' | 'status' | 'command' | 'diff' | 'network' | 'riskReasons' | 'error'> & { input?: string };
export interface PhoneMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  calls: PhoneCall[];
  error?: string;
}
/** Everything the page on the phone needs */
export interface PhoneView {
  /** Public installation ID. Authentication still requires the HttpOnly cookie. */
  pairingId: string;
  device: string;
  computer: string;
  inbox: Pick<Inbox, 'needs' | 'results' | 'running'>;
  chats: Array<{ id: string; title: string; at: number }>;
  chat?: { id: string; title: string; working: boolean; messages: PhoneMessage[] };
}
