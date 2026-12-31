import { useEffect, useState, type ReactNode } from 'react';
import { ArrowDownCircle, Loader2, X } from 'lucide-react';
import { showSettingsPart } from './SettingsPart';

interface AutoUpdateEventPayload {
  state?: string;
  updateAvailable?: boolean;
  commitsBehind?: number;
  newsCount?: number;
  latestNews?: string[];
  hasSensitiveChanges?: boolean;
  message?: string;
  lastCheckedAt?: string | null;
}

/**
 * Live GitHub auto-update readiness pill/banner.
 * Subscribes to `/api/upkeep/auto-update/events` and renders `null` when no update is pending.
 */
export function UpdateReadyBanner(): ReactNode {
  const [status, setStatus] = useState<AutoUpdateEventPayload | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    let active = true;
    let source: EventSource | null = null;

    try {
      source = new EventSource('/api/upkeep/auto-update/events');
    } catch {
      return;
    }

    const handleEvent = (event: MessageEvent) => {
      if (!active) return;
      try {
        const parsed = JSON.parse(String(event.data)) as AutoUpdateEventPayload;
        setStatus((prev) => {
          const prevCommits =
            typeof prev?.commitsBehind === 'number'
              ? prev.commitsBehind
              : typeof prev?.newsCount === 'number'
                ? prev.newsCount
                : 0;
          const nextCommits =
            typeof parsed.commitsBehind === 'number'
              ? parsed.commitsBehind
              : typeof parsed.newsCount === 'number'
                ? parsed.newsCount
                : 0;
          if (nextCommits > prevCommits) {
            setDismissed(false);
          }
          return parsed;
        });
      } catch {
        // Ignore malformed SSE payloads
      }
    };

    source.addEventListener('status', handleEvent);
    source.addEventListener('message', handleEvent);
    source.onerror = () => {
      // Silently ignore offline / reconnect errors
    };

    return () => {
      active = false;
      source?.removeEventListener('status', handleEvent);
      source?.removeEventListener('message', handleEvent);
      source?.close();
    };
  }, []);

  if (!status || dismissed) return null;

  const commitsBehind =
    typeof status.commitsBehind === 'number'
      ? status.commitsBehind
      : typeof status.newsCount === 'number'
        ? status.newsCount
        : 0;

  const updateAvailable =
    Boolean(status.updateAvailable) ||
    status.state === 'update_available' ||
    status.state === 'review_required' ||
    commitsBehind > 0;

  if (!updateAvailable) return null;

  const label =
    commitsBehind > 0
      ? `Update available on main (${commitsBehind} new commit${commitsBehind === 1 ? '' : 's'})`
      : 'Update available on main';

  const handleCheckAndUpdate = async () => {
    setChecking(true);
    try {
      const res = await fetch('/api/upkeep/auto-update/check-now', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trigger: 'manual' }),
      });
      if (res.ok) {
        const next = (await res.json()) as AutoUpdateEventPayload;
        setStatus(next);
      }
    } catch {
      // Silently fall back to opening settings
    } finally {
      setChecking(false);
      showSettingsPart('Updates and improvements');
    }
  };

  return (
    <div role="status" aria-live="polite" className="ov-update-pill" title={status.message || label}>
      <ArrowDownCircle className="ov-update-icon" aria-hidden="true" />
      <span className="ov-update-label">{label}</span>
      <button type="button" className="ov-update-go" disabled={checking} onClick={() => void handleCheckAndUpdate()}>
        {checking && <Loader2 className="ov-spin" aria-hidden="true" />}
        <span>{checking ? 'Checking…' : 'Check and update'}</span>
      </button>
      <button type="button" className="ov-update-close" onClick={() => setDismissed(true)} aria-label="Dismiss update notification" title="Dismiss">
        <X aria-hidden="true" />
      </button>
    </div>
  );
}
