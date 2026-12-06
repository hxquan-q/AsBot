import { useSyncExternalStore } from 'react';

// Set to '1' once the employee turned notifications on and the browser allowed them.
const NOTIFY_KEY = 'workbench_notify';

/** Whether this browser can show notifications from a page. */
export function notificationsSupported(): boolean {
  return 'Notification' in window;
}

/** The employee turned notifications on in this browser and it still allows them. */
export function notificationsOn(): boolean {
  return (
    notificationsSupported() &&
    localStorage.getItem(NOTIFY_KEY) === '1' &&
    Notification.permission === 'granted'
  );
}

/**
 * Turns notifications on or off in this browser; turning them on asks for the
 * browser's permission first. Resolves to whether they are on.
 */
export async function setNotifications(on: boolean): Promise<boolean> {
  if (on && notificationsSupported() && Notification.permission === 'default')
    await Notification.requestPermission();
  const granted =
    notificationsSupported() && Notification.permission === 'granted';
  localStorage.setItem(NOTIFY_KEY, on && granted ? '1' : '0');
  return notificationsOn();
}

/**
 * Shows a notification when they are on; clicking it brings the tab forward
 * and calls `onClick`. One per `tag`: a newer one replaces the older.
 */
export function notify(
  title: string,
  body: string,
  tag: string,
  onClick: () => void,
) {
  if (!notificationsOn()) return;
  try {
    const notification = new Notification(title, { body, tag });
    notification.onclick = () => {
      window.focus();
      onClick();
      notification.close();
    };
  } catch {
    // Chrome on Android shows notifications only through a service worker and
    // throws here; the workbench has none, so nothing is shown there.
  }
}

function subscribeVisibility(listener: () => void): () => void {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
}

/** Whether the workbench's tab is in front. */
export function usePageVisible(): boolean {
  return useSyncExternalStore(
    subscribeVisibility,
    () => document.visibilityState === 'visible',
  );
}
