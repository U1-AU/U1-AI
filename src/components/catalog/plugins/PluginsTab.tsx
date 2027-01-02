import { BarChart3, Code2, Globe, Palette, Plus, Puzzle, ShieldCheck, Trash2, Zap, type LucideIcon } from 'lucide-react';
import type { PluginItem } from '../../../../shared/types';
import type { InstalledPlugin, PluginOnDisk } from '../../../../shared/plugins';
import { MORE_PLUGINS } from '../../../lib/more';
import { Badge } from '../../../ui';
import { InstalledPlugins, type RunPlugin } from '../../InstalledPlugins';
import { Card, Grid, LogoTile, Note, Section } from '../parts';
import { CommunityRadar } from './CommunityRadar';
import { CatalogInstructions } from './CatalogInstructions';

type Matches = (...texts: string[]) => boolean;

/** Helpers have no company behind them, so their kind gives them a mark. */
const KIND_ICON: Record<string, LucideIcon> = { research: Globe, coding: Code2, design: Palette, data: BarChart3, security: ShieldCheck, productivity: Zap, custom: Puzzle };
const KindIcon = ({ kind }: { kind?: string }) => {
  const Icon = KIND_ICON[kind ?? ''] ?? Puzzle;
  return <Icon />;
};
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Plugins: the ones installed with their files, the small helpers for every chat, and more to add. */
export function PluginsTab({
  plugins,
  installed,
  onDisk,
  matches,
  runPlugin,
  onToggle,
  onDelete,
  onAdd,
  onFind,
}: {
  plugins: PluginItem[];
  installed: InstalledPlugin[];
  onDisk: PluginOnDisk[];
  matches: Matches;
  runPlugin: RunPlugin;
  onToggle: (plugin: PluginItem) => void;
  onDelete: (plugin: PluginItem) => void;
  onAdd: (plugin: (typeof MORE_PLUGINS)[number]) => void;
  onFind: () => void;
}) {
  const helpers = plugins.filter((plugin) => matches(plugin.name, plugin.description, plugin.category));
  const more = MORE_PLUGINS.filter((plugin) => matches(plugin.name, plugin.description, plugin.category) && !plugins.some((item) => item.name === plugin.name));
  const on = helpers.filter((plugin) => plugin.enabled).length;
  return (
    <>
      <CommunityRadar initialKind="plugins" />
      <Note>
        Drop in any SKILL.md, MCP or agent plugin, and U1 adapts it and runs it here.{' '}
        <button type="button" className="link" onClick={onFind}>
          Find more
        </button>
      </Note>
      <InstalledPlugins installed={installed} onDisk={onDisk} matches={matches} run={runPlugin} />
      <Section title="Helpers for every chat" note={`${on} of ${helpers.length} on. Each one adds a short instruction to every answer.`}>
        <Grid label="Helpers for every chat">
          {helpers.map((plugin, index) => (
            <Card
              key={plugin.id}
              index={index}
              on={plugin.enabled}
              logo={<LogoTile of={[plugin.name]} size="l" fallback={<KindIcon kind={plugin.category} />} />}
              title={plugin.name}
              by={plugin.builtin ? 'Comes with U1' : 'Yours'}
              badges={<><Badge>{sentence(plugin.category)}</Badge><Badge tone={plugin.enabled ? 'aqua' : 'neutral'}>{plugin.enabled ? 'On for every chat' : 'Off'}</Badge></>}
              more={<CatalogInstructions instructions={plugin.instruction} />}
              side={<input type="checkbox" role="switch" aria-label={`Use ${plugin.name}`} checked={plugin.enabled} onChange={() => onToggle(plugin)} />}
              actions={
                !plugin.builtin && (
                  <button type="button" className="btn quiet danger" onClick={() => onDelete(plugin)}>
                    <Trash2 /> Delete
                  </button>
                )
              }
            >
              <p className="cat-clamp">{plugin.description}</p>
            </Card>
          ))}
        </Grid>
      </Section>
      {more.length > 0 && (
        <Section title="Add more" note="Ready-made helpers. Each one is on for every chat once added.">
          <Grid label="Helpers to add">
            {more.map((plugin, index) => (
              <Card
                key={plugin.name}
                index={index}
                logo={<LogoTile of={[plugin.name]} size="l" fallback={<KindIcon kind={plugin.category} />} />}
                title={plugin.name}
                badges={<><Badge>{sentence(plugin.category)}</Badge><Badge>Every chat when added</Badge></>}
                more={<CatalogInstructions instructions={plugin.instruction} />}
                actions={
                  <button type="button" className="btn" onClick={() => onAdd(plugin)}>
                    <Plus /> Add
                  </button>
                }
              >
                <p className="cat-clamp">{plugin.description}</p>
              </Card>
            ))}
          </Grid>
        </Section>
      )}
    </>
  );
}
