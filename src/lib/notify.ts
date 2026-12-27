const KEY = 'u1-notifications';

export function notificationsOn(): boolean {
  return localStorage.getItem(KEY) !== '0' && 'Notification' in window && Notification.permission === 'granted';
}

/** Turns notifications on or off. The system may ask the person first, and can say no. */
export async function setNotifications(on: boolean): Promise<boolean> {
  localStorage.setItem(KEY, on ? '1' : '0');
  if (on && 'Notification' in window && Notification.permission === 'default') await Notification.requestPermission();
  return notificationsOn();
}

/** Shows a system notification, only while U1 is not the window in use. */
export function notify(title: string, body: string, onOpen: () => void): void {
  if (document.hasFocus() || !notificationsOn()) return;
  // The app plays its own sound.
  const shown = new Notification(title, { body: body.slice(0, 160), silent: true });
  shown.onclick = () => {
    window.focus();
    onOpen();
    shown.close();
  };
}

/** The number on the app's icon. */
export function setBadge(count: number): void {
  const badge = navigator as Navigator & { setAppBadge?: (count: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  void (count ? badge.setAppBadge?.(count) : badge.clearAppBadge?.())?.catch(() => {});
}
