/* global self, URL */
// Shows practice reminders that arrive while the app is closed, and opens the
// app where the reminder points. Plain Web Push: no Firebase config needed here.
self.addEventListener('push', (event) => {
  let data;
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const n = data.notification || {};
  const link = (data.data && data.data.link) || (data.fcmOptions && data.fcmOptions.link) || '/';
  event.waitUntil(
    self.registration.showNotification(n.title || 'PlainSpeak', {
      body: n.body || '',
      icon: n.icon || '/icon-192.png',
      badge: '/icon-192.png',
      tag: 'practice-reminder',
      data: { link },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = (event.notification.data && event.notification.data.link) || '/';
  const url = new URL(link, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((all) => {
      const open = all.find((c) => 'focus' in c);
      if (open) return open.navigate(url).then((c) => c && c.focus());
      return self.clients.openWindow(url);
    }),
  );
});
