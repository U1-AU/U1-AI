import { deviceLoad } from './system.js';
import { workloadParallelLimit } from '../shared/workload.js';
import crypto from 'node:crypto';
import { type Response } from 'express';
import type {
    ChatMessage,
    Conversation, StreamEvent
} from '../shared/types.js';
import { recordAnswer } from './analytics.js';
import { endHands } from './hands.js';
import { askModel } from './handoff.js';
import { answerWithImage } from './images.js';
import { assertMayUse, isLocalOnly, settingsFor } from './limits.js';
import { plainFailure } from './providers.js';
import { runResearch } from './research.js';
import { store } from './store.js';
import { runAssistantTurn } from './agent.js';
import { TurnManager } from './turns.js';


export const turns = new TurnManager(() => workloadParallelLimit(store.getSettings(),deviceLoad()));

export function setupSse(res: Response): (event: StreamEvent) => void {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  return (event: StreamEvent) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
  };
}

/** Streams a turn to one window. Closing the window detaches it and leaves the turn running. */
export async function streamTurn(res: Response, conversationId: string, first?: StreamEvent): Promise<void> {
  const emit = setupSse(res);
  if (first) emit(first);
  const subscription = turns.subscribe(conversationId, emit);
  if (subscription) {
    res.on('close', subscription.detach);
    await subscription.finished;
    subscription.detach();
  }
  if (!res.writableEnded) res.end();
}

/** Runs one assistant answer and always leaves the saved message in a finished state. */
export async function answer(
  conv: Conversation,
  message: ChatMessage,
  emit: (event: StreamEvent) => void,
  signal: AbortSignal,
  options: Partial<Parameters<typeof runAssistantTurn>[0]> = {},
): Promise<void> {
  const isCurrent = () => store.getConversation(conv.id) === conv;
  const deliver = emit;
  // Late events must not restore a deleted chat (or overwrite a replacement in the renderer).
  emit = event => { if (isCurrent()) deliver(event); };
  // Save progress regularly, but never write a deleted or substituted conversation back.
  const saver = setInterval(() => { if (isCurrent()) { try {store.saveConversation(conv);}catch{console.error('U1 could not persist chat progress.');} } }, 5000);
  try {
    if (signal.aborted || !isCurrent()) throw new Error('Stopped');
    if (message.image?.maker !== 'local') assertMayUse(conv, message.image?.maker ?? message.askedModel ?? conv.model);
    if (message.askedModel) {
      await askModel({ conversation: conv, message, model: message.askedModel, emit, signal });
      return;
    }
    if (message.research) {
      await runResearch({ conversation: conv, message, settings: settingsFor(conv), signal, emit, titleUpdated: options.titleUpdated });
      return;
    }
    if (message.image) {
      await answerWithImage({ conversation: conv, message, emit, signal, titleUpdated: options.titleUpdated });
      return;
    }
    await runAssistantTurn({
      ...options,
      ...(isLocalOnly(conv) && { webResearch: false, localOnly: true }),
      conversation: conv,
      assistantMessage: message,
      settings: settingsFor(conv),
      signal,
      emit,
    });
  } catch (err) {
    message.streaming = false;
    message.statusNote = undefined;
    for (const call of message.toolCalls ?? []) {
      if (call.status === 'running') {
        call.status = 'failed';
        call.error = 'Stopped before it finished.';
      }
    }
    if (signal.aborted) message.interrupted = 'stopped';
    else {
      message.error = plainFailure(err, message.askedModel ?? conv.model);
      recordAnswer(message.image?.maker ?? message.askedModel ?? conv.model, false);
      emit({ type: 'error', error: message.error });
    }
    conv.updatedAt = Date.now();
    // Deleting a chat stops its answer first; do not bring the chat back.
    if (isCurrent()) store.saveConversation(conv);
    emit({ type: 'done', message, conversation: conv });
  } finally {
    clearInterval(saver);
    endHands(conv.id);
  }
}

export function newAnswer(): ChatMessage {
  return {
    id: crypto.randomUUID(),
    role: 'assistant',
    content: '',
    thinking: '',
    createdAt: Date.now(),
    streaming: true,
  };
}

export function makeTitleFromPrompt(content: string): string {
  const cleaned = content.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'New Conversation';
  return cleaned.length > 48 ? `${cleaned.slice(0, 48).trim()}…` : cleaned;
}
