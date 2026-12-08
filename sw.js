// 바디 리컴포지션 PWA 서비스 워커 — 온라인이면 항상 최신(2026-07-25부터 네트워크 우선), 인터넷이 안 될 때만 저장본.
const CACHE_NAME = 'bodyrecomp-cache-v28'; // 배포할 때마다 숫자를 올린다
const APP_SHELL = ['./', './index.html', './hub.html', './manifest.json', './icon-192.png', './icon-512.png'];

// ── 아래는 세 앱(마이라이프·바디·머니트레일) 공통 본문(2026-12-04 통일, 앱3종 2차점검 A-2·C-4). 고칠 땐 세 앱을 같이 고친다.
// ① 같은 출처 GET만 다룸 — 구글(Apps Script·드라이브)·폰트 등 다른 사이트와 /api/ 중계는 손대지 않음
// ② 온라인이면 항상 서버 최신본(브라우저 캐시도 건너뜀: no-store), 인터넷이 안 될 때만 저장본
// ③ 저장할 때 주소 뒤 ?… 는 떼고 저장 — 공유하기로 받은 문자 원문(?text=…)이 폰 저장본에 쌓이지 않게,
//    홈 화면 바로가기(?go=…)로 오프라인에 열어도 화면이 뜨게
// ④ 오류 응답(404·500)은 저장하지 않음
const SHELL_KEY_ = u => { const x = new URL(u, self.location.href); x.search = ''; x.hash = ''; return x.href; };

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(APP_SHELL)).catch(() => {}));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  const key = SHELL_KEY_(req.url);
  event.respondWith((async () => {
    try {
      const res = await fetch(req, { cache: 'no-store' });
      if (res && res.ok && res.type === 'basic') { const c = await caches.open(CACHE_NAME); await c.put(key, res.clone()); }
      return res;
    } catch (err) {
      const c = await caches.open(CACHE_NAME);
      return (await c.match(key)) || (await c.match(req, { ignoreSearch: true })) ||
        (req.mode === 'navigate' ? ((await c.match(SHELL_KEY_('./index.html'))) || (await c.match(SHELL_KEY_('./')))) : null) ||
        Response.error();
    }
  })());
});
