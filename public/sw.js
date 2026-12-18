// Nexus Core Service Worker for Real-Time Device Push Notifications & App Icon Badging

self.addEventListener('push', function(event) {
  let data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch (e) {
      data = { title: 'Nexus Core Alert', body: event.data.text() };
    }
  }

  const title = data.title || '⚡ Nexus Push Alert';
  const options = {
    body: data.body || 'New operational update from Nexus Core.',
    icon: data.icon || '/icon-192.png',
    badge: data.badge || '/icon-192.png',
    tag: data.tag || 'nexus-alert-' + Date.now(),
    renotify: data.renotify !== false,
    vibrate: data.vibrate || [200, 100, 200, 100, 300],
    data: {
      url: data.url || '/',
      targetTab: data.targetTab,
      category: data.category,
      workspace: data.workspace,
      senderId: data.senderId || data.data?.senderId,
      senderName: data.senderName || data.data?.senderName,
      timestamp: Date.now(),
      ...data
    },
    actions: data.actions || [
      { action: 'view', title: 'Open Alert' },
      { action: 'dismiss', title: 'Dismiss' }
    ]
  };
  if (data.image) {
    options.image = data.image;
  }

  // Update Home Screen App Icon Badge Counter
  if ('setAppBadge' in navigator) {
    const unreadCount = data.unreadCount !== undefined ? data.unreadCount : (data.badgeCount || 1);
    navigator.setAppBadge(unreadCount).catch(function() {});
  }

  event.waitUntil(
    self.registration.showNotification(title, options)
  );
});

self.addEventListener('notificationclick', function(event) {
  event.notification.close();

  if (event.action === 'dismiss') {
    return;
  }

  const notifData = event.notification.data || {};
  const nestedData = notifData.data && typeof notifData.data === 'object' ? notifData.data : {};
  const baseTargetUrl = notifData.url || '/';
  const pushType = notifData.type || nestedData.type || '';
  const route = notifData.route || nestedData.route || '';
  const targetTab = notifData.targetTab || nestedData.targetTab;
  const targetId = notifData.targetId || nestedData.targetId || '';
  const showId = notifData.showId || nestedData.showId || '';
  const groupId = notifData.groupId || nestedData.groupId || '';
  const senderId = groupId || notifData.senderId || nestedData.senderId || (pushType === 'dm' ? targetId : '');
  const senderName = notifData.senderName || nestedData.senderName || event.notification.title;

  let deepLinkUrl = baseTargetUrl;
  try {
    const parsedUrl = new URL(baseTargetUrl, self.location.origin);
    if (targetTab) parsedUrl.searchParams.set('openTab', String(targetTab));
    if (senderId) parsedUrl.searchParams.set('chatWith', String(senderId));
    if (senderName && senderId) parsedUrl.searchParams.set('senderName', String(senderName));
    if (showId) parsedUrl.searchParams.set('showId', String(showId));
    if (targetId) parsedUrl.searchParams.set('targetId', String(targetId));
    if (pushType) parsedUrl.searchParams.set('pushType', String(pushType));
    if (route) parsedUrl.searchParams.set('route', String(route));
    deepLinkUrl = parsedUrl.pathname + parsedUrl.search;
  } catch (_) {}

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(clientList) {
      // If a client window is already open, focus it and post a structured navigation message
      for (let i = 0; i < clientList.length; i++) {
        const client = clientList[i];
        if ('focus' in client) {
          client.postMessage({
            type: senderId ? 'NEXUS_OPEN_CHAT' : 'NEXUS_PUSH_NAVIGATE',
            pushType: pushType,
            targetTab: targetTab || (senderId || showId ? 'social' : undefined),
            senderId: senderId || undefined,
            groupId: groupId || undefined,
            name: senderName,
            senderName: senderName,
            targetId: targetId || undefined,
            showId: showId || undefined,
            route: route || undefined,
            data: notifData
          });
          return client.focus();
        }
      }
      // If no window is open, open a new one with deep-link params
      if (clients.openWindow) {
        return clients.openWindow(deepLinkUrl);
      }
    })
  );
});

self.addEventListener('notificationclose', function(event) {
  console.log('[SW] Notification closed:', event.notification.tag);
});

/* ==========================================================================
   ⚡ APP ICON BADGING EVENT LISTENERS
   ========================================================================== */

self.addEventListener('message', function(event) {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (event.data?.type === 'CLEAR_CACHES') {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
    );
    return;
  }
  if (event.data?.type === 'SET_APP_BADGE') {
    if ('setAppBadge' in navigator) {
      const count = event.data.count !== undefined ? event.data.count : 1;
      if (count > 0) {
        navigator.setAppBadge(count).catch(function() {});
      } else {
        navigator.clearAppBadge().catch(function() {});
      }
    }
  } else if (event.data?.type === 'CLEAR_APP_BADGE') {
    if ('clearAppBadge' in navigator) {
      navigator.clearAppBadge().catch(function() {});
    }
  }
});

/* ==========================================================================
   ⚠️ MANDATORY PWA LIFECYCLE HOOKS (Auto-Update, skipWaiting, clientsClaim)
   ========================================================================== */

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(keys.map((key) => caches.delete(key)));
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  if (!event.request.url.startsWith('http')) return;

  try {
    const reqUrl = new URL(event.request.url);
    // Never intercept cross-origin requests (Supabase, Stripe, Mapbox, GitHub, CDNs)
    if (reqUrl.origin !== self.location.origin) {
      return;
    }

    // Never intercept API routes or Vite dev server module/HMR endpoints
    if (
      reqUrl.pathname.startsWith('/api/') ||
      reqUrl.pathname.startsWith('/@vite/') ||
      reqUrl.pathname.startsWith('/@react-refresh') ||
      reqUrl.pathname.startsWith('/@fs/') ||
      reqUrl.pathname.startsWith('/src/') ||
      reqUrl.pathname.startsWith('/node_modules/')
    ) {
      return;
    }

    const isVersionOrSw =
      reqUrl.pathname === '/version.json' ||
      reqUrl.pathname === '/sw.js' ||
      reqUrl.pathname === '/index.html' ||
      reqUrl.pathname === '/';
    const isNavigation =
      event.request.mode === 'navigate' ||
      event.request.destination === 'document' ||
      (event.request.headers.get('accept') || '').includes('text/html');

    // Always fetch navigation HTML, sw.js, and version.json network-first with no-store
    // so stale index.html never references deleted hashed JS chunks after a deploy.
    if (isVersionOrSw || isNavigation) {
      event.respondWith(
        fetch(event.request, { cache: 'no-store' }).catch(async () => {
          const cached = await caches.match(event.request);
          return cached || Response.error();
        })
      );
      return;
    }

    // Never intercept JS/TS/CSS/WASM/SourceMap bundle chunks; let browser fetch directly from network
    const isScriptOrStyleAsset =
      reqUrl.pathname.startsWith('/assets/') ||
      /\.(?:mjs|js|ts|tsx|jsx|css|map|wasm)$/i.test(reqUrl.pathname);
    if (isScriptOrStyleAsset) {
      return;
    }
  } catch (_) {
    return;
  }

  event.respondWith(
    fetch(event.request).catch(async () => {
      const cached = await caches.match(event.request);
      return cached || Response.error();
    })
  );
});