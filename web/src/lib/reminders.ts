import { getMessaging, getToken, isSupported } from 'firebase/messaging';
import { app } from './firebase';
import { api } from './api';

/** The Web Push key for this project (Firebase console → Cloud Messaging → Web Push certificates). */
const VAPID_KEY = import.meta.env.VITE_FCM_VAPID_KEY as string | undefined;

/** On an iPhone, push only works once the app is on the Home Screen. */
export function iosNeedsHomeScreen(nav: Navigator = navigator, win: Window = window): boolean {
  const ios = /iPhone|iPad|iPod/.test(nav.userAgent);
  const standalone =
    (nav as Navigator & { standalone?: boolean }).standalone === true ||
    win.matchMedia?.('(display-mode: standalone)').matches === true;
  return ios && !standalone;
}

export type ReminderSupport = 'ok' | 'no-key' | 'no-push' | 'ios-home-screen';

export async function reminderSupport(): Promise<ReminderSupport> {
  if (!VAPID_KEY) return 'no-key';
  if (iosNeedsHomeScreen()) return 'ios-home-screen';
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !(await isSupported()))
    return 'no-push';
  return 'ok';
}

/** Asks for permission, registers this phone, and turns reminders on. Throws with a plain reason. */
export async function enableReminders(): Promise<void> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted')
    throw new Error('Notifications are blocked for this site. Allow them in the browser settings.');
  const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
    scope: '/push/',
  });
  const token = await getToken(getMessaging(app), {
    vapidKey: VAPID_KEY,
    serviceWorkerRegistration: registration,
  });
  if (!token) throw new Error('This phone could not register for reminders.');
  try {
    localStorage.setItem('ps.pushToken', token);
  } catch {
    /* fine */
  }
  await api.setReminders({ on: true, token });
}

/** Turns reminders off for this phone (other phones keep theirs). */
export async function disableReminders(): Promise<void> {
  let token: string | undefined;
  try {
    token = localStorage.getItem('ps.pushToken') ?? undefined;
  } catch {
    /* fine */
  }
  await api.setReminders({ on: false, ...(token ? { token } : {}) });
}
