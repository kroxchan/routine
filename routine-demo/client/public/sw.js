/* Routine PWA Service Worker — Native OS Lock-Screen Push + Quick Action Buttons */

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function actionsForScene(scene) {
  if (scene === 'evening_wrapup') {
    return [{ action: 'open_reconcile', title: '15 秒收尾' }];
  }
  if (scene === 'bedtime_winddown') {
    return [{ action: 'start_sleep', title: '开始睡眠' }];
  }
  if (scene === 'morning_wake') {
    return [{ action: 'wake_up', title: '点此起床' }];
  }
  if (scene === 'weekly_digest') {
    return [{ action: 'open_review', title: '看本周节律' }];
  }
  if (scene === 'dan_koe_interrupt') {
    return [{ action: 'open_backfill', title: '记录一下' }];
  }
  return [];
}

self.addEventListener('push', (event) => {
  let payload = {
    title: 'Routine',
    body: '花 15 秒照顾一下今天的节律。',
    url: './',
    tag: 'routine-push',
    scene: '',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        title: parsed.title || payload.title,
        body: parsed.body || payload.body,
        url: parsed.url || payload.url,
        tag: parsed.tag || payload.tag,
        scene: parsed.scene || '',
      };
    } catch {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }

  const scopeUrl = (self.registration && self.registration.scope) || './';
  const iconUrl = `${scopeUrl.replace(/\/+$/, '')}/icon-192.png`;

  const options = {
    body: payload.body,
    icon: iconUrl,
    badge: iconUrl,
    tag: payload.tag,
    renotify: true,
    actions: actionsForScene(payload.scene),
    data: {
      url: payload.url || scopeUrl,
      scene: payload.scene,
    },
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const action = event.action || '';
  const data = (event.notification && event.notification.data) || {};
  const baseUrl = data.url || './';
  const targetUrl = action
    ? `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}quickAction=${encodeURIComponent(action)}`
    : baseUrl;

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ('focus' in client) {
            if (action && typeof client.postMessage === 'function') {
              client.postMessage({
                type: 'ROUTINE_QUICK_ACTION',
                action,
              });
            }
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      }),
  );
});
