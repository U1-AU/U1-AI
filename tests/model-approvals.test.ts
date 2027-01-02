import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ModelApprovalCard } from '../src/components/ModelApprovalCard.tsx';
import { ModelApprovals } from '../src/lib/modelApprovals.ts';

test('model approvals stay scoped to exact model and chat or project', () => {
 const a = new ModelApprovals(); const c = { chat: 'chat-a', project: 'proj-a' };
 assert.equal(a.allows(c, 'model-a'), false);
 a.grant('once', c, 'model-a'); assert.equal(a.allows(c, 'model-a'), false);
 a.grant('chat', c, 'model-a'); assert.equal(a.allows(c, 'model-a'), true);
 assert.equal(a.allows({ chat: 'chat-b', project: 'proj-a' }, 'model-a'), false);
 assert.equal(a.allows(c, 'model-b'), false);
 a.grant('project', c, 'model-b'); assert.equal(a.allows({ chat: 'chat-b', project: 'proj-a' }, 'model-b'), true);
 assert.equal(a.allows({ chat: 'chat-b', project: 'proj-b' }, 'model-b'), false);
 a.clear(); assert.equal(a.allows(c, 'model-a'), false); assert.equal(a.allows(c, 'model-b'), false);
});
test('project grants persist locally while chat grants do not survive app reload', () => {
 const records = new Map<string,string>(); const storage = { getItem: (k:string) => records.get(k) ?? null, setItem: (k:string,v:string) => { records.set(k,v); }, removeItem: (k:string) => { records.delete(k); } };
 const c = {chat:'a', project:'p'}; const first = new ModelApprovals(storage);
 first.grant('chat', c, 'qwen:8b'); first.grant('project', c, 'qwen:14b');
 const second = new ModelApprovals(storage); assert.equal(second.allows(c,'qwen:8b'),false); assert.equal(second.allows(c,'qwen:14b'),true);
 second.clear(); assert.equal(new ModelApprovals(storage).allows(c,'qwen:14b'),false);
});

test('project approvals also scope to the exact attached workspace', () => {
 const a = new ModelApprovals(); a.grant('project', {chat:'a',project:'workspace:/test/project-one'}, 'qwen:8b');
 assert.equal(a.allows({chat:'b',project:'workspace:/test/project-one'},'qwen:8b'),true);
 assert.equal(a.allows({chat:'b',project:'workspace:/test/project-two'},'qwen:8b'),false);
});


test('the approval card shows the exact transition and scope choices, project only when a project exists', () => {
 const props = {before:'qwen:8b',after:'qwen:14b',reason:'coding',prompt:'Test this project',onDecision: () => {},onCancel: () => {}};
 const html = renderToStaticMarkup(createElement(ModelApprovalCard, {...props, project:'My project'}));
 for (const text of ['qwen:8b','qwen:14b','Approve once','Allow in this chat','Allow in this project','Keep current model','Cancel message']) assert.ok(html.includes(text));
 assert.doesNotMatch(renderToStaticMarkup(createElement(ModelApprovalCard, props)), /Allow in this project/);
});
