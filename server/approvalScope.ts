import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import type { McpServerConfig, ToolCallRecord } from '../shared/types.js';

/** Bind the proposal to configuration, without exposing credentials in the displayed label. */
export function connectorScopeDigest(server: McpServerConfig): string {
  return createHash('sha256').update(JSON.stringify([server.id, server.name, server.url, server.command, server.args, server.pluginId, server.keyNames, server.createdAt])).digest('hex');
}

export function connectorTarget(server: McpServerConfig): string {
  if (server.url) {
    try { return new URL(server.url).origin; } catch { return 'Remote connector (invalid URL)'; }
  }
  return 'Local program: ' + basename(server.command || 'unknown');
}

export function connectorScopeMatches(call: ToolCallRecord, server?: McpServerConfig): boolean {
  return Boolean(server?.enabled && server.id === call.args.serverId && call.connectorScopeDigest === connectorScopeDigest(server));
}
