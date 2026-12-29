import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUp, ChevronLeft, Globe, Square, TriangleAlert } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { PhoneCall, PhoneMessage, PhoneView } from '../../shared/phone';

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
  const page = useRef<HTMLElement>(null);
  const load = useCallback(async () => {
    try {
      setView(await ask<PhoneView>(`view${chat ? `?chat=${encodeURIComponent(chat)}` : ''}`));
      setPaired(true);
      setError('');
    } catch (failure) {
      if (failure instanceof Refused && failure.needsCode) setPaired(false);
      else setError(say(failure));
    }
  }, [chat]);
  const working = view?.chat?.working;
  useEffect(() => {
    if (!paired) return;
    void load();
    const timer = setInterval(() => document.visibilityState === 'visible' && void load(), working ? 1500 : 5000);
    const onShow = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [load, working, paired]);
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

  if (!paired) return <Pair onDone={() => void load()} />;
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
    if (!words || sending) return;
    setSending(true);
    const made = (await act(ask<{ chat: string }>('ask', { chat, text: words }))) as { chat: string } | undefined;
    if (made) {
      setText('');
      setChat(made.chat);
    }
    setSending(false);
  };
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
        {working && shown && (
          <button type="button" aria-label="Stop" onClick={() => void act(ask('stop', { chat }))}>
            <Square />
          </button>
        )}
      </header>
      <main ref={page}>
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
                <button
                  type="button"
                  className="leave"
                  onClick={() => void ask('leave', {}).then(() => setPaired(false), (failure) => setError(say(failure)))}
                >
                  Disconnect this phone
                </button>
              </motion.div>
            )
          )}
        </AnimatePresence>
      </main>
      <form className="ask" onSubmit={send}>
        <textarea aria-label="Message" rows={1} placeholder={chat ? 'Reply' : 'Ask anything...'} value={text} onChange={(event) => setText(event.target.value)} />
        <button className="main" aria-label="Send" disabled={!text.trim() || sending || Boolean(shown?.working) || waiting.length > 0}>
          <ArrowUp />
        </button>
      </form>
    </div>
  );
}
