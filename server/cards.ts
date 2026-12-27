import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { readCards, review, type Card } from '../shared/cards.js';
import { assertMayUse, settingsFor } from './limits.js';
import { streamProviderChat } from './providers.js';
import { writePrivate } from './secrets.js';
import { DATA_DIR, store } from './store.js';

const FILE = path.join(DATA_DIR, 'cards.json');
let cards: Card[] | undefined;
function all(): Card[] {
  if (!cards) {
    try {
      cards = JSON.parse(fs.readFileSync(FILE, 'utf8')) as Card[];
    } catch {
      cards = [];
    }
  }
  return cards;
}
const save = (next: Card[]) => {
  cards = next;
  writePrivate(FILE, JSON.stringify(next));
};

export function cardRoutes(): Router {
  const router = Router();
  router.get('/', (_req, res) => {
    res.json({ cards: all() });
  });
  /** Drafts cards from one answer or from text. Nothing is saved until the person has looked at them. */
  router.post('/make', async (req, res) => {
    const parsed = z.object({ chatId: z.string().optional(), messageId: z.string().optional(), text: z.string().max(60_000).optional(), model: z.string().max(200).optional() }).safeParse(req.body);
    const chat = parsed.data?.chatId ? store.getConversation(parsed.data.chatId) : undefined;
    const text = (parsed.data?.text ?? chat?.messages.find((message) => message.id === parsed.data?.messageId)?.content ?? '').trim();
    if (!text) {
      res.status(400).json({ error: 'Paste something to learn from first.' });
      return;
    }
    const model = chat?.model ?? parsed.data?.model ?? store.getSettings().defaultModel;
    const stop = new AbortController();
    res.on('close', () => stop.abort());
    let written = '';
    try {
      assertMayUse(chat, model);
      await streamProviderChat({
        settings: { ...(chat ? settingsFor(chat) : store.getSettings()), effort: 'low' },
        model,
        messages: [
          {
            role: 'system',
            content:
              'Write study cards from the text you are given. Each card asks for one fact or idea that is in the text, in the language of the text. Ask questions that need remembering, not yes or no. Keep answers under 30 words. Write 4 to 12 cards, each as two lines, and nothing else:\nQ: the question\nA: the answer',
          },
          { role: 'user', content: text.slice(0, 24_000) },
        ],
        enableThinking: false,
        signal: AbortSignal.any([stop.signal, AbortSignal.timeout(180_000)]),
        onToken: (delta) => {
          written += delta;
        },
        onThinking: () => {},
        onThinkingDone: () => {},
      });
      const drafts = readCards(written);
      if (!drafts.length) throw new Error('The model made no cards from this. Try a longer text or another model.');
      res.json({ drafts });
    } catch (error) {
      if (!res.writableEnded) res.status(400).json({ error: error instanceof Error ? error.message : String(error) });
    }
  });
  router.post('/', (req, res) => {
    const text = z.string().trim().min(1).max(1000);
    const parsed = z.object({ deck: z.string().trim().min(1).max(80), cards: z.array(z.object({ front: text, back: text })).min(1).max(200) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Give the set a name, and fill in both sides of each card.' });
      return;
    }
    const now = Date.now();
    save([...all(), ...parsed.data.cards.map((card, index) => ({ ...card, id: crypto.randomUUID(), deck: parsed.data.deck, due: now + index, days: 0, ease: 2.5, seen: 0 }))]);
    res.status(201).json({ cards: all() });
  });
  router.post('/:id/review', (req, res) => {
    const grade = z.enum(['again', 'hard', 'good', 'easy']).safeParse(req.body?.grade);
    if (!grade.success || !all().some((card) => card.id === req.params.id)) {
      res.status(404).json({ error: 'That card is gone.' });
      return;
    }
    save(all().map((card) => (card.id === req.params.id ? review(card, grade.data) : card)));
    res.json({ cards: all() });
  });
  router.delete('/:id', (req, res) => {
    save(all().filter((card) => card.id !== req.params.id));
    res.json({ cards: all() });
  });
  return router;
}
