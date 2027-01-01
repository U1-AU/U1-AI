import { useEffect, useState } from 'react';
import { ArrowUp, Hand, X } from 'lucide-react';
import { tellMainWindow, useQuickData, widgetChannel } from '../lib/widget';
import { Elapsed, ProgressBar } from './ProgressBar';
import { modelName } from '../../shared/progress';
import { U1Logo } from './U1Logo';
import { BrandIcon } from './BrandIcon';
import { Ring } from '../ui';

/** A small window that stays on the desktop: what is running, what needs you, and a quick question. */
export function Widget() {
  const data = useQuickData();
  const [text, setText] = useState('');
  const [channel] = useState(widgetChannel);
  useEffect(() => () => channel.close(), [channel]);
  const open = (id: string) => tellMainWindow(channel, { open: id });
  const memory = data ? Math.round((data.memoryUsed / data.memoryTotal) * 100) : 0;
  const quiet = data && !data.waiting.length && !data.running.length && !data.downloads.length;
  return (
    <div className="ov-widget">
      <header className="ov-widget-head">
        <U1Logo size={20} />
        <b>U1 AI</b>
        <i className="ov-widget-engine" data-on={data?.engineOnline ?? false} title={data?.engineOnline ? 'Local engine is running' : 'Local engine is offline'} />
        <button type="button" className="ov-icon-btn" aria-label="Close" onClick={() => window.close()}>
          <X />
        </button>
      </header>
      <div className="ov-widget-list custom-scroll">
        {data?.waiting.map((item) => (
          <button key={item.id} type="button" className="ov-widget-card" data-tone="ember" onClick={() => open(item.id)}>
            <Hand aria-hidden="true" />
            <span>
              <b>{item.title}</b>
              <small>Needs your approval</small>
            </span>
          </button>
        ))}
        {data?.running.map((item) => (
          <button key={item.id} type="button" className="ov-widget-card" data-tone="iris" onClick={() => open(item.id)}>
            <i className="ov-widget-live" aria-hidden="true" />
            <span>
              <b>{item.title}</b>
              <small>
                {item.now} <Elapsed since={item.startedAt} />
              </small>
              <ProgressBar percent={item.percent} label={item.title} />
            </span>
          </button>
        ))}
        {data?.downloads.map((job) => (
          <div key={job.id} className="ov-widget-card" data-tone="aqua">
            <BrandIcon of={job.model} size={16} />
            <span>
              <b>{modelName(job.model)}</b>
              <small>Downloading, {Math.round(job.percent)}%</small>
              <ProgressBar percent={job.percent} label={job.model} />
            </span>
          </div>
        ))}
        {quiet && (
          <p className="ov-widget-quiet">
            <b>All quiet</b>
            Nothing is running.
          </p>
        )}
      </div>
      {data && (
        <div className="ov-widget-memory">
          <Ring share={memory / 100} size={30} label="Memory in use" />
          <span>Memory</span>
          <b className="num">{memory}%</b>
        </div>
      )}
      <form
        className="ov-widget-ask"
        onSubmit={(event) => {
          event.preventDefault();
          if (!text.trim()) return;
          tellMainWindow(channel, { ask: text.trim() });
          setText('');
        }}
      >
        <input aria-label="Ask anything" placeholder="Ask anything" value={text} onChange={(event) => setText(event.target.value)} />
        <button type="submit" className="ov-send" aria-label="Ask" disabled={!text.trim()}>
          <ArrowUp />
        </button>
      </form>
    </div>
  );
}
