import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'u1-upkeep-')));
const online = path.join(home, 'online');
const mine = path.join(home, 'mine');
process.env.AETHER_DATA_DIR = path.join(home, 'data');
process.env.HOME = home;
after(() => fs.rmSync(home, { recursive: true, force: true }));

const git = (cwd: string, ...args: string[]) =>
  execFileSync('/usr/bin/git', ['-c', 'user.name=Test', '-c', 'user.email=test@localhost', '-c', 'protocol.file.allow=always', ...args], { cwd, encoding: 'utf8' }).trim();
const put = (folder: string, file: string, text: string) => fs.writeFileSync(path.join(folder, file), text);
const commit = (folder: string, message: string) => (git(folder, 'add', '-A'), git(folder, 'commit', '-qm', message));

// A small project that stands in for U1. Its test passes while the file "broken" is missing.
fs.mkdirSync(online);
git(online, 'init', '-qb', 'main');
put(online, '.gitignore', 'node_modules/\ndist/\n');
put(online, 'package.json', JSON.stringify({ name: 'u1-ai', version: '1.0.0', scripts: { typecheck: 'node -e 0', test: 'test ! -f broken', build: 'mkdir -p dist && echo built > dist/app' } }));
put(online, 'package-lock.json', JSON.stringify({ name: 'u1-ai', version: '1.0.0', lockfileVersion: 3, packages: { '': { name: 'u1-ai', version: '1.0.0' } } }));
fs.copyFileSync('apply-update.sh', path.join(online, 'apply-update.sh'));
put(online, 'page.txt', 'one\n');
commit(online, 'First version');
git(home, 'clone', '-q', online, mine);

const { store } = await import('../server/store.js');
store.getProjectRoot = () => mine;
const upkeep = await import('../server/upkeep.js');
const now = (id: string) => upkeep.report().changes.find((item) => item.id === id)!;
async function until(id: string, ...states: string[]) {
  for (let i = 0; i < 300; i++) {
    if (states.includes(now(id).state)) return now(id);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Still ${now(id).state}: ${now(id).step}`);
}

test('an update is tested in a copy, and only installed when asked', async () => {
  const before = git(mine, 'rev-parse', 'HEAD');
  put(online, 'page.txt', 'two\n');
  commit(online, 'Change the page');
  // The address of a folder is not a website, so fetch it the way the check does.
  git(mine, 'fetch', '-q', 'origin');

  const { id } = upkeep.prepare('update');
  assert.throws(() => upkeep.prepare('check'), /already testing/);
  const ready = await until(id, 'ready', 'failed');
  assert.equal(ready.state, 'ready', ready.log ?? ready.problem);
  assert.deepEqual([ready.files, ready.added, ready.removed], [1, 1, 1]);
  assert.match(upkeep.notice()!.text, /ready to install/);
  assert.match(upkeep.patchOf(id), /\+two/);
  assert.equal(git(mine, 'rev-parse', 'HEAD'), before, 'testing must not touch the project');
  assert.equal(fs.readFileSync(path.join(mine, 'page.txt'), 'utf8'), 'one\n');

  // An edit after the tests takes the permission away.
  put(ready.folder, 'page.txt', 'something else\n');
  assert.throws(() => upkeep.install(id), /edited after its tests/);
  git(ready.folder, 'checkout', '-q', '--', 'page.txt');
  await upkeep.test(id);

  upkeep.install(id);
  const done = await until(id, 'installed', 'failed');
  assert.equal(done.state, 'installed', done.log ?? done.problem);
  assert.equal(fs.readFileSync(path.join(mine, 'page.txt'), 'utf8'), 'two\n');
  assert.ok(fs.existsSync(path.join(mine, 'dist', 'app')));
  assert.ok(!fs.existsSync(ready.folder), 'the copy is removed afterwards');
});

test('an improvement that breaks a test cannot be installed', async () => {
  const { id, folder, state } = upkeep.prepare('improve', 'Make it better');
  assert.equal(state, 'draft');
  await upkeep.test(id);
  assert.match(now(id).problem!, /Nothing has been changed/);

  put(folder, 'broken', '');
  put(folder, 'apply-update.sh', '# changed\n');
  assert.match(upkeep.patchOf(id), /# changed/);
  await upkeep.test(id);
  assert.equal(now(id).state, 'failed');
  assert.match(now(id).problem!, /Running every test failed/);
  assert.deepEqual(now(id).sensitive, ['apply-update.sh']);
  assert.throws(() => upkeep.install(id), /passed every test/);

  upkeep.discard(id);
  assert.ok(!fs.existsSync(folder));
  assert.equal(git(mine, 'branch', '--list', 'u1/*'), '');
});

test('an update that does not fit the project changes nothing', async () => {
  put(online, 'page.txt', 'theirs\n');
  commit(online, 'Their page');
  put(mine, 'page.txt', 'mine\n');
  assert.throws(() => upkeep.prepare('update'), /not saved in Git/);
  commit(mine, 'My page');
  git(mine, 'fetch', '-q', 'origin');
  const { id } = upkeep.prepare('update');
  const failed = await until(id, 'ready', 'failed');
  assert.match(failed.problem!, /both changed page\.txt/);
  upkeep.discard(id);
});

test('a failed installation restores source and preserves the previous build', async () => {
  const before = git(mine, 'rev-parse', 'HEAD');
  // Build a known baseline rather than relying on another test's output.
  execFileSync('npm', ['run', 'build'], { cwd: mine, stdio: 'pipe' });
  const previousBuild = fs.readFileSync(path.join(mine, 'dist', 'app'));
  const { id, folder } = upkeep.prepare('improve', 'Change the build');
  // Passes in the copy, and fails in the project itself.
  put(folder, 'package.json', fs.readFileSync(path.join(folder, 'package.json'), 'utf8').replace('mkdir -p dist', 'case $PWD in *.u1-*) ;; *) exit 3;; esac; mkdir -p dist'));
  await upkeep.test(id);
  assert.equal(now(id).state, 'ready', now(id).log);
  // Another program can hold Git's lock for a moment. The installation waits for it.
  const lock = path.join(mine, '.git', 'index.lock');
  fs.writeFileSync(lock, '');
  setTimeout(() => fs.rmSync(lock), 1500);
  upkeep.install(id);
  const failed = await until(id, 'installed', 'failed');
  assert.equal(failed.state, 'failed');
  assert.match(failed.problem!, /restored the prior source and preserved the prior app/);
  assert.deepEqual(fs.readFileSync(path.join(mine, 'dist', 'app')), previousBuild, 'rollback must retain the previous build');
  assert.equal(git(mine, 'rev-parse', 'HEAD'), before);
  assert.equal(git(mine, 'status', '--porcelain'), '');
});

test('the answer of npm audit is read, with the cause of each problem', () => {
  const answer = {
    vulnerabilities: {
      uses: { severity: 'high', via: ['bad'], fixAvailable: true },
      bad: { severity: 'high', via: [{ title: 'Reads any file', url: 'https://github.com/advisories/GHSA-x' }], fixAvailable: true },
      old: { severity: 'critical', via: [{ title: 'Runs code' }], fixAvailable: { isSemVerMajor: true } },
    },
  };
  assert.deepEqual(upkeep.readAudit(JSON.stringify(answer)), [
    { name: 'old', severity: 'critical', title: 'Runs code', url: undefined, fixable: false },
    { name: 'bad', severity: 'high', title: 'Reads any file', url: 'https://github.com/advisories/GHSA-x', fixable: true },
  ]);
  assert.throws(() => upkeep.readAudit('{"error":{"summary":"offline"}}'), /offline/);
});

test('an encrypted profile only accepts updates that declare the supported chat format', () => {
  assert.throws(() => upkeep.requireChatStorageSupport(true, '{}'), /cannot open encrypted chats/);
  assert.throws(() => upkeep.requireChatStorageSupport(true, '{"u1ChatStorageFormat":2}'), /cannot open encrypted chats/);
  assert.doesNotThrow(() => upkeep.requireChatStorageSupport(true, '{"u1ChatStorageFormat":1}'));
  assert.doesNotThrow(() => upkeep.requireChatStorageSupport(false, '{}'));
});
