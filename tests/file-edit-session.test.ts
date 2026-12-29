import { test } from 'node:test';
import assert from 'node:assert/strict';
import { approvedFileEdit, changeFileEdit, startFileEdit } from '../src/lib/fileEditSession.ts';

test('A file edit submits its original snapshot after concurrent workspace changes', () => {
  const before = startFileEdit('before');
  const edited = changeFileEdit(before, 'my edit');
  const newWorkspaceContent = 'agent edit';
  assert.equal(before.content, 'before');
  assert.notEqual(edited.original, newWorkspaceContent);
  assert.deepEqual(approvedFileEdit('/project', 'file.txt', edited), {
    root: '/project', path: 'file.txt', original: 'before', content: 'my edit', approved: true,
  });
});

test('Line-ending normalization follows the reviewed snapshot and avoids duplicate carriage returns', () => {
  const initial = startFileEdit('a\r\nb');
  assert.deepEqual(changeFileEdit(initial, 'a\nb\r\nc'), { original: 'a\r\nb', content: 'a\r\nb\r\nc' });
});
