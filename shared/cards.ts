export interface Card {
  id: string;
  deck: string;
  front: string;
  back: string;
  /** When it comes up again */
  due: number;
  /** Days until the next time, after the last answer */
  days: number;
  /** How quickly the days grow. Hard cards grow slowly. */
  ease: number;
  seen: number;
}
export type Grade = 'again' | 'hard' | 'good' | 'easy';

const DAY = 86_400_000;

/** Spaced review: a card that was known comes back later each time, and a forgotten one comes back in ten minutes. */
export function review(card: Card, grade: Grade, now = Date.now()): Card {
  const seen = card.seen + 1;
  if (grade === 'again') return { ...card, seen, days: 0, ease: Math.max(1.3, card.ease - 0.2), due: now + 10 * 60_000 };
  const ease = Math.max(1.3, card.ease + (grade === 'hard' ? -0.15 : grade === 'easy' ? 0.15 : 0));
  const first = { hard: 1, good: 1, easy: 4 }[grade];
  const days = card.days ? Math.max(card.days + 1, Math.round(card.days * (grade === 'hard' ? 1.2 : grade === 'easy' ? ease * 1.3 : ease))) : first;
  return { ...card, seen, ease, days: Math.min(days, 730), due: now + Math.min(days, 730) * DAY };
}

/** "10 minutes", "3 days" */
export function wait(card: Card, grade: Grade): string {
  const { days } = review(card, grade);
  return days ? `${days} ${days === 1 ? 'day' : 'days'}` : '10 minutes';
}

/** Reads the pairs that a model wrote as "Q: …" and "A: …" lines. */
export function readCards(text: string): Array<{ front: string; back: string }> {
  return [...text.matchAll(/^\W*Q\W*[:.]\W*(.+?)\s*\n+\W*A\W*[:.]\s*([\s\S]+?)(?=\n+\W*Q\W*[:.]|$(?![\s\S]))/gim)]
    .map(([, front, back]) => ({ front: front.replace(/\*\*/g, '').trim().slice(0, 400), back: back.replace(/\*\*/g, '').trim().slice(0, 800) }))
    .filter((card) => card.front && card.back)
    .slice(0, 30);
}
