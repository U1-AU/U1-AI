import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Reads skills and commands in the format that Claude Code and Codex share. */

export interface SkillFile {
  /** What the person types after a slash, such as "review" or "db:migrate" */
  name: string;
  about: string;
  text: string;
  /** The folder of the skill, when other files belong to it */
  folder?: string;
  /** Its maker wants only the person to start it */
  byHand?: boolean;
  /** Only the model is meant to use it */
  hidden?: boolean;
}

const MAX_TEXT = 60_000;
const MAX_FOUND = 300;

/** The values between two lines of dashes at the top of a file, and the text below them. */
export function readFrontmatter(text: string): { field: (name: string) => string; body: string } {
  const match = text.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n?([\s\S]*)$/);
  return {
    field: (name) => {
      const found = match?.[1].match(new RegExp(`^${name}:[ \\t]*(.*(?:\\r?\\n[ \\t]+.*)*)`, 'm'))?.[1] ?? '';
      // A long value can start with | or > and go on over the next lines.
      return found.replace(/^[|>][+-]?[ \t]*\r?\n/, '').replace(/\s+/g, ' ').trim().replace(/^(["'])(.*)\1$/, '$2');
    },
    body: (match ? match[2] : text).trim(),
  };
}

/** A path inside `root`, or undefined when it is missing or a link leads out of it. */
export function inside(root: string, relative: string): string | undefined {
  try {
    const base = fs.realpathSync(root);
    const found = fs.realpathSync(path.resolve(base, relative));
    return found === base || found.startsWith(base + path.sep) ? found : undefined;
  } catch {
    return undefined;
  }
}

/** Files below a folder, without links and without anything very deep. */
export function filesBelow(folder: string, wanted: (name: string) => boolean, depth = 4): string[] {
  const found: string[] = [];
  const walk = (dir: string, left: number) => {
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (found.length >= MAX_FOUND) return;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory() && left > 0 && entry.name !== 'node_modules' && !entry.name.startsWith('.git')) walk(file, left - 1);
      else if (entry.isFile() && wanted(entry.name)) found.push(file);
    }
  };
  walk(folder, depth);
  return found;
}

const readSmall = (file: string): string | undefined => {
  try {
    return fs.statSync(file).size <= 400_000 ? fs.readFileSync(file, 'utf8') : undefined;
  } catch {
    return undefined;
  }
};

const nameFrom = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}:_.-]+/gu, '-').slice(0, 80);

/** One SKILL.md, or one command file. */
export function readSkillFile(file: string, name: string): SkillFile | undefined {
  const text = readSmall(file);
  if (text === undefined) return undefined;
  const { field, body } = readFrontmatter(text);
  if (!body) return undefined;
  const isSkill = path.basename(file) === 'SKILL.md';
  const folder = isSkill && fs.readdirSync(path.dirname(file)).length > 1 ? path.dirname(file) : undefined;
  return {
    name: nameFrom((isSkill && field('name')) || name),
    about: (field('description') || body.split('\n')[0].replace(/^#+\s*/, '')).slice(0, 1000),
    text: body.length > MAX_TEXT ? `${body.slice(0, MAX_TEXT)}\n[The rest was left out, because it is too long.]` : body,
    folder,
    byHand: field('disable-model-invocation') === 'true' || undefined,
    hidden: field('user-invocable') === 'false' || undefined,
  };
}

export const skillsBelow = (folder: string): SkillFile[] =>
  filesBelow(folder, (name) => name === 'SKILL.md').flatMap((file) => readSkillFile(file, path.basename(path.dirname(file))) ?? []);

/** commands/db/migrate.md becomes "db:migrate". */
export const commandsBelow = (folder: string): SkillFile[] =>
  filesBelow(folder, (name) => name.endsWith('.md') && name !== 'README.md').flatMap(
    (file) => readSkillFile(file, path.relative(folder, file).replace(/\.md$/, '').split(path.sep).join(':')) ?? [],
  );

const PLACES = [
  ['.claude/skills', skillsBelow],
  ['.agents/skills', skillsBelow],
  ['.codex/skills', skillsBelow],
  ['.claude/commands', commandsBelow],
  ['.codex/prompts', commandsBelow],
] as const;

/** The skills and commands that a project, or this person, keeps for Claude Code and Codex. The project's own come first. */
export function ownSkillFiles(project?: string | null, home = os.homedir()): SkillFile[] {
  const found = new Map<string, SkillFile>();
  for (const root of new Set([project, home])) {
    if (!root) continue;
    for (const [place, read] of PLACES) {
      const folder = inside(root, place);
      for (const skill of folder ? read(folder) : []) if (!found.has(skill.name)) found.set(skill.name, skill);
    }
  }
  return [...found.values()].slice(0, MAX_FOUND);
}
