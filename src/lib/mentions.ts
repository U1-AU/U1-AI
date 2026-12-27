/** The file name that is being typed after an @, up to the caret. */
export function wordAt(text: string, caret: number): { start: number; word: string } | undefined {
  if (caret < 0) return undefined;
  const match = /(?:^|\s)@([^\s@]*)$/.exec(text.slice(0, caret));
  return match ? { start: caret - match[1].length - 1, word: match[1] } : undefined;
}

/** Files whose name fits best come first, then files whose folder fits. */
export function findFiles(files: string[], word: string, limit = 8): string[] {
  const wanted = word.toLowerCase();
  const rank = (file: string) => {
    const path = file.toLowerCase();
    const name = path.slice(path.lastIndexOf('/') + 1);
    if (path === wanted) return -1; // It is already complete, so there is nothing to offer.
    if (name.startsWith(wanted)) return 0;
    if (name.includes(wanted)) return 1;
    return path.includes(wanted) ? 2 : -1;
  };
  return files
    .map((file) => ({ file, rank: rank(file) }))
    .filter((item) => item.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.file.length - b.file.length || a.file.localeCompare(b.file))
    .slice(0, limit)
    .map((item) => item.file);
}
