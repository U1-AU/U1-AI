import type { ChatMessage, Conversation, StreamEvent } from '../../shared/types';

/** Replaces one message and keeps every other message object, so only that message redraws. */
function patchMessage(
  conv: Conversation,
  match: (message: ChatMessage) => boolean,
  patch: (message: ChatMessage) => ChatMessage,
): Conversation {
  const index = conv.messages.findLastIndex(match);
  if (index < 0) return conv;
  const messages = conv.messages.slice();
  messages[index] = patch(messages[index]);
  return { ...conv, messages };
}

const isAnswer = (message: ChatMessage) => message.role === 'assistant';

export function applyStreamEvent(list: Conversation[], id: string, event: StreamEvent): Conversation[] {
  if (event.type === 'snapshot' || event.type === 'done') {
    const { conversation } = event;
    return list.some((c) => c.id === conversation.id)
      ? list.map((c) => (c.id === conversation.id ? conversation : c))
      : [conversation, ...list];
  }
  const update = (conv: Conversation): Conversation => {
    switch (event.type) {
      case 'meta':
        return { ...conv, title: event.conversationTitle || conv.title, model: event.model };
      case 'status':
        return patchMessage(conv, isAnswer, (m) => ({ ...m, statusNote: event.label || undefined }));
      case 'plan':
        return patchMessage(conv, isAnswer, (m) => ({ ...m, plan: event.plan }));
      case 'sources':
        return patchMessage(conv, isAnswer, (m) => ({ ...m, sources: event.sources }));
      case 'thinking':
        return patchMessage(conv, isAnswer, (m) => ({ ...m, thinking: (m.thinking ?? '') + event.delta }));
      case 'thinking_done':
        return patchMessage(conv, isAnswer, (m) => ({ ...m, thinkingDurationMs: event.durationMs }));
      case 'token':
        return patchMessage(conv, isAnswer, (m) => ({ ...m, content: m.content + event.delta }));
      case 'image_preview':
        return patchMessage(conv, isAnswer, (m) => ({ ...m, imagePreview: event.data }));
      case 'tool_call':
        return patchMessage(conv, isAnswer, (m) =>
          m.toolCalls?.some((call) => call.id === event.toolCall.id)
            ? m
            : { ...m, toolCalls: [...(m.toolCalls ?? []), event.toolCall] },
        );
      case 'tool_update':
        return patchMessage(
          conv,
          (m) => Boolean(m.toolCalls?.some((call) => call.id === event.toolCall.id)),
          (m) => ({
            ...m,
            toolCalls: m.toolCalls?.map((call) => (call.id === event.toolCall.id ? event.toolCall : call)),
          }),
        );
      case 'error':
        return patchMessage(conv, isAnswer, (m) => ({ ...m, streaming: false, error: event.error }));
    }
  };
  return list.map((conv) => (conv.id === id ? update(conv) : conv));
}

/**
 * Joins bursts of text into one update per frame. Any other event flushes the waiting text first,
 * so the order the server sent is preserved.
 */
export function batchText(deliver: (event: StreamEvent) => void, intervalMs = 50) {
  let waiting: Extract<StreamEvent, { type: 'token' | 'thinking' }> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    const event = waiting;
    waiting = undefined;
    if (event) deliver(event);
  };
  const push = (event: StreamEvent) => {
    if (event.type !== 'token' && event.type !== 'thinking') {
      flush();
      deliver(event);
      return;
    }
    if (waiting && waiting.type !== event.type) flush();
    waiting = waiting ? { ...waiting, delta: waiting.delta + event.delta } : event;
    timer ??= setTimeout(flush, intervalMs);
  };
  return { push, flush };
}
