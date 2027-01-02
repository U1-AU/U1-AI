import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { applyFileWrite, readWorkspaceFile, resolveSafePath, listWorkspaceTree, searchWorkspaceFiles } from '../server/workspace.js';

test('workspace lookup enforces protected paths on the real target and on missing-file ancestors', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'u1-protected-paths-')));
  const out = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'u1-protected-out-')));
  try {
    for (const dir of ['src', '.aws', '.git']) fs.mkdirSync(path.join(root, dir));
    fs.writeFileSync(path.join(root, '.env'), 'fictional');
    fs.writeFileSync(path.join(root, '.git', 'config'), 'fictional');
    fs.writeFileSync(path.join(root, '.aws', 'notes.txt'), 'fictional');
    fs.writeFileSync(path.join(root, 'src', 'notes.txt'), 'ordinary');
    fs.symlinkSync('.env', path.join(root, 'readme.txt'));
    fs.symlinkSync('.git/config', path.join(root, 'settings.txt'));
    fs.symlinkSync('.aws', path.join(root, 'resources'));
    fs.symlinkSync('.git', path.join(root, 'repo'));
    fs.symlinkSync(path.join(out, 'new.txt'), path.join(root, 'dangling.txt'));
    fs.symlinkSync(path.join(out, 'missing'), path.join(root, 'dangling-dir'));
    fs.symlinkSync('src', path.join(root, 'source'));
    fs.linkSync(path.join(root, '.env'), path.join(root, 'hardlink.txt'));
    for (const rel of ['readme.txt', 'settings.txt', 'resources/notes.txt', 'resources/new.txt', 'repo/new.txt', 'dangling.txt', 'dangling-dir/new.txt', 'hardlink.txt']) {
      assert.throws(() => resolveSafePath(root, rel, { allowMissing:true }), undefined, rel);
    }
    assert.throws(() => readWorkspaceFile(root, 'readme.txt'));
    assert.throws(() => applyFileWrite(root, 'dangling.txt', 'must not escape'));
    assert.equal(fs.existsSync(path.join(out, 'new.txt')), false);
    assert.equal(resolveSafePath(root, 'source/notes.txt').relPath, path.join('src','notes.txt'));
    assert.equal(resolveSafePath(root, 'source/new.txt', {allowMissing:true}).absPath, path.join(root,'src','new.txt'));
    assert.ok(!listWorkspaceTree(root).some(node => node.name === '.aws'));
    assert.deepEqual(searchWorkspaceFiles(root, 'fictional').matches, []);
  } finally { fs.rmSync(root, {recursive:true,force:true}); fs.rmSync(out, {recursive:true,force:true}); }
});
