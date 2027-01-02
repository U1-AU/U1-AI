import type { ChatMessage, Conversation, StreamEvent } from '../shared/types.js';
import { recordAnswer } from './analytics.js';
import { streamProviderChat } from './providers.js';
import { store } from './store.js';

/** Sends one question to another model. It gets the text that the person approved and nothing else from the chat. */
export async function askModel(params: {
  conversation: Conversation;
  message: ChatMessage;
  model: string;
  emit: (event: StreamEvent) => void;
  signal: AbortSignal;
}): Promise<void> {
  const { conversation, message, model, emit, signal } = params;
  const started = Date.now();
  const settings = store.getSettings();
  emit({ type: 'meta', messageId: message.id, model });
  const question = conversation.messages.findLast((item) => item.role === 'user')?.content ?? '';
  const result = await streamProviderChat({
    settings,
    model,
    enableThinking: settings.enableThinking,
    signal,
    messages: [
      { role: 'system', content: 'You help with one question from another assistant. You cannot see files or the rest of its chat, so say what you assume. Give the answer or the exact next steps.' },
      { role: 'user', content: question },
    ],
    onToken: (delta) => {
      message.content += delta;
      emit({ type: 'token', delta });
    },
    onThinking: (delta) => {
      message.thinking = (message.thinking ?? '') + delta;
      emit({ type: 'thinking', delta });
    },
    onThinkingDone: (durationMs) => {
      message.thinkingDurationMs = durationMs;
      emit({ type: 'thinking_done', durationMs });
    },
  });
  if (signal.aborted) throw new Error('Stopped');
  if (!message.content.trim()) throw new Error('The model gave no answer. Try again, or choose another model.');
  message.streaming = false;
  message.metrics = {
    model,
    promptTokens: result.promptTokens,
    completionTokens: result.completionTokens,
    totalTokens: (result.promptTokens ?? 0) + (result.completionTokens ?? 0) || undefined,
    evalDurationMs: result.evalDurationMs,
    totalDurationMs: Date.now() - started,
    tokensPerSecond: result.tokensPerSecond,
    speedBasis: result.speedBasis,
    cost: result.cost,
  };
  store.recordModelTurn(model, result.speedBasis === 'engine' ? result.tokensPerSecond : undefined);
  recordAnswer(model, true);
  conversation.updatedAt = Date.now();
  if (store.getConversation(conversation.id) === conversation) store.saveConversation(conversation);
  emit({ type: 'done', message, conversation });
}
