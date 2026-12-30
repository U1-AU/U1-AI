import { showSettingsPart } from './SettingsPart';
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Sparkles, TriangleAlert, X } from 'lucide-react';
import type { SystemTelemetry } from '../../shared/types';
import { api } from '../lib/api';
import { notify } from '../lib/notify';
import { computerWarnings, type Warning } from '../../shared/progress';
import { sounds } from '../lib/sounds';
import type { DockTab } from './ChatHeader';

const KNOWN = 'u1:known-hosts';

/** Warnings about this computer and about new outside connections, above the chat. */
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
    for (const item of fresh) if (item.tone === 'news') window.setTimeout(() => setHidden((all) => new Set(all).add(item.id)), 12_000);
    if (fresh.some((item) => item.tone === 'bad')) sounds.warning();
    else sounds.notify();
    notify(fresh[0].tone === 'news' ? 'News from U1' : 'Warning from U1', fresh[0].text, () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const active = current.map((item) => item.id).join();
  useEffect(() => {
    setHidden((all) => new Set([...all].filter((id) => id.startsWith('host:') || active.split(',').includes(id))));
  }, [active]);

  return (
    <div className="warnings" role="status">
      <AnimatePresence>
        {list.map((item) => (
          <motion.div key={item.id} data-tone={item.tone} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
            <p>
              {item.tone === 'news' ? <Sparkles /> : <TriangleAlert />}
              <span>{item.text}</span>
              {item.action === 'unload' && (
                <button type="button" className="link" onClick={() => telemetry?.runningModels.forEach((model) => void api.unloadModel(model.name).catch(() => {}))}>
                  Free memory from idle models
                </button>
              )}
              {item.action && item.action !== 'unload' && (
                <button type="button" className="link" onClick={() => {
                  onOpen(item.action === 'models' ? 'models' : 'system');
                  if (item.action === 'upkeep') showSettingsPart('Updates and improvements');
                  else if (item.action !== 'models') showSettingsPart('Outside connections');
                }}>
                  {item.action === 'models' ? 'Remove a model' : item.action === 'upkeep' ? 'Open Settings' : 'See all connections'}
                </button>
              )}
              <button type="button" aria-label="Dismiss" onClick={() => setHidden((all) => new Set(all).add(item.id))}>
                <X />
              </button>
            </p>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
