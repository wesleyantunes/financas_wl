// Recebe os avisos de vencimento com o app fechado. Não guarda cache nem intercepta requisições.
self.addEventListener('push', (event) => {
  const { title, body } = event.data.json();
  event.waitUntil(
    self.registration.showNotification(title, { body, icon: '/icon-192.png', tag: 'vencimentos', renotify: true })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL('/#/contas', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
      if (windows.length === 0) return self.clients.openWindow(url);
      windows[0].postMessage('abrir-contas');
      return windows[0].focus();
    })
  );
});
