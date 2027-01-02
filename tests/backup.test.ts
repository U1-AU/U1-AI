import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

const ID = '11111111-2222-4333-8444-555555555555';

/** Runs code in a U1 of its own, which ends afterwards, as quitting the app does. */
async function u1(data: string, code: string) {
  const script = `
    const { store } = await import('./server/store.ts');
    const { makeBackup, stageBackup, stageUndo, backupState } = await import('./server/backup.ts');
    const { readFileSync, writeFileSync } = await import('node:fs');
    const chat = (title) => store.saveConversation({ id: title, title, model: 'x', createdAt: 1, updatedAt: 1, messages: [{ id: title, role: 'user', content: title, createdAt: 1 }] });
    const titles = () => store.listConversations().map((item) => item.title).sort();
    const main = async () => { ${code} };
    const result = await main();
    store.flush();
    console.log('RESULT' + JSON.stringify(result ?? null));`;
  const { stdout } = await promisify(execFile)(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], { env: { ...process.env, AETHER_DATA_DIR: data } });
  return JSON.parse(stdout.slice(stdout.indexOf('RESULT') + 6));
}

test('A backup goes to another computer and back, and can be undone', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'u1-backup-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const [first, second, file] = [join(root, 'a'), join(root, 'b'), join(root, 'x.u1backup')];

  mkdirSync(join(first, 'images'), { recursive: true });
  writeFileSync(join(first, 'images', `${ID}.image`), 'picture');
  writeFileSync(join(first, 'keys.json'), '{"openai":"sk-secret"}');
  writeFileSync(join(first, 'door.key'), 'secret');
  await u1(first, `chat('Old chat'); store.updateSettings({ wakeWord: true, monthlyLimit: 7 }); writeFileSync('${file}', await makeBackup({ password: 'pässword' }));`);
  const locked = readFileSync(file);
  assert.ok(locked.subarray(0, 'U1-BACKUP-LOCKED-1'.length).equals(Buffer.from('U1-BACKUP-LOCKED-1')));
  assert.ok(!locked.includes('Old chat'));

  await u1(second, `chat('Newer chat');`);
  const staged = await u1(second, `
    const file = readFileSync('${file}'); const errors = [];
    for (const key of [undefined, 'wrong']) await stageBackup(file, key).catch((error) => errors.push(error.message));
    const before = backupState();
    await stageBackup(file, 'pässword');
    await stageBackup(file, 'pässword').catch((error) => errors.push(error.message));
    return { errors, before, after: backupState(), now: titles() };`);
  assert.match(staged.errors[0], /is locked/);
  assert.match(staged.errors[1], /not the password/);
  assert.match(staged.errors[2], /Cancel the pending backup restore/);
  assert.deepEqual(staged.before, {});
  assert.ok(staged.after.waiting);
  assert.deepEqual(staged.now, ['Newer chat']);

  // The next start uses it. Whatever listens is off again, and no keys came along.
  const next = await u1(second, `return { titles: titles(), limit: store.getSettings().monthlyLimit, wake: store.getSettings().wakeWord, state: backupState() }`);
  assert.deepEqual([next.titles, next.limit, next.wake], [['Old chat'], 7, false]);
  assert.ok(next.state.before && !next.state.waiting);
  assert.equal(readFileSync(join(second, 'images', `${ID}.image`), 'utf8'), 'picture');
  assert.ok(!existsSync(join(second, 'keys.json')) && !existsSync(join(second, 'restore-next')));

  await u1(second, `chat('Added later'); stageUndo();`);
  assert.deepEqual(await u1(second, `return titles()`), ['Newer chat']);
  await u1(second, `stageUndo();`);
  assert.deepEqual(await u1(second, `return titles()`), ['Added later', 'Old chat']);
});

test('A restore that is cut off goes on at the next start', async (t) => {
  const data = mkdtempSync(join(tmpdir(), 'u1-cut-'));
  t.after(() => rmSync(data, { recursive: true, force: true }));
  const { applyRestore } = await import('../server/restore.ts');
  for (const folder of ['restore-next', 'before-restore']) mkdirSync(join(data, folder));
  // state.json was already swapped, chats.sqlite was not.
  writeFileSync(join(data, 'state.json'), 'new');
  writeFileSync(join(data, 'before-restore', 'state.json'), 'old');
  writeFileSync(join(data, 'chats.sqlite'), 'old');
  writeFileSync(join(data, 'cards.json'), 'old');
  writeFileSync(join(data, 'restore-next', 'chats.sqlite'), 'new');
  const staged = { madeAt: 1, stagedAt: Date.now(), pid: process.ppid, files: ['state.json', 'chats.sqlite'], begun: true };
  writeFileSync(join(data, 'restore-next', 'restore.json'), JSON.stringify(staged));
  // The U1 that prepared it still runs, so nothing moves.
  assert.equal(applyRestore(data), false);
  assert.equal(readFileSync(join(data, 'chats.sqlite'), 'utf8'), 'old');
  writeFileSync(join(data, 'restore-next', 'restore.json'), JSON.stringify({ ...staged, pid: process.pid }));
  assert.equal(applyRestore(data), true);
  for (const name of ['state.json', 'chats.sqlite']) {
    assert.equal(readFileSync(join(data, name), 'utf8'), 'new');
    assert.equal(readFileSync(join(data, 'before-restore', name), 'utf8'), 'old');
  }
  assert.ok(!existsSync(join(data, 'cards.json')));
});

test('Only what belongs in a backup is taken from it', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'u1-odd-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const data = join(root, 'data');
  await u1(data, `chat('Mine'); writeFileSync('${root}/good', await makeBackup({ allowUnencrypted: true }));`);
  const good = unzipSync(readFileSync(join(root, 'good')));
  assert.ok(strFromU8(good['state.json']).includes('settings'));
  const write = (name: string, files: Record<string, Uint8Array>) => writeFileSync(join(root, name), zipSync(files));
  write('extra', { ...good, '../escaped': strToU8('x'), 'keys.json': strToU8('{}'), 'images/../../y.json': strToU8('{}') });
  write('broken', { ...good, 'chats.sqlite': strToU8('not a database') });
  write('empty', {});
  writeFileSync(join(root, 'text'), 'hello');
  const result = await u1(data, `
    const errors = [];
    for (const name of ['broken', 'empty', 'text']) await stageBackup(readFileSync('${root}/' + name)).catch((error) => errors.push(error.message));
    return { errors, files: (await stageBackup(readFileSync('${root}/extra'))).files };`);
  assert.equal(result.errors.length, 3);
  for (const message of result.errors) assert.match(message, /not a backup of U1 AI/);
  assert.deepEqual(result.files.filter((name: string) => !['state.json', 'chats.sqlite', 'images'].includes(name)), []);
  assert.ok(!existsSync(join(data, 'escaped')) && !existsSync(join(data, 'restore-next', 'keys.json')));
});

test('portable chat archives restore without the source Keychain', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'u1-portable-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = join(root, 'source');
  const destination = join(root, 'destination');
  const file = join(root, 'portable.u1backup');
  await u1(source, `
    Object.defineProperty(store, 'chatsEncrypted', { value: true });
    chat('Portable demo');
    const passwordRequired = await makeBackup({ allowUnencrypted: true }).then(() => false, () => true);
    if (!passwordRequired) throw new Error('Portable chat export needs encryption');
    writeFileSync('${file}', await makeBackup({ password: 'portable test password' }));
  `);
  assert.ok(!readFileSync(file).includes('Portable demo'));
  await u1(destination, `await stageBackup(readFileSync('${file}'), 'portable test password');`);
  assert.equal(existsSync(join(destination, 'restore-next', 'chats.json')), false);
  assert.deepEqual(await u1(destination, 'return titles();'), ['Portable demo']);
});

test('Backup export rejects missing consent before producing a file', async (t) => {
  const data = mkdtempSync(join(tmpdir(), 'u1-consent-'));
  t.after(() => rmSync(data, { recursive: true, force: true }));
  const results = await u1(data, `
    chat('Preserve me');
    const errors = [];
    for (const options of [undefined, {}, {password: ''}, {allowUnencrypted: false}, {allowUnencrypted: 'true'}, {password: 'secret', allowUnencrypted: true}]) {
      await makeBackup(options).catch(error => errors.push(error.name + ':' + error.message));
    }
    return {errors, titles: titles()};
  `);
  assert.equal(results.errors.length, 6);
  assert.deepEqual(results.titles, ['Preserve me']);
});

test('portable restore never transfers a local API credential or activates historical scheduled work', async (t) => {
  const root=mkdtempSync(join(tmpdir(),'u1-backup-schedule-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const source=join(root,'source'), target=join(root,'target'), file=join(root,'backup');
  const key='fixture-do-not-export';
  await u1(source, `
    const {DatabaseSync}=await import('node:sqlite');
    store.updateSettings({localApiKey:${JSON.stringify(key)},morningSummary:true});
    const db=new DatabaseSync('${join(source,'studio.sqlite')}');
    db.exec('CREATE TABLE tasks(id TEXT PRIMARY KEY, definition TEXT NOT NULL)');
    db.prepare('INSERT INTO tasks VALUES (?,?)').run('fixture', JSON.stringify({id:'fixture',name:'Historical work',enabled:true,nextRun:1,prompt:'fixture',model:'local',repeat:'daily'}));db.close();
    writeFileSync('${file}',await makeBackup({allowUnencrypted:true}));
  `);
  const files=unzipSync(readFileSync(file));
  assert.ok(!strFromU8(files['state.json']).includes(key));
  await u1(target,`await stageBackup(readFileSync('${file}'));`);
  const restored=await u1(target,`
    const {DatabaseSync}=await import('node:sqlite');
    const db=new DatabaseSync('${join(target,'studio.sqlite')}');
    const task=JSON.parse(db.prepare('SELECT definition FROM tasks').get().definition);db.close();
    return {key:store.getSettings().localApiKey,briefing:store.getSettings().morningSummary,enabled:task.enabled,id:task.id};
  `);
  assert.deepEqual(restored,{key:'',briefing:false,enabled:false,id:'fixture'});
});
