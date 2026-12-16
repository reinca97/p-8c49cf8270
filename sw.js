// 후쿠오카 플래너 서비스 워커: 로밍이 끊겨도 일정표와 지나간 지도 타일을 볼 수 있게 캐시한다.
// - 앱 페이지: 네트워크 먼저 (수정이 바로 반영되게), 실패하면 캐시
// - 라이브러리·폰트: 캐시 먼저 (주소에 버전이 박혀 있어 안 바뀜)
// - 지도 타일: 캐시를 먼저 보여 주고 뒤에서 갱신, 최대 800장
// - Firebase·경로·검색 API: 캐시하지 않음
const V = 'fk-v1';
const SHELL = ['./', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
const LIBS = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://cdn.jsdelivr.net/npm/sortablejs@1.15.2/Sortable.min.js',
];
self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(V);
    await c.addAll(SHELL).catch(() => {});
    for (const u of LIBS) { try { await c.add(new Request(u, {mode: 'cors'})); } catch (err) {} }
    self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== V && k !== 'fk-tiles') await caches.delete(k);
    await self.clients.claim();
  })());
});
async function trimTiles(c) {
  const keys = await c.keys();
  for (let i = 0; i < keys.length - 800; i++) await c.delete(keys[i]);
}
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('.html')) {
      e.respondWith((async () => {
        try {
          const res = await fetch(req);
          if (res.ok) (await caches.open(V)).put('./', res.clone());
          return res;
        } catch (err) {
          return (await caches.match('./')) || Response.error();
        }
      })());
    } else {
      e.respondWith(caches.match(req).then(r => r || fetch(req)));
    }
    return;
  }
  if (/(^|\.)(unpkg\.com|cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(url.hostname)) {
    e.respondWith((async () => {
      const hit = await caches.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok || res.type === 'opaque') (await caches.open(V)).put(req, res.clone());
      return res;
    })());
    return;
  }
  if (/basemaps\.cartocdn\.com$/.test(url.hostname)) {
    e.respondWith((async () => {
      const c = await caches.open('fk-tiles');
      // 타일 키는 key 파라미터를 빼고 저장 (키가 바뀌어도 캐시 재사용)
      const k = url.origin + url.pathname;
      const hit = await c.match(k);
      const net = fetch(req).then(res => { if (res.ok) { c.put(k, res.clone()); trimTiles(c); } return res; }).catch(() => null);
      return hit || (await net) || Response.error();
    })());
  }
});
