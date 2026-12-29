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
    <div
      role="status"
      aria-live="polite"
      className="inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs"
      style={{
        borderColor: 'color-mix(in srgb, var(--accent-a) 35%, transparent)',
        background: 'color-mix(in srgb, var(--accent-a) 12%, transparent)',
        color: 'var(--text)',
        maxWidth: '100%',
        whiteSpace: 'nowrap',
      }}
      title={status.message || label}
    >
      <ArrowDownCircle className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-a)' }} aria-hidden="true" />
      <span className="truncate font-medium">{label}</span>
      <button
        type="button"
        disabled={checking}
        onClick={() => void handleCheckAndUpdate()}
        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-60"
        style={{
          background: 'var(--accent-a)',
          color: '#fff',
        }}
      >
        {checking && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
        <span>{checking ? 'Checking…' : 'Check & Update'}</span>
      </button>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss update notification"
        title="Dismiss"
        className="inline-flex items-center justify-center rounded-full p-0.5 opacity-70 transition-opacity hover:opacity-100"
        style={{ color: 'var(--text-2)' }}
      >
        <X className="h-3 w-3" aria-hidden="true" />
      </button>
    </div>
  );
}
