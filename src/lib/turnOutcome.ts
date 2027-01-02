import type { ChatMessage, StreamEvent } from '../../shared/types';

export type TurnOutcome = 'finished' | 'approval' | 'failed' | 'stopped' | 'interrupted';

export function classifyTurnOutcome(message: Pick<ChatMessage, 'error' | 'interrupted' | 'toolCalls' | 'botProposal'>): TurnOutcome {
  if (message.interrupted === 'stopped') return 'stopped';
  if (message.interrupted) return 'interrupted';
  if (message.error) return 'failed';
  if (message.botProposal?.status === 'pending') return 'approval';
  if (message.toolCalls?.some((call) => call.status === 'pending_approval')) return 'approval';
  return 'finished';
}

/** One gate per followed turn, shared across reconnect attempts. A server error can precede
 * a canonical done snapshot. Deliver that snapshot once, or the standalone error at EOF. */
export function createTurnEventGate(deliver: (event: StreamEvent) => void) {
  let terminal = false;
  let pendingError: Extract<StreamEvent, { type: 'error' }> | undefined;
  return {
    push(event: StreamEvent) {
      if (terminal) return;
      if (event.type === 'error') { pendingError = event; return; }
      if (event.type === 'done') { terminal = true; pendingError = undefined; }
      deliver(event);
    },
    flush() {
      if (!terminal && pendingError) {
        terminal = true;
        deliver(pendingError);
        pendingError = undefined;
      }
    },
    get finished() { return terminal; },
  };
}
