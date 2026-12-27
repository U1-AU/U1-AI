import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const data = mkdtempSync(join(tmpdir(), 'u1-changes-data-'));
process.env.AETHER_DATA_DIR = data;
const { commitFiles, getProjectChanges, revertFile } = await import('../server/changes.js');
const { applyFileWrite } = await import('../server/workspace.js');

function folder(t: { after: (fn: () => void) => void }) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'u1-changes-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  const write = (path: string, text: string) => writeFileSync(join(root, path), text);
  const init = () => {
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.com');
  };
  return { root, git, write, init };
}
const brief = (root: string) =>
  getProjectChanges(root).files.map(({ path, status, added, removed }) => [path, status, added, removed]);

test('lists tracked, staged and new files with line counts, and hides secrets', (t) => {
  const { root, git, write, init } = folder(t);
  init();
  write('a.txt', 'one\ntwo\n');
  write('gone.txt', 'bye\n');
  assert.equal(getProjectChanges(root).files.length, 2);
  git('add', '.');
  git('commit', '-qm', 'first');
  write('a.txt', 'one\n--- two\n');
  write('naïve "file".txt', 'x\n');
  write('.env', 'KEY=hunter2\n');
  writeFileSync(join(root, 'blob.bin'), Buffer.from([0, 1, 2]));
  git('add', 'a.txt', 'blob.bin');
  rmSync(join(root, 'gone.txt'));
  assert.deepEqual(brief(root).sort(), [
    ['.env', 'added', 0, 0],
    ['a.txt', 'modified', 1, 1],
    ['blob.bin', 'added', 0, 0],
    ['gone.txt', 'deleted', 0, 1],
    ['naïve "file".txt', 'added', 1, 0],
  ]);
  assert.doesNotMatch(JSON.stringify(getProjectChanges(root)), /hunter2/);

  // A folder inside the repository only shows its own files.
  mkdirSync(join(root, 'sub'));
  write('sub/in.txt', 'x\n');
  assert.deepEqual(brief(join(root, 'sub')), [['in.txt', 'added', 1, 0]]);
});

test('revert restores the last commit and removes new files', (t) => {
  const { root, git, write, init } = folder(t);
  init();
  write('a.txt', 'one\n');
  git('add', '.');
  git('commit', '-qm', 'first');
  write('a.txt', 'changed\n');
  write('new.txt', 'new\n');
  revertFile(root, 'a.txt');
  revertFile(root, 'new.txt');
  assert.equal(readFileSync(join(root, 'a.txt'), 'utf8'), 'one\n');
  assert.equal(existsSync(join(root, 'new.txt')), false);
  assert.throws(() => revertFile(root, '../outside.txt'), /escapes/);
});

test('commit takes the chosen files and leaves other staged work alone', async (t) => {
  const { root, git, write, init } = folder(t);
  init();
  write('a.txt', 'one\n');
  write('b.txt', 'one\n');
  git('add', '.');
  git('commit', '-qm', 'first');
  write('a.txt', 'two\n');
  write('b.txt', 'two\n');
  write('c[1].txt', 'new\n');
  git('add', 'b.txt');
  await commitFiles(root, '-m is text', ['a.txt', 'c[1].txt']);
  assert.equal(git('log', '-1', '--format=%s').trim(), '-m is text');
  assert.deepEqual(git('show', '--name-only', '--format=').trim().split('\n').sort(), ['a.txt', 'c[1].txt']);
  assert.equal(git('diff', '--cached', '--name-only').trim(), 'b.txt');
  await assert.rejects(commitFiles(root, 'again', ['a.txt']), /nothing|no changes/i);
});

test('outside Git, changes compare with the text before U1 touched a file', (t) => {
  const { root, write } = folder(t);
  write('a.txt', 'one\n');
  assert.equal(getProjectChanges(root).source, 'snapshots');
  applyFileWrite(root, 'a.txt', 'two\n');
  applyFileWrite(root, 'a.txt', 'three\n');
  applyFileWrite(root, 'new.txt', 'x\n');
  assert.deepEqual(brief(root).sort(), [['a.txt', 'modified', 1, 1], ['new.txt', 'added', 1, 0]]);
  revertFile(root, 'a.txt');
  assert.equal(readFileSync(join(root, 'a.txt'), 'utf8'), 'one\n');
  assert.throws(() => revertFile(root, 'other.txt'), /no earlier version/);
});

test.after(() => rmSync(data, { recursive: true, force: true }));

test('On a Mac without Apple’s tools, Git is not called, because that would open an install window', async () => {
  const { gitProgram } = await import('../server/git.js');
  assert.throws(() => gitProgram('darwin', () => false), /xcode-select --install/);
  assert.equal(gitProgram('darwin', (file) => file === '/opt/homebrew/bin/git'), '/opt/homebrew/bin/git');
  assert.notEqual(gitProgram('darwin', () => true), '/usr/bin/git');
});

test('The skyline groups files by the folder at the top', async () => {
  const { blocksOf } = await import('../src/components/code/ProjectSkyline.js');
  const file = (path: string, size: number) => ({ name: path, path, type: 'file' as const, size });
  const blocks = blocksOf([{ name: 'src', path: 'src', type: 'directory', children: [file('src/a.ts', 5), { name: 'deep', path: 'src/deep', type: 'directory', children: [file('src/deep/b.ts', 9)] }] }, { name: 'empty', path: 'empty', type: 'directory', children: [] }, file('README.md', 3)]);
  assert.deepEqual(blocks.map((block) => [block.folder, block.files.length]), [['src', 2], ['', 1]]);
});
