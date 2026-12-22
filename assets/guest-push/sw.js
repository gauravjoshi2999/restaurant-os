/* Dedicated guest notification scope; no caching, fetch interception or guest tokens. */
self.addEventListener('push', event => {
  event.waitUntil(self.registration.showNotification('BITE Smart Room', {
    body: 'Your hotel request has an update. Open your private stay link for the latest status.',
    tag: 'bite-guest-request-update',
    renotify: true
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const landing = new URL('../../room-guest.html', self.location.href);
    const clients = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    const existing = clients.find(client => {
      const url = new URL(client.url);
      return url.origin === landing.origin && url.pathname === landing.pathname && /^#room=[a-f0-9]{64}$/.test(url.hash);
    });
    if (existing) await existing.focus();
    else await self.clients.openWindow(landing.href);
  })());
});
