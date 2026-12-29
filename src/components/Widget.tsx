import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { tellMainWindow, useQuickData, widgetChannel } from '../lib/widget';
import { Elapsed, ProgressBar } from './ProgressBar';
import { modelName } from '../../shared/progress';
import { U1Logo } from './U1Logo';

/** A small window that stays on the desktop: what is running, what needs you, and a quick question. */
export function Widget() {
  const data = useQuickData();
  const [text, setText] = useState('');
  const [channel] = useState(widgetChannel);
  useEffect(() => () => channel.close(), [channel]);
  const open = (id: string) => tellMainWindow(channel, { open: id });
  const memory = data ? Math.round((data.memoryUsed / data.memoryTotal) * 100) : 0;
  return (
    <div className="widget">
      <header>
        <U1Logo size={22} />
        <b>U1 AI</b>
        <i data-on={data?.engineOnline ?? false} title={data?.engineOnline ? 'Local engine is running' : 'Local engine is offline'} />
        <button type="button" aria-label="Close" onClick={() => window.close()}>
          <X />
        </button>
      </header>
      <div className="widget-list custom-scroll">
        {data?.waiting.map((item) => (
          <button key={item.id} type="button" data-group="needs" onClick={() => open(item.id)}>
            <b>{item.title}</b>
            <small>Needs your approval</small>
          </button>
        ))}
        {data?.running.map((item) => (
          <button key={item.id} type="button" onClick={() => open(item.id)}>
            <b>{item.title}</b>
            <small>
              {item.now} <Elapsed since={item.startedAt} />
            </small>
            <ProgressBar percent={item.percent} label={item.title} />
          </button>
        ))}
        {data?.downloads.map((job) => (
          <div key={job.id}>
            <b>{modelName(job.model)}</b>
            <small>Downloading, {Math.round(job.percent)}%</small>
            <ProgressBar percent={job.percent} label={job.model} />
          </div>
        ))}
        {data && !data.waiting.length && !data.running.length && !data.downloads.length && <p>Nothing is running.</p>}
      </div>
      {data && (
        <div className="widget-memory">
          Memory <ProgressBar percent={memory} label="Memory in use" /> {memory}%
        </div>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!text.trim()) return;
          tellMainWindow(channel, { ask: text.trim() });
          setText('');
        }}
      >
        <input aria-label="Ask anything" placeholder="Ask anything..." value={text} onChange={(event) => setText(event.target.value)} />
      </form>
    </div>
  );
}
