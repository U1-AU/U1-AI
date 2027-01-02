import { displayModelName } from '../../../../shared/models';
import {
  Blocks,
  Bot,
  Brain,
  CalendarClock,
  ChartNoAxesColumn,
  Code2,
  Columns2,
  Cpu,
  Download,
  FolderGit2,
  GraduationCap,
  House,
  ImagePlus,
  Inbox,
  Layers,
  type LucideIcon,
  MessageSquare,
  MessageSquareDashed,
  MessageSquarePlus,
  Monitor,
  Moon,
  OctagonX,
  RefreshCw,
  Rocket,
  Route,
  Search,
  Settings2,
  ShieldCheck,
  Shrink,
  Sparkles,
  Sun,
  Volume2,
  Wrench,
} from 'lucide-react';
import type { AppSettings, InstalledModel } from '../../../../shared/types';
import type { DockTab } from '../../ChatHeader';
import type { LibraryTab } from '../../LibraryPanel';
import { showSettingsPart, type Part } from '../../SettingsPart';

export interface Command {
  id: string;
  group: string;
  label: string;
  /** Other words that find it */
  words?: string;
  /** Keys that do the same, such as "⌘ N" */
  keys?: string;
  /** A short note on the right, such as a size */
  meta?: string;
  /** A second line: what it does, or the part of a chat that matches */
  about?: string;
  icon: LucideIcon;
  /** A company's logo, shown in place of the icon */
  brand?: string;
  /** Drawn in a colour of the prism: aqua for a model in memory, ember for something that stops work */
  tone?: 'aqua' | 'ember';
  run: () => void;
}

/** What the command menu can do. Each one comes from the app. */
export interface PaletteActions {
  onSelectModel: (name: string) => void;
  onNewChat: () => void;
  onOpenChat: (id: string) => void;
  onHome: () => void;
  onStopAll: () => void;
  onPull: () => void;
  onStore: () => void;
  onTasks: () => void;
  onPicture: () => void;
  onToggleThinking: () => void;
  onTemporary: () => void;
  onView: (view: 'chat' | 'code') => void;
  onOpenDock: (tab: DockTab) => void;
  onLibrary: (tab: LibraryTab) => void;
  onHuggingFace: () => void;
  onCompare: () => void;
  onCompact: () => void;
  onToggleSound: () => void;
  onFolder: () => void;
  onTheme: (theme: AppSettings['theme']) => void;
}

/** Every command, in the order the menu shows them before anything is typed. */
export function buildCommands(a: PaletteActions, models: InstalledModel[]): Command[] {
  const settings = (part: Part) => () => {
    showSettingsPart(part);
    a.onOpenDock('system');
  };
  const act = 'Actions';
  const go = 'Go to';
  return [
    { id: 'new', group: act, label: 'New chat or task', keys: '⌘ N', icon: MessageSquarePlus, run: a.onNewChat },
    { id: 'picture', group: act, label: 'Make a picture', words: 'image draw photo', icon: ImagePlus, run: a.onPicture },
    { id: 'folder', group: act, label: 'Work in a folder', words: 'project workspace code', icon: FolderGit2, run: a.onFolder },
    { id: 'compare', group: act, label: 'Compare two models', words: 'side by side', icon: Columns2, run: a.onCompare },
    { id: 'temporary', group: act, label: 'Start a temporary chat', words: 'private incognito', about: 'Gone when you close it', icon: MessageSquareDashed, run: a.onTemporary },
    { id: 'compact', group: act, label: 'Shorten what the model sees of this chat', words: 'compact context', icon: Shrink, run: a.onCompact },
    { id: 'think', group: act, label: 'Turn thinking on or off', words: 'reasoning', icon: Brain, run: a.onToggleThinking },
    { id: 'sound', group: act, label: 'Turn interface sounds on or off', words: 'mute', icon: Volume2, run: a.onToggleSound },
    { id: 'pull', group: act, label: 'Pull a model', words: 'download get ollama', icon: Download, brand: 'ollama', run: a.onPull },
    {
      id: 'pull-models-hub',
      group: act,
      label: 'Find models to pull',
      about: 'Ollama, Hugging Face, xAI and chatbots',
      words: 'download install pull models ollama hugging face huggingface x xai grok chatbot hub',
      icon: Download,
      run: () => a.onOpenDock('models'),
    },
    { id: 'store', group: act, label: 'Pull a plugin from GitHub', words: 'download get skills bots', icon: Download, brand: 'github', run: a.onStore },
    {
      id: 'build-custom-bot',
      group: act,
      label: 'Build a custom bot',
      about: 'Researched on the web, with its own plugins',
      words: 'create custom bot agent web researched persona plugins',
      icon: Sparkles,
      run: () => a.onOpenDock('plugins'),
    },
    {
      id: 'project-skills',
      group: act,
      label: 'Find and make project skills',
      words: 'find create project skills plugins markdown instructions workflows',
      icon: Wrench,
      run: () => a.onOpenDock('plugins'),
    },
    { id: 'stop', group: act, label: 'Stop everything', keys: '⌘ .', words: 'cancel halt kill', icon: OctagonX, tone: 'ember', run: a.onStopAll },
    { id: 'companion', group: go, label: 'U1 Companion', words: 'personal assistant reminders memory actions notifications', icon: Brain, run: () => a.onOpenDock('companion') },
    { id: 'inbox', group: go, label: 'Inbox', words: 'results approvals finished', icon: Inbox, run: () => a.onOpenDock('inbox') },
    { id: 'home', group: go, label: 'Home', words: 'dashboard', icon: House, run: a.onHome },
    { id: 'chat', group: go, label: 'Chat', keys: '⌘ 1', icon: MessageSquare, run: () => a.onView('chat') },
    { id: 'code', group: go, label: 'Code', keys: '⌘ 2', icon: Code2, run: () => a.onView('code') },
    {
      id: 'mission-control',
      group: go,
      label: 'Mission control',
      about: 'Keeps the app fast and helps with code',
      words: 'mission control optimizer coding assistant agents telemetry health',
      icon: Rocket,
      run: () => a.onOpenDock('mission'),
    },
    { id: 'models', group: go, label: 'Models', words: 'ollama yours cloud', icon: Cpu, run: () => a.onOpenDock('models') },
    {
      id: 'compare-models-panel',
      group: go,
      label: 'Compare models',
      words: 'compare models benchmark side by side evaluate arena',
      icon: Columns2,
      run: () => a.onOpenDock('models'),
    },
    {
      id: 'omniroute-gateway',
      group: go,
      label: 'OmniRoute gateway',
      about: 'One address for many model companies',
      words: 'omniroute gateway router multi-provider provider api proxy fallback cloud',
      icon: Route,
      brand: 'omniroute',
      run: () => a.onOpenDock('models'),
    },
    { id: 'hugging-face', group: go, label: 'Find models on Hugging Face', words: 'download pull uncensored', icon: Search, brand: 'huggingface', run: a.onHuggingFace },
    { id: 'plugins', group: go, label: 'Plugins, skills, bots and connectors', words: 'mcp', icon: Bot, run: () => a.onOpenDock('plugins') },
    { id: 'library', group: go, label: 'Library', words: 'tools study mac github', icon: Blocks, run: () => a.onLibrary('tools') },
    { id: 'study', group: go, label: 'Study cards', words: 'learn flashcards quiz', icon: GraduationCap, run: () => a.onLibrary('study') },
    { id: 'canvas', group: go, label: 'Canvas', words: 'preview artifact', icon: Layers, run: () => a.onOpenDock('canvas') },
    { id: 'tasks', group: go, label: 'Scheduled tasks', words: 'prompts daily overnight', icon: CalendarClock, run: a.onTasks },
    { id: 'analytics', group: go, label: 'Analytics', words: 'tokens speed cost usage', icon: ChartNoAxesColumn, run: () => a.onOpenDock('analytics') },
    { id: 'settings', group: 'Settings', label: 'Settings', keys: '⌘ ,', words: 'updates security notifications widget', icon: Settings2, run: () => a.onOpenDock('system') },
    { id: 'settings-brain', group: 'Settings', label: 'Brain', about: 'Build, download and sync what U1 knows', words: 'settings brain build download sync knowledge memory graph export import', icon: Brain, run: settings('Brain') },
    { id: 'settings-memory', group: 'Settings', label: 'Memory and context', words: 'settings memory context instructions documents prompts knowledge', icon: Brain, run: settings('Memory & Context') },
    {
      id: 'settings-updates',
      group: 'Settings',
      label: 'Updates',
      about: 'Updates from GitHub, and what changed',
      words: 'settings updates upgrade github auto-update release changelog improvements version',
      icon: RefreshCw,
      run: settings('Updates and improvements'),
    },
    { id: 'settings-backup', group: 'Settings', label: 'Encrypted backup', words: 'settings backup vault encrypt restore export recovery snapshot', icon: ShieldCheck, run: settings('Backup') },
    { id: 'settings-system', group: 'Settings', label: 'System', words: 'settings system hardware device diagnostics telemetry computer', icon: Cpu, run: settings('System') },
    ...models.map(
      (model): Command => ({
        id: 'model ' + model.name,
        group: 'Models',
        label: displayModelName(model),
        words: `${model.name} use model`,
        meta: model.loaded ? 'In memory' : model.parameterSize,
        tone: model.loaded ? 'aqua' : undefined,
        icon: Cpu,
        brand: model.name,
        run: () => a.onSelectModel(model.name),
      }),
    ),
    ...([
      ['system', 'Match the system', Monitor],
      ['light', 'Light', Sun],
      ['dark', 'Dark', Moon],
    ] as const).map(([theme, label, icon]): Command => ({ id: 'theme ' + theme, group: 'Theme', label, words: 'theme appearance', icon, run: () => a.onTheme(theme) })),
  ];
}

/** Ranks what matches the words typed: whole label first, then a word that starts the same, then anywhere. */
export function rank(commands: Command[], wanted: string): Command[] {
  const words = wanted.split(/\s+/).filter(Boolean);
  if (!words.length) return commands;
  const scored = commands
    .map((item, index) => {
      const label = item.label.toLowerCase();
      const all = `${label} ${item.about ?? ''} ${item.words ?? ''} ${item.group}`.toLowerCase();
      if (!words.every((word) => all.includes(word))) return undefined;
      const score = label.startsWith(wanted) ? 3 : label.split(/\s+/).some((part) => part.startsWith(words[0])) ? 2 : label.includes(words[0]) ? 1.5 : 1;
      return { item, index, score };
    })
    .filter((entry): entry is { item: Command; index: number; score: number } => Boolean(entry));
  // Groups stay together: the group with the best match comes first.
  const best = new Map<string, number>();
  for (const { item, score } of scored) best.set(item.group, Math.max(best.get(item.group) ?? 0, score));
  return scored
    .sort((x, y) => (best.get(y.item.group)! - best.get(x.item.group)!) || (x.item.group === y.item.group ? y.score - x.score : 0) || x.index - y.index)
    .map((entry) => entry.item);
}
