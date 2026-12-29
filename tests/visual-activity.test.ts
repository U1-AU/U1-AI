import { test } from 'node:test';
import assert from 'node:assert/strict';
import { observeVisualActivity } from '../src/lib/visualActivity.ts';
import { APPEARANCE_EVENT, applyTheme } from '../src/lib/theme.ts';

test('Appearance and visibility subscriptions transition once and disconnect on unmount', () => {
  const original = Object.getOwnPropertyDescriptors(globalThis);
  const fakeDoc = Object.assign(new EventTarget(), { hidden: false, documentElement: { dataset: {} as Record<string, string> } });
  const media = new Map<string, EventTarget & { matches: boolean }>();
  const fakeWin = Object.assign(new EventTarget(), {
    matchMedia: (query: string) => {
      if (!media.has(query)) media.set(query, Object.assign(new EventTarget(), { matches: false }));
      return media.get(query)!;
    },
  });
  let callback: ((entries: Array<{ isIntersecting: boolean; intersectionRatio: number }>) => void) | undefined;
  let disconnected = false;
  class Observer {
    constructor(fn: typeof callback) { callback = fn; }
    observe() {}
    disconnect() { disconnected = true; }
  }
  const setGlobal = (key: string, value: unknown) => Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  setGlobal('window', fakeWin);
  setGlobal('document', fakeDoc);
  setGlobal('IntersectionObserver', Observer);
  setGlobal('localStorage', { getItem() { throw new Error('storage denied'); }, setItem() { throw new Error('storage denied'); } });
  try {
    const disposeTheme = applyTheme('light', { highContrast: true });
    assert.deepEqual(fakeDoc.documentElement.dataset, { documentHidden: 'false', theme: 'light', reducedMotion: 'false', highContrast: 'true' });
    const modes: string[] = [];
    const disposeActivity = observeVisualActivity({} as Element, (mode) => modes.push(mode));
    callback?.([{ isIntersecting: true, intersectionRatio: 0 }]);
    assert.deepEqual(modes, ['hidden']);
    callback?.([{ isIntersecting: true, intersectionRatio: 1 }]);
    const motion = media.get('(prefers-reduced-motion: reduce)')!;
    motion.matches = true;
    motion.dispatchEvent(new Event('change'));
    fakeDoc.hidden = true;
    fakeDoc.dispatchEvent(new Event('visibilitychange'));
    fakeWin.dispatchEvent(new Event(APPEARANCE_EVENT));
    fakeDoc.hidden = false;
    fakeDoc.dispatchEvent(new Event('visibilitychange'));
    callback?.([{ isIntersecting: false, intersectionRatio: 0 }]);
    assert.deepEqual(modes, ['hidden', 'animated', 'static', 'hidden', 'static', 'hidden']);
    disposeActivity();
    assert.equal(disconnected, true);
    fakeDoc.dispatchEvent(new Event('visibilitychange'));
    assert.equal(modes.length, 6);
    disposeTheme();
    motion.matches = false;
    motion.dispatchEvent(new Event('change'));
    assert.equal(fakeDoc.documentElement.dataset.reducedMotion, 'true', 'removed listener cannot change the old document');
  } finally {
    for (const key of ['window', 'document', 'IntersectionObserver', 'localStorage']) {
      if (original[key]) Object.defineProperty(globalThis, key, original[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
