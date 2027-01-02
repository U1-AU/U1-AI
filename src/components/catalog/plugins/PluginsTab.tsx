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
  conversationId,
  onPullSource,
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
  conversationId?:string;
  onPullSource?:(url:string)=>void;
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
      <Section title="Workspace plugins" note="Manage installed capabilities, reviewed source instructions, and native helpers.">
        <div className="cat-plugin-overview"><div><strong>{installed.length}</strong><span>Installed</span></div><div><strong>{installed.filter(item=>item.enabled).length}</strong><span>Enabled external</span></div><div><strong>{plugins.filter(item=>item.builtin&&item.enabled).length}</strong><span>Enabled native</span></div></div>
      </Section>
      <Note>
        U1 reads supported Claude/Codex plugin instructions; MCP connectors require separate approval and setup. Full external imports start disabled; compatibility and unsupported parts are shown in Details.{' '}
        <button type="button" className="link" onClick={onFind}>
          Find more
        </button>
      </Note>
      <InstalledPlugins conversationId={conversationId} installed={installed} onDisk={onDisk} matches={matches} run={runPlugin} />
      <Section title="Helpers for every chat" note={`${on} of ${helpers.length} on. Native settings and instructions remain subject to your privacy, tool and model permissions.`}>
        <Grid label="Helpers for every chat">
          {helpers.map((plugin, index) => (
            <Card
              key={plugin.id}
              index={index}
              on={plugin.enabled}
              logo={<LogoTile of={[]} size="l" fallback={<KindIcon kind={plugin.category} />} />}
              title={plugin.name}
              by={plugin.builtin ? 'Native U1 library' : 'Yours'}
              badges={<><Badge>{sentence(plugin.category)}</Badge><Badge>{plugin.settingKey?'Setting controlled':'Instruction only'}</Badge><Badge tone={plugin.enabled ? 'aqua' : 'neutral'}>{plugin.enabled ? 'On for every chat' : 'Off'}</Badge></>}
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
      <CommunityRadar onPullSource={onPullSource} conversationId={conversationId} initialKind="plugins" />
      {more.length > 0 && (
        <Section title="Add more" note="Ready-made helpers. Each one is on for every chat once added.">
          <Grid label="Helpers to add">
            {more.map((plugin, index) => (
              <Card
                key={plugin.name}
                index={index}
                logo={<LogoTile of={[]} size="l" fallback={<KindIcon kind={plugin.category} />} />}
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
