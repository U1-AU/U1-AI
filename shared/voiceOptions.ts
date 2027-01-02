/** Honest local voice metadata and rate bounds shared by the app and its local service. */
export const VOICE_RATE_DEFAULT = 185;
export const VOICE_RATE_MIN = 120;
export const VOICE_RATE_MAX = 260;
export function normalizeVoiceRate(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) ? Math.max(VOICE_RATE_MIN, Math.min(VOICE_RATE_MAX, Math.round(n))) : VOICE_RATE_DEFAULT;
}
const NOVELTY = new Set(['albert','bad news','bahh','bells','boing','bubbles','cellos','wobble','good news','jester','junior','organ','superstar','trinoids','whisper','zarvox','deranged','hysterical','pipe organ','ralph','fred','kathy','princess','grandma','grandpa']);
export function isProfessionalVoice(name: string): boolean {
  const base = name.split('(')[0].trim().toLowerCase();
  return Boolean(base) && name.length <= 80 && !/[\u0000-\u001f\u007f]/.test(name) && !NOVELTY.has(base) && !/personal voice|celebrity|novelty/i.test(name);
}
export function voiceLocaleLabel(locale: string): string {
  try {
    const value = new Intl.Locale(locale.replace(/_/g, '-'));
    const language = new Intl.DisplayNames(['en'], { type: 'language' }).of(value.language) ?? value.language;
    const region = value.region && new Intl.DisplayNames(['en'], { type: 'region' }).of(value.region);
    return region ? `${language} · ${region}` : language;
  } catch { return locale; }
}
