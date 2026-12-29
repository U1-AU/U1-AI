import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { CortexStore } from '../server/cortex.js';

test('CortexStore enforces strict project scope isolation across project:A, project:B, and global', () => {
  const store = new CortexStore();

  store.add({
    scope: 'global',
    key: 'tone',
    value: 'concise',
    source: 'explicit_user',
  });
  store.add({
    scope: 'project:A',
    key: 'testRunner',
    value: 'node:test',
    source: 'project_config',
  });
  store.add({
    scope: 'project:B',
    key: 'testRunner',
    value: 'vitest',
    source: 'explicit_user',
  });

  // Querying project:A strictly returns ONLY project:A entries by default.
  const onlyA = store.query({ scope: 'project:A' });
  assert.equal(onlyA.length, 1);
  assert.equal(onlyA[0].scope, 'project:A');
  assert.equal(onlyA[0].value, 'node:test');

  // Even with includeGlobal: true, project:A NEVER returns project:B entries.
  const aWithGlobal = store.query({ scope: 'project:A', includeGlobal: true });
  assert.equal(aWithGlobal.length, 2);
  assert.ok(aWithGlobal.every((entry) => entry.scope === 'project:A' || entry.scope === 'global'));
  assert.ok(!aWithGlobal.some((entry) => entry.scope === 'project:B'));

  // Querying global returns ONLY global entries.
  const onlyGlobal = store.query({ scope: 'global' });
  assert.equal(onlyGlobal.length, 1);
  assert.equal(onlyGlobal[0].key, 'tone');

  // Invalid scope names are rejected.
  assert.throws(() => store.add({ scope: 'project:' as `project:${string}`, key: 'x', value: 'y', source: 'explicit_user' }));
  assert.throws(() => store.add({ scope: 'project:a/b' as `project:${string}`, key: 'x', value: 'y', source: 'explicit_user' }));
});

test('CortexStore temporarySession: true guarantees zero-leak reads and writes', () => {
  const store = new CortexStore();

  const existing = store.add({
    scope: 'project:alpha',
    key: 'language',
    value: 'TypeScript',
    source: 'explicit_user',
  });
  assert.ok(existing);

  // Temporary session writes do not store anything.
  const ignoredWrite = store.add(
    {
      scope: 'project:alpha',
      key: 'ephemeralSecret',
      value: 'do-not-persist',
      source: 'explicit_user',
    },
    { temporarySession: true },
  );
  assert.equal(ignoredWrite, null);

  // Temporary session reads/inspect/resolve/get/edit/delete return empty/null and do not mutate state.
  assert.deepEqual(store.query({ scope: 'project:alpha', temporarySession: true }), []);
  assert.equal(store.get(existing.id, { temporarySession: true }), null);
  assert.equal(store.edit(existing.id, { value: 'Rust' }, { temporarySession: true }), null);
  assert.equal(store.delete(existing.id, { temporarySession: true }), false);

  const tempInspect = store.inspect({ temporarySession: true });
  assert.equal(tempInspect.temporarySessionBypassed, true);
  assert.equal(tempInspect.entries.length, 0);
  assert.equal(tempInspect.totalEntries, 0);

  const tempResolve = store.resolveEffective('project:alpha', { includeGlobal: true, temporarySession: true });
  assert.equal(tempResolve.temporarySessionBypassed, true);
  assert.equal(tempResolve.entries.length, 0);

  const tempImport = store.importJson(store.exportJson(), { mode: 'replace', temporarySession: true });
  assert.equal(tempImport.temporarySessionBypassed, true);
  assert.equal(tempImport.imported, 0);

  // Original store state is completely untouched and ephemeral write was never stored.
  const after = store.query({ scope: 'project:alpha' });
  assert.equal(after.length, 1);
  assert.equal(after[0].value, 'TypeScript');
});

test('CortexStore handles opt-in toggle, TTL expiry, and pruneExpired deterministically', () => {
  let clock = 1_700_000_000_000;
  const store = new CortexStore({ now: () => clock });

  const shortLived = store.add({
    scope: 'project:sprint',
    key: 'focusTask',
    value: 'Wave 1 Trust Centre',
    source: 'accepted_review',
    ttlMs: 5_000,
  });
  const durable = store.add({
    scope: 'project:sprint',
    key: 'repoStyle',
    value: 'strict-ts',
    source: 'explicit_user',
  });
  assert.ok(shortLived);
  assert.ok(durable);
  assert.equal(shortLived.expiresAt, clock + 5_000);
  assert.equal(durable.expiresAt, null);
  assert.equal(store.query({ scope: 'project:sprint' }).length, 2);

  // Advance clock past TTL.
  clock += 5_001;
  const activeOnly = store.query({ scope: 'project:sprint' });
  assert.equal(activeOnly.length, 1);
  assert.equal(activeOnly[0].key, 'repoStyle');

  const inspected = store.inspect({ scope: 'project:sprint', includeExpired: true });
  assert.equal(inspected.activeEntries, 1);
  assert.equal(inspected.expiredEntries, 1);
  assert.equal(inspected.entries.length, 2);

  // Prune removes expired entries permanently.
  const prunedCount = store.pruneExpired();
  assert.equal(prunedCount, 1);
  assert.equal(store.inspect({ scope: 'project:sprint', includeExpired: true }).totalEntries, 1);

  // Opt-out disables reads/writes while preserving inspect/delete/export rights.
  store.setEnabled(false);
  assert.equal(store.isEnabled(), false);
  assert.equal(
    store.add({ scope: 'global', key: 'ignored', value: true, source: 'explicit_user' }),
    null,
  );
  assert.deepEqual(store.query({ scope: 'project:sprint' }), []);
  assert.equal(store.inspect().activeEntries, 1);
});

test('CortexStore detects same-scope key conflicts and prefers explicit_user over inferred entries', () => {
  let clock = 1_700_000_000_000;
  const store = new CortexStore({ now: () => clock });

  // Add inferred entry first with higher timestamp later to confirm explicit_user still wins.
  const explicitEntry = store.add({
    scope: 'project:web',
    key: 'formatter',
    value: 'biome',
    source: 'explicit_user',
    confidence: 0.85,
  });
  clock += 10_000;
  const inferredEntry = store.add({
    scope: 'project:web',
    key: 'formatter',
    value: 'prettier',
    source: 'accepted_review',
    confidence: 0.99,
  });
  clock += 10_000;
  const configEntry = store.add({
    scope: 'project:web',
    key: 'formatter',
    value: 'eslint',
    source: 'project_config',
    confidence: 0.95,
  });

  // Also add an identical-value duplicate on another key: should NOT flag conflict.
  store.add({ scope: 'project:web', key: 'indent', value: 2, source: 'accepted_review' });
  store.add({ scope: 'project:web', key: 'indent', value: 2, source: 'explicit_user' });

  assert.ok(explicitEntry && inferredEntry && configEntry);

  const conflicts = store.detectConflicts({ scope: 'project:web' });
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].scope, 'project:web');
  assert.equal(conflicts[0].key, 'formatter');
  assert.equal(conflicts[0].entries.length, 3);
  assert.equal(conflicts[0].preferred.id, explicitEntry.id);
  assert.equal(conflicts[0].preferred.value, 'biome');
  assert.match(conflicts[0].reason, /Explicit user preference takes precedence/i);

  // resolveEffective returns winning entry per key and flags the conflict.
  const resolved = store.resolveEffective('project:web');
  const formatter = resolved.entries.find((e) => e.key === 'formatter');
  assert.equal(formatter?.value, 'biome');
  assert.equal(resolved.conflicts.length, 1);
});

test('CortexStore supports edit, delete, disk persistence (0o600), and JSON export/import', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-cortex-test-'));
  const filePath = path.join(dir, 'cortex.json');
  try {
    let clock = 1_700_000_000_000;
    const store = new CortexStore({ filePath, now: () => clock });

    const created = store.add({
      scope: 'global',
      key: 'editor',
      value: 'vscode',
      source: 'explicit_user',
      note: 'Initial choice',
    });
    assert.ok(created);
    assert.equal(fs.statSync(filePath).mode & 0o777, 0o600);

    clock += 1000;
    const edited = store.edit(created.id, {
      value: { name: 'cursor', vimMode: true },
      note: 'Updated preference',
    });
    assert.ok(edited);
    assert.deepEqual(edited.value, { name: 'cursor', vimMode: true });
    assert.equal(edited.note, 'Updated preference');
    assert.equal(edited.updatedAt, clock);

    // Reload from disk into a fresh CortexStore instance.
    const reloaded = new CortexStore({ filePath, now: () => clock });
    const fetched = reloaded.get(created.id);
    assert.ok(fetched);
    assert.deepEqual(fetched.value, { name: 'cursor', vimMode: true });

    // Export JSON and import into a third store.
    const exported = reloaded.exportJson();
    const target = new CortexStore({ now: () => clock });
    target.add({ scope: 'project:old', key: 'k', value: 'v', source: 'project_config' });

    const merged = target.importJson(exported, { mode: 'merge' });
    assert.equal(merged.imported, 1);
    assert.equal(target.inspect().activeEntries, 2);

    const replaced = target.importJson(exported, { mode: 'replace' });
    assert.equal(replaced.imported, 1);
    assert.equal(target.inspect().activeEntries, 1);

    // Reject malformed or schema-invalid JSON imports.
    assert.throws(() => target.importJson('{not valid json'), /Invalid Cortex export JSON/);
    assert.throws(
      () => target.importJson(JSON.stringify({ schemaVersion: 1, entries: [{ id: '1', scope: 'bad:scope' }] })),
      /Invalid Cortex import payload/,
    );

    // Delete entry cleanly.
    assert.equal(reloaded.delete(created.id), true);
    assert.equal(reloaded.delete(created.id), false);
    assert.equal(reloaded.inspect().activeEntries, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
