import { useEffect, useState, type MutableRefObject } from 'react';
import type { BuildInfo, SystemTelemetry } from '../../shared/types';
import { api } from './api';
import { every } from './every';
import type { ToastItem } from '../components/Overlays';

interface UseTelemetryPollingOptions {
  anyTurn: boolean;
  hasActiveDownloads: boolean;
  streamStartedAt: number | null;
  initialBuildIdRef: MutableRefObject<string | null>;
  setBuildInfo: (info: BuildInfo) => void;
  pushToast: (message: string, kind?: ToastItem['kind']) => void;
}

export function useTelemetryPolling({
  anyTurn,
  hasActiveDownloads,
  streamStartedAt,
  initialBuildIdRef,
  setBuildInfo,
  pushToast,
}: UseTelemetryPollingOptions) {
  const [telemetry, setTelemetry] = useState<SystemTelemetry | null>(null);
  const [cpuHistory, setCpuHistory] = useState<number[]>([]);
  const [streamElapsedMs, setStreamElapsedMs] = useState(0);

  // Poll build stamp so app auto-reloads cleanly when updated
  useEffect(() => {
    return every(() => {
      if (anyTurn || hasActiveDownloads) return;
      void api
        .getBuildInfo()
        .then((info) => {
          setBuildInfo(info);
          if (
            initialBuildIdRef.current &&
            info.buildId &&
            info.buildId !== initialBuildIdRef.current
          ) {
            initialBuildIdRef.current = info.buildId;
            pushToast('U1 AI was updated. Opening the new version…', 'success');
            window.setTimeout(() => window.location.reload(), 900);
          }
        })
        .catch(() => {});
    }, 20_000);
  }, [anyTurn, hasActiveDownloads, initialBuildIdRef, pushToast, setBuildInfo]);

  // Poll live telemetry
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const snap = await api.getTelemetry();
        if (!alive) return;
        setTelemetry(snap);
        setCpuHistory((prev) => [...prev.slice(-29), snap.cpuPercent]);
      } catch {
        // ignore transient poll failure
      }
    };
    void poll();
    const stop = every(poll, 3000);
    return () => {
      alive = false;
      stop();
    };
  }, []);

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

  return { telemetry, cpuHistory, streamElapsedMs };
}
