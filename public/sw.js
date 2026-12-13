// Minimal service worker so the app can be installed on the phone home screen.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
// Tapping a notification opens the app on the right page
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = '/' + ((e.notification.data && e.notification.data.url) || '');
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => { for (const c of list) { if ('focus' in c) { c.navigate(url).catch(() => {}); return c.focus(); } } return self.clients.openWindow(url); }));
});
// Real push from the server: shows a notification even when the app is closed
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'China Tracker', {
    body: d.body || '', icon: '/icon.svg', badge: '/icon.svg', tag: d.tag || 'ct', renotify: true,
    vibrate: [200, 100, 200], data: { url: d.url || '' },
  }));
});
// The browser renewed the subscription: tell the server the new one
self.addEventListener('pushsubscriptionchange', (e) => {
  e.waitUntil((async () => {
    const key = (await (await fetch('/api/push/key', { credentials: 'same-origin' })).json()).key;
    const sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await fetch('/api/push/subscribe', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sub.toJSON()) });
  })().catch(() => {}));
});
