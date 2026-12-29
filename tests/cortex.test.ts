import assert from 'node:assert/strict';
import test from 'node:test';
import { detectMemoryConflicts, exportCortexBundle } from '../server/cortex.js';
import type { MemoryItem } from '../shared/types.js';

const mem = (id: string, category: MemoryItem['category'], text: string): MemoryItem => ({
  id,
  category,
  text,
  source: 'manual',
  createdAt: 1700000000000,
});

test('detectMemoryConflicts flags opposing preferences within same category only', () => {
  const conflicts = detectMemoryConflicts([
    mem('1', 'style', 'Prefer concise answers'),
    mem('2', 'style', 'Always give detailed thorough explanations'),
    mem('3', 'preference', 'Use tabs for indentation'),
    mem('4', 'preference', 'Use spaces for indentation'),
    mem('5', 'project', 'Avoid semicolons'),
    mem('6', 'project', 'Use TypeScript for backend routes'),
  ]);
  assert.equal(conflicts.length, 2);
  assert.match(conflicts[0].reason, /response length/i);
  assert.match(conflicts[1].reason, /indentation/i);
});

test('detectMemoryConflicts catches polar opposite targets and ignores distinct categories', () => {
  const same = detectMemoryConflicts([
    mem('1', 'preference', 'Prefer Redux for state'),
    mem('2', 'preference', 'Avoid Redux in new code'),
  ]);
  assert.equal(same.length, 1);
  assert.match(same[0].reason, /redux/i);

  const differentCat = detectMemoryConflicts([
    mem('1', 'style', 'Use dark mode'),
    mem('2', 'project', 'Use light mode'),
  ]);
  assert.equal(differentCat.length, 0);
});

test('exportCortexBundle includes digest and opt-in flag without leaking extra fields', () => {
  const items = [mem('1', 'preference', 'Prefer TypeScript')];
  const bundle = exportCortexBundle(items, { autoLearnMemory: false });
  assert.equal(bundle.format, 'u1-cortex-memory');
  assert.equal(bundle.schemaVersion, 1);
  assert.equal(bundle.autoLearnMemory, false);
  assert.equal(bundle.count, 1);
  assert.match(bundle.sha256, /^[a-f0-9]{64}$/);
});
