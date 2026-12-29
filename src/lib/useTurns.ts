import { useCallback, useEffect, useRef, useState } from 'react';
import type { StreamEvent, TurnInfo } from '../../shared/types';
import { api } from './api';
import { batchText } from './streamEvents';
import { createTurnEventGate } from './turnOutcome';

type Stream = (onEvent: (event: StreamEvent) => void) => Promise<unknown>;

/**
 * Follows answers that run on the local server. Each chat has its own entry, and an answer that
 * this window did not start, or lost contact with, is picked up again.
 */
export function useTurns(onEvent: (conversationId: string, event: StreamEvent) => void) {
  const [turns, setTurns] = useState<Record<string, TurnInfo>>({});
  const following = useRef(new Set<string>());
  const handler = useRef(onEvent);
  handler.current = onEvent;

  /** Resolves when the answer is complete. Rejects only if the request itself was refused. */
  const follow = useCallback(async (id: string, model: string, start?: Stream) => {
    if (following.current.has(id)) return;
    following.current.add(id);
    setTurns((prev) => ({
      ...prev,
      [id]: prev[id] ?? { conversationId: id, model, state: 'running', startedAt: Date.now() },
    }));
    let connected = false;
    const gate = createTurnEventGate((event) => handler.current(id, event));
    const text = batchText((event) => {
      connected = true;
      gate.push(event);
    });
    try {
      if (start) {
        try {
          await start(text.push);
          text.flush();
          gate.flush();
        } catch (error) {
          if (!connected) throw error;
        }
        text.flush();
      }
      // The connection dropped before the end. The answer continues on the server, so rejoin it.
      for (let attempt = 0; !gate.finished && attempt < 20; attempt += 1) {
        try {
          await api.followTurn(id, text.push);
          text.flush();
          break;
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 500 * Math.min(attempt + 1, 6)));
        }
      }
    } finally {
      text.flush();
      gate.flush();
      following.current.delete(id);
      setTurns(({ [id]: _ended, ...rest }) => rest);
    }
  }, []);

  const busy = Object.keys(turns).length > 0;
  useEffect(() => {
    let active = true;
    const sync = async () => {
      const current = await api.getTurns().catch(() => null);
      if (!active || !current) return;
      for (const turn of current) {
        if (!following.current.has(turn.conversationId)) void follow(turn.conversationId, turn.model);
      }
      setTurns((prev) => {
        const next = { ...prev };
        for (const turn of current) if (next[turn.conversationId]) next[turn.conversationId] = turn;
        return next;
      });
    };
    void sync();
    const timer = window.setInterval(sync, busy ? 1500 : 5000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [busy, follow]);

  return { turns, follow };
}
