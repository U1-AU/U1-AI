/**
 * Takes the whole sentences that have not been spoken yet out of an answer that is still being
 * written. Code is left out, because it makes no sense read aloud.
 */
export function nextSentences(text: string, from: number, finished: boolean): { say: string[]; to: number } {
  let end = text.length;
  if (!finished) {
    // Stop before a code block that has not been closed yet.
    const fences = [...text.matchAll(/^```/gm)].map((match) => match.index);
    if (fences.length % 2) end = fences[fences.length - 1];
    const written = text.slice(from, end);
    const last = [...written.matchAll(/[.!?…:](?=\s)|\n/g)].at(-1);
    if (!last) return { say: [], to: from };
    end = from + last.index + 1;
  }
  if (end <= from) return { say: [], to: from };
  const plain = text
    .slice(from, end)
    .replace(/```[\s\S]*?(```|$)/g, ' The code is on screen. ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'link')
    .replace(/^\s*(#{1,6}|[-*+]|\d+\.|>)\s+/gm, '')
    .replace(/[*_`~|]/g, '');
  const say = plain
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => /[\p{L}\p{N}]/u.test(sentence));
  return { say, to: end };
}

/** Decides from the loudness of the microphone when someone starts and stops talking. */
export class SpeechDetector {
  private floor = 0.008;
  private loudMs = 0;
  private quietMs = 0;
  talking = false;

  constructor(
    private readonly pauseMs = 1100,
    private readonly startMs = 140,
    /** How many times louder than the room a voice must be */
    private readonly factor = 3,
  ) {}

  /** Returns "start" or "end" when that changes. */
  push(level: number, ms: number): 'start' | 'end' | undefined {
    const loud = level > Math.max(0.018, this.floor * this.factor);
    if (!loud && !this.talking) this.floor = this.floor * 0.95 + level * 0.05;
    this.loudMs = loud ? this.loudMs + ms : 0;
    this.quietMs = loud ? 0 : this.quietMs + ms;
    if (!this.talking && this.loudMs >= this.startMs) {
      this.talking = true;
      return 'start';
    }
    if (this.talking && this.quietMs >= this.pauseMs) {
      this.talking = false;
      return 'end';
    }
    return undefined;
  }

  reset(): void {
    this.loudMs = 0;
    this.quietMs = 0;
    this.talking = false;
  }
}
