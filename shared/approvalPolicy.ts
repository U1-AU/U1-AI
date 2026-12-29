import type { ToolCallRecord } from './types.js';

export interface ApprovalDecision {
  id: string;
  approved: boolean;
  always?: boolean;
}

/** The message, not the reverse-chronological pending queue or client, defines proposal order. */
export function orderApprovalDecisions(
  decisions: ApprovalDecision[],
  pending: ToolCallRecord[],
  proposed: ToolCallRecord[],
): { ok: true; decisions: ApprovalDecision[]; group: ToolCallRecord[] } | { ok: false; status: 400 | 404 | 409; error: string } {
  if (!decisions.length || new Set(decisions.map(d => d.id)).size !== decisions.length || decisions.some(d => d.always && !d.approved)) {
    return { ok: false, status: 400, error: 'Invalid or duplicate approval decision.' };
  }
  const first = pending.find(p => p.id === decisions[0].id);
  const group = proposed.filter(p => p.conversationId === first?.conversationId && p.messageId === first?.messageId && pending.some(item => item.id === p.id && item.conversationId === p.conversationId && item.messageId === p.messageId && item.status === 'pending_approval'));
  const chosen = new Map(decisions.map(d => [d.id, d]));
  if (decisions.some(d => !group.some(p => p.id === d.id))) {
    return { ok: false, status: 404, error: 'Pending approval not found or already resolved.' };
  }
  let earlierWaiting = false;
  for (const call of group) {
    const decision = chosen.get(call.id);
    if (!decision) earlierWaiting = true;
    else if (decision.approved && earlierWaiting) return { ok: false, status: 409, error: 'Decide on earlier waiting actions before approving later ones.' };
  }
  return { ok: true, group, decisions: group.flatMap(p => chosen.has(p.id) ? [chosen.get(p.id)!] : []) };
}

const WORKSPACE_TOOLS = new Set(['list_files', 'read_file', 'search_files', 'write_file', 'edit_file', 'delete_file', 'run_command', 'check_command', 'stop_command']);

export function approvalWorkspaceMatches(call: ToolCallRecord, workspacePath?: string | null): boolean {
  return !WORKSPACE_TOOLS.has(call.name) || Boolean(workspacePath && call.cwd === workspacePath);
}

export function canRememberConnector(call: ToolCallRecord): boolean {
  return call.name === 'mcp_call' && Boolean(call.connectorScopeDigest && call.connectorTarget && typeof call.args.serverId === 'string' && typeof call.args.toolName === 'string') && !call.riskReasons?.length;
}

export function successfulApproval(call: ToolCallRecord, aborted = false): boolean {
  return !aborted && call.status === 'completed' && (call.name !== 'run_command' || call.exitCode === 0);
}
