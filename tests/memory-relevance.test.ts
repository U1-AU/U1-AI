import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memoriesFor } from '../server/memory.js';
import type { MemoryItem } from '../shared/types.js';

const item = (id: string, text: string, category: MemoryItem['category'] = 'project'): MemoryItem => ({
  id, text, category, source: 'manual', createdAt: 1,
});

test('small memory collections exclude unrelated project facts', () => {
  const relevant = item('1', 'Accounting database migration');
  const unrelated = item('2', 'Garden irrigation system');
  const style = item('3', 'Concise answers', 'style');
  const results = memoriesFor('Review accounting migration', [unrelated, relevant, style]);
  assert.deepEqual(results.map(x => x.id), ['1', '3']);
});

test('memory retrieval respects zero and positive limits', () => {
  const all = [item('1', 'Accounting database'), item('2', 'Accounting migration')];
  assert.deepEqual(memoriesFor('Accounting', all, 0), []);
  assert.equal(memoriesFor('Accounting', all, 1).length, 1);
});
