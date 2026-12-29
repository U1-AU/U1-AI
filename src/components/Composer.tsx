import { canOfferSuggestion, suggestionKeyAction } from '../../shared/suggestionPolicy';
import { useRef, useState, useEffect, type KeyboardEvent, type DragEvent, type ReactNode } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Wand2,
    ArrowUp,
    AudioLines,
    Bot,
    Brain, Code2,
    Eye,
    ImagePlus,
    FileCode2, Layers,
    Lightbulb,
    Loader2, Mic,
    MicOff, PenLine, ChartNoAxesCombined, Telescope, Square,
    X,
    Zap
} from 'lucide-react';
import { ImageBar } from './Pictures';
import { asksForImage } from '../../shared/images';
import type { ImageMode } from '../lib/useImageMode';
import { ComposerOptions, type ComposerOptionsProps } from './ComposerOptions';
import type { AttachmentItem, InstalledModel } from '../../shared/types';
import { getSuperpower } from '../lib/superpowers';
import { pullsApi } from '../lib/pulls';
import { findFiles, wordAt } from '../lib/mentions';
import { cn, formatBytes } from '../lib/utils';

interface ComposerProps {
  /** Outside connections are blocked */
  offline?: boolean;
  /** Extra controls beside the attach button */
  leading?: ReactNode;
  /** The model, beside the microphone */
  trailing?: ReactNode;
  onSend: (text: string, attachments: AttachmentItem[]) => void;
  onStop: () => void;
  streaming: boolean;
  disabled?: boolean;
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
  draftId:string;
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

const SLASH_COMMANDS = [
  { cmd: '/canvas ', label: 'Interactive page', desc: 'Build a page or small app you can use', icon: Layers },
  { cmd: '/code ', label: 'Write code', desc: 'With a short explanation', icon: Code2 },
  { cmd: '/review ', label: 'Review code', desc: 'Find bugs and security problems', icon: Eye },
  { cmd: '/agent ', label: 'Task in this folder', desc: 'Read the files first, then suggest changes', icon: Bot },
  { cmd: '/image ', label: 'Picture', desc: 'Make a picture from a description', icon: ImagePlus },
  { cmd: '/explain ', label: 'Explain', desc: 'Step by step, with examples', icon: Brain },
];

const titleOf = (name: string) => {
  const words = name.split(':').at(-1)!.replace(/[-_]+/g, ' ');
  return words[0].toUpperCase() + words.slice(1);
};
/** A skill as it is typed: "Weekly review" is /weekly-review */
const slashName = (name: string) => name.trim().toLowerCase().replace(/\s+/g, '-');

export function Composer({
  offline = false,
  onSend,
  onStop,
  streaming,
  disabled,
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
  compact = false, welcome, draftId, leading, trailing, filesIn,
  imageMode,
  onAddKey,
  incomingAttachments,
  onConsumeIncomingAttachments,
  onToast,
  cpuSpeedLimit,
  powerSource,
}: ComposerProps) {
  const draftKey='u1:draft:'+draftId;
  const [text,setText]=useState(()=>{ try { return sessionStorage.getItem(draftKey)??''; } catch { return ''; } });
  useEffect(()=>{
    try {
      if(text)sessionStorage.setItem(draftKey,text);
      else sessionStorage.removeItem(draftKey);
    } catch { /* draft remains in memory */ }
  },[text,draftKey]);
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const offerSuggestion = canOfferSuggestion({text,suggestion,streaming,disabled,imageMode:imageMode?.on,attachments:attachments.length});
  const acceptSuggestion = () => {
    if (!offerSuggestion || !suggestion) return;
    setText(suggestion);
    onDismissSuggestion?.();
  };
  const [dragging, setDragging] = useState(false);
  const [slashIdx, setSlashIdx] = useState(0);
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  // Receive files dragged anywhere onto the app window
  useEffect(() => {
    if (incomingAttachments && incomingAttachments.length > 0) {
      setAttachments((prev) => [...prev, ...incomingAttachments].slice(0, 6));
      onConsumeIncomingAttachments?.();
    }
  }, [incomingAttachments, onConsumeIncomingAttachments]);

  // Native Option+Space quick-summon focus handler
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
  const showThermalGuard =
    !autoRouteEnabled && isHeavyModel && ((cpuSpeedLimit !== undefined && cpuSpeedLimit < 75) || powerSource === 'Battery');

  const toggleVoiceInput = async () => {
    if (listening && mediaRecRef.current) {
      mediaRecRef.current.stop();
      setListening(false);
      return;
    }
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    // Prefer 100% offline whisper-cli + ffmpeg backend when available
    try {
      const st = (await fetch('/api/voice/status').then((r) => (r.ok ? r.json() : null))) as {
        available?: boolean;
      } | null;
      if (st?.available && typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined') {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const rec = new MediaRecorder(stream);
        chunksRef.current = [];
        rec.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunksRef.current.push(ev.data);
        };
        rec.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
          chunksRef.current = [];
          if (blob.size < 200) return;
          setTranscribing(true);
          const reader = new FileReader();
          reader.onload = async () => {
            try {
              const dataUrl = String(reader.result || '');
              const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
              const res = await fetch('/api/voice/transcribe', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ audioBase64: base64, mimeType: blob.type }),
              });
              const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string; durationMs?: number };
              if (res.ok && data.text) {
                setText((prev) => (prev.trim() ? `${prev.trimEnd()} ${data.text}` : data.text || ''));
                onToast?.('Written down on this computer', 'success');
              } else {
                onToast?.(data.error || 'No speech detected in clip.', 'info');
              }
            } catch (err) {
              onToast?.(err instanceof Error ? err.message : 'Offline transcription failed', 'error');
            } finally {
              setTranscribing(false);
            }
          };
          reader.readAsDataURL(blob);
        };
        mediaRecRef.current = rec;
        rec.start();
        setListening(true);
        return;
      }
    } catch {
      // fall through to browser SpeechRecognition
    }

    // Some browsers send speech to their maker's servers to turn it into text.
    if (offline) {
      onToast?.('Voice input in this browser needs an outside connection, and those are blocked.', 'info');
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
        onerror: ((ev: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
        onerror: ((ev: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Rec) {
      onToast?.('Microphone unavailable — grant mic permission in macOS System Settings.', 'info');
      return;
    }
    const rec = new Rec();
    rec.lang = 'en-US';
    rec.continuous = true;
    rec.interimResults = true;
    const baseText = text ? `${text.trimEnd()} ` : '';
    rec.onresult = (ev) => {
      let transcript = '';
      for (let i = 0; i < ev.results.length; i += 1) {
        transcript += ev.results[i][0].transcript;
      }
      setText(baseText + transcript);
    };
    rec.onerror = (ev) => {
      setListening(false);
      if (ev.error && ev.error !== 'no-speech' && ev.error !== 'aborted') {
        onToast?.(`Microphone error: ${ev.error}`, 'error');
      }
    };
    rec.onend = () => {
      setListening(false);
    };
    recognitionRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  };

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
  const slashItems = showSlash
    ? [
        ...SLASH_COMMANDS.filter((s) => (imageMode || s.cmd !== '/image ') && s.cmd.trim().startsWith(text.trim().toLowerCase())).map((item) => ({ ...item, skill: undefined })),
        ...options.ownSkills.flatMap((skill) => {
          const name = slashName(skill.name);
          return name.includes(text.trim().slice(1).toLowerCase()) ? [{ cmd: `/${name} `, label: titleOf(skill.name), desc: skill.description, icon: Wand2, skill: skill.id }] : [];
        }),
      ].slice(0, 40)
    : [];

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 210)}px`;
  }, [text]);

  const readFiles = async (fileList: FileList | File[]) => {
    const next: AttachmentItem[] = [];
    for (const file of Array.from(fileList).slice(0, 6)) {
      if (file.type.startsWith('image/')) {
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.readAsDataURL(file);
        });
        const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
        next.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          name: file.name,
          kind: 'image',
          mimeType: file.type,
          size: file.size,
          data: base64,
          previewUrl: dataUrl,
        });
      } else {
        const content = await file.text();
        next.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          name: file.name,
          kind: 'text',
          mimeType: file.type || 'text/plain',
          size: file.size,
          data: content.slice(0, 120_000),
        });
      }
    }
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
    if ((!trimmed && attachments.length === 0) || disabled) return;
    let promptText = trimmed;
    if (trimmed.startsWith('/canvas ')) {
      promptText = `Build a complete, self-contained, futuristic animated single-file HTML/CSS/JS prototype inside a \`\`\`html code block for:\n\n${trimmed.slice(8)}`;
    } else if (trimmed.startsWith('/review ')) {
      promptText = `Perform a thorough code review focusing on bugs, security, edge cases, and maintainability:\n\n${trimmed.slice(8)}`;
    } else if (trimmed.startsWith('/code ')) {
      promptText = `Write clean, well-typed, production-ready code for:\n\n${trimmed.slice(6)}`;
    } else if (trimmed.startsWith('/explain ')) {
      promptText = `Explain clearly step by step with concrete examples:\n\n${trimmed.slice(9)}`;
    } else if (trimmed.startsWith('/agent ')) {
      promptText = trimmed.slice(7);
    }
    try { sessionStorage.removeItem(draftKey); } catch { /* storage unavailable */ }
    onSend(promptText, attachments);
    setText('');
    setAttachments([]);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if(e.nativeEvent.isComposing)return;
    if (showSlash && slashItems.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashIdx((i) => (i + 1) % slashItems.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashIdx((i) => (i - 1 + slashItems.length) % slashItems.length);
        return;
      }
      if ((e.key === 'Tab' && !e.shiftKey) || (e.key === 'Enter' && !e.shiftKey)) {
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
      if ((e.key === 'Tab' && !e.shiftKey) || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault();
        pickFile(fileItems[fileIdx] ?? fileItems[0]);
        return;
      }
      if (e.key === 'Escape') {
        setCaret(-1);
        return;
      }
    }
    const suggestionAction = suggestionKeyAction(offerSuggestion,e);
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
    if (e.dataTransfer.files?.length) {
      void readFiles(e.dataTransfer.files);
    }
  };

  return (
    <div className={cn('compose relative z-20 shrink-0', compact ? 'px-2 pb-2 pt-2' : 'px-4 pb-4 pt-2')}>
      <div className={compact ? 'w-full' : 'mx-auto max-w-[768px]'}>
        {/* Slash command popup */}
        <AnimatePresence>
          {showSlash && slashItems.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              className="slash-menu custom-scroll"
            >
              {slashItems.map((item, idx) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.skill ?? item.cmd}
                    ref={(node) => {
                      if (idx === slashIdx) node?.scrollIntoView({ block: 'nearest' });
                    }}
                    onClick={() => pickCommand(item.cmd, '', item.skill)}
                    type="button"
                    aria-selected={idx === slashIdx}
                  >
                    <Icon />
                    <b>{item.label}</b>
                    <small>{item.desc}</small>
                    <code>{item.cmd.trim()}</code>
                  </button>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>

        {fileItems.length > 0 && (
          <div className="file-names" role="listbox" aria-label="Files">
            {fileItems.map((file, index) => (
              <button
                key={file}
                type="button"
                role="option"
                aria-selected={index === fileIdx}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pickFile(file)}
              >
                <FileCode2 />
                <b>{file.slice(file.lastIndexOf('/') + 1)}</b>
                <small>{file.slice(0, Math.max(0, file.lastIndexOf('/')))}</small>
              </button>
            ))}
          </div>
        )}

        {/* Smart Pick Live Routing Strip / Vision Warning */}
        <AnimatePresence>
          {hasImageAttached && !autoRouteEnabled && !currentModelHasVision && visionAlternative && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/12 px-3 py-1.5 text-[12px] text-amber-100"
            >
              <span className="flex items-center gap-1.5">
                <Eye className="h-3.5 w-3.5 text-amber-300" />
                <span>
                  <strong className="font-mono">{activeModel}</strong> is text-only — switch to{' '}
                  <strong className="font-mono">{visionAlternative.name}</strong> to read this image.
                </span>
              </span>
              {onSwitchModel && (
                <button
                  type="button"
                  onClick={() => onSwitchModel(visionAlternative.name)}
                  className="shrink-0 rounded-lg bg-amber-300 px-2.5 py-0.5 text-[12px] font-semibold text-slate-950"
                >
                  Switch
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* The message box. Its edge lights up while U1 answers or listens. */}
        <div
          className="composer-ring"
          data-active={streaming || listening || dragging ? 'true' : 'false'}
        >
        <motion.div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={cn(
            'composer-inner',
            dragging && 'dropping',
          )}
        >
          {/* Inline thermal & speed guardrail for heavy models */}
          <AnimatePresence>
            {showThermalGuard && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="mb-1.5 flex items-center justify-between gap-2 rounded-md border border-amber-400/25 bg-amber-950/25 px-2.5 py-1 font-mono text-[12px] text-amber-200"
              >
                <span>
                  {activeModel} may load slowly ({powerSource === 'Battery' ? 'on Battery' : 'throttled'}
                  {cpuSpeedLimit !== undefined ? ` · CPU Limit ${cpuSpeedLimit}%` : ''}).
                </span>
                {onSwitchModel && installedModels.some(m=>m.name==='qwen3.5:4b') && (
                  <button
                    type="button"
                    onClick={() => onSwitchModel('qwen3.5:4b')}
                    className="shrink-0 rounded border border-amber-300/35 bg-amber-400/15 px-1.5 py-0.5 text-[12px] font-semibold text-amber-100 hover:bg-amber-400/25"
                  >
                    Use a smaller model
                  </button>
                )}
              </motion.div>
            )}
          </AnimatePresence>
          {/* Active Superpower badge */}
          <AnimatePresence>
            {activePowerDef && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="flex items-center gap-2 px-1.5 pb-1.5"
              >
                <span
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] font-medium shadow-[0_0_16px_rgba(0,0,0,0.25)]',
                    activePowerDef.badgeClass,
                  )}
                >
                  <Zap className="h-3 w-3 shrink-0" />
                  <span>{activePowerDef.label}</span>
                  <span className="hidden text-[12px] opacity-75 sm:inline">
                    · {activePowerDef.shortDesc}
                  </span>
                                      <button
                      type="button"
                      onClick={() => options.onSkill(null)}
                      className="ml-0.5 rounded-full p-0.5 opacity-80 transition hover:bg-white/15 hover:opacity-100"
                      title="Go back to normal"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                </span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Attachment chips */}
          <AnimatePresence>
            {attachments.length > 0 && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="flex flex-wrap gap-2 px-1.5 pb-2"
              >
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center gap-2 rounded-xl border border-white/[0.1] bg-white/[0.05] p-1 pr-2 text-xs text-zinc-200"
                  >
                    {att.kind === 'image' ? (
                      <img
                        src={att.previewUrl}
                        alt={att.name}
                        className="h-8 w-8 rounded-lg object-cover"
                      />
                    ) : (
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent-a)]">
                        <FileCode2 className="h-4 w-4" />
                      </div>
                    )}
                    <div className="max-w-[140px]">
                      <div className="truncate font-medium">{att.name}</div>
                      <div className="text-[12px] text-zinc-400">{formatBytes(att.size)}</div>
                    </div>
                    <button
                      onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                      className="rounded-md p-0.5 text-zinc-400 hover:bg-white/10 hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </motion.div>
            )}
          </AnimatePresence>

          {imageMode?.on && <ImageBar mode={imageMode} onAddKey={onAddKey} />}
          {imageMode && !imageMode.on && asksForImage(text) && (
            <button type="button" className="image-offer" onClick={() => imageMode.start()}>
              <ImagePlus /> Make this as a picture
            </button>
          )}
          <textarea
            ref={textareaRef}
            rows={1}
            value={text}
            onChange={(e) => {
              const typed = /^\/(\S+)\s$/.exec(e.target.value);
              const own = typed && !SLASH_COMMANDS.some((item) => item.cmd === `/${typed[1]} `) && options.ownSkills.find((skill) => slashName(skill.name) === typed[1].toLowerCase());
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
            className="custom-scroll w-full resize-none bg-transparent px-2 py-1.5 text-[14.5px] leading-relaxed text-zinc-100 placeholder-zinc-500 outline-none"
          />
          {offerSuggestion && (
            <button type="button" className="suggest-key" onClick={() => { acceptSuggestion(); textareaRef.current?.focus(); }}>
              <kbd>Tab</kbd> to use
            </button>
          )}

          <div className="controls flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                accept="image/*,.txt,.md,.json,.ts,.tsx,.js,.jsx,.py,.css,.html,.svg,.yml,.yaml,.sh,.rs,.go,.sql,.csv"
                onChange={(e) => {
                  if (e.target.files?.length) void readFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <ComposerOptions {...options} onAttach={() => fileInputRef.current?.click()}>
                {leading}
              </ComposerOptions>
            </div>

            <div className="voice flex shrink-0 items-center gap-1.5">
              {streaming && Boolean(streamElapsedMs) && (
                <span className="pace" title={liveTokPerSec ? `${liveTokPerSec} tokens per second in the last answer` : undefined}>
                  {(streamElapsedMs! / 1000).toFixed(0)}s
                </span>
              )}
              {trailing}
              <button
                type="button"
                onClick={() => void toggleVoiceInput()}
                disabled={transcribing}
                className={cn(
                  'mic', listening && 'on', transcribing && 'busy',
                )}
                title={
                  transcribing
                    ? 'Writing down what you said…'
                    : listening
                      ? 'Stop recording & transcribe locally'
                      : 'Dictate'
                }
              >
                {transcribing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span className="font-mono text-[12px]">Writing…</span>
                  </>
                ) : listening ? (
                  <>
                    <span className="flex h-3.5 items-end gap-[2px]">
                      <i className="voice-bar h-3 w-[2px] rounded-full bg-emerald-300" style={{ animationDelay: '0ms' }} />
                      <i className="voice-bar h-3.5 w-[2px] rounded-full bg-emerald-300" style={{ animationDelay: '180ms' }} />
                      <i className="voice-bar h-2.5 w-[2px] rounded-full bg-emerald-300" style={{ animationDelay: '340ms' }} />
                    </span>
                    <MicOff className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <Mic className="h-4 w-4" />
                )}
              </button>

              {streaming && Boolean(text.trim() || attachments.length) && (
                <motion.button key="later" type="button" whileTap={{ scale: 0.9 }} initial={{ scale: 0.7 }} animate={{ scale: 1 }} onClick={handleSubmit} className="go" aria-label="Send after this answer" title="Send after this answer (Enter)">
                  <ArrowUp />
                </motion.button>
              )}
              {streaming ? (
                <motion.button key="stop" type="button" whileTap={{ scale: 0.9 }} initial={{ scale: 0.7 }} animate={{ scale: 1 }} onClick={onStop} className="go" data-stop aria-label="Stop" title="Stop">
                  <Square />
                </motion.button>
              ) : onOpenVoiceChat && !text.trim() && !attachments.length ? (
                <motion.button key="talk" type="button" whileTap={{ scale: 0.9 }} initial={{ scale: 0.7 }} animate={{ scale: 1 }} onClick={onOpenVoiceChat} className="go" aria-label="Talk with U1" title="Talk with U1">
                  <AudioLines />
                </motion.button>
              ) : (
                <motion.button key="send" type="button" whileTap={{ scale: 0.9 }} initial={{ scale: 0.7 }} animate={{ scale: 1 }} onClick={handleSubmit} disabled={disabled || (!text.trim() && attachments.length === 0)} className="go" aria-label="Send" title="Send (Enter)">
                  <ArrowUp />
                </motion.button>
              )}
            </div>
          </div>
        </motion.div>
        </div>

        {welcome&&<div className="suggestions">
          {([
            [Code2,'Build something','#9b8cff','Help me build '],
            [PenLine,'Write a draft','#5ab0ff','Help me draft '],
            [Lightbulb,'Brainstorm','#ffc778','Brainstorm ideas for '],
            [ChartNoAxesCombined,'Find patterns','#69d8be','Analyze the following and identify key patterns: '],
            [Telescope,'Look into it','#f198c6','Research the following question and identify gaps in the evidence: '],
          ] as const).map(([Icon,label,color,prefix])=><button key={label} onClick={()=>{
            setText(prev=>prefix+prev);textareaRef.current?.focus();
          }}><Icon size={16} color={color}/>{label}</button>)}
        </div>}
      </div>
    </div>
  );
}
