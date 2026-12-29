import { useSyncExternalStore } from 'react';
import type { AppSettings } from '../../shared/types';
import { effectiveContrast, effectiveMotion, type AppearancePreferences } from './appearancePolicy';

const KEY = 'u1:theme';
const PREFS = 'u1:appearance';
export const APPEARANCE_EVENT = 'u1:appearance-changed';
let disposeCurrent: () => void = () => {};

function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* unavailable storage must not block startup */ }
}
export const reducedMotion = () => document.documentElement.dataset.reducedMotion === 'true'
  || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const subscribe = (notify: () => void) => {
  window.addEventListener(APPEARANCE_EVENT, notify);
  return () => window.removeEventListener(APPEARANCE_EVENT, notify);
};
export const useReducedMotionPreference = () => useSyncExternalStore(subscribe, reducedMotion, () => false);

/** Apply appearance and follow later OS changes. At most one live subscription set. */
export function applyTheme(theme: AppSettings['theme'], prefs: AppearancePreferences = {}): () => void {
  disposeCurrent();
  const light = window.matchMedia('(prefers-color-scheme: light)');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const contrast = window.matchMedia('(prefers-contrast: more)');
  const apply = () => {
    const root = document.documentElement;
    root.dataset.theme = theme === 'light' || (theme === 'system' && light.matches) ? 'light' : 'dark';
    root.dataset.reducedMotion = String(effectiveMotion(prefs.reduceMotion, motion.matches));
    root.dataset.highContrast = String(effectiveContrast(prefs.highContrast, contrast.matches));
    window.dispatchEvent(new Event(APPEARANCE_EVENT));
  };
  write(KEY, theme);
  write(PREFS, JSON.stringify({ reduceMotion: prefs.reduceMotion === true, highContrast: prefs.highContrast === true }));
  const applyVisibility = () => { document.documentElement.dataset.documentHidden = String(document.hidden); };
  applyVisibility();
  document.addEventListener('visibilitychange', applyVisibility);
  apply();
  const queries = [light, motion, contrast];
  for (const query of queries) query.addEventListener('change', apply);
  const dispose = () => {
    for (const query of queries) query.removeEventListener('change', apply);
    document.removeEventListener('visibilitychange', applyVisibility);
  };
  disposeCurrent = dispose;
  return () => {
    if (disposeCurrent === dispose) { dispose(); disposeCurrent = () => {}; }
  };
}

/** Restore last local appearance before React loads, with a safe fallback if storage is blocked. */
export function restoreTheme(defaultTheme: AppSettings['theme'] = 'dark'): void {
  const saved = read(KEY);
  let prefs: AppearancePreferences = {};
  try {
    const parsed = JSON.parse(read(PREFS) ?? '{}');
    prefs = { reduceMotion: parsed?.reduceMotion === true, highContrast: parsed?.highContrast === true };
  } catch { /* invalid saved preferences */ }
  applyTheme(saved === 'light' || saved === 'dark' || saved === 'system' ? saved : defaultTheme, prefs);
}
