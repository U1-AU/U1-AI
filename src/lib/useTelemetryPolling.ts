import { useEffect, useRef, useState } from 'react';
import type { BuildInfo, SystemTelemetry } from '../../shared/types';
import { api } from './api';
import { every } from './every';
import { exclusivePoll } from './pollGate';
import { nextBuildNotice } from './buildNoticePolicy';

function useLiveTelemetry() {
  const [telemetry, setTelemetry] = useState<SystemTelemetry | null>(null);
  const [cpuHistory, setCpuHistory] = useState<number[]>([]);
  useEffect(() => {
    const poll = exclusivePoll(api.getTelemetry, snap => {
      setTelemetry(snap);
      setCpuHistory(previous => [...previous.slice(-29), snap.cpuPercent]);
    });
    if (!document.hidden) void poll.run();
    const stop = every(poll.run, 3000);
    return () => { stop(); poll.stop(); };
  }, []);
  return { telemetry, cpuHistory };
}

/** Notice a new build without forcing a remount of unsaved editor/attachment/queue state. */
function useBuildNotice(publish: (info: BuildInfo) => void) {
  const loaded = useRef<string | undefined>(undefined);
  const [notice, setNotice] = useState<BuildInfo>();
  useEffect(() => {
    const poll = exclusivePoll(api.getBuildInfo, info => {
      publish(info);
      const result = nextBuildNotice(loaded.current, info);
      loaded.current = result.loaded;
      // Keep an existing notice on a transient missing stamp. A return to the loaded
      // stamp (e.g. rollback) clears it because the current renderer is again current.
      if (result.pending) setNotice(previous => previous?.buildId === result.pending?.buildId ? previous : result.pending);
      else if (info.buildId === loaded.current && info.buildId !== 'initial') setNotice(undefined);
    });
    if (!document.hidden) void poll.run();
    const stop = every(poll.run, 20_000);
    return () => { stop(); poll.stop(); };
  }, [publish]);
  return notice;
}

export function useTelemetryPolling({
  streamStartedAt,
  setBuildInfo,
}: {
  streamStartedAt: number | null;
  setBuildInfo: (info: BuildInfo) => void;
}) {
  const { telemetry, cpuHistory } = useLiveTelemetry();
  const buildNotice = useBuildNotice(setBuildInfo);
  const [streamElapsedMs, setStreamElapsedMs] = useState(0);

  // Stream elapsed timer
  useEffect(() => {
    if (!streamStartedAt) {
      setStreamElapsedMs(0);
      return;
    }
    const id = window.setInterval(() => {
      setStreamElapsedMs(Date.now() - streamStartedAt);
    }, 120);
    return () => window.clearInterval(id);
  }, [streamStartedAt]);

  return { telemetry, cpuHistory, streamElapsedMs, buildNotice };
}
