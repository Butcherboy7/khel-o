// Tiny push-only worker for the admin app. It caches nothing, so it installs and
// activates at once (the main app worker pre-caches hundreds of files and can take
// longer than a phone is willing to wait). Scopes: /admin/ for staff, /__push/ for players (private, so it never replaces the main app worker).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let p = {};
  try { p = event.data ? event.data.json() : {}; } catch (e) { p = {}; }
  const title = p.title || 'KHEL-O';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: p.body || 'You have a new update.',
      icon: '/icons/icon-192x192.png',
      badge: '/icons/icon-192x192.png',
      tag: p.dedupeKey || `${title}:${p.body || ''}`,
      renotify: true,
      data: { url: p.url || '/' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ('focus' in c) { c.navigate(url).catch(() => {}); return c.focus(); }
      }
      return self.clients.openWindow(url);
    })
  );
});
