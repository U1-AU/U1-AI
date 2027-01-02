import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUp, ChevronLeft, Download, Globe, Lock, RefreshCw, ShieldCheck, Square, Trash2, TriangleAlert, Unlock, WifiOff } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { PhoneCall, PhoneMessage, PhoneView } from '../../shared/phone';

export const OFFLINE_QUEUE_KEY = 'u1:phone:offline-queue';
export const PIN_HASH_KEY = 'u1:phone:pin-hash';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface QueuedPhoneMessage {
  pairingId?: string;
  id: string;
  chat?: string;
  text: string;
  queuedAt: number;
}

class Refused extends Error {
  constructor(message: string, readonly needsCode: boolean) {
    super(message);
  }
}
async function ask<T>(path: string, body?: object): Promise<T> {
  const answer = await fetch(`/phone/${path}`, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {
    throw new Error('Your computer can’t be reached. It must be awake, with U1 AI open, on the same Wi-Fi.');
  });
  const data = await answer.json();
  if (!answer.ok) throw new Refused(data.error, Boolean(data.needsCode));
  return data as T;
}
const ago = (at: number) => {
  const minutes = Math.round((Date.now() - at) / 60_000);
  return minutes < 1 ? 'now' : minutes < 60 ? `${minutes} min` : minutes < 1440 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes / 1440)} d`;
};
const say = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Pure-JS FIPS 180-4 SHA-256 fallback when WebCrypto subtle is unavailable (e.g. non-secure dev contexts). */
function sha256FallbackHex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const k = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + s1 + ch + k[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }
  return h.map((v) => v.toString(16).padStart(8, '0')).join('');
}

/** Hashes a quick PIN as SHA-256 hex via WebCrypto (with pure-JS SHA-256 fallback). Never stores plaintext. */
export async function hashPhonePin(pin: string): Promise<string> {
  const salted = `u1:phone:pin:${pin}`;
  if (typeof globalThis.crypto?.subtle?.digest === 'function') {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(salted));
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  return sha256FallbackHex(salted);
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function messagesForPairing(items: QueuedPhoneMessage[], pairingId?: string) {
  return pairingId ? items.filter(item => item.pairingId === pairingId) : [];
}

function readOfflineQueue(): QueuedPhoneMessage[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is QueuedPhoneMessage =>
        Boolean(item) && typeof item.id === 'string' && typeof item.text === 'string' && typeof item.queuedAt === 'number',
    );
  } catch {
    return [];
  }
}

function writeOfflineQueue(items: QueuedPhoneMessage[]) {
  try {
    if (items.length === 0) localStorage.removeItem(OFFLINE_QUEUE_KEY);
    else localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(items));
    return true;
  } catch {
    return false;
  }
}

function readPinHash(): string {
  try {
    return localStorage.getItem(PIN_HASH_KEY) || '';
  } catch {
    return '';
  }
}

function writePinHash(hash: string) {
  try {
    if (!hash) localStorage.removeItem(PIN_HASH_KEY);
    else localStorage.setItem(PIN_HASH_KEY, hash);
  } catch {
    return false;
  }
  return true;
}

function PinLockScreen({
  storedHash,
  onUnlock,
  onResetAndDisconnect,
}: {
  storedHash: string;
  onUnlock: () => void;
  onResetAndDisconnect: () => Promise<void>;
}) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);

  const unlock = async (event: FormEvent) => {
    event.preventDefault();
    if (pin.length < 4 || checking) return;
    setChecking(true);
    setError('');
    try {
      const candidate = await hashPhonePin(pin);
      if (constantTimeEqual(candidate, storedHash)) {
        setPin('');
        onUnlock();
      } else {
        setError('Incorrect PIN. Try again.');
        setPin('');
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <form className="pair" onSubmit={unlock}>
      <Lock style={{ width: 44, height: 44, color: 'var(--accent)' }} />
      <h1>Session locked</h1>
      <p>Enter your Quick PIN to unlock your U1 AI companion session on this phone.</p>
      <input
        aria-label="Quick PIN"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        maxLength={8}
        placeholder="••••"
        value={pin}
        onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 8))}
      />
      {error && <p role="alert">{error}</p>}
      <button className="main" disabled={checking || pin.length < 4}>
        {checking ? 'Checking…' : 'Unlock'}
      </button>
      <button type="button" className="leave" disabled={checking} onClick={async () => {
        setChecking(true);
        try { await onResetAndDisconnect(); }
        catch (failure) { setError(say(failure)); }
        finally { setChecking(false); }
      }}>
        Forgot PIN? Reset &amp; disconnect
      </button>
    </form>
  );
}

function Pair({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState(() => location.hash.replace(/\D/g, '').slice(0, 8));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await ask('pair', { code });
      history.replaceState(null, '', '/');
      onDone();
    } catch (failure) {
      setError(say(failure));
    }
    setBusy(false);
  };
  return (
    <form className="pair" onSubmit={send}>
      <img src="/u1-mark.svg" alt="" width={56} height={56} />
      <h1>Connect to U1 AI</h1>
      <p>On your computer, open Settings, Phone, and choose Add a phone. Then type the code that it shows.</p>
      <input aria-label="Code" inputMode="numeric" autoComplete="one-time-code" maxLength={9} placeholder="1234 5678" value={code.replace(/(\d{4})(?=\d)/, '$1 ')} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 8))} />
      {error && <p role="alert">{error}</p>}
      <button className="main" disabled={busy || code.length < 8}>
        {busy ? 'Connecting…' : 'Connect'}
      </button>
    </form>
  );
}

const lineKind = (line: string) => (/^\+(?!\+\+)/.test(line) ? 'added' : /^-(?!--)/.test(line) ? 'removed' : undefined);

/** Shows exactly what will happen before the buttons that allow it. */
function Waiting({ calls, onDecide }: { calls: PhoneCall[]; onDecide: (ids: string[], approved: boolean) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const decide = (approved: boolean) => {
    setBusy(true);
    void onDecide(calls.map((call) => call.id), approved).finally(() => setBusy(false));
  };
  return (
    <motion.section className="waiting" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
      <h2>{calls.length === 1 ? 'Waiting for your answer' : `${calls.length} things wait for your answer`}</h2>
      {calls.map((call) => (
        <div key={call.id}>
          <p>{call.summary}</p>
          {call.command && <pre tabIndex={0}>{call.command}</pre>}
          {call.input && <pre tabIndex={0}>{call.input}</pre>}
          {call.network && (
            <p className="flag">
              <Globe /> Uses the internet
            </p>
          )}
          {call.riskReasons?.map((reason) => (
            <p key={reason} className="flag risk">
              <TriangleAlert /> {reason}
            </p>
          ))}
          {call.diff && (
            <pre className="diff" tabIndex={0}>
              {call.diff.split('\n').map((line, index) => (
                <span key={index} className={lineKind(line)}>
                  {line + '\n'}
                </span>
              ))}
            </pre>
          )}
        </div>
      ))}
      <footer>
        <button type="button" disabled={busy} onClick={() => decide(false)}>
          Reject
        </button>
        <button type="button" className="main" disabled={busy} onClick={() => decide(true)}>
          {calls.length === 1 ? 'Approve' : 'Approve all'}
        </button>
      </footer>
    </motion.section>
  );
}

function Message({ message }: { message: PhoneMessage }) {
  const done = message.calls.filter((call) => call.status !== 'pending_approval');
  return (
    <article className={message.role}>
      {done.length > 0 && (
        <details>
          <summary>
            {done.length} {done.length === 1 ? 'action' : 'actions'}
          </summary>
          <ul>
            {done.map((call) => (
              <li key={call.id}>
                {call.summary}
                {call.status === 'failed' && <small>{call.error || 'Failed'}</small>}
                {call.status === 'rejected' && <small>Rejected</small>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {message.role === 'user' ? <p>{message.text}</p> : message.text && <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a> }}>{message.text}</ReactMarkdown>}
      {message.error && <p role="alert">{message.error}</p>}
    </article>
  );
}

export function Phone() {
  const [view, setView] = useState<PhoneView>();
  const [paired, setPaired] = useState(true);
  const [error, setError] = useState('');
  const [chat, setChat] = useState<string>();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  // PWA Install Prompt state
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installing, setInstalling] = useState(false);

  // Offline queue & connectivity state
  const [online, setOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [queue, setQueue] = useState<QueuedPhoneMessage[]>(() => readOfflineQueue());
  const [flushing, setFlushing] = useState(false);
  const flushingRef = useRef(false);

  // Optional Quick PIN Lock state (SHA-256 hash stored in localStorage — never plaintext)
  const [pinHash, setPinHash] = useState<string>(() => readPinHash());
  const [locked, setLocked] = useState<boolean>(() => Boolean(readPinHash()));
  const [pinPanelOpen, setPinPanelOpen] = useState(false);
  const [pinDraft, setPinDraft] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinMessage, setPinMessage] = useState('');

  const page = useRef<HTMLElement>(null);

  const pairingId = view?.pairingId;
  const generation = useRef(0);
  const syncEpoch = useRef(0);
  const clearSession = useCallback(() => {
    generation.current++;
    syncEpoch.current++;
    setView(undefined);
    setChat(undefined);
    setText('');
    setPinDraft('');
    setPinConfirm('');
    setPinPanelOpen(false);
    setPaired(false);
  }, []);
  const load = useCallback(async () => {
    const active = ++generation.current;
    try {
      const fresh = await ask<PhoneView>(`view${chat ? `?chat=${encodeURIComponent(chat)}` : ''}`);
      if (active !== generation.current) return;
      if (pairingId && pairingId !== fresh.pairingId) {
        syncEpoch.current++;
        setChat(undefined);
        setText('');
      }
      setView(fresh);
      setPaired(true);
      setError('');
    } catch (failure) {
      if (active !== generation.current) return;
      if (failure instanceof Refused && failure.needsCode) clearSession();
      else setError(say(failure));
    }
  }, [chat, clearSession, pairingId]);

  // Capture PWA beforeinstallprompt and appinstalled events
  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setInstallPrompt(null);
      setInstalling(false);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  // Track browser online/offline transitions
  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const updateQueue = useCallback((updater: (prev: QueuedPhoneMessage[]) => QueuedPhoneMessage[]) => {
    const next = updater(readOfflineQueue());
    if (!writeOfflineQueue(next)) {
      setError('This browser could not save the queue. Check available storage.');
      return false;
    }
    setQueue(next);
    return true;
  }, []);

  const flushQueue = useCallback(async () => {
    if (flushingRef.current || !online || !paired || locked) return;
    const pending = messagesForPairing(readOfflineQueue(), pairingId);
    if (pending.length === 0) return;

    const epoch = syncEpoch.current;
    flushingRef.current = true;
    setFlushing(true);
    setError('');
    let lastChat: string | undefined;

    try {
      for (const item of pending) {
        if (epoch !== syncEpoch.current) break;
        if (!messagesForPairing(readOfflineQueue(), pairingId).some(entry => entry.id === item.id)) continue;
        const made = await ask<{ chat: string }>('ask', { pairingId, chat: item.chat, text: item.text });
        lastChat = made.chat;
        if (!updateQueue(items => items.filter(entry => entry.id !== item.id || entry.pairingId !== pairingId))) break;
      }
      if (epoch === syncEpoch.current && lastChat && !chat) setChat(lastChat);
    } catch (failure) {
      if (failure instanceof Refused && failure.needsCode) clearSession();
      else setError(say(failure));
    } finally {
      flushingRef.current = false;
      setFlushing(false);
      if (epoch === syncEpoch.current) await load();
    }
  }, [online, paired, locked, chat, load, pairingId, clearSession, updateQueue]);

  // Auto-flush queued offline messages in FIFO order when connectivity returns
  useEffect(() => {
    if (online && paired && !locked && queue.length > 0) {
      void flushQueue();
    }
  }, [online, paired, locked, queue.length, flushQueue]);

  const working = view?.chat?.working;
  useEffect(() => {
    if (!paired || locked) return;
    void load();
    const timer = setInterval(() => document.visibilityState === 'visible' && void load(), working ? 1500 : 5000);
    const onShow = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [load, working, paired, locked]);

  // Follows the answer, unless the person scrolled up to read.
  const shown = view?.chat?.id === chat ? view?.chat : undefined;
  const length = shown?.messages.reduce((sum, message) => sum + message.text.length + message.calls.length, 0);
  const opened = shown?.id;
  useEffect(() => {
    page.current?.scrollTo({ top: opened ? page.current.scrollHeight : 0 });
  }, [opened]);
  useEffect(() => {
    const box = page.current;
    if (box && opened && box.scrollHeight - box.scrollTop - box.clientHeight < 260) box.scrollTo({ top: box.scrollHeight });
  }, [length, opened]);

  const handleInstallApp = async () => {
    if (!installPrompt || installing) return;
    setInstalling(true);
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === 'accepted') setInstallPrompt(null);
    } catch {
      // Ignore prompt cancellation errors cleanly.
    } finally {
      setInstalling(false);
    }
  };

  const handleSavePin = async (event: FormEvent) => {
    event.preventDefault();
    setPinMessage('');
    if (pinDraft.length < 4) {
      setPinMessage('PIN must be 4 to 8 digits.');
      return;
    }
    if (pinHash) {
      const candidate = await hashPhonePin(pinDraft);
      if (!constantTimeEqual(candidate, pinHash)) {
        setPinMessage('Current PIN does not match.');
        return;
      }
      if (!writePinHash('')) {
        setPinMessage('Could not remove the PIN from this browser.');
        return;
      }
      setPinHash('');
      setPinDraft('');
      setPinConfirm('');
      setPinPanelOpen(false);
      return;
    }
    if (pinDraft !== pinConfirm) {
      setPinMessage('PIN entries do not match.');
      return;
    }
    const digest = await hashPhonePin(pinDraft);
    if (!writePinHash(digest)) {
      setPinMessage('PIN was not saved. Check browser storage and try again.');
      return;
    }
    setPinHash(digest);
    setPinDraft('');
    setPinConfirm('');
    setPinPanelOpen(false);
  };

  const disconnect = async () => {
    try {
      await ask('leave', {});
    } catch (failure) {
      // A revoked session is already disconnected. A network failure proves nothing.
      if (!(failure instanceof Refused && failure.needsCode)) throw failure;
    }
    clearSession();
    writePinHash('');
    setPinHash('');
    setLocked(false);
  };

  if (!paired) return <Pair onDone={() => void load()} />;
  if (locked && pinHash) {
    return (
      <PinLockScreen
        storedHash={pinHash}
        onUnlock={() => setLocked(false)}
        onResetAndDisconnect={disconnect}
      />
    );
  }

  const act = async (work: Promise<unknown>) => {
    setError('');
    try {
      return await work;
    } catch (failure) {
      setError(say(failure));
      return undefined;
    } finally {
      await load();
    }
  };
  const send = async (event: FormEvent) => {
    event.preventDefault();
    const words = text.trim();
    if (!words || sending || flushingRef.current || (online && (shown?.working || waiting.length > 0))) return;
    if (!pairingId) {
      setError('Connect to your computer before sending or queuing a message.');
      return;
    }

    if (!online) {
      const queued: QueuedPhoneMessage = {
        pairingId,
        id: typeof globalThis.crypto?.randomUUID === 'function' ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        chat,
        text: words,
        queuedAt: Date.now(),
      };
      if (!updateQueue((prev) => [...prev, queued])) return;
      setText('');
      setError('');
      return;
    }

    setSending(true);
    const made = (await act(ask<{ chat: string }>('ask', { pairingId, chat, text: words }))) as { chat: string } | undefined;
    if (made) {
      setText('');
      setChat(made.chat);
    }
    setSending(false);
  };
  const syncable = messagesForPairing(queue, pairingId).length;
  const waiting = shown?.messages.flatMap((message) => message.calls.filter((call) => call.status === 'pending_approval')) ?? [];
  const row = (key: string, id: string | undefined, title: string, about: string, at?: number, kind?: string) => (
    <li key={key}>
      <button type="button" disabled={!id} data-kind={kind} onClick={() => setChat(id)}>
        <span>
          <b>{title}</b>
          {about && <small>{about}</small>}
        </span>
        {at !== undefined && <time>{ago(at)}</time>}
      </button>
    </li>
  );
  return (
    <div className="phone">
      <header>
        {chat ? (
          <button type="button" aria-label="Back" onClick={() => setChat(undefined)}>
            <ChevronLeft />
          </button>
        ) : (
          <img src="/u1-mark.svg" alt="" width={26} height={26} />
        )}
        <h1>{chat ? shown?.title ?? '' : view?.computer || 'U1 AI'}</h1>
        {installPrompt && (
          <button
            type="button"
            className="main"
            disabled={installing}
            onClick={() => void handleInstallApp()}
            style={{ width: 'auto', height: 'auto', padding: '7px 12px', borderRadius: '999px', fontSize: '13px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <Download style={{ width: 15, height: 15 }} />
            {installing ? 'Installing…' : 'Install App'}
          </button>
        )}
        {pinHash ? (
          <button type="button" aria-label="Lock session" title="Lock session" onClick={() => { syncEpoch.current++; generation.current++; setLocked(true); }}>
            <Lock />
          </button>
        ) : (
          <button
            type="button"
            aria-label="Set Quick PIN Lock"
            title="Set Quick PIN Lock"
            onClick={() => {
              setPinMessage('');
              setPinPanelOpen((open) => !open);
            }}
          >
            <ShieldCheck />
          </button>
        )}
        {working && shown && (
          <button type="button" aria-label="Stop" onClick={() => void act(ask('stop', { chat }))}>
            <Square />
          </button>
        )}
      </header>
      <main ref={page}>
        {(!online || queue.length > 0 || flushing) && (
          <section
            role="status"
            aria-live="polite"
            style={{
              marginTop: '12px',
              padding: '12px 14px',
              borderRadius: '14px',
              background: 'var(--raised)',
              border: `1px solid ${!online ? 'var(--warn)' : 'var(--line)'}`,
              display: 'grid',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: 500 }}>
                {!online ? <WifiOff style={{ width: 16, height: 16, color: 'var(--warn)' }} /> : <RefreshCw style={{ width: 16, height: 16, color: 'var(--accent)' }} />}
                {pairingId && queue.length > 0 && !syncable
                  ? 'Messages from another pairing are held on this phone and will not be sent.'
                  : !online
                  ? 'Offline — messages will queue locally and sync on reconnect.'
                  : flushing
                    ? 'Syncing queued messages…'
                    : 'Connection restored — queued messages ready to sync.'}
              </span>
              {queue.length > 0 && (
                <span
                  style={{
                    fontSize: '12px',
                    fontWeight: 600,
                    padding: '2px 8px',
                    borderRadius: '999px',
                    background: 'var(--bg)',
                    border: '1px solid var(--line)',
                    color: 'var(--warn)',
                  }}
                >
                  {queue.length} queued
                </span>
              )}
            </div>
            {queue.length > 0 && (
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="main"
                  disabled={!online || flushing || !syncable}
                  onClick={() => void flushQueue()}
                  style={{ padding: '6px 12px', borderRadius: '10px', fontSize: '13px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <RefreshCw style={{ width: 14, height: 14 }} />
                  {flushing ? 'Syncing…' : 'Retry sync'}
                </button>
                <button
                  type="button"
                  disabled={flushing}
                  onClick={() => updateQueue(() => [])}
                  style={{ padding: '6px 12px', borderRadius: '10px', fontSize: '13px', border: '1px solid var(--line)', color: 'var(--dim)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                >
                  <Trash2 style={{ width: 14, height: 14 }} />
                  Clear queue
                </button>
              </div>
            )}
          </section>
        )}
        {pinPanelOpen && (
          <form
            onSubmit={handleSavePin}
            style={{
              marginTop: '12px',
              padding: '14px',
              borderRadius: '14px',
              background: 'var(--raised)',
              border: '1px solid var(--line)',
              display: 'grid',
              gap: '10px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <strong style={{ fontSize: '15px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                {pinHash ? <Unlock style={{ width: 16, height: 16 }} /> : <Lock style={{ width: 16, height: 16 }} />}
                {pinHash ? 'Remove Quick PIN Lock' : 'Set Quick PIN Lock'}
              </strong>
              <button type="button" onClick={() => setPinPanelOpen(false)} style={{ fontSize: '13px', color: 'var(--dim)' }}>
                Cancel
              </button>
            </div>
            <small>
              {pinHash
                ? 'Enter your current PIN to disable the session lock.'
                : 'Choose a 4–8 digit PIN to protect this phone session. Stored only as a local SHA-256 hash.'}
            </small>
            <input
              aria-label={pinHash ? 'Current PIN' : 'New PIN'}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              placeholder={pinHash ? 'Current PIN' : '4–8 digit PIN'}
              value={pinDraft}
              onChange={(event) => setPinDraft(event.target.value.replace(/\D/g, '').slice(0, 8))}
              style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--line)', background: 'var(--bg)' }}
            />
            {!pinHash && (
              <input
                aria-label="Confirm PIN"
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={8}
                placeholder="Confirm PIN"
                value={pinConfirm}
                onChange={(event) => setPinConfirm(event.target.value.replace(/\D/g, '').slice(0, 8))}
                style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--line)', background: 'var(--bg)' }}
              />
            )}
            {pinMessage && <p role="alert" style={{ margin: 0, fontSize: '14px' }}>{pinMessage}</p>}
            <button className="main" disabled={pinDraft.length < 4} style={{ minHeight: '42px', borderRadius: '10px' }}>
              {pinHash ? 'Remove PIN' : 'Save PIN'}
            </button>
          </form>
        )}
        {error && <p role="alert">{error}</p>}
        <AnimatePresence mode="wait" initial={false}>
          {chat ? (
            <motion.div key={chat} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.18 }}>
              {shown?.messages.map((message) => <Message key={message.id} message={message} />)}
              {shown?.working && (
                <p className="working" role="status">
                  <i /> Working
                </p>
              )}
              {!shown?.working && waiting.length > 0 && <Waiting calls={waiting} onDecide={async (ids, approved) => void (await act(ask('decide', { ids, approved })))} />}
            </motion.div>
          ) : (
            view && (
              <motion.div key="home" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.18 }}>
                {view.inbox.needs.length > 0 && (
                  <>
                    <h2>Needs your answer</h2>
                    <ul>{view.inbox.needs.map((item) => row(item.id, item.chatId, item.title, item.about, item.at, 'needs'))}</ul>
                  </>
                )}
                {view.inbox.running.length > 0 && (
                  <>
                    <h2>Running</h2>
                    <ul>{view.inbox.running.map((item) => row(item.id, item.chatId, item.title, '', undefined, 'running'))}</ul>
                  </>
                )}
                {view.inbox.results.length > 0 && (
                  <>
                    <h2>Finished</h2>
                    <ul>{view.inbox.results.slice(0, 5).map((item) => row(item.id, item.chatId, item.title, item.about, item.at, item.failed ? 'failed' : undefined))}</ul>
                  </>
                )}
                <h2>Chats</h2>
                {view.chats.length ? <ul>{view.chats.map((item) => row(item.id, item.id, item.title, '', item.at))}</ul> : <p>No chats yet. Ask something below.</p>}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="leave"
                    onClick={() => {
                      setPinMessage('');
                      setPinDraft('');
                      setPinConfirm('');
                      setPinPanelOpen((open) => !open);
                    }}
                  >
                    {pinHash ? 'Remove Quick PIN' : 'Set Quick PIN Lock'}
                  </button>
                  <button
                    type="button"
                    className="leave"
                    disabled={flushing || sending}
                    onClick={() => void disconnect().catch(failure => setError(say(failure)))}
                  >
                    Disconnect this phone
                  </button>
                </div>
              </motion.div>
            )
          )}
        </AnimatePresence>
      </main>
      <form className="ask" onSubmit={send}>
        <textarea aria-label="Message" rows={1} placeholder={!online ? 'Offline — message will queue…' : chat ? 'Reply' : 'Ask anything...'} value={text} onChange={(event) => setText(event.target.value)} />
        <button className="main" aria-label="Send" disabled={!text.trim() || sending || flushing || (online && Boolean(shown?.working)) || (online && waiting.length > 0)}>
          <ArrowUp />
        </button>
      </form>
    </div>
  );
}

