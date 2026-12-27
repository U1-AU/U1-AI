import type { AppSettings } from '../../shared/types';

const KEY = 'u1:theme';

/** Applies a theme and, for "system", follows later changes. Returns a function that stops following. */
export function applyTheme(theme: AppSettings['theme']): () => void {
  const light = window.matchMedia('(prefers-color-scheme: light)');
  const apply = () => {
    const isLight = theme === 'light' || (theme === 'system' && light.matches);
    document.documentElement.dataset.theme = isLight ? 'light' : 'dark';
  };
  localStorage.setItem(KEY, theme);
  apply();
  light.addEventListener('change', apply);
  return () => light.removeEventListener('change', apply);
}

/** Uses the last theme before settings load, so that the window does not flash. */
export function restoreTheme(): void {
  const saved = localStorage.getItem(KEY);
  applyTheme(saved === 'light' || saved === 'system' ? saved : 'dark')();
}
