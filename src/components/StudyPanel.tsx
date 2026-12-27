import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, GraduationCap, Trash2 } from 'lucide-react';
import { wait, type Card, type Grade } from '../../shared/cards';
import { request } from '../lib/local';
import { sounds } from '../lib/sounds';

type Draft = { front: string; back: string };
export interface StudySource {
  chatId: string;
  messageId: string;
  title: string;
}
const GRADES: Array<[Grade, string, string]> = [
  ['again', 'Forgot', '1'],
  ['hard', 'Hard', '2'],
  ['good', 'Knew it', '3'],
  ['easy', 'Easy', '4'],
];

/** Asks the cards that are due, one at a time. */
function Review({ cards, onDone, onGrade }: { cards: Card[]; onDone: () => void; onGrade: (id: string, grade: Grade) => Promise<void> }) {
  const [total] = useState(cards.length);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const card = cards[0];
  const grade = async (value: Grade) => {
    if (busy) return;
    setBusy(true);
    sounds.tick();
    await onGrade(card.id, value);
    setShown(false);
    setBusy(false);
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || !card) return;
      const chosen = GRADES.find(([, , key]) => key === event.key);
      if (shown && chosen) void grade(chosen[0]);
      else if (!shown && (event.key === ' ' || event.key === 'Enter') && !(event.target as HTMLElement).closest('button')) {
        event.preventDefault();
        setShown(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  if (!card) {
    return (
      <div className="study-end">
        <GraduationCap />
        <h3>Done for now</h3>
        <p className="muted">You went through {total} {total === 1 ? 'card' : 'cards'}. Each one comes back when you are about to forget it.</p>
        <button type="button" className="btn primary" onClick={onDone}>
          Back to your sets
        </button>
      </div>
    );
  }
  return (
    <div className="study">
      <button type="button" className="btn quiet" onClick={onDone}>
        <ArrowLeft /> Stop
      </button>
      <small className="muted">{cards.length} left</small>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={card.id + card.seen} className="study-card" initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }} transition={{ duration: 0.18 }}>
          <p>{card.front}</p>
          {shown && (
            <motion.p className="study-back" aria-live="polite" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
              {card.back}
            </motion.p>
          )}
        </motion.div>
      </AnimatePresence>
      {shown ? (
        <div className="study-grades">
          {GRADES.map(([id, label, key]) => (
            <button key={id} type="button" className="btn" title={`Press ${key}`} disabled={busy} onClick={() => void grade(id)}>
              {label}
              <small>{wait(card, id)}</small>
            </button>
          ))}
        </div>
      ) : (
        <button type="button" className="btn primary" autoFocus onClick={() => setShown(true)}>
          Show the answer
        </button>
      )}
    </div>
  );
}

/** Study cards that come back at growing intervals. */
export function StudyPanel({ source, onUsed }: { source?: StudySource; onUsed: () => void }) {
  const [cards, setCards] = useState<Card[]>();
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [deck, setDeck] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>();
  const [making, setMaking] = useState(false);
  const [studying, setStudying] = useState<string>();
  const [open, setOpen] = useState<string>();
  const call = useCallback(async <T,>(work: Promise<T>): Promise<T | undefined> => {
    setError('');
    try {
      return await work;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      return undefined;
    }
  }, []);
  const make = useCallback(
    async (body: object, name: string) => {
      setMaking(true);
      setDeck((old) => old || name);
      const result = await call(request<{ drafts: Draft[] }>('/api/cards/make', 'POST', body));
      if (result) setDrafts(result.drafts);
      setMaking(false);
    },
    [call],
  );
  useEffect(() => void call(request<{ cards: Card[] }>('/api/cards')).then((data) => data && setCards(data.cards)), [call]);
  useEffect(() => {
    if (!source) return;
    onUsed();
    void make({ chatId: source.chatId, messageId: source.messageId }, source.title);
  }, [source, make, onUsed]);
  const decks = useMemo(() => {
    const groups = new Map<string, Card[]>();
    for (const card of cards ?? []) groups.set(card.deck, [...(groups.get(card.deck) ?? []), card]);
    return [...groups];
  }, [cards]);
  const due = (list: Card[]) => list.filter((card) => card.due <= Date.now()).sort((a, b) => a.due - b.due);
  const change = async (path: string, method: string, body?: object) => {
    const data = await call(request<{ cards: Card[] }>(`/api/cards${path}`, method, body));
    if (data) setCards(data.cards);
    return Boolean(data);
  };

  if (studying !== undefined) {
    const list = decks.find(([name]) => name === studying)?.[1] ?? [];
    return <Review cards={due(list)} onDone={() => setStudying(undefined)} onGrade={async (id, grade) => void (await change(`/${id}/review`, 'POST', { grade }))} />;
  }
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {decks.length > 0 && (
        <ul className="study-decks">
          {decks.map(([name, list]) => {
            const now = due(list).length;
            return (
              <li key={name}>
                <span>
                  <b>{name}</b>
                  <small>
                    {list.length} {list.length === 1 ? 'card' : 'cards'}, {now ? `${now} to go through now` : 'nothing to go through now'}
                  </small>
                </span>
                <button type="button" className="link" aria-expanded={open === name} onClick={() => setOpen(open === name ? undefined : name)}>
                  {open === name ? 'Hide cards' : 'See cards'}
                </button>
                <button type="button" className="btn primary" disabled={!now} onClick={() => setStudying(name)}>
                  Study
                </button>
                {open === name && (
                  <ul>
                    {list.map((card) => (
                      <li key={card.id}>
                        <span>
                          {card.front}
                          <small>{card.back}</small>
                        </span>
                        <button type="button" aria-label={`Delete the card “${card.front}”`} title="Delete" onClick={() => void change(`/${card.id}`, 'DELETE')}>
                          <Trash2 />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {drafts ? (
        <form
          className="stack-form"
          onSubmit={(event) => {
            event.preventDefault();
            void change('', 'POST', { deck, cards: drafts }).then((ok) => {
              if (!ok) return;
              setDrafts(undefined);
              setText('');
              setDeck('');
            });
          }}
        >
          <h3>Check these cards first</h3>
          <p className="muted">A model wrote them, so compare them with your source before you learn them.</p>
          <label>
            Name of the set
            <input required maxLength={80} value={deck} onChange={(event) => setDeck(event.target.value)} />
          </label>
          <ul className="study-drafts">
            {drafts.map((draft, index) => {
              const edit = (patch: Partial<Draft>) => setDrafts(drafts.map((item, at) => (at === index ? { ...item, ...patch } : item)));
              return (
                <li key={index}>
                  <textarea aria-label={`Question ${index + 1}`} rows={2} required value={draft.front} onChange={(event) => edit({ front: event.target.value })} />
                  <textarea aria-label={`Answer ${index + 1}`} rows={2} required value={draft.back} onChange={(event) => edit({ back: event.target.value })} />
                  <button type="button" aria-label={`Leave out card ${index + 1}`} title="Leave out" onClick={() => setDrafts(drafts.filter((_, at) => at !== index))}>
                    <Trash2 />
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="form-actions">
            <button className="btn primary" disabled={!drafts.length}>
              Save {drafts.length} {drafts.length === 1 ? 'card' : 'cards'}
            </button>
            <button type="button" className="btn quiet" onClick={() => setDrafts(undefined)}>
              Throw away
            </button>
          </div>
        </form>
      ) : (
        <form
          className="stack-form"
          onSubmit={(event) => {
            event.preventDefault();
            void make({ text }, '');
          }}
        >
          <h3>{decks.length ? 'Make more cards' : 'Learn something for good'}</h3>
          <p className="muted">Paste notes or a chapter and U1 writes the cards. Under any answer in a chat, “Make study cards” does the same.</p>
          <textarea aria-label="Text to learn from" rows={6} maxLength={60_000} placeholder="Paste what you want to remember" value={text} onChange={(event) => setText(event.target.value)} />
          <div className="form-actions">
            <button className="btn primary" disabled={making || !text.trim()}>
              {making ? 'Writing cards…' : 'Write cards'}
            </button>
            <button type="button" className="btn quiet" disabled={making} onClick={() => setDrafts([{ front: '', back: '' }])}>
              Write one myself
            </button>
          </div>
        </form>
      )}
    </>
  );
}
