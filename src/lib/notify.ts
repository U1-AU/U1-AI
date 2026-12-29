import {
  getNotificationPrefs,
  saveNotificationPrefs,
  shouldDeliverNotification,
  type NotificationPriority,
} from './notificationPrefs';

function getNotificationCtor(): typeof Notification | null {
  if (typeof window === 'undefined' || !('Notification' in window)) return null;
  const ctor = window.Notification;
  return ctor ?? null;
}

export function notificationsOn(): boolean {
  const ctor = getNotificationCtor();
  return getNotificationPrefs().enabled && ctor !== null && ctor.permission === 'granted';
}

/** Turns notifications on or off. The system may ask the person first, and can say no. */
export async function setNotifications(on: boolean): Promise<boolean> {
  saveNotificationPrefs({ enabled: on });
  const ctor = getNotificationCtor();
  if (on && ctor && ctor.permission === 'default' && typeof ctor.requestPermission === 'function') {
    await ctor.requestPermission();
  }
  return notificationsOn();
}

/** Shows a system notification, only while U1 is not the window in use and preferences allow it. */
export function notify(
  title: string,
  body: string,
  onOpen: () => void,
  priority: NotificationPriority = 'normal',
): void {
  if (typeof document === 'undefined' || typeof document.hasFocus !== 'function' || document.hasFocus()) return;
  const prefs = getNotificationPrefs();
  if (!shouldDeliverNotification(prefs, priority)) return;
  const ctor = getNotificationCtor();
  if (!ctor || ctor.permission !== 'granted') return;
  // The app plays its own sound.
  let shown: Notification;
  try { shown = new ctor(title, { body: body.slice(0, 160), silent: true }); }
  catch { return; } // OS/browser notification failures must not break the AI stream.
  shown.onclick = () => {
    if (typeof window !== 'undefined' && typeof window.focus === 'function') {
      window.focus();
    }
    onOpen();
    shown.close?.();
  };
}

/** The number on the app's icon. */
export function setBadge(count: number): void {
  if (typeof navigator === 'undefined') return;
  const badge = navigator as Navigator & { setAppBadge?: (count: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  void (count ? badge.setAppBadge?.(count) : badge.clearAppBadge?.())?.catch(() => {});
}
