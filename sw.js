// 오프라인에서도 위젯이 열리도록 기본 파일을 보관해요.
// 항상 인터넷의 최신 파일을 먼저 쓰고, 연결이 안 될 때만 보관본을 써요.
const CACHE = 'record-v4';
const FILES = ['./widget.html', './index.html', './common.js', './sync.js', './manifest.webmanifest', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    // 브라우저 보관본(HTTP 캐시)을 건너뛰고 서버에 최신인지 항상 확인해요
    fetch(req, { cache: 'no-cache' }).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }))
  );
});
