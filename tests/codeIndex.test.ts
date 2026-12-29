import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { CodeIndexer, isExcludedSecretFile } from '../server/codeIndex.js';

function makeTempWorkspace(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-code-index-'));
  return fs.realpathSync(dir);
}

function writeRel(root: string, rel: string, content: string | Buffer): void {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

test('CodeIndexer respects .gitignore, default exclusions, binaries, oversized files, and never indexes secrets', () => {
  const root = makeTempWorkspace();
  try {
    writeRel(root, '.gitignore', [
      '# Ignore generated and scratch files',
      'ignored-dir/',
      '*.generated.ts',
      'scratch.log',
      '!keep.generated.ts',
    ].join('\n'));

    // Should be indexed
    writeRel(root, 'src/core.ts', 'export function computeScore(x: number): number { return x * 2; }\n');
    writeRel(root, 'keep.generated.ts', 'export const KEPT_FLAG = true;\n');

    // Should be excluded by .gitignore
    writeRel(root, 'ignored-dir/hidden.ts', 'export function hiddenByGitignore() { return 1; }\n');
    writeRel(root, 'src/schema.generated.ts', 'export const GENERATED_ONLY = 1;\n');
    writeRel(root, 'scratch.log', 'debug output\n');

    // Nested .gitignore
    writeRel(root, 'src/.gitignore', 'local-only.ts\n');
    writeRel(root, 'src/local-only.ts', 'export const LOCAL_IGNORED = 1;\n');

    // Default excluded directories and lockfiles
    writeRel(root, 'node_modules/pkg/index.js', 'export function fromNodeModules() {}\n');
    writeRel(root, '.git/config', '[core]\n');
    writeRel(root, 'dist/bundle.js', 'export function built() {}\n');
    writeRel(root, 'dist-server/index.js', 'export function builtServer() {}\n');
    writeRel(root, 'build/out.js', 'export function buildOut() {}\n');
    writeRel(root, 'coverage/lcov.info', 'TN:\n');
    writeRel(root, 'package-lock.json', '{"lockfileVersion": 3}\n');
    writeRel(root, 'pnpm-lock.yaml', 'lockfileVersion: 9.0\n');

    // Binaries and oversized (> 512 KB) files
    writeRel(root, 'assets/logo.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]));
    writeRel(root, 'src/raw.dat', Buffer.from([0x41, 0x00, 0x42, 0x43]));
    writeRel(root, 'src/huge.ts', `export const HUGE = "${'a'.repeat(520 * 1024)}";\n`);

    // Sensitive secret files — MUST NEVER be indexed
    writeRel(root, '.env', 'OPENAI_API_KEY=sk-supersecret1234567890\n');
    writeRel(root, '.env.local', 'ANTHROPIC_API_KEY=sk-ant-supersecret12345\n');
    writeRel(root, '.env.production', 'DB_PASSWORD=topsecret\n');
    writeRel(root, 'certs/server.pem', '-----BEGIN PRIVATE KEY-----\nSECRET\n-----END PRIVATE KEY-----\n');
    writeRel(root, 'keys/id_rsa', 'PRIVATE KEY CONTENT\n');
    writeRel(root, 'keys/id_ed25519', 'PRIVATE KEY CONTENT\n');
    writeRel(root, 'keys/id_custom_deploy', 'PRIVATE KEY CONTENT\n');
    writeRel(root, 'credentials.json', '{"client_secret": "very-secret"}\n');
    writeRel(root, '.ssh/known_hosts', 'example.com ssh-ed25519 AAAA\n');

    assert.equal(isExcludedSecretFile('.env'), true);
    assert.equal(isExcludedSecretFile('nested/.env.staging'), true);
    assert.equal(isExcludedSecretFile('certs/server.pem'), true);
    assert.equal(isExcludedSecretFile('keys/id_rsa'), true);
    assert.equal(isExcludedSecretFile('keys/id_custom'), true);
    assert.equal(isExcludedSecretFile('src/core.ts'), false);

    const indexer = new CodeIndexer(root);
    const sync = indexer.sync();

    const indexedPaths = indexer.listFiles().map((f) => f.relPath);
    assert.ok(indexedPaths.includes('src/core.ts'));
    assert.ok(indexedPaths.includes('keep.generated.ts'));
    assert.ok(sync.skipped > 0);

    for (const forbidden of [
      '.env',
      '.env.local',
      '.env.production',
      'certs/server.pem',
      'keys/id_rsa',
      'keys/id_ed25519',
      'keys/id_custom_deploy',
      'credentials.json',
      '.ssh/known_hosts',
      'ignored-dir/hidden.ts',
      'src/schema.generated.ts',
      'src/local-only.ts',
      'scratch.log',
      'node_modules/pkg/index.js',
      '.git/config',
      'dist/bundle.js',
      'dist-server/index.js',
      'build/out.js',
      'coverage/lcov.info',
      'package-lock.json',
      'pnpm-lock.yaml',
      'assets/logo.png',
      'src/raw.dat',
      'src/huge.ts',
    ]) {
      assert.equal(indexer.getFile(forbidden), undefined, `Expected ${forbidden} to be excluded`);
    }

    // Secrets must never surface in context packs or symbol searches
    const pack = indexer.buildContextPack('supersecret OPENAI_API_KEY', 4000);
    assert.equal(pack.snippets.length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('CodeIndexer incremental sync skips unchanged files, re-indexes modified files, and prunes deleted files', () => {
  const root = makeTempWorkspace();
  try {
    writeRel(root, 'src/a.ts', 'export function alpha() { return 1; }\n');
    writeRel(root, 'src/b.ts', 'import { alpha } from "./a.js";\nexport function beta() { return alpha() + 1; }\n');

    const indexer = new CodeIndexer(root);
    const first = indexer.sync();
    assert.equal(first.added, 2);
    assert.equal(first.updated, 0);
    assert.equal(first.unchanged, 0);
    assert.equal(first.removed, 0);

    const hashA1 = indexer.getFile('src/a.ts')?.sha256;
    const hashB1 = indexer.getFile('src/b.ts')?.sha256;
    assert.ok(hashA1 && hashB1);

    // Second sync with no changes
    const second = indexer.sync();
    assert.equal(second.added, 0);
    assert.equal(second.updated, 0);
    assert.equal(second.unchanged, 2);
    assert.equal(second.removed, 0);

    // Modify src/a.ts (same-tick write, detected via SHA-256 content hash)
    writeRel(root, 'src/a.ts', 'export function alphaRenamed() { return 42; }\n');
    const third = indexer.sync();
    assert.equal(third.added, 0);
    assert.equal(third.updated, 1);
    assert.equal(third.unchanged, 1);
    assert.equal(third.removed, 0);

    const hashA2 = indexer.getFile('src/a.ts')?.sha256;
    assert.notEqual(hashA2, hashA1);
    assert.equal(indexer.getFile('src/b.ts')?.sha256, hashB1);
    assert.equal(indexer.searchSymbols('alphaRenamed', 5).length, 1);
    assert.equal(indexer.searchSymbols('alpha', 5)[0]?.name, 'alphaRenamed');

    // Delete src/b.ts and verify stale pruning + dependency graph cleanup
    fs.unlinkSync(path.join(root, 'src/b.ts'));
    const fourth = indexer.sync();
    assert.equal(fourth.removed, 1);
    assert.equal(fourth.unchanged, 1);
    assert.equal(indexer.getFile('src/b.ts'), undefined);
    assert.deepEqual(indexer.findDependents('src/a.ts'), []);
    assert.equal(indexer.searchSymbols('beta', 5).length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('CodeIndexer extracts TS/JS and Python symbols, builds dependency graph, and creates budgeted context packs', () => {
  const root = makeTempWorkspace();
  try {
    writeRel(root, 'src/types.ts', [
      '/* export function commentedOut() {} */',
      'export interface UserProfile {',
      '  id: string;',
      '  email: string;',
      '}',
      'export type UserRole = "admin" | "member";',
      'export const DEFAULT_ROLE: UserRole = "member";',
    ].join('\n'));

    writeRel(root, 'src/service.ts', [
      'import type { UserProfile, UserRole } from "./types.js";',
      'import { DEFAULT_ROLE } from "./types.js";',
      '',
      'export class UserService {',
      '  resolveRole(): UserRole { return DEFAULT_ROLE; }',
      '}',
      '',
      'export async function fetchUserProfile(id: string): Promise<UserProfile> {',
      '  return { id, email: `${id}@example.com` };',
      '}',
      '',
      'function internalHelper() { return 1; }',
    ].join('\n'));

    writeRel(root, 'src/app.ts', [
      'import { UserService, fetchUserProfile } from "./service.js";',
      'export const appService = new UserService();',
      'export function runApp() { return fetchUserProfile("u1"); }',
    ].join('\n'));

    writeRel(root, 'py/helpers.py', [
      '"""',
      'def ignored_in_docstring():',
      '    pass',
      '"""',
      'class TokenCalculator:',
      '    def compute_budget(self, limit: int) -> int:',
      '        return limit',
      '',
      'async def load_corpus(path: str) -> str:',
      '    return path',
    ].join('\n'));

    writeRel(root, 'py/runner.py', [
      'from .helpers import TokenCalculator',
      'def run_pipeline():',
      '    return TokenCalculator()',
    ].join('\n'));

    const indexer = new CodeIndexer(root);
    const sync = indexer.sync();
    assert.equal(sync.totalFiles, 5);

    // Commented/docstring symbols must not be extracted
    assert.equal(indexer.searchSymbols('commentedOut', 10).length, 0);
    assert.equal(indexer.searchSymbols('ignored_in_docstring', 10).length, 0);

    // TS/JS symbols
    const profileMatches = indexer.searchSymbols('UserProfile', 10);
    assert.ok(profileMatches.length >= 2);
    assert.equal(profileMatches[0].name, 'UserProfile');
    assert.equal(profileMatches[0].kind, 'interface');
    assert.equal(profileMatches[0].file, 'src/types.ts');
    assert.equal(profileMatches[0].exported, true);
    assert.ok(profileMatches[0].fileHash.length === 64);

    assert.equal(indexer.searchSymbols('UserService', 5)[0]?.kind, 'class');
    assert.equal(indexer.searchSymbols('UserRole', 5)[0]?.kind, 'type');
    assert.equal(indexer.searchSymbols('DEFAULT_ROLE', 5)[0]?.kind, 'const');
    assert.equal(indexer.searchSymbols('fetchUserProfile', 5)[0]?.kind, 'function');
    assert.equal(indexer.searchSymbols('internalHelper', 5)[0]?.exported, false);

    // Python symbols
    const calc = indexer.searchSymbols('TokenCalculator', 5);
    assert.equal(calc[0]?.kind, 'class');
    assert.equal(calc[0]?.file, 'py/helpers.py');
    assert.equal(indexer.searchSymbols('compute_budget', 5)[0]?.kind, 'method');
    assert.equal(indexer.searchSymbols('load_corpus', 5)[0]?.kind, 'function');

    // Dependency graph (direct and transitive)
    assert.deepEqual(indexer.findDependents('src/types.ts'), ['src/service.ts']);
    assert.deepEqual(indexer.findDependents('src/types.ts', { transitive: true }), ['src/app.ts', 'src/service.ts']);
    assert.deepEqual(indexer.findDependents('src/service.ts'), ['src/app.ts']);
    assert.deepEqual(indexer.findDependencies('src/service.ts'), ['src/types.ts']);
    assert.deepEqual(indexer.findDependents('py/helpers.py'), ['py/runner.py']);

    // Context pack returns ranked snippets + SHA-256 hashes within maxChars budget
    const pack = indexer.buildContextPack('UserService fetchUserProfile', 180);
    assert.ok(pack.snippets.length >= 1);
    assert.ok(pack.totalChars <= 180);
    assert.equal(pack.truncated, true);
    const firstSnippet = pack.snippets[0];
    assert.equal(firstSnippet.file, 'src/service.ts');
    assert.equal(pack.fileHashes[firstSnippet.file], firstSnippet.hash);
    assert.equal(firstSnippet.hash, indexer.getFile('src/service.ts')?.sha256);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
