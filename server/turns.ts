import { runsOnline } from '../shared/models.js';
import type { StreamEvent, TurnInfo } from '../shared/types.js';

interface Turn extends TurnInfo {
  controller: AbortController;
  listeners: Set<(event: StreamEvent) => void>;
  finished: Promise<void>;
  finish: () => void;
  preparing: boolean;
  /** Lets a queued turn proceed, either because a slot opened or because it was stopped. */
  proceed: () => void;
}

type TurnWork = (emit: (event: StreamEvent) => void, signal: AbortSignal) => Promise<void>;

export interface TurnReservation {
  signal: AbortSignal;
  start: (model: string, work: TurnWork, first?: StreamEvent) => TurnInfo;
  release: () => void;
}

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
    return this.reserve(conversationId, model).start(model, work);
  }

  /** Claim before asynchronous preparation, without occupying an inference slot. */
  reserve(conversationId: string, model: string): TurnReservation {
    if (this.turns.has(conversationId)) throw new Error('This chat is still answering.');
    let finish = () => {};
    const finished = new Promise<void>(resolve => { finish = resolve; });
    const turn: Turn = {
      conversationId, model, state: 'queued', startedAt: Date.now(), preparing: true,
      controller: new AbortController(), listeners: new Set(), finished, finish, proceed: () => {},
    };
    this.turns.set(conversationId, turn);
    const release = () => {
      // An old preparation must never remove a newer turn for the same chat.
      if (!turn.preparing || this.turns.get(conversationId) !== turn) return;
      turn.controller.abort();
      this.turns.delete(conversationId);
      turn.finish();
      this.schedule();
    };
    return {
      signal: turn.controller.signal,
      release,
      start: (actualModel, work, first) => {
        if (!turn.preparing || turn.controller.signal.aborted || this.turns.get(conversationId) !== turn) {
          throw new Error('This chat was stopped before answering.');
        }
        turn.preparing = false;
        turn.model = actualModel;
        const ready = new Promise<void>(resolve => { turn.proceed = resolve; });
        const emit = (event: StreamEvent) => {
          for (const listener of turn.listeners) {
            try { listener(event); } catch { /* A disconnected listener does not stop the answer. */ }
          }
        };
        void ready.then(() => work(emit, turn.controller.signal))
          .catch(error => {
            console.error('Turn failed:', error);
            emit({ type: 'error', error: error instanceof Error ? error.message : String(error) });
          })
          .finally(() => {
            if (this.turns.get(conversationId) === turn) this.turns.delete(conversationId);
            turn.finish();
            this.schedule();
          });
        if (first) emit(first);
        this.schedule();
        return this.info(turn);
      },
    };
  }

  private schedule(): void {
    const running = [...this.turns.values()].filter((turn) => turn.state === 'running');
    for (const turn of this.turns.values()) {
      if (turn.preparing || turn.state !== 'queued') continue;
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
    if (turn.preparing) {
      this.turns.delete(conversationId);
      turn.finish();
      this.schedule();
    } else {
      turn.proceed();
    }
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
