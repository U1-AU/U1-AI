import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Blocks,
  GraduationCap,
  Bot,
  Brain,
  CalendarClock,
  ChartNoAxesColumn,
  Code2,
  Columns2,
  Cpu,
  Download,
  FolderGit2,
  House,
  Inbox,
  OctagonX,
  ImagePlus,
  Layers,
  type LucideIcon,
  MessageSquare,
  MessageSquareDashed,
  MessageSquarePlus,
  Palette,
  RefreshCw,
  Rocket,
  Route,
  Search,
  Settings2,
  ShieldCheck,
  Shrink,
  Sparkles,
  Volume2,
  Wrench,
} from 'lucide-react';
import { api } from '../lib/api';
import type { AppSettings, Conversation, InstalledModel } from '../../shared/types';
import type { DockTab } from './ChatHeader';
import type { LibraryTab } from './LibraryPanel';
import { BrandIcon } from './BrandIcon';
import { useReturnFocus } from '../lib/focus';
import { showSettingsPart, type Part } from './SettingsPart';

interface Command {
  id: string;
  group: string;
  label: string;
  /** Other words that find it */
  words?: string;
  hint?: string;
  /** The part of a chat that matches */
  about?: string;
  icon: LucideIcon;
  /** A company's logo, shown in place of the icon */
  brand?: string;
  run: () => void;
}

/** Quick command palette for navigating screens, models, and actions. */
export function CommandPalette({
  models,
  recent = [],
  onClose,
  onSelectModel,
  onNewChat,
  onOpenChat,
  onHome,
  onStopAll,
  onPull,
  onStore,
  onTasks,
  onPicture,
  onToggleThinking,
  onTemporary,
  onView,
  onOpenDock,
  onLibrary,
  onHuggingFace,
  onCompare,
  onCompact,
  onToggleSound,
  onFolder,
  onTheme,
}: {
  models: InstalledModel[];
  /** The latest chats, shown first before anything is typed */
  recent?: Conversation[];
  onClose: () => void;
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
}) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  // When the menu closes, the keyboard goes back to where it was.
  useReturnFocus(true);

  const openSettingsPart = (part: Part) => {
    showSettingsPart(part);
    onOpenDock('system');
  };

  const commands: Command[] = [
    { id: 'new', group: 'Do', label: 'New chat or task', hint: '⌘N', icon: MessageSquarePlus, run: onNewChat },
    { id: 'picture', group: 'Do', label: 'Make a picture', words: 'image draw photo', icon: ImagePlus, run: onPicture },
    { id: 'folder', group: 'Do', label: 'Work in a folder', words: 'project workspace code', icon: FolderGit2, run: onFolder },
    { id: 'compare', group: 'Do', label: 'Compare two models', words: 'side by side', icon: Columns2, run: onCompare },
    { id: 'temporary', group: 'Do', label: 'Start a temporary chat', words: 'private incognito', icon: MessageSquareDashed, run: onTemporary },
    { id: 'compact', group: 'Do', label: 'Shorten what the model sees of this chat', words: 'compact context', icon: Shrink, run: onCompact },
    { id: 'think', group: 'Do', label: 'Turn thinking on or off', words: 'reasoning', icon: Brain, run: onToggleThinking },
    { id: 'sound', group: 'Do', label: 'Turn interface sounds on or off', words: 'mute', icon: Volume2, run: onToggleSound },
    { id: 'pull', group: 'Do', label: 'Pull a model', words: 'download get ollama', icon: Download, run: onPull },
    {
      id: 'pull-models-hub',
      group: 'Do',
      label: 'Pull Models (Ollama, Hugging Face, X / xAI, Chatbot)',
      words: 'download install pull models ollama hugging face huggingface x xai grok chatbot hub',
      icon: Download,
      run: () => onOpenDock('models'),
    },
    { id: 'store', group: 'Do', label: 'Pull a plugin from GitHub', words: 'download get skills bots', icon: Download, run: onStore },
    {
      id: 'build-custom-bot',
      group: 'Do',
      label: 'Build a Custom Bot (Web-Researched)',
      words: 'create custom bot agent web researched persona plugins',
      icon: Sparkles,
      run: () => onOpenDock('plugins'),
    },
    {
      id: 'project-skills',
      group: 'Do',
      label: 'Find & Create Project Skills',
      words: 'find create project skills plugins markdown instructions workflows',
      icon: Wrench,
      run: () => onOpenDock('plugins'),
    },
    { id: 'stop', group: 'Do', label: 'Stop everything', hint: '⌘.', words: 'cancel halt kill', icon: OctagonX, run: onStopAll },
    { id: 'inbox', group: 'Go to', label: 'Inbox', words: 'results approvals finished', icon: Inbox, run: () => onOpenDock('inbox') },
    { id: 'home', group: 'Go to', label: 'Home', words: 'dashboard', icon: House, run: onHome },
    { id: 'chat', group: 'Go to', label: 'Chat', hint: '⌘1', icon: MessageSquare, run: () => onView('chat') },
    { id: 'code', group: 'Go to', label: 'Code', hint: '⌘2', icon: Code2, run: () => onView('code') },
    {
      id: 'mission-control',
      group: 'Go to',
      label: 'Mission Control — App Optimizer & Coding Assistant',
      words: 'mission control optimizer coding assistant agents telemetry health',
      icon: Rocket,
      run: () => onOpenDock('mission'),
    },
    { id: 'models', group: 'Go to', label: 'Models', words: 'ollama yours cloud', icon: Cpu, run: () => onOpenDock('models') },
    {
      id: 'compare-models-panel',
      group: 'Go to',
      label: 'Compare Models',
      words: 'compare models benchmark side by side evaluate arena',
      icon: Columns2,
      run: () => onOpenDock('models'),
    },
    {
      id: 'omniroute-gateway',
      group: 'Go to',
      label: 'OmniRoute Multi-Provider Gateway',
      words: 'omniroute gateway router multi-provider provider api proxy fallback cloud',
      icon: Route,
      run: () => onOpenDock('models'),
    },
    { id: 'hugging-face', group: 'Go to', label: 'Find models on Hugging Face', words: 'download pull uncensored', icon: Search, run: onHuggingFace },
    { id: 'plugins', group: 'Go to', label: 'Plugins, skills, bots and connectors', words: 'mcp', icon: Bot, run: () => onOpenDock('plugins') },
    { id: 'library', group: 'Go to', label: 'Library', words: 'tools study mac github', icon: Blocks, run: () => onLibrary('tools') },
    { id: 'study', group: 'Go to', label: 'Study cards', words: 'learn flashcards quiz', icon: GraduationCap, run: () => onLibrary('study') },
    { id: 'canvas', group: 'Go to', label: 'Canvas', words: 'preview artifact', icon: Layers, run: () => onOpenDock('canvas') },
    { id: 'tasks', group: 'Go to', label: 'Scheduled tasks', words: 'prompts daily overnight', icon: CalendarClock, run: onTasks },
    { id: 'analytics', group: 'Go to', label: 'Analytics', words: 'tokens speed cost usage', icon: ChartNoAxesColumn, run: () => onOpenDock('analytics') },
    { id: 'settings', group: 'Go to', label: 'Settings', words: 'updates security notifications widget', icon: Settings2, run: () => onOpenDock('system') },
    {
      id: 'settings-brain',
      group: 'Go to',
      label: 'Settings → Brain (Build, Download, Sync)',
      words: 'settings brain build download sync knowledge memory graph export import',
      icon: Brain,
      run: () => openSettingsPart('Brain'),
    },
    {
      id: 'settings-memory',
      group: 'Go to',
      label: 'Settings → Memory & Context',
      words: 'settings memory context instructions documents prompts knowledge',
      icon: Brain,
      run: () => openSettingsPart('Memory & Context'),
    },
    {
      id: 'settings-updates',
      group: 'Go to',
      label: 'Settings → Updates & GitHub Auto-Update',
      words: 'settings updates upgrade github auto-update release changelog improvements version',
      icon: RefreshCw,
      run: () => openSettingsPart('Updates and improvements'),
    },
    {
      id: 'settings-backup',
      group: 'Go to',
      label: 'Settings → Encrypted Backup Vault',
      words: 'settings backup vault encrypt restore export recovery snapshot',
      icon: ShieldCheck,
      run: () => openSettingsPart('Backup'),
    },
    {
      id: 'settings-system',
      group: 'Go to',
      label: 'Settings → System',
      words: 'settings system hardware device diagnostics telemetry computer',
      icon: Cpu,
      run: () => openSettingsPart('System'),
    },
    ...models.map((model) => ({
      id: 'model ' + model.name,
      group: 'Use a model',
      label: model.label ?? model.name,
      words: model.name,
      hint: model.loaded ? 'Loaded' : model.parameterSize,
      icon: Cpu,
      brand: model.name,
      run: () => onSelectModel(model.name),
    })),
    ...([['system', 'Match system'], ['light', 'Light'], ['dark', 'Dark']] as const).map(([theme, label]) => ({
      id: 'theme ' + theme,
      group: 'Theme',
      label,
      icon: Palette,
      run: () => onTheme(theme),
    })),
  ];
  const wanted = query.trim().toLowerCase();
  const matching = useMemo(
    () => commands.filter((item) => wanted.split(/\s+/).every((word) => `${item.label} ${item.words ?? ''} ${item.group}`.toLowerCase().includes(word))),
    [wanted, models],
  );
  // What was said in a chat is searched on the server, which has all of it.
  const [chats, setChats] = useState<Command[]>([]);
  useEffect(() => {
    if (wanted.length < 2) return setChats([]);
    const stop = new AbortController();
    const timer = window.setTimeout(() => {
      api.search(wanted, stop.signal).then(
        (hits) =>
          setChats(
            hits
              .filter((hit) => hit.kind === 'chat')
              .slice(0, 8)
              .map((hit) => ({ id: 'chat ' + hit.id, group: 'Chats', label: hit.title, about: hit.snippet.replace(/[[\]]/g, ''), icon: MessageSquare, run: () => onOpenChat(hit.id) })),
          ),
        () => {},
      );
    }, 120);
    return () => {
      window.clearTimeout(timer);
      stop.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted]);
  const recents: Command[] = wanted ? [] : recent.map((chat) => ({ id: 'recent ' + chat.id, group: 'Recent chats', label: chat.title, icon: chat.mode === 'chat' ? MessageSquare : Code2, run: () => onOpenChat(chat.id) }));
  const found = [...recents, ...chats, ...matching];
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index, wanted]);

  const run = (item?: Command) => {
    if (!item) return;
    onClose();
    item.run();
  };
  return (
    <dialog
      className="palette"
      aria-label="Search and commands"
      ref={(node) => {
        if (node && !node.open) node.showModal();
      }}
      onCancel={onClose}
      onClick={(event) => event.target === event.currentTarget && onClose()}
      onKeyDown={(event) => {
        const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
        if (step && found.length) {
          event.preventDefault();
          setIndex((index + step + found.length) % found.length);
        }
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          run(found[index]);
        }
      }}
    >
      <label>
        <Search />
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={found[index] && `command-${index}`}
          aria-label="Search chats, screens, models and actions"
          placeholder="Search chats, screens, models and actions"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setIndex(0);
          }}
        />
        <kbd>esc</kbd>
      </label>
      <div id="palette-list" role="listbox" aria-label="Commands" className="custom-scroll" ref={list}>
        {found.map((item, i) => (
          <div key={item.id} role="presentation">
            {item.group !== found[i - 1]?.group && <p>{item.group}</p>}
            <button
              type="button"
              id={`command-${i}`}
              role="option"
              tabIndex={-1}
              aria-selected={i === index}
              onMouseMove={() => i !== index && setIndex(i)}
              onClick={() => run(item)}
            >
              {item.brand ? <BrandIcon of={item.brand} size={16} fallback={<item.icon />} /> : <item.icon />}
              <span>
                {item.label}
                {item.about && <em>{item.about}</em>}
              </span>
              {item.hint && <small>{item.hint}</small>}
            </button>
          </div>
        ))}
        {!found.length && <p className="palette-none">Nothing matches “{query.trim()}”.</p>}
      </div>
    </dialog>
  );
}
