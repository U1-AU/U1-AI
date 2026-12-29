import { test } from 'node:test';
import assert from 'node:assert/strict';
import { approvalWorkspaceMatches, canRememberConnector, orderApprovalDecisions, successfulApproval } from '../shared/approvalPolicy.js';
import { connectorScopeDigest, connectorScopeMatches, connectorTarget } from '../server/approvalScope.js';
import { pluginScopeSummary, pluginSearchFields } from '../shared/pluginScopes.js';
import type { McpServerConfig, ToolCallRecord } from '../shared/types.js';
import type { InstalledPlugin } from '../shared/plugins.js';

const call = (id: string, patch: Partial<ToolCallRecord> = {}): ToolCallRecord => ({
  id, messageId: 'message', conversationId: 'chat', name: 'write_file', args: {}, status: 'pending_approval', requiresApproval: true, riskLevel: 'modify', summary: id, createdAt: 1, cwd: '/project', ...patch,
});
const approve = (id: string) => ({ id, approved: true });

test('proposal order wins over both reversed pending storage and client order', () => {
  const proposed = [call('a'), call('b'), call('c')];
  const ordered = orderApprovalDecisions([approve('c'), approve('a'), approve('b')], [...proposed].reverse(), proposed);
  assert.ok(ordered.ok);
  assert.deepEqual(ordered.decisions.map(d => d.id), ['a', 'b', 'c']);
});

test('duplicates, cross-conversation actions and skipping earlier approvals are denied', () => {
  const proposed = [call('a'), call('b')];
  const pending = [...proposed, call('other', { conversationId: 'other-chat' })];
  for (const [decisions, status] of [
    [[approve('a'), approve('a')], 400],
    [[approve('a'), approve('other')], 404],
    [[approve('b')], 409],
    [[{ id: 'a', approved: false, always: true }], 400],
  ] as const) {
    const result = orderApprovalDecisions([...decisions], pending, proposed);
    assert.ok(!result.ok);
    assert.equal(result.status, status);
  }
  assert.ok(orderApprovalDecisions([{ id: 'b', approved: false }], pending, proposed).ok);
});

test('workspace tools require the reviewed root, but web search does not require a workspace', () => {
  assert.ok(approvalWorkspaceMatches(call('a'), '/project'));
  assert.ok(!approvalWorkspaceMatches(call('a'), '/different'));
  assert.ok(!approvalWorkspaceMatches(call('a', { cwd: undefined }), '/project'));
  assert.ok(approvalWorkspaceMatches(call('a', { name: 'web_search' }), null));
});

test('connector scope is bound to configuration and never displays URL credentials', () => {
  const server: McpServerConfig = { id: 'server', name: 'Connector', url: 'https://user:secret@example.com/api?token=secret', enabled: true, createdAt: 1 };
  const approved = call('a', { name: 'mcp_call', args: { serverId: 'server', toolName: 'send' }, connectorScopeDigest: connectorScopeDigest(server), connectorTarget: connectorTarget(server) });
  assert.equal(approved.connectorTarget, 'https://example.com');
  assert.ok(connectorScopeMatches(approved, server));
  assert.ok(!connectorScopeMatches(approved, { ...server, enabled: false }));
  assert.ok(!connectorScopeMatches(approved, { ...server, url: 'https://example.com/other' }));
  assert.ok(!connectorScopeMatches({ ...approved, connectorScopeDigest: undefined }, server));
  assert.ok(canRememberConnector(approved));
  assert.ok(!canRememberConnector({ ...approved, riskReasons: ['Outside project'] }));
});

test('durable permissions require successful, non-aborted action and finished command', () => {
  assert.ok(!successfulApproval(call('a', { status: 'failed' })));
  assert.ok(!successfulApproval(call('a', { status: 'rejected' })));
  assert.ok(!successfulApproval(call('a', { status: 'completed' }), true));
  assert.ok(!successfulApproval(call('a', { name: 'run_command', status: 'completed' })));
  assert.ok(!successfulApproval(call('a', { name: 'run_command', status: 'completed', exitCode: 1 })));
  assert.ok(successfulApproval(call('a', { name: 'run_command', status: 'completed', exitCode: 0 })));
});

test('plugin search includes scope and hook names without indexing URL secrets or hook command arguments', () => {
  const plugin: InstalledPlugin = {
    id: 'x', name: 'x', title: 'X', about: '', from: '', madeFor: 'both', enabled: true, hooksOn: false, installedAt: 1,
    skills: [], commands: [], agents: [], unused: [],
    hooks: [{ event: 'PreToolUse', matcher: 'Write', command: 'secret-command' }],
    connectors: [{ name: 'External', about: '', target: 'https://example.com/api?token=secret-token', added: true }],
  };
  const fields = pluginSearchFields(plugin).join(' ');
  assert.match(fields, /PreToolUse/);
  assert.match(fields, /remote connector https:\/\/example\.com/);
  assert.doesNotMatch(fields, /secret-token|secret-command/);
  assert.match(pluginScopeSummary(plugin), /1 hooks \(off\)/);
});
