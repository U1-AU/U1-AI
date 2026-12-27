import { useEffect, useMemo, useState } from 'react';
import type { ModelPerformanceStat, OutsideConnection, Race, TerminalEvent, TerminalRun } from '../../shared/types';

export async function request<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body && { 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'The request failed.');
  return data;
}

export const connectionsApi = {
  list: () => request<{ connections: OutsideConnection[] }>('/api/connections').then((data) => data.connections),
  clear: () => request('/api/connections', 'DELETE'),
};

export const getModelStats = () =>
  request<{ modelStats: ModelPerformanceStat[] }>('/api/model-stats').then((data) => data.modelStats);

export const racesApi = {
  list: (root: string) =>
    request<{ races: Race[]; testCommand: string }>(`/api/races?root=${encodeURIComponent(root)}`),
  start: (race: { root: string; task: string; models: [string, string]; testCommand: string }) =>
    request<Race>('/api/races', 'POST', race),
  stop: (id: string) => request<Race>(`/api/races/${id}/stop`, 'POST', {}),
  keep: (id: string, index: number) => request<Race>(`/api/races/${id}/keep`, 'POST', { index }),
};

export const terminalApi = {
  run: (root: string, command: string) => request<TerminalRun>('/api/terminal', 'POST', { root, command }),
  stop: (id: string) => request(`/api/terminal/${id}/stop`, 'POST', {}),
  clear: (root: string) => request(`/api/terminal?root=${encodeURIComponent(root)}`, 'DELETE'),
};

const MAX_OUTPUT = 200_000;
const ESCAPES = /\u001b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\u0007]*(?:\u0007|\u001b\\))/g;
const LOCAL_URL = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d+)[^\s'"<>]*/;

export function plainOutput(text: string): string {
  return text.replace(ESCAPES, '').replace(/\r\n/g, '\n').replace(/^.*\r(?!$)/gm, '');
}

/** Follows the commands that run in one project, and finds the address of a running dev server. */
export function useTerminal(root: string | null) {
  const [runs, setRuns] = useState<TerminalRun[]>([]);
  useEffect(() => {
    setRuns([]);
    if (!root) return;
    const source = new EventSource(`/api/terminal/events?root=${encodeURIComponent(root)}`);
    source.onmessage = (message) => {
      const event = JSON.parse(message.data) as TerminalEvent;
      if (event.type === 'snapshot') setRuns(event.runs);
      else if (event.type === 'run') {
        setRuns((previous) =>
          previous.some((run) => run.id === event.run.id)
            ? previous.map((run) => (run.id === event.run.id ? event.run : run))
            : [...previous, event.run],
        );
      } else {
        setRuns((previous) =>
          previous.map((run) =>
            run.id === event.id ? { ...run, output: (run.output + event.chunk).slice(-MAX_OUTPUT) } : run,
          ),
        );
      }
    };
    return () => source.close();
  }, [root]);
  const serverUrl = useMemo(() => {
    for (const run of [...runs].reverse()) {
      if (run.exitCode !== undefined) continue;
      const match = plainOutput(run.output).match(LOCAL_URL);
      if (match) return match[0].replace(/\/\/(0\.0\.0\.0|\[::1?\])/, '//localhost');
    }
    return undefined;
  }, [runs]);
  return { runs, serverUrl };
}
