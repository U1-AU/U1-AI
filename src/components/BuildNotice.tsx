import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { BuildInfo } from '../../shared/types';
import { sure } from './Sure';
import { Notice, NoticeLayer } from './overlays/Notices';

/** Says that a newer interface is built, in the notice stack, and reloads it when you say so and nothing would be lost. */
export function BuildNotice({ notice, ready }: { notice: BuildInfo; ready: boolean }) {
  const current = useRef({ ready, id: notice.buildId });
  current.current = { ready, id: notice.buildId };
  const [confirming, setConfirming] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const reload = async () => {
    if (!ready || confirming) return;
    setConfirming(true);
    const id = notice.buildId;
    try {
      if (
        (await sure(
          'Reload U1 AI interface?',
          'Reload interface',
          'A changed local build is available. Save open file edits, attachments and any unsent work first. This reload does not install or verify an executable update.',
        )) &&
        mounted.current &&
        current.current.ready &&
        current.current.id === id
      ) {
        window.location.reload();
      }
    } finally {
      if (mounted.current) setConfirming(false);
    }
  };
  return (
    <NoticeLayer label="Local interface update">
      <Notice
        tone="iris"
        icon={RefreshCw}
        className="ov-build"
        title="Interface update available"
        actions={
          <button type="button" className="ov-chip" data-primary disabled={!ready || confirming} onClick={() => void reload()}>
            Reload interface
          </button>
        }
      >
        <small>{ready ? 'Save unsent work before reloading.' : 'Finish active work and queued messages before reloading.'}</small>
      </Notice>
    </NoticeLayer>
  );
}
