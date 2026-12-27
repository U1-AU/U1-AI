import { useEffect, useRef, useState } from 'react';
import type { TerminalRun } from '../../../shared/types';
import { plainOutput, terminalApi } from '../../lib/local';
import { formatDuration } from '../../lib/utils';

/** Commands that the user types. Each one starts in the project folder. */
export function TerminalPanel({
  root,
  runs,
  serverUrl,
  onPreview,
  onAsk,
  busy,
  onToast,
}: {
  root: string;
  runs: TerminalRun[];
  serverUrl?: string;
  onPreview: () => void;
  onAsk: (prompt: string) => void;
  busy: boolean;
  onToast: (message: string, kind?: 'info' | 'success' | 'error') => void;
}) {
  const [command, setCommand] = useState('');
  const [recall, setRecall] = useState(0);
  const scroll = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  useEffect(() => {
    if (atBottom.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [runs]);
  const report = (error: unknown) => onToast(error instanceof Error ? error.message : String(error), 'error');

  const run = async () => {
    if (!command.trim()) return;
    try {
      await terminalApi.run(root, command);
      atBottom.current = true;
      setCommand('');
      setRecall(0);
    } catch (error) {
      report(error);
    }
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    const next = Math.max(0, Math.min(runs.length, recall + (event.key === 'ArrowUp' ? 1 : -1)));
    event.preventDefault();
    setRecall(next);
    setCommand(next ? runs[runs.length - next].command : '');
  };

  return (
    <div className="panel-body">
      <div
        ref={scroll}
        className="panel-scroll custom-scroll terminal"
        onScroll={({ currentTarget: el }) => {
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {!runs.length && (
          <div className="panel-empty">
            <strong>Run a command in this project</strong>
            <p>Your commands run as you, like in Terminal. They keep running if you close this panel.</p>
          </div>
        )}
        {runs.map((item) => {
          const output = plainOutput(item.output);
          return (
            <section key={item.id}>
              <header>
                <code>{item.command}</code>
                {item.by === 'Agent' && <small>Started by U1</small>}
                {item.offline && <small>Offline</small>}
                {item.exitCode === undefined ? (
                  <button type="button" className="link" onClick={() => void terminalApi.stop(item.id).catch(report)}>
                    Stop
                  </button>
                ) : (
                  <small data-failed={item.exitCode !== 0 && !item.stopped}>
                    {item.stopped ? 'Stopped' : item.exitCode === 0 ? 'Done' : `Exit code ${item.exitCode}`} · {formatDuration(item.durationMs ?? 0)}
                  </small>
                )}
                {Boolean(item.exitCode) && !item.stopped && (
                  <button
                    type="button"
                    className="link"
                    disabled={busy}
                    onClick={() =>
                      onAsk(`This command failed with exit code ${item.exitCode}. Find the cause and fix it.\n\n\`\`\`\n$ ${item.command}\n${output.slice(-6000)}\n\`\`\``)
                    }
                  >
                    Ask U1 to fix it
                  </button>
                )}
              </header>
              {output && <pre tabIndex={0}>{output}</pre>}
            </section>
          );
        })}
      </div>
      <form
        className="terminal-input"
        onSubmit={(event) => {
          event.preventDefault();
          void run();
        }}
      >
        <span aria-hidden>$</span>
        <input
          aria-label="Command"
          autoFocus
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder="npm run dev"
          value={command}
          onChange={(event) => setCommand(event.target.value)}
          onKeyDown={onKeyDown}
        />
        {serverUrl && (
          <button type="button" className="btn" onClick={onPreview}>
            Open preview
          </button>
        )}
        {runs.some((item) => item.exitCode !== undefined) && (
          <button type="button" className="btn quiet" onClick={() => void terminalApi.clear(root).catch(report)}>
            Clear
          </button>
        )}
      </form>
    </div>
  );
}
