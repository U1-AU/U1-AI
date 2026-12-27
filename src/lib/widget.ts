import { every } from './every';
import { useEffect, useState } from 'react';
import type { Overview } from '../../shared/types';

export type WidgetMessage = { open: string } | { ask: string } | { new: true };

/** Reads what the widget or the menu bar asked for from the address, where it never reaches the server. */
export function messageInHash(hash: string): WidgetMessage | undefined {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const [open, ask] = [params.get('chat'), params.get('ask')];
  if (open) return { open };
  if (ask) return { ask };
  return params.has('new') ? { new: true } : undefined;
}

/** Sends a message to the main window, or opens one that finds the message in its address. */
export function tellMainWindow(channel: BroadcastChannel, message: { open: string } | { ask: string }): void {
  if (window.opener && !window.opener.closed) {
    channel.postMessage(message);
    window.opener.focus();
    return;
  }
  const hash = new URLSearchParams('open' in message ? { chat: message.open } : { ask: message.ask });
  window.open(`/#${hash}`, 'u1-main');
}

export const widgetChannel = () => new BroadcastChannel('u1-widget');

export function openWidget(): void {
  window.open('/?widget=1', 'u1-widget', 'popup,width=320,height=430');
}

export function useQuickData(): Overview | null {
  const [data, setData] = useState<Overview | null>(null);
  useEffect(() => {
    const load = () =>
      void fetch('/api/overview')
        .then((res) => (res.ok ? res.json() : null))
        .then((next) => next && setData(next), () => {});
    load();
    return every(load, 2500);
  }, []);
  return data;
}
