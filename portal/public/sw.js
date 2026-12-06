// Service worker for admin push notifications (registered from admin/notifications.html).
// It only shows notifications sent by the portal and opens the right admin page on click.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
    let data = {};
    try { data = event.data ? event.data.json() : {}; } catch (err) { data = { title: 'CL Magno admin', body: event.data ? event.data.text() : '' }; }
    const title = data.title || 'CL Magno admin';
    event.waitUntil(self.registration.showNotification(title, {
        body: data.body || '',
        tag: data.tag || undefined,
        renotify: Boolean(data.tag),
        icon: '/img/notify-icon.png',
        badge: '/img/notify-icon.png',
        data: { url: data.url || '/admin/notifications.html' }
    }));
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const url = new URL((event.notification.data && event.notification.data.url) || '/admin/notifications.html', self.location.origin).href;
    event.waitUntil((async () => {
        const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const w of wins) {
            if (w.url === url && 'focus' in w) return w.focus();
        }
        return self.clients.openWindow(url);
    })());
});
