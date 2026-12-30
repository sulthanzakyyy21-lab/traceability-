// Service Worker: PT. Santos Jaya Abadi Traceability Platform (SJA-PWA v10.6)
const CACHE_NAME = 'sja-traceability-v10.33-users-division-tabs';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/css/industrial-theme.css?v=9.19',
  '/css/custom-styles.css?v=9.26',
  '/css/dashboard-bento.css?v=1.4',
  '/css/data-explorer.css?v=1.0',
  '/images/coffee-beans-bg.jpg',
  '/images/sja-building-hero.jpg?v=2',
  '/flowSections.js?v=9.19',
  '/js/authStore.js?v=10.0',
  '/js/clusterTraceStore.js?v=9.23',
  '/js/dataScannerModule.js?v=9.22',
  '/js/forwardUiBuilder.js?v=1.2',
  '/js/forwardTraceModule.js?v=1.8',
  '/js/reviewInspectHelper.js?v=1',
  '/js/divisionWorkspace.js?v=7',
  '/js/accessMatrixData.js?v=2.3',
  '/js/tableSnapshotHelper.js',
  '/js/formDownloadHelper.js',
  '/js/app-main.js?v=10.19'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch((err) => {
        console.warn('[SW] Caching failed on install:', err);
      });
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  if (url.origin !== self.location.origin) {
    return;
  }

  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(event.request).catch(() => {
        return new Response(JSON.stringify({ error: 'Koneksi jaringan terputus. Mohon periksa sambungan internet/server lokal.' }), {
          headers: { 'Content-Type': 'application/json' },
          status: 503
        });
      })
    );
    return;
  }

  // Network-First with Cache Fallback so UI updates appear immediately on refresh
  event.respondWith(
    fetch(event.request).then((networkResponse) => {
      if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
        const responseToCache = networkResponse.clone();
        caches.open(CACHE_NAME).then((cache) => {
          cache.put(event.request, responseToCache);
        });
      }
      return networkResponse;
    }).catch(() => caches.match(event.request))
  );
});
