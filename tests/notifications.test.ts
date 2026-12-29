import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_NOTIFICATION_PREFS,
  LEGACY_NOTIFICATIONS_KEY,
  LEGACY_SOUND_KEY,
  NOTIFICATION_PREFS_KEY,
  announceAlert,
  getNotificationPrefs,
  isInQuietHours,
  saveNotificationPrefs,
  shouldDeliverNotification,
  shouldPlaySound,
  shouldReduceMotion,
  type NotificationPreferences,
} from '../src/lib/notificationPrefs.js';
import { notificationsOn, notify, setBadge, setNotifications } from '../src/lib/notify.js';
import { isSoundEnabled, setSoundEnabled, setSpeechActive, sounds } from '../src/lib/sounds.js';

function atLocal(hour: number, minute: number): Date {
  return new Date(2026, 0, 15, hour, minute, 0, 0);
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function withGlobal<K extends string>(key: K, value: unknown): () => void {
  const target = globalThis as Record<string, unknown>;
  const hadOwn = Object.prototype.hasOwnProperty.call(target, key);
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, {
    value,
    configurable: true,
    writable: true,
    enumerable: true,
  });
  return () => {
    if (hadOwn && descriptor) {
      Object.defineProperty(target, key, descriptor);
    } else {
      delete target[key];
    }
  };
}

function withGlobals(overrides: Record<string, unknown>, fn: () => void | Promise<void>): void | Promise<void> {
  const restores = Object.entries(overrides).map(([key, value]) => withGlobal(key, value));
  let isAsync = false;
  try {
    const result = fn();
    if (result && typeof (result as Promise<void>).then === 'function') {
      isAsync = true;
      return (result as Promise<void>).finally(() => {
        for (const restore of restores.reverse()) restore();
      });
    }
    return result;
  } finally {
    if (!isAsync) {
      for (const restore of restores.reverse()) restore();
    }
  }
}

test('isInQuietHours handles same-day ranges (inclusive start, exclusive end)', () => {
  const prefs: NotificationPreferences = {
    ...DEFAULT_NOTIFICATION_PREFS,
    quietHoursEnabled: true,
    quietStart: '09:00',
    quietEnd: '17:00',
  };
  assert.equal(isInQuietHours(prefs, atLocal(8, 59)), false);
  assert.equal(isInQuietHours(prefs, atLocal(9, 0)), true);
  assert.equal(isInQuietHours(prefs, atLocal(12, 30)), true);
  assert.equal(isInQuietHours(prefs, atLocal(16, 59)), true);
  assert.equal(isInQuietHours(prefs, atLocal(17, 0)), false);
});

test('isInQuietHours handles midnight wraparound ranges', () => {
  const prefs: NotificationPreferences = {
    ...DEFAULT_NOTIFICATION_PREFS,
    quietHoursEnabled: true,
    quietStart: '22:00',
    quietEnd: '07:00',
  };
  assert.equal(isInQuietHours(prefs, atLocal(21, 59)), false);
  assert.equal(isInQuietHours(prefs, atLocal(22, 0)), true);
  assert.equal(isInQuietHours(prefs, atLocal(23, 59)), true);
  assert.equal(isInQuietHours(prefs, atLocal(0, 0)), true);
  assert.equal(isInQuietHours(prefs, atLocal(6, 59)), true);
  assert.equal(isInQuietHours(prefs, atLocal(7, 0)), false);
  assert.equal(isInQuietHours(prefs, atLocal(12, 0)), false);
});

test('isInQuietHours returns false when disabled, equal start/end, or malformed', () => {
  assert.equal(
    isInQuietHours(
      { ...DEFAULT_NOTIFICATION_PREFS, quietHoursEnabled: false, quietStart: '00:00', quietEnd: '23:59' },
      atLocal(12, 0),
    ),
    false,
  );
  assert.equal(
    isInQuietHours(
      { ...DEFAULT_NOTIFICATION_PREFS, quietHoursEnabled: true, quietStart: '09:00', quietEnd: '09:00' },
      atLocal(9, 0),
    ),
    false,
  );
  for (const bad of ['', '9:00', '24:00', '25:10', '12:60', '22:00:00', 'nope', '-1:00']) {
    assert.equal(
      isInQuietHours(
        { ...DEFAULT_NOTIFICATION_PREFS, quietHoursEnabled: true, quietStart: bad, quietEnd: '07:00' },
        atLocal(23, 0),
      ),
      false,
      `expected false for malformed quietStart=${JSON.stringify(bad)}`,
    );
    assert.equal(
      isInQuietHours(
        { ...DEFAULT_NOTIFICATION_PREFS, quietHoursEnabled: true, quietStart: '22:00', quietEnd: bad },
        atLocal(23, 0),
      ),
      false,
      `expected false for malformed quietEnd=${JSON.stringify(bad)}`,
    );
  }
  assert.equal(
    isInQuietHours(
      { ...DEFAULT_NOTIFICATION_PREFS, quietHoursEnabled: true, quietStart: '22:00', quietEnd: '07:00' },
      new Date('invalid'),
    ),
    false,
  );
});

test('shouldDeliverNotification respects enabled, quiet hours, priority, and allowUrgentInQuietHours', () => {
  const quietAllowUrgent: NotificationPreferences = {
    ...DEFAULT_NOTIFICATION_PREFS,
    enabled: true,
    quietHoursEnabled: true,
    quietStart: '22:00',
    quietEnd: '07:00',
    allowUrgentInQuietHours: true,
  };
  const quietBlockUrgent: NotificationPreferences = {
    ...quietAllowUrgent,
    allowUrgentInQuietHours: false,
  };

  // Inside quiet hours
  assert.equal(shouldDeliverNotification(quietAllowUrgent, 'low', atLocal(23, 0)), false);
  assert.equal(shouldDeliverNotification(quietAllowUrgent, 'normal', atLocal(23, 0)), false);
  assert.equal(shouldDeliverNotification(quietAllowUrgent, 'urgent', atLocal(23, 0)), true);
  assert.equal(shouldDeliverNotification(quietBlockUrgent, 'urgent', atLocal(23, 0)), false);

  // Outside quiet hours
  assert.equal(shouldDeliverNotification(quietAllowUrgent, 'low', atLocal(12, 0)), true);
  assert.equal(shouldDeliverNotification(quietAllowUrgent, 'normal', atLocal(12, 0)), true);
  assert.equal(shouldDeliverNotification(quietAllowUrgent, 'urgent', atLocal(12, 0)), true);

  // Disabled notifications block everything, including urgent
  const disabled: NotificationPreferences = { ...quietAllowUrgent, enabled: false };
  assert.equal(shouldDeliverNotification(disabled, 'low', atLocal(12, 0)), false);
  assert.equal(shouldDeliverNotification(disabled, 'normal', atLocal(12, 0)), false);
  assert.equal(shouldDeliverNotification(disabled, 'urgent', atLocal(12, 0)), false);
});

test('shouldPlaySound respects soundEnabled, volume, quiet hours, and allowUrgentInQuietHours', () => {
  const base: NotificationPreferences = {
    ...DEFAULT_NOTIFICATION_PREFS,
    enabled: false, // UI sounds remain independent of OS notification toggle
    soundEnabled: true,
    soundVolume: 0.5,
    quietHoursEnabled: true,
    quietStart: '22:00',
    quietEnd: '07:00',
    allowUrgentInQuietHours: true,
  };

  assert.equal(shouldPlaySound(base, 'normal', atLocal(12, 0)), true);
  assert.equal(shouldPlaySound(base, 'low', atLocal(23, 30)), false);
  assert.equal(shouldPlaySound(base, 'normal', atLocal(23, 30)), false);
  assert.equal(shouldPlaySound(base, 'urgent', atLocal(23, 30)), true);
  assert.equal(shouldPlaySound({ ...base, allowUrgentInQuietHours: false }, 'urgent', atLocal(23, 30)), false);
  assert.equal(shouldPlaySound({ ...base, soundEnabled: false }, 'urgent', atLocal(12, 0)), false);
  assert.equal(shouldPlaySound({ ...base, soundVolume: 0 }, 'urgent', atLocal(12, 0)), false);
  assert.equal(shouldPlaySound({ ...base, soundVolume: -0.25 }, 'normal', atLocal(12, 0)), false);
  assert.equal(shouldPlaySound({ ...base, soundVolume: 2.5 }, 'normal', atLocal(12, 0)), true);
});

test('getNotificationPrefs and saveNotificationPrefs handle missing localStorage safely', () => {
  withGlobals({ localStorage: undefined }, () => {
    assert.deepEqual(getNotificationPrefs(), DEFAULT_NOTIFICATION_PREFS);
    const saved = saveNotificationPrefs({ enabled: false, soundVolume: 1.8 });
    assert.equal(saved.enabled, false);
    assert.equal(saved.soundVolume, 1);
  });
});

test('getNotificationPrefs and saveNotificationPrefs round-trip, clamp volume, and sync legacy keys', () => {
  const storage = createMemoryStorage();
  withGlobals({ localStorage: storage }, () => {
    // Legacy migration fallback before structured prefs exist
    storage.setItem(LEGACY_NOTIFICATIONS_KEY, '0');
    storage.setItem(LEGACY_SOUND_KEY, '0');
    const migrated = getNotificationPrefs();
    assert.equal(migrated.enabled, false);
    assert.equal(migrated.soundEnabled, false);

    // Save with clamping and custom quiet hours
    const saved = saveNotificationPrefs({
      enabled: true,
      soundEnabled: true,
      soundVolume: 1.75,
      quietHoursEnabled: true,
      quietStart: '23:15',
      quietEnd: '06:45',
      allowUrgentInQuietHours: false,
      reducedMotionOverride: 'reduce',
    });
    assert.equal(saved.soundVolume, 1);
    assert.equal(storage.getItem(LEGACY_NOTIFICATIONS_KEY), '1');
    assert.equal(storage.getItem(LEGACY_SOUND_KEY), '1');
    assert.deepEqual(getNotificationPrefs(), saved);

    // Clamp negative, Infinity, and ignore NaN
    assert.equal(saveNotificationPrefs({ soundVolume: -0.5 }).soundVolume, 0);
    assert.equal(saveNotificationPrefs({ soundVolume: Number.POSITIVE_INFINITY }).soundVolume, 1);
    assert.equal(saveNotificationPrefs({ soundVolume: Number.NEGATIVE_INFINITY }).soundVolume, 0);
    saveNotificationPrefs({ soundVolume: 0.42 });
    assert.equal(saveNotificationPrefs({ soundVolume: Number.NaN }).soundVolume, 0.42);

    // Sync legacy keys off
    saveNotificationPrefs({ enabled: false, soundEnabled: false });
    assert.equal(storage.getItem(LEGACY_NOTIFICATIONS_KEY), '0');
    assert.equal(storage.getItem(LEGACY_SOUND_KEY), '0');

    // Recover cleanly from corrupt JSON and invalid fields
    storage.setItem(NOTIFICATION_PREFS_KEY, '{not-json');
    const recovered = getNotificationPrefs();
    assert.equal(recovered.enabled, false); // falls back to legacy key
    assert.equal(recovered.soundEnabled, false);
    assert.equal(recovered.soundVolume, DEFAULT_NOTIFICATION_PREFS.soundVolume);

    // Invalid quietStart/quietEnd/reducedMotionOverride keep prior valid values
    storage.removeItem(NOTIFICATION_PREFS_KEY);
    saveNotificationPrefs({ quietStart: '21:30', quietEnd: '08:00', reducedMotionOverride: 'no-preference' });
    const sanitized = saveNotificationPrefs({
      quietStart: '99:99',
      quietEnd: 'bad',
      reducedMotionOverride: 'invalid' as NotificationPreferences['reducedMotionOverride'],
    });
    assert.equal(sanitized.quietStart, '21:30');
    assert.equal(sanitized.quietEnd, '08:00');
    assert.equal(sanitized.reducedMotionOverride, 'no-preference');
  });
});

test('shouldReduceMotion honors reduce, no-preference, and system overrides', () => {
  const withMatchMedia = (matches: boolean) => ({
    window: {
      matchMedia: (query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)' ? matches : false,
      }),
    },
  });

  withGlobals(withMatchMedia(true), () => {
    assert.equal(shouldReduceMotion({ ...DEFAULT_NOTIFICATION_PREFS, reducedMotionOverride: 'system' }), true);
    assert.equal(shouldReduceMotion({ ...DEFAULT_NOTIFICATION_PREFS, reducedMotionOverride: 'no-preference' }), false);
    assert.equal(shouldReduceMotion({ ...DEFAULT_NOTIFICATION_PREFS, reducedMotionOverride: 'reduce' }), true);
  });

  withGlobals(withMatchMedia(false), () => {
    assert.equal(shouldReduceMotion({ ...DEFAULT_NOTIFICATION_PREFS, reducedMotionOverride: 'system' }), false);
    assert.equal(shouldReduceMotion({ ...DEFAULT_NOTIFICATION_PREFS, reducedMotionOverride: 'reduce' }), true);
    assert.equal(shouldReduceMotion({ ...DEFAULT_NOTIFICATION_PREFS, reducedMotionOverride: 'no-preference' }), false);
  });

  withGlobals({ window: undefined, matchMedia: undefined }, () => {
    assert.equal(shouldReduceMotion({ ...DEFAULT_NOTIFICATION_PREFS, reducedMotionOverride: 'system' }), false);
    assert.equal(shouldReduceMotion({ ...DEFAULT_NOTIFICATION_PREFS, reducedMotionOverride: 'reduce' }), true);
  });
});

test('announceAlert is safe without document and updates ARIA live regions when present', () => {
  withGlobals({ document: undefined }, () => {
    assert.doesNotThrow(() => announceAlert('Ready', 'normal'));
    assert.doesNotThrow(() => announceAlert('Critical', 'urgent'));
  });

  const nodes = new Map<string, FakeEl>();
  interface FakeEl {
    id: string;
    textContent: string;
    style: Record<string, string>;
    attrs: Record<string, string>;
    setAttribute(name: string, value: string): void;
  }
  const fakeDoc = {
    body: {
      appendChild(el: FakeEl) {
        nodes.set(el.id, el);
      },
    },
    getElementById(id: string) {
      return nodes.get(id) ?? null;
    },
    createElement() {
      const el: FakeEl = {
        id: '',
        textContent: '',
        style: {},
        attrs: {},
        setAttribute(name: string, value: string) {
          el.attrs[name] = value;
        },
      };
      return el;
    },
  };

  withGlobals({ document: fakeDoc }, () => {
    announceAlert('   ', 'normal');
    assert.equal(nodes.size, 0);

    announceAlert('Build finished', 'normal');
    const polite = nodes.get('u1-live-region-polite');
    assert.ok(polite);
    assert.equal(polite.attrs.role, 'status');
    assert.equal(polite.attrs['aria-live'], 'polite');
    assert.equal(polite.attrs['aria-atomic'], 'true');
    assert.equal(polite.textContent, 'Build finished');

    announceAlert('Disk full', 'urgent');
    const assertive = nodes.get('u1-live-region-assertive');
    assert.ok(assertive);
    assert.equal(assertive.attrs.role, 'alert');
    assert.equal(assertive.attrs['aria-live'], 'assertive');
    assert.equal(assertive.textContent, 'Disk full');
  });
});

test('notify module preserves API, honors quiet hours/priority, and guards missing globals', async () => {
  // Safe in Node without DOM globals
  withGlobals({ window: undefined, document: undefined, localStorage: undefined, navigator: undefined }, () => {
    assert.equal(notificationsOn(), false);
    assert.doesNotThrow(() => notify('Title', 'Body', () => {}));
    assert.doesNotThrow(() => setBadge(3));
  });

  const storage = createMemoryStorage();
  const shown: Array<{ title: string; options: { body: string; silent: boolean }; closed: boolean; onclick: (() => void) | null }> = [];
  let requestedPermission = 0;
  let focused = 0;
  let opened = 0;
  let badgeCount: number | null = null;
  let badgeCleared = false;

  class FakeNotification {
    static permission: NotificationPermission = 'default';
    static async requestPermission(): Promise<NotificationPermission> {
      requestedPermission += 1;
      FakeNotification.permission = 'granted';
      return 'granted';
    }
    onclick: (() => void) | null = null;
    readonly title: string;
    readonly options: { body: string; silent: boolean };
    closed = false;
    constructor(title: string, options: { body: string; silent: boolean }) {
      this.title = title;
      this.options = options;
      shown.push(this);
    }
    close() {
      this.closed = true;
    }
  }

  const fakeWindow = {
    Notification: FakeNotification,
    focus: () => {
      focused += 1;
    },
  };
  let hasFocus = false;
  const fakeDoc = {
    hasFocus: () => hasFocus,
  };
  const fakeNav = {
    setAppBadge: async (count: number) => {
      badgeCount = count;
    },
    clearAppBadge: async () => {
      badgeCleared = true;
    },
  };

  await withGlobals(
    { localStorage: storage, window: fakeWindow, document: fakeDoc, navigator: fakeNav },
    async () => {
      assert.equal(await setNotifications(true), true);
      assert.equal(requestedPermission, 1);
      assert.equal(notificationsOn(), true);
      assert.equal(storage.getItem(LEGACY_NOTIFICATIONS_KEY), '1');

      // Suppressed when window has focus
      hasFocus = true;
      notify('Focused', 'Hidden', () => {
        opened += 1;
      });
      assert.equal(shown.length, 0);

      // Delivered when unfocused and body truncated to 160 chars
      hasFocus = false;
      notify('Alert', 'x'.repeat(200), () => {
        opened += 1;
      });
      assert.equal(shown.length, 1);
      assert.equal(shown[0].title, 'Alert');
      assert.equal(shown[0].options.body.length, 160);
      assert.equal(shown[0].options.silent, true);

      // Click focuses window, invokes callback, closes notification
      shown[0].onclick?.();
      assert.equal(focused, 1);
      assert.equal(opened, 1);
      assert.equal(shown[0].closed, true);

      // Quiet hours covering current hour suppress normal but allow urgent
      const hour = new Date().getHours();
      saveNotificationPrefs({
        quietHoursEnabled: true,
        quietStart: `${pad2((hour + 23) % 24)}:00`,
        quietEnd: `${pad2((hour + 2) % 24)}:00`,
        allowUrgentInQuietHours: true,
      });
      notify('Quiet normal', 'Should suppress', () => {});
      assert.equal(shown.length, 1);
      notify('Quiet urgent', 'Should deliver', () => {}, 'urgent');
      assert.equal(shown.length, 2);

      saveNotificationPrefs({ allowUrgentInQuietHours: false });
      notify('Blocked urgent', 'Should suppress', () => {}, 'urgent');
      assert.equal(shown.length, 2);

      // Turning notifications off syncs legacy key
      assert.equal(await setNotifications(false), false);
      assert.equal(storage.getItem(LEGACY_NOTIFICATIONS_KEY), '0');

      // Badge helpers
      setBadge(5);
      setBadge(0);
      assert.equal(badgeCount, 5);
      assert.equal(badgeCleared, true);
    },
  );
});

test('sounds module syncs with saveNotificationPrefs, respects quiet hours, and scales gainPeak by volume', () => {
  const storage = createMemoryStorage();
  const peaks: number[] = [];

  class FakeAudioContext {
    currentTime = 0;
    state = 'running';
    destination = {};
    async resume() {}
    createOscillator() {
      return {
        type: 'sine',
        frequency: {
          setValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        connect() {},
        start() {},
        stop() {},
      };
    }
    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          exponentialRampToValueAtTime(value: number) {
            if (value > 0.0001) peaks.push(value);
          },
        },
        connect() {},
      };
    }
  }

  withGlobals({ localStorage: storage, window: { AudioContext: FakeAudioContext } }, () => {
    assert.equal(isSoundEnabled(), true);

    setSoundEnabled(false);
    assert.equal(isSoundEnabled(), false);
    assert.equal(getNotificationPrefs().soundEnabled, false);
    assert.equal(storage.getItem(LEGACY_SOUND_KEY), '0');
    sounds.tick();
    assert.equal(peaks.length, 0);

    setSoundEnabled(true);
    saveNotificationPrefs({ soundVolume: 0.5, quietHoursEnabled: false });
    sounds.tick(); // base gainPeak is 0.018
    assert.equal(peaks.length, 1);
    assert.ok(Math.abs(peaks[0] - 0.009) < 1e-9, `expected 0.009, got ${peaks[0]}`);

    // Out-of-range volume in raw storage is clamped to 1
    storage.setItem(
      NOTIFICATION_PREFS_KEY,
      JSON.stringify({ ...DEFAULT_NOTIFICATION_PREFS, soundEnabled: true, soundVolume: 3 }),
    );
    sounds.tick();
    assert.equal(peaks.length, 2);
    assert.ok(Math.abs(peaks[1] - 0.018) < 1e-9, `expected 0.018, got ${peaks[1]}`);

    // Volume 0 suppresses sound creation
    saveNotificationPrefs({ soundVolume: 0 });
    sounds.tick();
    assert.equal(peaks.length, 2);

    // Quiet hours covering current hour suppress sounds
    const hour = new Date().getHours();
    saveNotificationPrefs({
      soundVolume: 1,
      quietHoursEnabled: true,
      quietStart: `${pad2((hour + 23) % 24)}:00`,
      quietEnd: `${pad2((hour + 2) % 24)}:00`,
    });
    sounds.tick();
    assert.equal(peaks.length, 2);

    // Approval cues respect urgent quiet-hours policy rather than ordinary sound policy.
    sounds.notify();
    assert.equal(peaks.length, 4);
    saveNotificationPrefs({ quietHoursEnabled: false, soundCategories: { completion: false } });
    sounds.complete();
    assert.equal(peaks.length, 4);
    sounds.tick();
    assert.equal(peaks.length, 5);
    setSpeechActive(true);
    sounds.tick();
    sounds.alert();
    assert.equal(peaks.length, 5);
    sounds.voiceEnd();
    assert.equal(peaks.length, 6);
    setSpeechActive(false);
    sounds.tick();
    assert.equal(peaks.length, 7);
  });

  // Safe when window is absent
  withGlobals({ localStorage: undefined, window: undefined }, () => {
    assert.doesNotThrow(() => sounds.send());
  });
});

test('sound category preferences merge, persist and ignore unknown fields', () => {
  const storage = createMemoryStorage();
  withGlobals({ localStorage: storage }, () => {
    saveNotificationPrefs({ soundCategories: { interaction: false } });
    const prefs = saveNotificationPrefs({ soundCategories: { completion: false } });
    assert.deepEqual(prefs.soundCategories, { interaction: false, completion: false });
    assert.equal(shouldPlaySound(prefs, 'normal', atLocal(12, 0), 'interaction'), false);
    assert.equal(shouldPlaySound(prefs, 'normal', atLocal(12, 0), 'approval'), true);
    assert.deepEqual(getNotificationPrefs().soundCategories, prefs.soundCategories);
  });
});
