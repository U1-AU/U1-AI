import { createHash } from 'node:crypto';
import type { AppSettings, MemoryItem } from '../shared/types.js';

export interface MemoryConflict {
  id: string;
  category: MemoryItem['category'];
  first: { id: string; text: string; source: MemoryItem['source'] };
  second: { id: string; text: string; source: MemoryItem['source'] };
  reason: string;
}

const OPPOSING_PAIRS: Array<[RegExp, RegExp, string]> = [
  [/\bdark\s*(?:mode|theme)\b/i, /\blight\s*(?:mode|theme)\b/i, 'Conflicting theme preference'],
  [/\btabs?\b/i, /\bspaces?\b/i, 'Conflicting indentation preference'],
  [/\bsemicolons?\b/i, /\b(?:no|without|avoid)\s+semicolons?\b/i, 'Conflicting semicolon preference'],
  [/\bconcise|brief|short\b/i, /\bdetailed|thorough|verbose|in[- ]depth\b/i, 'Conflicting response length preference'],
  [/\bsingle\s+quotes?\b/i, /\bdouble\s+quotes?\b/i, 'Conflicting quote style preference'],
  [/\btypescript|\bts\b/i, /\bjavascript\s+only|\bno\s+typescript|\bavoid\s+typescript\b/i, 'Conflicting language preference'],
];

function polarTarget(text: string): { polarity: 'positive' | 'negative'; stem: string } | null {
  const m = text
    .trim()
    .toLowerCase()
    .match(/^(?:always\s+|i\s+)?(prefer|use|like|want|avoid|never\s+use|do\s+not\s+use|don'?t\s+use|dislike)\s+([a-z0-9._-]{2,28})/i);
  if (!m) return null;
  const neg = /^(?:avoid|never|do\s+not|don'?t|dislike)/i.test(m[1]);
  return { polarity: neg ? 'negative' : 'positive', stem: m[2].replace(/[.,;:!?]+$/, '') };
}

/**
 * Deterministic heuristic that flags potentially contradicting memories for human review.
 * It does not automatically delete or overwrite anything.
 */
export function detectMemoryConflicts(memories: MemoryItem[]): MemoryConflict[] {
  const conflicts: MemoryConflict[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < memories.length; i += 1) {
    for (let j = i + 1; j < memories.length; j += 1) {
      const a = memories[i];
      const b = memories[j];
      if (a.category !== b.category) continue;
      const pairKey = [a.id, b.id].sort().join(':');
      if (seen.has(pairKey)) continue;

      let reason: string | undefined;
      for (const [rxA, rxB, label] of OPPOSING_PAIRS) {
        if ((rxA.test(a.text) && rxB.test(b.text)) || (rxB.test(a.text) && rxA.test(b.text))) {
          reason = label;
          break;
        }
      }
      if (!reason) {
        const pa = polarTarget(a.text);
        const pb = polarTarget(b.text);
        if (pa && pb && pa.stem === pb.stem && pa.polarity !== pb.polarity) {
          reason = `Opposing preference about "${pa.stem}"`;
        }
      }
      if (reason) {
        seen.add(pairKey);
        conflicts.push({
          id: pairKey,
          category: a.category,
          first: { id: a.id, text: a.text, source: a.source },
          second: { id: b.id, text: b.text, source: b.source },
          reason,
        });
      }
      if (conflicts.length >= 25) return conflicts;
    }
  }
  return conflicts;
}

export interface CortexExportBundle {
  format: 'u1-cortex-memory';
  schemaVersion: 1;
  exportedAt: string;
  autoLearnMemory: boolean;
  count: number;
  memories: MemoryItem[];
  sha256: string;
}

/** Exports approved user memories only — never chats, credentials, or API keys. */
export function exportCortexBundle(memories: MemoryItem[], settings: Pick<AppSettings, 'autoLearnMemory'>): CortexExportBundle {
  const payload = {
    format: 'u1-cortex-memory' as const,
    schemaVersion: 1 as const,
    exportedAt: new Date().toISOString(),
    autoLearnMemory: settings.autoLearnMemory === true,
    count: memories.length,
    memories,
  };
  const sha256 = createHash('sha256').update(JSON.stringify(payload.memories)).digest('hex');
  return { ...payload, sha256 };
}
