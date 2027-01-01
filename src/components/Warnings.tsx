import { showSettingsPart } from './SettingsPart';
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Sparkles, TriangleAlert } from 'lucide-react';
import { Notice, NoticeLayer } from './overlays/Notices';
import type { SystemTelemetry } from '../../shared/types';
import { api } from '../lib/api';
import { notify } from '../lib/notify';
import { computerWarnings, type Warning } from '../../shared/progress';
import { sounds } from '../lib/sounds';
import type { DockTab } from './ChatHeader';

const KNOWN = 'u1:known-hosts';

/** Warnings about this computer and about new outside connections, in the notice stack. */
export function Warnings({ telemetry, onOpen }: { telemetry: SystemTelemetry | null; onOpen: (tab: DockTab) => void }) {
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [hosts, setHosts] = useState<Warning[]>([]);
  const said = useRef(new Set<string>());
  const outside = telemetry?.lastOutside;

  useEffect(() => {
    if (!outside) return;
    const known: string[] = JSON.parse(localStorage.getItem(KNOWN) ?? '[]');
    if (known.includes(outside.host)) return;
    localStorage.setItem(KNOWN, JSON.stringify([...known, outside.host].slice(-300)));
    setHosts((all) => [
      ...all.slice(-1),
      { id: `host:${outside.host}`, tone: 'warn', text: `U1 connected to ${outside.host} for the first time (${outside.purpose}).`, action: 'system' },
    ]);
    // It stays in the record in Settings, so the notice can go by itself.
    const id = `host:${outside.host}`;
    window.setTimeout(() => setHidden((all) => new Set(all).add(id)), 15_000);
  }, [outside?.host, outside?.purpose]);

  const current = computerWarnings(telemetry);
  const list = [...current, ...hosts].filter((item) => !hidden.has(item.id));
  const key = list.map((item) => item.id).join();
  useEffect(() => {
    const fresh = list.filter((item) => !said.current.has(item.id));
    // A problem that ended can be announced again later.
    said.current = new Set(list.map((item) => item.id));
    if (!fresh.length) return;
    // News also stays in Settings, so its notice leaves by itself, as a host notice does.
    for (const item of fresh) if (item.tone !== 'bad') window.setTimeout(() => setHidden((all) => new Set(all).add(item.id)), item.tone === 'news' ? 12_000 : 20_000);
    if (fresh.some((item) => item.tone === 'bad')) sounds.warning();
    else sounds.notify();
    notify(fresh[0].tone === 'news' ? 'News from U1' : 'Warning from U1', fresh[0].text, () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const active = current.map((item) => item.id).join();
  useEffect(() => {
    setHidden((all) => new Set([...all].filter((id) => id.startsWith('host:') || active.split(',').includes(id))));
  }, [active]);

  const open = (item: Warning) => {
    onOpen(item.action === 'models' ? 'models' : 'system');
    if (item.action === 'upkeep') showSettingsPart('Updates and improvements');
    else if (item.action !== 'models') showSettingsPart('Outside connections');
  };
  return (
    <NoticeLayer label="Warnings">
      <AnimatePresence>
        {list.map((item) => (
          <Notice
            key={item.id}
            tone={item.tone === 'news' ? 'iris' : item.tone === 'bad' ? 'bad' : 'ember'}
            icon={item.tone === 'news' ? Sparkles : TriangleAlert}
            className="ov-warning"
            onDismiss={() => setHidden((all) => new Set(all).add(item.id))}
            actions={
              item.action && (
                <button
                  type="button"
                  className="ov-chip"
                  onClick={() => (item.action === 'unload' ? telemetry?.runningModels.forEach((model) => void api.unloadModel(model.name).catch(() => {})) : open(item))}
                >
                  {item.action === 'unload' ? 'Free memory from idle models' : item.action === 'models' ? 'Remove a model' : item.action === 'upkeep' ? 'Open Settings' : 'See all connections'}
                </button>
              )
            }
          >
            <span>{item.text}</span>
          </Notice>
        ))}
      </AnimatePresence>
    </NoticeLayer>
  );
}
