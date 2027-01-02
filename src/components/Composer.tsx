import { parseRelativeReminder } from '../../shared/reminders';
import { detectBotCreationIntent } from '../../shared/botIntent';
import { canOfferSuggestion, suggestionKeyAction } from '../../shared/suggestionPolicy';
import { useRef, useState, useEffect, type KeyboardEvent, type DragEvent, type ReactNode } from 'react';
import { ImagePlus, Wand2, Phone } from 'lucide-react';
import { ImageBar } from './Pictures';
import { asksForImage } from '../../shared/images';
import type { ImageMode } from '../lib/useImageMode';
import { ComposerOptions, type ComposerOptionsProps } from './ComposerOptions';
import type { AttachmentItem, InstalledModel } from '../../shared/types';
import { getSuperpower } from '../lib/superpowers';
import { pullsApi } from '../lib/pulls';
import { findFiles, wordAt } from '../lib/mentions';
import { AttachmentTray, readAttachments } from './chat/attachments';
import { FileMenu, SLASH_COMMANDS, SlashMenu, type SlashItem } from './chat/ComposerMenus';
import { SkillBadge, ThermalNote, VisionNote } from './chat/ComposerNotes';
import { MicButton, SendButtons } from './chat/SendControls';
import { Starters } from './chat/Starters';
import { GithubProjectPicker, useGithubProjectPicker } from './chat/GithubProjectPicker';
import { useVoiceInput } from './chat/useVoiceInput';

interface ComposerProps {
  /** Outside connections are blocked */
  offline?: boolean;
  githubProjectBlocked?: boolean;
  githubConversationId?: string;
  onGithubAttach?: (path:string)=>Promise<void>;
  onGithubLocalFolder?: ()=>void;
  /** Extra controls beside the attach button */
  leading?: ReactNode;
  /** The model, beside the microphone */
  trailing?: ReactNode;
  onSend: (text: string, attachments: AttachmentItem[]) => void;
  onStop: () => void;
  streaming: boolean;
  disabled?: boolean;
  modelUnavailable?: boolean;
  allowLocalActions?: boolean;
  options: ComposerOptionsProps;
  /** A likely next message, shown in the empty box */
  suggestion?: string;
  onDismissSuggestion?: () => void;
  liveTokPerSec?: number;
  streamElapsedMs?: number;
  activeModel: string;
  installedModels?: InstalledModel[];
  autoRouteEnabled?: boolean;
  onSwitchModel?: (model: string) => void;
  onOpenVoiceChat?: () => void;
  compact?: boolean;
  welcome?: boolean;
  draftId: string;
  /** The project whose files can be named with @ */
  filesIn?: string | null;
  /** Missing where pictures make no sense, such as in code */
  imageMode?: ImageMode;
  onAddKey: () => void;
  incomingAttachments?: AttachmentItem[];
  onConsumeIncomingAttachments?: () => void;
  onToast?: (msg: string, kind?: 'info' | 'success' | 'error') => void;
  cpuSpeedLimit?: number;
  powerSource?: 'AC' | 'Battery' | 'Unknown';
}

const titleOf = (name: string) => {
  const words = name.split(':').at(-1)!.replace(/[-_]+/g, ' ');
  return words[0].toUpperCase() + words.slice(1);
};
/** A skill as it is typed: "Weekly review" is /weekly-review */
const slashName = (name: string) => name.trim().toLowerCase().replace(/\s+/g, '-');

/** Commands that are shorthand for a longer request to the model. */
const EXPANSIONS: Array<[string, (rest: string) => string]> = [
  ['/canvas ', (rest) => `Build a complete, self-contained, futuristic animated single-file HTML/CSS/JS prototype inside a \`\`\`html code block for:\n\n${rest}`],
  ['/review ', (rest) => `Perform a thorough code review focusing on bugs, security, edge cases, and maintainability:\n\n${rest}`],
  ['/code ', (rest) => `Write clean, well-typed, production-ready code for:\n\n${rest}`],
  ['/explain ', (rest) => `Explain clearly step by step with concrete examples:\n\n${rest}`],
  ['/agent ', (rest) => rest],
];
const expand = (text: string) => {
  const found = EXPANSIONS.find(([cmd]) => text.startsWith(cmd));
  return found ? found[1](text.slice(found[0].length)) : text;
};

const SMALLER_MODEL = 'qwen3.5:4b';

/** The message box: a large glass box whose prism edge lights while you type and stays live while U1 answers. */
export function Composer({
  offline = false,
  githubProjectBlocked = false, githubConversationId, onGithubAttach, onGithubLocalFolder,
  onSend,
  onStop,
  streaming,
  disabled,
  modelUnavailable = false,
  allowLocalActions = false,
  options,
  suggestion,
  onDismissSuggestion,
  liveTokPerSec,
  streamElapsedMs,
  activeModel,
  installedModels = [],
  autoRouteEnabled = true,
  onSwitchModel,
  onOpenVoiceChat,
  compact = false,
  welcome,
  draftId,
  leading,
  trailing,
  filesIn,
  imageMode,
  onAddKey,
  incomingAttachments,
  onConsumeIncomingAttachments,
  onToast,
  cpuSpeedLimit,
  powerSource,
}: ComposerProps) {
  const draftKey = 'u1:draft:' + draftId;
  const [text, setText] = useState(() => {
    try {
      return sessionStorage.getItem(draftKey) ?? '';
    } catch {
      return '';
    }
  });
  useEffect(() => {
    try {
      if (text) sessionStorage.setItem(draftKey, text);
      else sessionStorage.removeItem(draftKey);
    } catch {
      /* draft remains in memory */
    }
  }, [text, draftKey]);
  const githubPicker = useGithubProjectPicker({text,conversationId:githubConversationId,blocked:offline||githubProjectBlocked,enabled:Boolean(onGithubAttach&&onGithubLocalFolder&&!streaming&&!disabled&&!imageMode?.on)});
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const localAction = allowLocalActions && (Boolean(imageMode?.request) || (!imageMode?.on && (asksForImage(text.trim()) || (!attachments.length && (Boolean(parseRelativeReminder(text.trim())) || detectBotCreationIntent(text.trim()).isBotRequest)))));
  const sendBlocked = Boolean(disabled || (modelUnavailable && !localAction));
  const offerSuggestion = canOfferSuggestion({ text, suggestion, streaming, disabled: Boolean(disabled || modelUnavailable), imageMode: imageMode?.on, attachments: attachments.length });
  const acceptSuggestion = () => {
    if (!offerSuggestion || !suggestion) return;
    setText(suggestion);
    onDismissSuggestion?.();
  };
  const [dragging, setDragging] = useState(false);
  const [slashIdx, setSlashIdx] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const voice = useVoiceInput({ text, setText, offline, onToast });

  // Receive files dragged anywhere onto the app window
  useEffect(() => {
    if (incomingAttachments && incomingAttachments.length > 0) {
      setAttachments((prev) => [...prev, ...incomingAttachments].slice(0, 6));
      onConsumeIncomingAttachments?.();
    }
  }, [incomingAttachments, onConsumeIncomingAttachments]);

  // Option+Space and other places ask the box to take the keyboard, sometimes with words to start with.
  useEffect(() => {
    const onFocusComposer = (event: Event) => {
      const start = (event as CustomEvent<string | null>).detail;
      if (start) setText((typed) => start + typed);
      textareaRef.current?.focus();
    };
    window.addEventListener('u1:focus-composer', onFocusComposer);
    return () => window.removeEventListener('u1:focus-composer', onFocusComposer);
  }, []);

  const isHeavyModel = /27b|30b|32b|35b|70b/i.test(activeModel);
  const showThermalGuard = !autoRouteEnabled && isHeavyModel && ((cpuSpeedLimit !== undefined && cpuSpeedLimit < 75) || powerSource === 'Battery');

  const activePowerDef = getSuperpower(options.skill, options.ownSkills);
  const hasImageAttached = attachments.some((a) => a.kind === 'image');
  const activeModelObj = installedModels.find((m) => m.name === activeModel);
  const currentModelHasVision = Boolean(activeModelObj?.capabilities?.includes('vision'));
  const visionAlternative = installedModels.find((m) => m.capabilities?.includes('vision'));

  const [caret, setCaret] = useState(0);
  const [files, setFiles] = useState<{ root: string; list: string[] }>();
  const [fileIdx, setFileIdx] = useState(0);
  const mention = filesIn ? wordAt(text, caret) : undefined;
  const naming = mention !== undefined;
  useEffect(() => {
    if (!naming || !filesIn) return;
    // Read again each time an @ is typed, because files come and go.
    let alive = true;
    pullsApi.files(filesIn).then((list) => alive && setFiles({ root: filesIn, list }), () => {});
    return () => {
      alive = false;
    };
  }, [naming, filesIn]);
  const fileItems = mention && files?.root === filesIn ? findFiles(files!.list, mention.word) : [];
  const pickFile = (file: string) => {
    if (!mention) return;
    const before = `${text.slice(0, mention.start)}@${file} `;
    setText(before + text.slice(caret).replace(/^ /, ''));
    setCaret(before.length);
    setFileIdx(0);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(before.length, before.length);
    });
  };

  const showSlash = text.startsWith('/') && !text.includes(' ') && !text.includes('\n');
  const slashItems: SlashItem[] = showSlash
    ? [
        ...SLASH_COMMANDS.filter((s) => (imageMode || s.cmd !== '/image ') && s.cmd.trim().startsWith(text.trim().toLowerCase())),
        ...options.ownSkills.flatMap((skill) => {
          const name = slashName(skill.name);
          return name.includes(text.trim().slice(1).toLowerCase()) ? [{ cmd: `/${name} `, label: titleOf(skill.name), desc: skill.description, icon: Wand2, skill: skill.id }] : [];
        }),
      ].slice(0, 40)
    : [];

  // The box grows with what is typed, up to a limit, then scrolls.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  const addFiles = async (list: FileList | File[]) => {
    const next = await readAttachments(list);
    setAttachments((prev) => [...prev, ...next].slice(0, 6));
  };

  const pickCommand = (cmd: string, rest = '', skill?: string) => {
    if (skill) {
      options.onSkill(skill);
      return setText(rest);
    }
    if (cmd !== '/image ') return setText(cmd);
    setText(rest);
    imageMode?.start();
  };
  const handleSubmit = () => {
    const trimmed = text.trim();
    if (imageMode && /^\/image\b/.test(trimmed)) {
      pickCommand('/image ', trimmed.slice(6).trim());
      return;
    }
    if (imageMode?.on && !imageMode.request) return;
    if ((!trimmed && attachments.length === 0) || sendBlocked) return;
    try {
      sessionStorage.removeItem(draftKey);
    } catch {
      /* storage unavailable */
    }
    onSend(expand(trimmed), attachments);
    setText('');
    setAttachments([]);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (githubPicker.key(e.key,e.shiftKey)) {e.preventDefault();return;}
    const picks = e.key === 'Tab' ? !e.shiftKey : e.key === 'Enter' && !e.shiftKey;
    if (showSlash && slashItems.length > 0) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setSlashIdx((i) => (i + step + slashItems.length) % slashItems.length);
        return;
      }
      if (picks) {
        e.preventDefault();
        pickCommand(slashItems[slashIdx]?.cmd ?? '', '', slashItems[slashIdx]?.skill);
        setSlashIdx(0);
        return;
      }
    }
    if (fileItems.length > 0) {
      const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
      if (step) {
        e.preventDefault();
        setFileIdx((fileIdx + step + fileItems.length) % fileItems.length);
        return;
      }
      if (picks) {
        e.preventDefault();
        pickFile(fileItems[fileIdx] ?? fileItems[0]);
        return;
      }
      if (e.key === 'Escape') {
        setCaret(-1);
        return;
      }
    }
    const suggestionAction = suggestionKeyAction(offerSuggestion, e);
    if (suggestionAction) {
      e.preventDefault();
      if (suggestionAction === 'accept') acceptSuggestion();
      else onDismissSuggestion?.();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) void addFiles(e.dataTransfer.files);
  };

  const typed = Boolean(text.trim() || attachments.length);
  const live = streaming || voice.listening || dragging;

  return (
    <div className="compose chat-compose" data-compact={compact || undefined} data-welcome={welcome || undefined}>
      <div className="chat-compose-col">
        <div className="chat-compose-pops">
          {onGithubAttach&&onGithubLocalFolder&&<GithubProjectPicker picker={githubPicker} conversationId={githubConversationId} onAttach={onGithubAttach} onOpenLocal={onGithubLocalFolder}/>}
          <SlashMenu items={showSlash ? slashItems : []} index={slashIdx} onPick={(item) => pickCommand(item.cmd, '', item.skill)} />
          <FileMenu files={fileItems} index={fileIdx} onPick={pickFile} />
        </div>

        <VisionNote show={hasImageAttached && !autoRouteEnabled && !currentModelHasVision} model={activeModel} alternative={visionAlternative?.name} onSwitch={onSwitchModel} />

        <div
          className="chat-box prism-edge"
          data-live={live || undefined}
          data-answering={streaming || undefined}
          data-dropping={dragging || undefined}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
        >
          <ThermalNote show={showThermalGuard} model={activeModel} battery={powerSource === 'Battery'} cpuSpeedLimit={cpuSpeedLimit} smaller={installedModels.some((m) => m.name === SMALLER_MODEL) ? SMALLER_MODEL : undefined} onSwitch={onSwitchModel} />
          <SkillBadge skill={activePowerDef ?? undefined} onOff={() => options.onSkill(null)} />
          <AttachmentTray items={attachments} onRemove={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))} />

          {imageMode?.on && <ImageBar mode={imageMode} onAddKey={onAddKey} />}
          {imageMode && !imageMode.on && asksForImage(text) && (
            <button type="button" className="chat-image-offer" onClick={() => imageMode.start()}>
              <ImagePlus aria-hidden="true" /> Make this as a picture
            </button>
          )}

          <div className="chat-box-text">
            <textarea
              ref={textareaRef}
              rows={1}
              value={text}
              onChange={(e) => {
                const typedCommand = /^\/(\S+)\s$/.exec(e.target.value);
                const own = typedCommand && !SLASH_COMMANDS.some((item) => item.cmd === `/${typedCommand[1]} `) && options.ownSkills.find((skill) => slashName(skill.name) === typedCommand[1].toLowerCase());
                if (own) return pickCommand('', '', own.id);
                setText(e.target.value);
                setCaret(e.target.selectionStart);
                setSlashIdx(0);
                setFileIdx(0);
              }}
              onSelect={(e) => filesIn && setCaret(e.currentTarget.selectionStart)}
              onKeyDown={handleKeyDown}
              aria-label="Message U1 AI"
              placeholder={imageMode?.on ? (imageMode.from ? 'What should change?' : 'Describe the picture') : (offerSuggestion ? suggestion : '') || (filesIn ? 'Ask anything, or type @ to name a file' : 'Ask anything')}
              aria-description={offerSuggestion ? `Suggestion: ${suggestion}. Press Tab to use it or Escape to dismiss.` : undefined}
              className="custom-scroll"
            />
            {offerSuggestion && (
              <button
                type="button"
                className="chat-suggest-key"
                onClick={() => {
                  acceptSuggestion();
                  textareaRef.current?.focus();
                }}
              >
                <kbd>Tab</kbd> to use
              </button>
            )}
          </div>

          <div className="chat-box-bar">
            <div className="chat-box-left">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                hidden
                accept="image/*,.txt,.md,.json,.ts,.tsx,.js,.jsx,.py,.css,.html,.svg,.yml,.yaml,.sh,.rs,.go,.sql,.csv"
                onChange={(e) => {
                  if (e.target.files?.length) void addFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <ComposerOptions {...options} onAttach={() => fileInputRef.current?.click()}>
                {leading}
              </ComposerOptions>
            </div>

            <div className="chat-box-right">
              {streaming && Boolean(streamElapsedMs) && (
                <span className="chat-pace num" title={liveTokPerSec ? `${liveTokPerSec} tokens per second in the last answer` : undefined}>
                  <i aria-hidden="true" />
                  {(streamElapsedMs! / 1000).toFixed(0)}s
                </span>
              )}
              {trailing}
              <MicButton listening={voice.listening} transcribing={voice.transcribing} onToggle={() => void voice.toggle()} />
              {onOpenVoiceChat && <button type="button" className="chat-send" data-kind="talk" aria-label="Start voice call" title="Start voice call in this conversation" disabled={streaming || Boolean(text.trim()) || attachments.length > 0 || voice.listening || voice.transcribing} onClick={onOpenVoiceChat}><Phone aria-hidden="true" /></button>}
              <SendButtons
                streaming={streaming}
                canQueue={typed}
                canTalk={false}
                canSend={!sendBlocked && typed}
                onSend={handleSubmit}
                onStop={onStop}
                onTalk={onOpenVoiceChat}
              />
            </div>
          </div>
        </div>

        {welcome && (
          <Starters
            onStart={(prefix) => {
              setText((prev) => prefix + prev);
              textareaRef.current?.focus();
            }}
          />
        )}
      </div>
    </div>
  );
}
