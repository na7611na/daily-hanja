/*
 * 매일 한자 — 서비스 워커 (크롬에서 '앱 설치'가 되게 하고, 인터넷이 끊겨도 앱이 열리게 해요)
 *
 * - 앱 파일(같은 주소의 html·js·css·그림)은 늘 인터넷에서 먼저 받아요. 그래서 앱을 고치면
 *   다음에 열 때 바로 새 버전이 나와요. 인터넷이 끊겼거나 4초 넘게 걸리면 저장해 둔 파일을 써요.
 * - 학습 기록 서버(Firebase)·글꼴 같은 다른 주소의 요청은 건드리지 않아요.
 */
const CACHE = 'everyday-hanja-v1';
const CORE = [
  './', './index.html', './manifest.webmanifest', './css/style.css',
  './js/install.js', './js/cloud.js', './js/data.js', './js/hunum.js', './js/sentences.js', './js/infer.js', './js/stamps.js', './js/app.js', './js/wrap.js',
  './img/hunjang.jpg', './img/mark-ok.png', './img/mark-no.png', './img/icons/icon-192.png', './img/icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Firebase·글꼴은 그대로
  const nav = req.mode === 'navigate';
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // 주소 뒤 ?date=… 같은 값이 있어도 같은 파일로 저장해요
    const key = nav ? './index.html' : url.pathname;
    try {
      const res = await Promise.race([
        fetch(req, { cache: 'no-cache' }),
        new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 4000)),
      ]);
      if (res && res.ok) cache.put(key, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(key) || await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      // 저장해 둔 것도 없으면 끝까지 기다려 봐요
      return fetch(req);
    }
  })());
});
