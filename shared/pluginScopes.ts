import type { InstalledPlugin } from './plugins.js';

function connectorScope(target: string): string {
  try {
    const url = new URL(target);
    if (url.protocol === 'https:' || url.protocol === 'http:') return 'remote connector ' + url.origin;
  } catch { /* a program, not a URL */ }
  return 'local program connector';
}

export function pluginScopeSummary(plugin: InstalledPlugin): string {
  const hooks = plugin.hooks.filter(hook => !hook.unused).length;
  return `Plugin ${plugin.enabled ? 'enabled' : 'disabled'} · ${hooks} hooks (${plugin.enabled && plugin.hooksOn ? 'on' : 'off'}) · ${plugin.connectors.filter(c => c.added).length}/${plugin.connectors.length} connectors added`;
}

export function pluginSearchFields(plugin: InstalledPlugin): string[] {
  return [plugin.title, plugin.name, plugin.about, plugin.madeFor, pluginScopeSummary(plugin),
    ...plugin.hooks.flatMap(h => [h.event, h.matcher ?? '', h.unused ? 'unsupported hook' : 'automatic hook']),
    ...plugin.connectors.flatMap(c => [c.name, c.about, connectorScope(c.target), c.added ? 'added connector' : 'not added connector', ...(c.keys ?? []).map(k => k.label)]),
    ...[...plugin.skills, ...plugin.commands, ...plugin.agents].flatMap(part => [part.name, part.about])];
}
