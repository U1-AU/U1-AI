export type ReducedMotionOverride = 'system' | 'reduce' | 'no-preference';
export type NotificationPriority = 'low' | 'normal' | 'urgent';
export const SOUND_CATEGORIES = ['interaction', 'completion', 'approval', 'failure', 'voice'] as const;
export type SoundCategory = typeof SOUND_CATEGORIES[number];

export interface NotificationPreferences {
  enabled: boolean;
  soundEnabled: boolean;
  soundVolume: number; // 0..1
  soundCategories: Partial<Record<SoundCategory, boolean>>;
  quietHoursEnabled: boolean;
  quietStart: string; // HH:MM (24h), default "22:00"
  quietEnd: string; // HH:MM (24h), default "07:00"
  allowUrgentInQuietHours: boolean;
  reducedMotionOverride: ReducedMotionOverride;
}

export const NOTIFICATION_PREFS_KEY = 'u1-notification-prefs';
export const LEGACY_NOTIFICATIONS_KEY = 'u1-notifications';
export const LEGACY_SOUND_KEY = 'u1-ui-sounds-enabled';

export const DEFAULT_NOTIFICATION_PREFS: NotificationPreferences = {
  enabled: true,
  soundEnabled: true,
  soundVolume: 1,
  soundCategories: {},
  quietHoursEnabled: false,
  quietStart: '22:00',
  quietEnd: '07:00',
  allowUrgentInQuietHours: true,
  reducedMotionOverride: 'system',
};

const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function parseTimeMinutes(value: string): number | null {
  if (typeof value !== 'string' || !TIME_PATTERN.test(value)) return null;
  const [hoursStr, minutesStr] = value.split(':');
  const hours = Number(hoursStr);
  const minutes = Number(minutesStr);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return null;
  return hours * 60 + minutes;
}

function clampVolume(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return fallback;
  const clamped = Math.min(1, Math.max(0, value));
  return clamped === 0 ? 0 : clamped;
}

function isReducedMotionOverride(value: unknown): value is ReducedMotionOverride {
  return value === 'system' || value === 'reduce' || value === 'no-preference';
}

function getStorage(): Storage | null {
  try {
    if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) return null;
    const storage = globalThis.localStorage;
    if (!storage || typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function') {
      return null;
    }
    return storage;
  } catch {
    return null;
  }
}

function sanitizePrefs(
  patch: Partial<NotificationPreferences> | null | undefined,
  base: NotificationPreferences,
  legacyEnabled?: string | null,
  legacySound?: string | null,
): NotificationPreferences {
  const enabled =
    typeof patch?.enabled === 'boolean'
      ? patch.enabled
      : legacyEnabled === '0'
        ? false
        : legacyEnabled === '1'
          ? true
          : base.enabled;

  const soundEnabled =
    typeof patch?.soundEnabled === 'boolean'
      ? patch.soundEnabled
      : legacySound === '0'
        ? false
        : legacySound === '1'
          ? true
          : base.soundEnabled;

  const soundCategories: NotificationPreferences['soundCategories'] = {};
  for (const category of SOUND_CATEGORIES) {
    const value = patch?.soundCategories?.[category];
    const prior = base.soundCategories?.[category];
    if (typeof value === 'boolean') soundCategories[category] = value;
    else if (typeof prior === 'boolean') soundCategories[category] = prior;
  }
  return {
    enabled,
    soundEnabled,
    soundCategories,
    soundVolume: clampVolume(patch?.soundVolume, base.soundVolume),
    quietHoursEnabled:
      typeof patch?.quietHoursEnabled === 'boolean' ? patch.quietHoursEnabled : base.quietHoursEnabled,
    quietStart:
      typeof patch?.quietStart === 'string' && parseTimeMinutes(patch.quietStart) !== null
        ? patch.quietStart
        : base.quietStart,
    quietEnd:
      typeof patch?.quietEnd === 'string' && parseTimeMinutes(patch.quietEnd) !== null
        ? patch.quietEnd
        : base.quietEnd,
    allowUrgentInQuietHours:
      typeof patch?.allowUrgentInQuietHours === 'boolean'
        ? patch.allowUrgentInQuietHours
        : base.allowUrgentInQuietHours,
    reducedMotionOverride: isReducedMotionOverride(patch?.reducedMotionOverride)
      ? patch.reducedMotionOverride
      : base.reducedMotionOverride,
  };
}

/**
 * Returns true when `date` falls inside the configured quiet hours window.
 * Uses inclusive start and exclusive end, supports midnight wraparound, and
 * safely returns false when disabled, equal start/end, or invalid time strings.
 */
export function isInQuietHours(prefs: NotificationPreferences, date: Date = new Date()): boolean {
  if (!prefs?.quietHoursEnabled) return false;
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return false;

  const start = parseTimeMinutes(prefs.quietStart);
  const end = parseTimeMinutes(prefs.quietEnd);
  if (start === null || end === null || start === end) return false;

  const now = date.getHours() * 60 + date.getMinutes();
  if (start < end) {
    return now >= start && now < end;
  }
  return now >= start || now < end;
}

/** Determines whether a notification should be delivered for the given priority and time. */
export function shouldDeliverNotification(
  prefs: NotificationPreferences,
  priority: NotificationPriority = 'normal',
  date: Date = new Date(),
): boolean {
  if (!prefs?.enabled) return false;
  if (isInQuietHours(prefs, date)) {
    return priority === 'urgent' && prefs.allowUrgentInQuietHours;
  }
  return true;
}

/** Determines whether an alert/UI sound should play for the given priority and time. */
export function shouldPlaySound(
  prefs: NotificationPreferences,
  priority: NotificationPriority = 'normal',
  date: Date = new Date(),
  category?: SoundCategory,
): boolean {
  if (!prefs?.soundEnabled || (category && prefs.soundCategories?.[category] === false)) return false;
  if (clampVolume(prefs.soundVolume, 0) <= 0) return false;
  if (isInQuietHours(prefs, date)) {
    return priority === 'urgent' && prefs.allowUrgentInQuietHours;
  }
  return true;
}

/** Reads persisted notification preferences, falling back to legacy keys and defaults. */
export function getNotificationPrefs(): NotificationPreferences {
  const storage = getStorage();
  if (!storage) return { ...DEFAULT_NOTIFICATION_PREFS };

  let parsed: Partial<NotificationPreferences> | null = null;
  let legacyEnabled: string | null = null;
  let legacySound: string | null = null;

  try {
    const raw = storage.getItem(NOTIFICATION_PREFS_KEY);
    if (raw) {
      const data = JSON.parse(raw) as unknown;
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        parsed = data as Partial<NotificationPreferences>;
      }
    }
  } catch {
    parsed = null;
  }

  try {
    legacyEnabled = storage.getItem(LEGACY_NOTIFICATIONS_KEY);
  } catch {
    legacyEnabled = null;
  }

  try {
    legacySound = storage.getItem(LEGACY_SOUND_KEY);
  } catch {
    legacySound = null;
  }

  return sanitizePrefs(parsed, DEFAULT_NOTIFICATION_PREFS, legacyEnabled, legacySound);
}

/** Persists a partial notification preferences update and syncs legacy storage keys. */
export function saveNotificationPrefs(patch: Partial<NotificationPreferences>): NotificationPreferences {
  const current = getNotificationPrefs();
  const next = sanitizePrefs(patch, current);
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(NOTIFICATION_PREFS_KEY, JSON.stringify(next));
      storage.setItem(LEGACY_NOTIFICATIONS_KEY, next.enabled ? '1' : '0');
      storage.setItem(LEGACY_SOUND_KEY, next.soundEnabled ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }
  return next;
}

/** Evaluates reduced-motion preference honoring user override before system media query. */
export function shouldReduceMotion(prefs?: NotificationPreferences): boolean {
  const effective = prefs ?? getNotificationPrefs();
  if (effective.reducedMotionOverride === 'reduce') return true;
  if (effective.reducedMotionOverride === 'no-preference') return false;
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return Boolean(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }
    if (typeof globalThis.matchMedia === 'function') {
      return Boolean(globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }
  } catch {
    // ignore matchMedia errors
  }
  return false;
}

/** Announces a status or urgent alert through an accessible ARIA live region. */
export function announceAlert(message: string, priority: NotificationPriority = 'normal'): void {
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') {
    return;
  }
  const text = String(message ?? '').trim();
  if (!text) return;

  const isUrgent = priority === 'urgent';
  const id = isUrgent ? 'u1-live-region-assertive' : 'u1-live-region-polite';
  let region = typeof document.getElementById === 'function' ? document.getElementById(id) : null;

  if (!region) {
    region = document.createElement('div');
    region.id = id;
    region.setAttribute?.('role', isUrgent ? 'alert' : 'status');
    region.setAttribute?.('aria-live', isUrgent ? 'assertive' : 'polite');
    region.setAttribute?.('aria-atomic', 'true');
    if (region.style) {
      Object.assign(region.style, {
        position: 'fixed',
        width: '1px',
        height: '1px',
        padding: '0',
        margin: '-1px',
        overflow: 'hidden',
        clip: 'rect(0, 0, 0, 0)',
        whiteSpace: 'nowrap',
        border: '0',
      });
    }
    document.body.appendChild?.(region);
  }

  region.textContent = '';
  region.textContent = text;
}
