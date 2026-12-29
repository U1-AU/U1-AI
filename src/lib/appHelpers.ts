import { cloudProviderOf, runsOnline } from '../../shared/models';
import type { AttachmentItem, Conversation, LocalTask, InstalledModel } from '../../shared/types';
import type { AlertItem } from '../components/Alerts';
import type { StudioView } from '../components/ChatHeader';
import type { AlertRecord } from './alertHistory';

export const viewOf = (conversation: Conversation): StudioView =>
  conversation.mode === 'chat' ? 'chat' : 'code';

export function isModelOnline(name: string, models: readonly InstalledModel[]): boolean {
  const found = models.find((model) => model.name === name);
  return (
    Boolean(cloudProviderOf(name)) ||
    runsOnline(name) ||
    Boolean(found?.cloud) ||
    Boolean(found?.remote)
  );
}

/** Any other model can give a second opinion. Local models come first because they cost nothing. */
export function rankSecondOpinionModels(
  models: readonly InstalledModel[],
  activeModel: string,
  localOnly: boolean,
): InstalledModel[] {
  return models
    .filter(
      (model) =>
        model.name !== activeModel &&
        !model.capabilities?.includes('embedding') &&
        !(localOnly && isModelOnline(model.name, models)),
    )
    .sort((a, b) => Number(Boolean(a.cloud || a.remote)) - Number(Boolean(b.cloud || b.remote)));
}

export function cleanTextForSpeech(rawText: string): string {
  return rawText
    .replace(/```[\s\S]*?```/g, ' code block omitted ')
    .replace(/[#*_`>~]/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .trim();
}

export function estimateContextTokens(conversation: Conversation | null): number {
  if (!conversation || conversation.messages.length === 0) return 0;
  for (let i = conversation.messages.length - 1; i >= 0; i -= 1) {
    const metrics = conversation.messages[i].metrics;
    const total = metrics?.contextTokens ?? metrics?.totalTokens;
    if (total && total > 0) return total;
  }
  const chars = conversation.messages.reduce(
    (sum, m) => sum + (m.content?.length ?? 0) + (m.thinking?.length ?? 0),
    0,
  );
  return Math.ceil(chars / 4);
}

export function formatConversationMarkdown(conversation: Conversation): string {
  return conversation.messages
    .map((m) => `### ${m.role === 'user' ? 'You' : 'U1 AI'}\n\n${m.content}`)
    .join('\n\n---\n\n');
}

export function exportFilenameForTitle(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'chat'}.md`;
}

export function buildDurableAlerts(
  records: readonly AlertRecord[],
  conversations: readonly Conversation[],
  tasks: readonly LocalTask[],
  handlers: {
    openChat: (chatId: string) => void;
    openTask: (task: LocalTask) => void;
    reviewTask: (taskId: string) => void;
    snooze: (recordId: string) => void;
  },
): AlertItem[] {
  return records.map((record) => {
    const chat =
      record.target === 'chat'
        ? conversations.find((item) => item.id === record.targetId)
        : undefined;
    const task =
      record.target === 'task'
        ? tasks.find((item) => item.id === record.targetId)
        : undefined;
    const title = chat?.title ?? task?.name ?? (record.target === 'chat' ? 'Chat' : 'Scheduled task');
    const description = {
      finished: 'finished',
      failed: 'did not finish',
      stopped: 'was stopped',
      interrupted: 'was interrupted',
      approval: 'needs your approval',
    }[record.outcome];
    return {
      id: record.id,
      message: `${title} ${description}`,
      kind:
        record.outcome === 'failed'
          ? 'error'
          : record.outcome === 'finished'
            ? 'success'
            : 'info',
      at: record.at,
      seen: record.seen,
      pending: record.outcome === 'approval',
      open: chat
        ? () => handlers.openChat(chat.id)
        : task
          ? () => {
              if (task.finishedAt === record.at && !task.running) handlers.openTask(task);
              else handlers.reviewTask(task.id);
            }
          : undefined,
      snooze: () => handlers.snooze(record.id),
    };
  });
}

export async function parseDroppedFiles(fileList: FileList): Promise<AttachmentItem[]> {
  const files = Array.from(fileList).slice(0, 6);
  const items: AttachmentItem[] = [];
  for (const file of files) {
    if (file.type.startsWith('image/')) {
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(file);
      });
      items.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        name: file.name,
        kind: 'image',
        mimeType: file.type,
        size: file.size,
        data: dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl,
        previewUrl: dataUrl,
      });
    } else {
      const text = await file.text();
      items.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        name: file.name,
        kind: 'text',
        mimeType: file.type || 'text/plain',
        size: file.size,
        data: text.slice(0, 120_000),
      });
    }
  }
  return items;
}
