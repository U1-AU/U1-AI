import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { MaintenanceCleaner } from '../server/maintenanceCleaner.js';

const REPORT = 'first-launch-benchmark.json';
function fixture(t: TestContext) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'u1-cleanup-')));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  fs.chmodSync(dir, 0o700);
  const report = path.join(dir, REPORT);
  const content = '{"test":"synthetic benchmark"}\n';
  fs.writeFileSync(report, content, {mode: 0o600});
  const temporary = (text = content, stale = true) => {
    const f = path.join(dir, `${REPORT}.${randomUUID()}.tmp`);
    fs.writeFileSync(f, text, {mode: 0o600});
    if (stale) { const old = new Date(Date.now() - 172800000); fs.utimesSync(f, old, old); }
    return f;
  };
  return {dir, report, content, temporary};
}

test('only stale byte-identical regular staging files qualify and explicit current approval removes them', (t) => {
  const {dir, report, temporary} = fixture(t);
  const stale = temporary();
  const fresh = temporary(undefined, false);
  const other = temporary('different content');
  const backup = path.join(dir, 'backup.json'); fs.writeFileSync(backup, 'keep');
  const cleaner = new MaintenanceCleaner(dir, () => true);
  const plan = cleaner.preview();
  assert.equal(plan.files, 1);
  assert.ok(plan.id);
  assert.throws(() => cleaner.apply(plan.id!, false), /confirm/i);
  assert.ok(fs.existsSync(stale));
  assert.deepEqual(cleaner.apply(plan.id!, true), {removed: 1, bytes: fs.statSync(report).size, skipped: 0});
  assert.equal(fs.existsSync(stale), false);
  for (const retained of [report,fresh,other,backup]) assert.ok(fs.existsSync(retained));
  assert.throws(() => cleaner.apply(plan.id!,true), /confirm/i);
});

test('refuses hardlinks, symlinks, changed files and a changed canonical report', (t) => {
  const {dir, report, temporary, content} = fixture(t);
  const stale = temporary();
  const hard = path.join(dir, `${REPORT}.${randomUUID()}.tmp`);
  fs.linkSync(report,hard);
  const cleaner = new MaintenanceCleaner(dir,()=>true);
  assert.equal(cleaner.preview().files, 0);
  fs.unlinkSync(hard);
  const target = temporary(); fs.linkSync(target,hard);
  if (process.platform !== 'win32') {
    const sym = path.join(dir,`${REPORT}.${randomUUID()}.tmp`); fs.symlinkSync(stale,sym);
  }
  const plan = cleaner.preview();
  assert.equal(plan.files,1);
  fs.writeFileSync(stale, 'changed');
  assert.deepEqual(cleaner.apply(plan.id!,true),{removed:0,bytes:0,skipped:1});
  assert.ok(fs.existsSync(stale)); assert.ok(fs.existsSync(hard)); assert.ok(fs.existsSync(target));
  const next = temporary(content);
  const plan2 = cleaner.preview();
  fs.writeFileSync(report,'changed canonical');
  assert.throws(()=>cleaner.apply(plan2.id!,true),/report changed/i);
  assert.ok(fs.existsSync(next));
});

test('expired and unvalidated plans never delete files', (t) => {
  const {dir,temporary} = fixture(t); const stale = temporary();
  let now = Date.now();
  const cleaner = new MaintenanceCleaner(dir,()=>true,()=>now);
  const plan = cleaner.preview();
  now += 5 * 60000;
  assert.throws(()=>cleaner.apply(plan.id!,true),/confirm/i);
  assert.ok(fs.existsSync(stale));
  assert.equal(new MaintenanceCleaner(dir,()=>false).preview().files,0);
});

test('replacing the profile with a different directory after preview fails closed', (t) => {
  const {dir, report, temporary} = fixture(t);
  const file = temporary();
  const cleaner = new MaintenanceCleaner(dir,()=>true);
  const plan = cleaner.preview();
  const oldDir = dir + '-old';
  fs.renameSync(dir, oldDir);
  t.after(() => fs.rmSync(oldDir, {recursive:true,force:true}));
  fs.mkdirSync(dir, {mode:0o700});
  fs.copyFileSync(path.join(oldDir, path.basename(report)), report);
  fs.copyFileSync(path.join(oldDir, path.basename(file)), file);
  assert.throws(()=>cleaner.apply(plan.id!,true), /directory changed/i);
  assert.ok(fs.existsSync(file));
  assert.ok(fs.existsSync(path.join(oldDir,path.basename(file))));
});


test('an aliased ancestor is refused, but the same newly created private fixture works at its canonical path', {skip:process.platform==='win32'}, (t) => {
  const {dir,temporary} = fixture(t);
  const stale = temporary();
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'u1-cleaner-alias-')));
  t.after(()=>fs.rmSync(parent,{recursive:true,force:true}));
  const alias = path.join(parent,'ancestor');
  fs.symlinkSync(path.dirname(dir),alias,'dir');
  const aliased = path.join(alias,path.basename(dir));
  assert.notEqual(aliased,fs.realpathSync(aliased));
  assert.throws(()=>new MaintenanceCleaner(aliased,()=>true).preview(), /not a verified local directory/i);
  assert.ok(fs.existsSync(stale));
  const canonical = fs.realpathSync(aliased);
  const cleaner = new MaintenanceCleaner(canonical,()=>true);
  const plan = cleaner.preview();
  assert.equal(plan.files,1);
  assert.equal(cleaner.apply(plan.id!,true).removed,1);
  assert.equal(fs.existsSync(stale),false);
});
