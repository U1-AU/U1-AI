import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isSensitiveFile } from './workspace.js';

export type SymbolKind = 'function' | 'class' | 'interface' | 'type' | 'enum' | 'const' | 'method';

export interface CodeSymbol {
  name: string;
  kind: SymbolKind;
  file: string;
  line: number;
  exported: boolean;
  signature: string;
}

export interface ImportEdge {
  from: string;
  specifier: string;
  resolved: string | null;
  line: number;
}

export interface IndexedFile {
  relPath: string;
  sha256: string;
  size: number;
  mtimeMs: number;
  language: 'typescript' | 'javascript' | 'python' | 'other';
  symbols: CodeSymbol[];
  imports: ImportEdge[];
  lineCount: number;
}

export interface SymbolSearchResult extends CodeSymbol {
  score: number;
  fileHash: string;
}

export interface ContextSnippet {
  file: string;
  hash: string;
  startLine: number;
  endLine: number;
  score: number;
  matchedSymbols: string[];
  snippet: string;
}

export interface ContextPack {
  query: string;
  root: string;
  maxChars: number;
  totalChars: number;
  truncated: boolean;
  snippets: ContextSnippet[];
  fileHashes: Record<string, string>;
}

export interface SyncResult {
  root: string;
  totalFiles: number;
  added: number;
  updated: number;
  unchanged: number;
  removed: number;
  skipped: number;
  totalSymbols: number;
  durationMs: number;
}

export interface IndexStats {
  root: string;
  fileCount: number;
  symbolCount: number;
  edgeCount: number;
  lastSyncedAt: number | null;
}

export interface CodeIndexerOptions {
  /** Maximum file size in bytes to index (default: 512 KB). */
  maxFileBytes?: number;
  /** Additional directory names to ignore. */
  extraIgnoredDirs?: string[];
}

export const DEFAULT_MAX_FILE_BYTES = 512 * 1024;

const DEFAULT_IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-server',
  'dist-client',
  'dist-app',
  'build',
  'coverage',
  '.nyc_output',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  'target',
  '__pycache__',
  '.venv',
  'venv',
  '.DS_Store',
  '.svn',
  '.hg',
  '.idea',
]);

const DEFAULT_LOCKFILES = new Set([
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
  'Cargo.lock',
  'poetry.lock',
  'Pipfile.lock',
  'composer.lock',
  'Gemfile.lock',
  'go.sum',
  'flake.lock',
]);

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.icns', '.tiff',
  '.pdf', '.zip', '.tar', '.gz', '.tgz', '.bz2', '.xz', '.7z', '.rar',
  '.woff', '.woff2', '.ttf', '.eot', '.otf',
  '.mp3', '.mp4', '.mov', '.avi', '.mkv', '.wav', '.flac', '.ogg',
  '.exe', '.dll', '.so', '.dylib', '.wasm', '.node',
  '.sqlite', '.sqlite3', '.db', '.bin', '.dat',
  '.pyc', '.pyo', '.class', '.jar', '.o', '.a', '.lib',
]);

const SENSITIVE_DIR_NAMES = new Set(['.ssh', '.gnupg', '.aws', '.kube']);

const EXTRA_SENSITIVE_PATTERNS = [
  /^id_/i,
  /^\.env($|\.)/i,
  /\.pem$/i,
  /\.key$/i,
  /\.p12$/i,
  /\.pfx$/i,
  /\.keystore$/i,
  /^credentials\.json$/i,
  /^\.npmrc$/i,
  /^\.netrc$/i,
  /^\.pypirc$/i,
  /\.secret$/i,
  /^secrets?\.(?:json|ya?ml|toml)$/i,
];

function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

function normalizeRelPath(relPath: string): string {
  return toPosix(relPath).replace(/^\.\/+/, '').replace(/^\/+/, '');
}

/** Returns true for any secret or credential file that must never be indexed. */
export function isExcludedSecretFile(relPath: string): boolean {
  const posix = normalizeRelPath(relPath);
  if (!posix) return false;
  const parts = posix.split('/');
  if (parts.some((seg) => SENSITIVE_DIR_NAMES.has(seg.toLowerCase()))) return true;
  const base = parts[parts.length - 1];
  if (isSensitiveFile(base)) return true;
  return EXTRA_SENSITIVE_PATTERNS.some((re) => re.test(base));
}

function isLockfile(fileName: string): boolean {
  return DEFAULT_LOCKFILES.has(fileName);
}

function hasBinaryExtension(fileName: string): boolean {
  return BINARY_EXTENSIONS.has(path.extname(fileName).toLowerCase());
}

function isBinaryBuffer(buf: Buffer): boolean {
  const len = Math.min(buf.length, 4096);
  for (let i = 0; i < len; i += 1) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function detectLanguage(relPath: string): IndexedFile['language'] {
  const ext = path.extname(relPath).toLowerCase();
  if (ext === '.ts' || ext === '.tsx' || ext === '.mts' || ext === '.cts') return 'typescript';
  if (ext === '.js' || ext === '.jsx' || ext === '.mjs' || ext === '.cjs') return 'javascript';
  if (ext === '.py' || ext === '.pyi') return 'python';
  return 'other';
}

interface GitIgnoreRule {
  negated: boolean;
  dirOnly: boolean;
  anchored: boolean;
  baseDir: string;
  regex: RegExp;
}

function globToRegexSource(pattern: string): string {
  let out = '';
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        if (pattern[i + 2] === '/') {
          out += '(?:.*/)?';
          i += 3;
          continue;
        }
        out += '.*';
        i += 2;
        continue;
      }
      out += '[^/]*';
      i += 1;
      continue;
    }
    if (ch === '?') {
      out += '[^/]';
      i += 1;
      continue;
    }
    if (ch === '[') {
      const end = pattern.indexOf(']', i + 1);
      if (end > i + 1) {
        let cls = pattern.slice(i + 1, end);
        if (cls.startsWith('!')) cls = '^' + cls.slice(1);
        out += `[${cls}]`;
        i = end + 1;
        continue;
      }
    }
    if (ch === '\\' && i + 1 < pattern.length) {
      out += pattern[i + 1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      i += 2;
      continue;
    }
    out += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    i += 1;
  }
  return out;
}

function parseGitIgnore(content: string, baseDir: string): GitIgnoreRule[] {
  const rules: GitIgnoreRule[] = [];
  for (const rawLine of content.split(/\r?\n/)) {
    let line = rawLine.replace(/(?<!\\)\s+$/, '');
    if (!line || line.startsWith('#')) continue;

    let negated = false;
    if (line.startsWith('!')) {
      negated = true;
      line = line.slice(1);
    } else if (line.startsWith('\\#') || line.startsWith('\\!')) {
      line = line.slice(1);
    }
    if (!line) continue;

    let dirOnly = false;
    if (line.endsWith('/')) {
      dirOnly = true;
      line = line.replace(/\/+$/, '');
    }
    if (!line) continue;

    const anchored = line.includes('/');
    if (line.startsWith('/')) line = line.slice(1);
    if (!line) continue;

    const src = globToRegexSource(line);
    const regex = anchored
      ? new RegExp(`^${src}(?:/.*)?$`)
      : new RegExp(`^(?:.*/)?${src}(?:/.*)?$`);

    rules.push({ negated, dirOnly, anchored, baseDir, regex });
  }
  return rules;
}

function isIgnoredByGitIgnore(relPosix: string, isDir: boolean, ruleSets: GitIgnoreRule[][]): boolean {
  let ignored = false;
  for (const rules of ruleSets) {
    for (const rule of rules) {
      if (rule.dirOnly && !isDir) {
        // Still matches files nested inside an ignored directory
      }
      const relativeToBase = rule.baseDir
        ? relPosix.startsWith(`${rule.baseDir}/`)
          ? relPosix.slice(rule.baseDir.length + 1)
          : null
        : relPosix;
      if (!relativeToBase) continue;

      if (rule.dirOnly && !isDir) {
        // Only match if rule matches an ancestor directory segment
        const lastSlash = relativeToBase.lastIndexOf('/');
        if (lastSlash === -1) continue;
        const parentRel = relativeToBase.slice(0, lastSlash);
        if (rule.regex.test(parentRel)) ignored = !rule.negated;
        continue;
      }

      if (rule.regex.test(relativeToBase)) {
        ignored = !rule.negated;
      }
    }
  }
  return ignored;
}

/** Strips JS/TS comments while preserving newline counts so line numbers remain exact. */
function stripJsCommentsPreserveLines(source: string): string {
  const out: string[] = [];
  let i = 0;
  let state: 'code' | 'single' | 'double' | 'template' | 'line_comment' | 'block_comment' = 'code';

  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    if (state === 'code') {
      if (ch === '/' && next === '/') {
        state = 'line_comment';
        out.push('  ');
        i += 2;
      } else if (ch === '/' && next === '*') {
        state = 'block_comment';
        out.push('  ');
        i += 2;
      } else if (ch === '\'') {
        state = 'single';
        out.push(ch);
        i += 1;
      } else if (ch === '"') {
        state = 'double';
        out.push(ch);
        i += 1;
      } else if (ch === '`') {
        state = 'template';
        out.push(ch);
        i += 1;
      } else {
        out.push(ch);
        i += 1;
      }
    } else if (state === 'line_comment') {
      if (ch === '\n') {
        state = 'code';
        out.push('\n');
      } else {
        out.push(' ');
      }
      i += 1;
    } else if (state === 'block_comment') {
      if (ch === '*' && next === '/') {
        state = 'code';
        out.push('  ');
        i += 2;
      } else {
        out.push(ch === '\n' ? '\n' : ' ');
        i += 1;
      }
    } else if (state === 'single') {
      if (ch === '\\' && next !== undefined) {
        out.push(ch, next);
        i += 2;
      } else {
        if (ch === '\'' || ch === '\n') state = 'code';
        out.push(ch);
        i += 1;
      }
    } else if (state === 'double') {
      if (ch === '\\' && next !== undefined) {
        out.push(ch, next);
        i += 2;
      } else {
        if (ch === '"' || ch === '\n') state = 'code';
        out.push(ch);
        i += 1;
      }
    } else {
      // template literal
      if (ch === '\\' && next !== undefined) {
        out.push(ch, next);
        i += 2;
      } else {
        if (ch === '`') state = 'code';
        out.push(ch);
        i += 1;
      }
    }
  }
  return out.join('');
}

function lineNumberAt(text: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function extractJsTs(relPath: string, content: string): { symbols: CodeSymbol[]; imports: ImportEdge[] } {
  const cleaned = stripJsCommentsPreserveLines(content);
  const rawLines = content.split(/\r?\n/);
  const cleanLines = cleaned.split(/\r?\n/);
  const symbols: CodeSymbol[] = [];
  const seenSymbols = new Set<string>();

  const pushSymbol = (name: string, kind: SymbolKind, line: number, exported: boolean) => {
    const key = `${line}:${kind}:${name}`;
    if (seenSymbols.has(key)) return;
    seenSymbols.add(key);
    symbols.push({
      name,
      kind,
      file: relPath,
      line,
      exported,
      signature: (rawLines[line - 1] ?? '').trim().slice(0, 200),
    });
  };

  for (let i = 0; i < cleanLines.length; i += 1) {
    const lineText = cleanLines[i];
    // Only extract top-level declarations (no leading whitespace)
    if (!lineText || /^\s/.test(lineText)) continue;
    const trimmed = lineText.trim();
    if (!trimmed) continue;
    const lineNum = i + 1;

    let match: RegExpMatchArray | null;

    if ((match = trimmed.match(/^(export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\b/))) {
      pushSymbol(match[2], 'function', lineNum, Boolean(match[1]));
      continue;
    }
    if ((match = trimmed.match(/^(export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)\b/))) {
      pushSymbol(match[2], 'class', lineNum, Boolean(match[1]));
      continue;
    }
    if ((match = trimmed.match(/^(export\s+)?(?:declare\s+)?interface\s+([A-Za-z_$][\w$]*)\b/))) {
      pushSymbol(match[2], 'interface', lineNum, Boolean(match[1]));
      continue;
    }
    if ((match = trimmed.match(/^(export\s+)?(?:declare\s+)?type\s+([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*=/))) {
      pushSymbol(match[2], 'type', lineNum, Boolean(match[1]));
      continue;
    }
    if ((match = trimmed.match(/^(export\s+)?(?:declare\s+)?(?:const\s+)?enum\s+([A-Za-z_$][\w$]*)\b/))) {
      pushSymbol(match[2], 'enum', lineNum, Boolean(match[1]));
      continue;
    }
    if ((match = trimmed.match(/^export\s+(?:declare\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\b/))) {
      pushSymbol(match[1], 'const', lineNum, true);
      continue;
    }
    if ((match = trimmed.match(/^(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/))) {
      pushSymbol(match[1], 'function', lineNum, false);
      continue;
    }
  }

  const imports: ImportEdge[] = [];
  const seenImports = new Set<string>();
  const addImport = (specifier: string, offset: number) => {
    const line = lineNumberAt(cleaned, offset);
    const key = `${line}:${specifier}`;
    if (seenImports.has(key)) return;
    seenImports.add(key);
    imports.push({ from: relPath, specifier, resolved: null, line });
  };

  // Static import / export ... from '...' and side-effect import '...'
  const esmRegex = /(?:^|[;\n])\s*(?:import|export)\s+(?:type\s+)?(?:[^;'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  for (const m of cleaned.matchAll(esmRegex)) {
    if (m[1] && m.index !== undefined) addImport(m[1], m.index);
  }

  // CommonJS require('...')
  const requireRegex = /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const m of cleaned.matchAll(requireRegex)) {
    if (m[1] && m.index !== undefined) addImport(m[1], m.index);
  }

  // Dynamic import('...')
  const dynImportRegex = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const m of cleaned.matchAll(dynImportRegex)) {
    if (m[1] && m.index !== undefined) addImport(m[1], m.index);
  }

  return { symbols, imports };
}

function extractPython(relPath: string, content: string): { symbols: CodeSymbol[]; imports: ImportEdge[] } {
  const lines = content.split(/\r?\n/);
  const symbols: CodeSymbol[] = [];
  const imports: ImportEdge[] = [];
  let inTripleQuote: string | null = null;
  let currentClassIndent: number | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const lineNum = i + 1;

    // Track triple-quoted docstrings/strings cleanly
    if (inTripleQuote) {
      if (raw.includes(inTripleQuote)) {
        inTripleQuote = null;
      }
      continue;
    }

    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    // Detect opening multiline triple-quote
    const tripleMatch = trimmed.match(/^(?:[rRuUfFbB]{0,2})("""|''')/);
    if (tripleMatch) {
      const delim = tripleMatch[1];
      const afterFirst = trimmed.slice(tripleMatch[0].length);
      if (!afterFirst.includes(delim)) {
        inTripleQuote = delim;
      }
      continue;
    }

    const indent = raw.length - raw.trimStart().length;
    if (currentClassIndent !== null && indent <= currentClassIndent) {
      currentClassIndent = null;
    }

    let match: RegExpMatchArray | null;
    if ((match = raw.match(/^(\s*)class\s+([A-Za-z_]\w*)\b/))) {
      const name = match[2];
      currentClassIndent = match[1].length;
      symbols.push({
        name,
        kind: 'class',
        file: relPath,
        line: lineNum,
        exported: !name.startsWith('_'),
        signature: trimmed.slice(0, 200),
      });
      continue;
    }

    if ((match = raw.match(/^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/))) {
      const name = match[2];
      const isMethod = currentClassIndent !== null && match[1].length > currentClassIndent;
      if (match[1].length === 0 || isMethod) {
        symbols.push({
          name,
          kind: isMethod ? 'method' : 'function',
          file: relPath,
          line: lineNum,
          exported: !name.startsWith('_'),
          signature: trimmed.slice(0, 200),
        });
      }
      continue;
    }

    if ((match = trimmed.match(/^from\s+(\.+[A-Za-z0-9_.]*|[A-Za-z_][A-Za-z0-9_.]*)\s+import\b/))) {
      imports.push({ from: relPath, specifier: match[1], resolved: null, line: lineNum });
      continue;
    }

    if ((match = trimmed.match(/^import\s+([A-Za-z_][A-Za-z0-9_.]*(?:\s*(?:as\s+[A-Za-z_]\w*)?\s*,\s*[A-Za-z_][A-Za-z0-9_.]*(?:\s+as\s+[A-Za-z_]\w*)?)*)/))) {
      for (const part of match[1].split(',')) {
        const mod = part.trim().split(/\s+as\s+/)[0]?.trim();
        if (mod) {
          imports.push({ from: relPath, specifier: mod, resolved: null, line: lineNum });
        }
      }
    }
  }

  return { symbols, imports };
}

function resolveImport(
  fromFile: string,
  specifier: string,
  language: IndexedFile['language'],
  knownFiles: Set<string>,
): string | null {
  if (language === 'typescript' || language === 'javascript') {
    if (!specifier.startsWith('.')) return null;
    const fromDir = path.posix.dirname(fromFile);
    const joined = path.posix.normalize(fromDir === '.' ? specifier : `${fromDir}/${specifier}`);
    if (knownFiles.has(joined)) return joined;

    const candidates: string[] = [];
    // TypeScript NodeNext convention: importing './foo.js' resolves to './foo.ts'
    const ext = path.posix.extname(joined);
    if (ext === '.js' || ext === '.jsx' || ext === '.mjs' || ext === '.cjs') {
      const stem = joined.slice(0, -ext.length);
      candidates.push(`${stem}.ts`, `${stem}.tsx`, `${stem}.mts`, `${stem}.cts`, `${stem}.js`, `${stem}.jsx`);
    } else {
      candidates.push(
        `${joined}.ts`,
        `${joined}.tsx`,
        `${joined}.mts`,
        `${joined}.cts`,
        `${joined}.js`,
        `${joined}.jsx`,
        `${joined}.mjs`,
        `${joined}.cjs`,
        `${joined}.json`,
        `${joined}/index.ts`,
        `${joined}/index.tsx`,
        `${joined}/index.js`,
        `${joined}/index.jsx`,
      );
    }
    for (const c of candidates) {
      if (knownFiles.has(c)) return c;
    }
    return null;
  }

  if (language === 'python') {
    if (specifier.startsWith('.')) {
      const dotMatch = specifier.match(/^(\.+)(.*)$/);
      if (!dotMatch) return null;
      const dots = dotMatch[1].length;
      const remainder = dotMatch[2];
      let dir = path.posix.dirname(fromFile);
      if (dir === '.') dir = '';
      for (let i = 1; i < dots; i += 1) {
        dir = dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : '';
      }
      const modPath = remainder ? remainder.replace(/\./g, '/') : '';
      const base = [dir, modPath].filter(Boolean).join('/');
      if (!base) return null;
      for (const c of [`${base}.py`, `${base}/__init__.py`]) {
        if (knownFiles.has(c)) return c;
      }
      return null;
    }
    const base = specifier.replace(/\./g, '/');
    for (const c of [`${base}.py`, `${base}/__init__.py`]) {
      if (knownFiles.has(c)) return c;
    }
    return null;
  }

  return null;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length >= 2);
}

function splitIdentifierParts(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * Incremental repository code indexer with `.gitignore` and secret exclusions,
 * SHA-256 change detection, symbol extraction, dependency graph, and scoped context packing.
 */
export class CodeIndexer {
  readonly root: string;
  private readonly maxFileBytes: number;
  private readonly ignoredDirs: Set<string>;
  private readonly files = new Map<string, IndexedFile>();
  private readonly contents = new Map<string, string>();
  private reverseDeps = new Map<string, Set<string>>();
  private lastSyncedAt: number | null = null;

  constructor(workspaceRoot: string, options: CodeIndexerOptions = {}) {
    if (!workspaceRoot || typeof workspaceRoot !== 'string') {
      throw new Error('Workspace root path is required.');
    }
    const resolved = path.resolve(workspaceRoot);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      throw new Error(`Workspace root is not an existing directory: ${resolved}`);
    }
    this.root = fs.realpathSync(resolved);
    this.maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
    this.ignoredDirs = new Set([
      ...DEFAULT_IGNORED_DIRS,
      ...(options.extraIgnoredDirs ?? []),
    ]);
  }

  /**
   * Incrementally synchronizes the index against the workspace filesystem:
   * skips unchanged files by SHA-256 hash, re-indexes modified files, and prunes removed/stale files.
   */
  sync(): SyncResult {
    const start = Date.now();
    const seen = new Set<string>();
    let added = 0;
    let updated = 0;
    let unchanged = 0;
    let skipped = 0;

    const walk = (absDir: string, relDir: string, inheritedRules: GitIgnoreRule[][]) => {
      let ruleSets = inheritedRules;
      const gitignorePath = path.join(absDir, '.gitignore');
      if (fs.existsSync(gitignorePath)) {
        try {
          const stat = fs.lstatSync(gitignorePath);
          if (stat.isFile() && !stat.isSymbolicLink() && stat.size <= this.maxFileBytes) {
            const parsed = parseGitIgnore(fs.readFileSync(gitignorePath, 'utf8'), relDir);
            if (parsed.length > 0) {
              ruleSets = [...inheritedRules, parsed];
            }
          }
        } catch {
          // Ignore unreadable .gitignore
        }
      }

      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(absDir, { withFileTypes: true });
      } catch {
        return;
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));

      for (const entry of entries) {
        if (entry.isSymbolicLink()) {
          skipped += 1;
          continue;
        }
        const relPosix = relDir ? `${relDir}/${entry.name}` : entry.name;
        const absPath = path.join(absDir, entry.name);

        if (entry.isDirectory()) {
          if (this.ignoredDirs.has(entry.name) || SENSITIVE_DIR_NAMES.has(entry.name.toLowerCase())) {
            skipped += 1;
            continue;
          }
          if (isIgnoredByGitIgnore(relPosix, true, ruleSets)) {
            skipped += 1;
            continue;
          }
          walk(absPath, relPosix, ruleSets);
          continue;
        }

        if (!entry.isFile()) {
          skipped += 1;
          continue;
        }

        if (
          isExcludedSecretFile(relPosix) ||
          isLockfile(entry.name) ||
          hasBinaryExtension(entry.name) ||
          isIgnoredByGitIgnore(relPosix, false, ruleSets)
        ) {
          skipped += 1;
          continue;
        }

        let stat: fs.Stats;
        let buf: Buffer;
        try {
          stat = fs.statSync(absPath);
          if (stat.size > this.maxFileBytes) {
            skipped += 1;
            continue;
          }
          buf = fs.readFileSync(absPath);
        } catch {
          skipped += 1;
          continue;
        }

        if (isBinaryBuffer(buf)) {
          skipped += 1;
          continue;
        }

        const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
        seen.add(relPosix);

        const prev = this.files.get(relPosix);
        if (prev && prev.sha256 === sha256) {
          unchanged += 1;
          continue;
        }

        const text = buf.toString('utf8');
        const language = detectLanguage(relPosix);
        const extracted =
          language === 'typescript' || language === 'javascript'
            ? extractJsTs(relPosix, text)
            : language === 'python'
              ? extractPython(relPosix, text)
              : { symbols: [], imports: [] };

        const indexed: IndexedFile = {
          relPath: relPosix,
          sha256,
          size: stat.size,
          mtimeMs: stat.mtimeMs,
          language,
          symbols: extracted.symbols,
          imports: extracted.imports,
          lineCount: text.length === 0 ? 0 : text.split(/\r?\n/).length,
        };

        this.files.set(relPosix, indexed);
        this.contents.set(relPosix, text);
        if (prev) updated += 1;
        else added += 1;
      }
    };

    walk(this.root, '', []);

    // Prune stale entries for deleted or newly-ignored files
    let removed = 0;
    for (const relPath of Array.from(this.files.keys())) {
      if (!seen.has(relPath)) {
        this.files.delete(relPath);
        this.contents.delete(relPath);
        removed += 1;
      }
    }

    this.rebuildDependencyGraph();
    this.lastSyncedAt = Date.now();

    let totalSymbols = 0;
    for (const file of this.files.values()) {
      totalSymbols += file.symbols.length;
    }

    return {
      root: this.root,
      totalFiles: this.files.size,
      added,
      updated,
      unchanged,
      removed,
      skipped,
      totalSymbols,
      durationMs: Date.now() - start,
    };
  }

  private rebuildDependencyGraph(): void {
    const knownFiles = new Set(this.files.keys());
    const reverse = new Map<string, Set<string>>();

    for (const file of this.files.values()) {
      for (const edge of file.imports) {
        edge.resolved = resolveImport(file.relPath, edge.specifier, file.language, knownFiles);
        if (edge.resolved && edge.resolved !== file.relPath) {
          let dependents = reverse.get(edge.resolved);
          if (!dependents) {
            dependents = new Set<string>();
            reverse.set(edge.resolved, dependents);
          }
          dependents.add(file.relPath);
        }
      }
    }

    this.reverseDeps = reverse;
  }

  getStats(): IndexStats {
    let symbolCount = 0;
    let edgeCount = 0;
    for (const file of this.files.values()) {
      symbolCount += file.symbols.length;
      edgeCount += file.imports.filter((e) => e.resolved !== null).length;
    }
    return {
      root: this.root,
      fileCount: this.files.size,
      symbolCount,
      edgeCount,
      lastSyncedAt: this.lastSyncedAt,
    };
  }

  getFile(relPath: string): IndexedFile | undefined {
    return this.files.get(normalizeRelPath(relPath));
  }

  listFiles(): IndexedFile[] {
    return Array.from(this.files.values()).sort((a, b) => a.relPath.localeCompare(b.relPath));
  }

  /** Returns top exported symbols across the workspace (useful for index summaries). */
  getTopSymbols(limit = 25): SymbolSearchResult[] {
    const all: SymbolSearchResult[] = [];
    for (const file of this.files.values()) {
      const dependentBoost = (this.reverseDeps.get(file.relPath)?.size ?? 0) * 5;
      for (const sym of file.symbols) {
        const score = (sym.exported ? 20 : 5) + dependentBoost;
        all.push({ ...sym, score, fileHash: file.sha256 });
      }
    }
    all.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file) || a.line - b.line);
    return all.slice(0, Math.max(0, limit));
  }

  /** Searches indexed symbols by name, signature, or file path, ranked by relevance. */
  searchSymbols(query: string, limit = 20): SymbolSearchResult[] {
    const trimmed = query.trim();
    if (!trimmed || limit <= 0) return [];
    const qLower = trimmed.toLowerCase();
    const qTokens = tokenize(trimmed);
    const results: SymbolSearchResult[] = [];

    for (const file of this.files.values()) {
      const pathLower = file.relPath.toLowerCase();
      for (const sym of file.symbols) {
        const nameLower = sym.name.toLowerCase();
        const sigLower = sym.signature.toLowerCase();
        const idParts = splitIdentifierParts(sym.name);
        let score = 0;

        if (sym.name === trimmed) {
          score = 100;
        } else if (nameLower === qLower) {
          score = 92;
        } else if (nameLower.startsWith(qLower)) {
          score = 78;
        } else if (nameLower.includes(qLower)) {
          score = 64;
        } else if (qTokens.length > 0) {
          let tokenHits = 0;
          for (const tok of qTokens) {
            if (idParts.includes(tok)) tokenHits += 2;
            else if (nameLower.includes(tok)) tokenHits += 1.5;
            else if (sigLower.includes(tok)) tokenHits += 0.8;
            else if (pathLower.includes(tok)) tokenHits += 0.5;
          }
          if (tokenHits > 0) {
            score = Math.min(60, Math.round((tokenHits / (qTokens.length * 2)) * 60));
          }
        }

        if (score > 0) {
          if (sym.exported) score += 5;
          results.push({ ...sym, score, fileHash: file.sha256 });
        }
      }
    }

    results.sort(
      (a, b) =>
        b.score - a.score ||
        a.name.localeCompare(b.name) ||
        a.file.localeCompare(b.file) ||
        a.line - b.line,
    );
    return results.slice(0, limit);
  }

  /** Finds files that import `relPath` (direct dependents by default, or transitive). */
  findDependents(relPath: string, options: { transitive?: boolean } = {}): string[] {
    const target = normalizeRelPath(relPath);
    if (!options.transitive) {
      return Array.from(this.reverseDeps.get(target) ?? []).sort();
    }
    const visited = new Set<string>();
    const queue = Array.from(this.reverseDeps.get(target) ?? []);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (visited.has(curr) || curr === target) continue;
      visited.add(curr);
      for (const next of this.reverseDeps.get(curr) ?? []) {
        if (!visited.has(next)) queue.push(next);
      }
    }
    return Array.from(visited).sort();
  }

  /** Finds resolved local files imported by `relPath`. */
  findDependencies(relPath: string): string[] {
    const file = this.files.get(normalizeRelPath(relPath));
    if (!file) return [];
    const deps = new Set<string>();
    for (const edge of file.imports) {
      if (edge.resolved) deps.add(edge.resolved);
    }
    return Array.from(deps).sort();
  }

  /**
   * Builds a relevance-ranked, character-budgeted context pack containing
   * scoped code snippets around matched symbols/lines along with SHA-256 file hashes.
   */
  buildContextPack(query: string, maxChars = 12_000): ContextPack {
    const trimmed = query.trim();
    const budget = Math.max(0, Math.floor(maxChars));
    if (!trimmed || budget === 0) {
      return {
        query: trimmed,
        root: this.root,
        maxChars: budget,
        totalChars: 0,
        truncated: false,
        snippets: [],
        fileHashes: {},
      };
    }

    const qLower = trimmed.toLowerCase();
    const qTokens = tokenize(trimmed);
    const symbolMatches = this.searchSymbols(trimmed, 50);

    interface FileCandidate {
      file: IndexedFile;
      score: number;
      focusLines: number[];
      matchedSymbols: string[];
    }

    const candidates = new Map<string, FileCandidate>();
    const ensureCandidate = (file: IndexedFile): FileCandidate => {
      let cand = candidates.get(file.relPath);
      if (!cand) {
        cand = { file, score: 0, focusLines: [], matchedSymbols: [] };
        candidates.set(file.relPath, cand);
      }
      return cand;
    };

    for (const match of symbolMatches) {
      const file = this.files.get(match.file);
      if (!file) continue;
      const cand = ensureCandidate(file);
      cand.score += match.score;
      cand.focusLines.push(match.line);
      if (!cand.matchedSymbols.includes(match.name)) {
        cand.matchedSymbols.push(match.name);
      }
    }

    for (const file of this.files.values()) {
      const content = this.contents.get(file.relPath);
      if (!content) continue;
      const lowerPath = file.relPath.toLowerCase();
      let pathScore = 0;
      if (lowerPath.includes(qLower)) pathScore += 40;
      for (const tok of qTokens) {
        if (lowerPath.includes(tok)) pathScore += 12;
      }

      const lines = content.split(/\r?\n/);
      const matchedLineNums: number[] = [];
      let contentScore = 0;

      for (let i = 0; i < lines.length; i += 1) {
        const lowerLine = lines[i].toLowerCase();
        if (lowerLine.includes(qLower)) {
          contentScore += 15;
          matchedLineNums.push(i + 1);
        } else if (qTokens.length > 0) {
          let hits = 0;
          for (const tok of qTokens) {
            if (lowerLine.includes(tok)) hits += 1;
          }
          if (hits > 0 && hits >= Math.ceil(qTokens.length / 2)) {
            contentScore += hits * 4;
            matchedLineNums.push(i + 1);
          }
        }
        if (matchedLineNums.length >= 10) break;
      }

      const totalExtra = pathScore + Math.min(contentScore, 60);
      if (totalExtra > 0) {
        const cand = ensureCandidate(file);
        cand.score += totalExtra;
        for (const ln of matchedLineNums.slice(0, 3)) {
          cand.focusLines.push(ln);
        }
      }
    }

    const ranked = Array.from(candidates.values()).sort(
      (a, b) => b.score - a.score || a.file.relPath.localeCompare(b.file.relPath),
    );

    const snippets: ContextSnippet[] = [];
    const fileHashes: Record<string, string> = {};
    let totalChars = 0;
    let truncated = false;

    for (const cand of ranked) {
      if (totalChars >= budget) {
        truncated = true;
        break;
      }
      const content = this.contents.get(cand.file.relPath);
      if (!content) continue;
      const lines = content.split(/\r?\n/);
      const focusLine = cand.focusLines.length > 0 ? Math.min(...cand.focusLines) : 1;
      const startLine = Math.max(1, focusLine - 4);
      const endLine = Math.min(lines.length, focusLine + 18);

      let snippetText = lines
        .slice(startLine - 1, endLine)
        .map((text, idx) => `${startLine + idx}: ${text}`)
        .join('\n');

      const remaining = budget - totalChars;
      if (snippetText.length > remaining) {
        if (remaining < 40 && snippets.length > 0) {
          truncated = true;
          break;
        }
        snippetText = snippetText.slice(0, remaining);
        truncated = true;
      }

      snippets.push({
        file: cand.file.relPath,
        hash: cand.file.sha256,
        startLine,
        endLine,
        score: cand.score,
        matchedSymbols: cand.matchedSymbols,
        snippet: snippetText,
      });
      fileHashes[cand.file.relPath] = cand.file.sha256;
      totalChars += snippetText.length;
    }

    return {
      query: trimmed,
      root: this.root,
      maxChars: budget,
      totalChars,
      truncated,
      snippets,
      fileHashes,
    };
  }
}
