export interface DiffRow {
  kind: 'same' | 'add' | 'remove' | 'gap';
  /** Line number in the new file, or in the old file for a removed line */
  line: number;
  text: string;
}

/** Turns a unified diff of one file into rows with line numbers. */
export function parseDiff(patch: string): DiffRow[] {
  const rows: DiffRow[] = [];
  let before = 0;
  let after = 0;
  let inHunk = false;
  for (const text of patch.split('\n')) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text);
    if (hunk) {
      const start = Number(hunk[2]);
      if (inHunk || start > 1) rows.push({ kind: 'gap', line: start, text: '' });
      before = Number(hunk[1]);
      after = start;
      inHunk = true;
    } else if (!inHunk) {
      continue;
    } else if (text[0] === '+') {
      rows.push({ kind: 'add', line: after++, text: text.slice(1) });
    } else if (text[0] === '-') {
      rows.push({ kind: 'remove', line: before++, text: text.slice(1) });
    } else if (text[0] === ' ') {
      rows.push({ kind: 'same', line: after++, text: text.slice(1) });
      before++;
    }
  }
  return rows;
}

/** Splits the output of `git diff` into its files. */
export function splitPatch(patch: string): Array<{ path: string; patch: string }> {
  return patch
    .split(/^(?=diff --git )/m)
    .filter(Boolean)
    .map((part) => ({ path: part.match(/^diff --git a\/(.+) b\//)?.[1] ?? 'File', patch: part }));
}

export function countChanges(patch: string): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const row of parseDiff(patch)) {
    if (row.kind === 'add') added++;
    else if (row.kind === 'remove') removed++;
  }
  return { added, removed };
}

export interface LineComment {
  id: string;
  path: string;
  line: number;
  side: 'add' | 'remove' | 'same';
  quote: string;
  text: string;
}

/** The message that the model receives for a set of review comments. */
export function describeComments(comments: LineComment[]): string {
  const items = comments.map((comment) => {
    const where = `${comment.path}, ${comment.side === 'remove' ? 'removed line' : 'line'} ${comment.line}`;
    return `${where}\n> ${comment.quote.trim() || '(empty line)'}\n${comment.text.trim()}`;
  });
  return `Please address ${comments.length === 1 ? 'this review comment' : 'these review comments'}:\n\n${items.join('\n\n')}`;
}
