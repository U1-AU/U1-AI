import { runsOnline } from '../shared/models.js';
import type { StreamEvent, TurnInfo } from '../shared/types.js';

interface Turn extends TurnInfo {
  controller: AbortController;
  listeners: Set<(event: StreamEvent) => void>;
  finished: Promise<void>;
  /** Lets a queued turn proceed, either because a slot opened or because it was stopped. */
  proceed: () => void;
}

type TurnWork = (emit: (event: StreamEvent) => void, signal: AbortSignal) => Promise<void>;

/**
 * Owns every running answer. Turns belong to the server, not to the window that started them,
 * so reloading or switching chats only detaches a listener.
 *
 * Turns that use the same model may overlap. A different model waits, because loading two large
 * models at once usually makes both slower on one computer. Models that run online never wait for that.
 */
export class TurnManager {
  private turns = new Map<string, Turn>();

  constructor(private limit: () => number = () => 2) {}

  start(conversationId: string, model: string, work: TurnWork): TurnInfo {
    if (this.turns.has(conversationId)) throw new Error('This chat is still answering.');
    let proceed = () => {};
    const ready = new Promise<void>((resolve) => {
      proceed = resolve;
    });
    const turn: Turn = {
      conversationId,
      model,
      state: 'queued',
      startedAt: Date.now(),
      controller: new AbortController(),
      listeners: new Set(),
      finished: Promise.resolve(),
      proceed,
    };
    const emit = (event: StreamEvent) => {
      for (const listener of turn.listeners) listener(event);
    };
    this.turns.set(conversationId, turn);
    turn.finished = ready
      .then(() => work(emit, turn.controller.signal))
      .catch((error) => {
        console.error('Turn failed:', error);
        emit({ type: 'error', error: error instanceof Error ? error.message : String(error) });
      })
      .finally(() => {
        this.turns.delete(conversationId);
        this.schedule();
      });
    this.schedule();
    return this.info(turn);
  }

  private schedule(): void {
    const running = [...this.turns.values()].filter((turn) => turn.state === 'running');
    for (const turn of this.turns.values()) {
      if (turn.state !== 'queued') continue;
      const fits =
        running.length === 0 ||
        (running.length < Math.max(1, this.limit()) &&
          (runsOnline(turn.model) || running.every((other) => other.model === turn.model || runsOnline(other.model))));
      // Keep arrival order: a later turn never overtakes one that is waiting.
      if (!fits) break;
      turn.state = 'running';
      running.push(turn);
      turn.proceed();
    }
  }

  /** Resolves when the turn ends. The callback stops receiving events once `detach` is called. */
  subscribe(conversationId: string, listener: (event: StreamEvent) => void) {
    const turn = this.turns.get(conversationId);
    if (!turn) return undefined;
    turn.listeners.add(listener);
    return { finished: turn.finished, detach: () => turn.listeners.delete(listener) };
  }

  stop(conversationId: string): Promise<void> {
    const turn = this.turns.get(conversationId);
    if (!turn) return Promise.resolve();
    turn.controller.abort();
    turn.proceed();
    return turn.finished;
  }

  /** Stops every turn, running or waiting, and resolves once all of them have ended. */
  stopAll(): Promise<void> {
    return Promise.all([...this.turns.keys()].map((id) => this.stop(id))).then(() => undefined);
  }

  has(conversationId: string): boolean {
    return this.turns.has(conversationId);
  }

  get size(): number {
    return this.turns.size;
  }

  private info({ conversationId, model, state, startedAt }: Turn): TurnInfo {
    return { conversationId, model, state, startedAt };
  }

  list(): TurnInfo[] {
    return [...this.turns.values()].map((turn) => this.info(turn));
  }
}
