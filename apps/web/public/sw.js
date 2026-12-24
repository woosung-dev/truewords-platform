/* 훈독 서비스워커. 웹 루트가 훈독이 되면서(DEC-PWA-026) scope 는 `/` 이고 스크립트도 루트(/sw.js)에 있다.
   예전 /hoondok scope 등록은 페이지(features/hoondok/notifications/legacy-push.ts)가 알림 구독을 이 등록으로 옮긴 뒤 해제한다.
   그 전까지는 public/hoondok/sw.js(은퇴 스크립트)가 그 등록의 알림을 띄운다.
   하는 일은 다섯이다.
   (1) install: 오프라인 안내 페이지(/offline) + 그 HTML 이 참조하는 /_next/static 청크 + 아이콘·manifest 를 precache.
   (2) fetch: navigation 이 네트워크 실패하면 /offline 로 302 리다이렉트하고, 그 URL 의 navigation 은 캐시된 안내 HTML 로
       응답한다(다른 URL 에서 안내 HTML 을 그대로 내면 usePathname 기반 앱 셸이 hydration 불일치를 낸다). precache 자산은 네트워크 실패 시 캐시.
   (3) activate: 구버전 hoondok-* 캐시(예전 /hoondok scope 의 것 포함) 삭제 + clients.claim.
   (4) push: 서버가 보낸 {title, body, url} 로 알림 하나를 띄운다(태그 hoondok-read — 같은 태그는 덮어쓰므로 쌓이지 않는다).
       데이터가 없거나 깨졌으면 신앙 맥락이 드러나지 않는 중립 문구로 대신한다.
   (5) notificationclick: 열려 있는 훈독 창이 있으면 그 창을 focus 후 해당 URL 로 보내고, 없으면 새 창을 연다.
       설치한 앱을 쓴 적이 있으면 브라우저 탭은 재사용하지 않고 앱 창만 찾는다 — 앱 창은 message 로 자기를 알려 둔다.
   런타임에 응답을 cache.put 하지 않으므로 /api/* · /onboarding · 인증 응답은 캐시에 들어갈 수 없다(ARCH-MONO-001 §7).
   예외 하나는 앱 창의 client id 다(APP_WINDOW_KEY) — SW 는 알림이 올 때마다 새로 떠서 변수로는 기억하지 못한다.
   sw.js 를 바꾸면 SW_VERSION 을 올린다(캐시 이름). 킬스위치: SW_KILL = true 로 배포하면 다음 방문에서 캐시 전삭제 + 등록 해제.
   rollback-web 만으로는 이미 설치된 SW 가 지워지지 않는다 — 절차는 runbook(Phase 3 G). */
const SW_VERSION = "2026-12-24.1";
const SW_KILL = false;
const CACHE_PREFIX = "hoondok-";
// 루트 SW 캐시는 hoondok-root-* 다. 은퇴 스크립트(public/hoondok/sw.js)는 이 접두를 남기고 예전 캐시만 지운다.
const CACHE_NAME = `${CACHE_PREFIX}root-${SW_VERSION}`;
const SCOPE_PATH = "/";
const OFFLINE_URL = "/offline";
// 아이콘·manifest·마스코트 등 정적 자산은 경로를 바꾸지 않았다(설치된 앱·알림이 이 URL 을 들고 있다).
const ASSET_PREFIX = "/hoondok/";
const PRECACHE_URLS = [
  "/hoondok/manifest.webmanifest",
  "/hoondok/icons/icon-192.png",
  "/hoondok/icons/icon-512.png",
  "/hoondok/icons/icon-maskable-512.png",
  "/hoondok/icons/apple-touch-icon-180.png",
  "/hoondok/icons/badge-96.png",
  "/hoondok/icons/logo-64.png",
  "/hoondok/icons/favicon-32.png",
  // 오프라인 안내의 부엉이(마스코트 플래그 ON). /_next/static 이 아니라 collectNextAssets 가 줍지 않는다.
  "/hoondok/mascot/owl-rest.webp",
];
// 이 접두의 요청에는 관여하지 않는다(respondWith 없음) — 네트워크 그대로, 캐시 금지.
// /api/ 는 같은 origin 프록시(/api/backend/*)와 구 alias, /admin/ 은 백엔드 rewrite 다.
const NEVER_TOUCH = ["/api/", "/admin/", "/onboarding"];
// 알림 (PLAN-HD-006). 한 종류뿐이라 태그도 하나다 — 새 알림이 이전 것을 덮는다.
const NOTIFICATION_TAG = "hoondok-read";
const NOTIFICATION_ICON = "/hoondok/icons/icon-192.png";
// 안드로이드 상태 표시줄 작은 아이콘은 알파 채널만 쓴다 — 컬러 정사각이면 흰 네모가 된다. 투명 배경 + 흰 글자 전용.
const NOTIFICATION_BADGE = "/hoondok/icons/badge-96.png";
// 설치한 앱 창이 보내는 메시지 종류(features/hoondok/service-worker.tsx 와 같은 값)와, 그 창의 client id 를 적어 두는 캐시 키.
// 실제 주소가 아니다. fetch 처리기가 캐시로 답하는 경로(/_next/static/·/hoondok/)가 아니라서 페이지가 받을 일이 없다.
const APP_WINDOW_MESSAGE = "hoondok-app-window";
const APP_WINDOW_KEY = "/__hoondok-app-window";
const NOTIFICATION_FALLBACK_TITLE = "오늘의 읽을거리가 준비됐어요";

/** 오프라인 안내 HTML 이 참조하는 same-origin /_next/static 자산(CSS·JS 청크) URL 을 모은다. */
function collectNextAssets(html) {
  const urls = new Set();
  const attr = /(?:href|src)=["']([^"']*\/_next\/static\/[^"']+)["']/g;
  let match = attr.exec(html);
  while (match) {
    urls.add(new URL(match[1].replace(/&amp;/g, "&"), self.location.origin).href);
    match = attr.exec(html);
  }
  return [...urls];
}

async function precache() {
  const cache = await caches.open(CACHE_NAME);
  const offline = await fetch(OFFLINE_URL, { cache: "no-store", credentials: "omit" });
  if (!offline.ok) throw new Error(`offline page ${offline.status}`);
  const html = await offline.clone().text();
  await cache.put(OFFLINE_URL, offline);
  // 청크 하나가 실패해도 설치는 계속한다 — 필수는 오프라인 안내 HTML 하나다.
  const assets = [...PRECACHE_URLS, ...collectNextAssets(html)];
  await Promise.allSettled(assets.map((url) => cache.add(url)));
}

async function cleanupOldCaches() {
  const keys = await caches.keys();
  await Promise.all(
    keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key)),
  );
}

async function killSwitch() {
  const keys = await caches.keys();
  await Promise.all(keys.map((key) => caches.delete(key)));
  await self.registration.unregister();
}

async function offlineFallback(url) {
  // 안내 HTML 은 자기 URL(/offline) 에서만 낸다 — 다른 경로는 그쪽으로 보내 hydration 이 경로와 맞게 한다.
  if (url.pathname !== OFFLINE_URL) return Response.redirect(new URL(OFFLINE_URL, self.location.origin).href, 302);
  const cached = await caches.match(OFFLINE_URL);
  return (
    cached ??
    new Response("오프라인입니다. 연결 후 다시 시도해 주세요.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    })
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(SW_KILL ? self.skipWaiting() : precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(SW_KILL ? killSwitch() : cleanupOldCaches().then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  if (SW_KILL) return;
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (NEVER_TOUCH.some((prefix) => url.pathname.startsWith(prefix))) return;

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => offlineFallback(url)));
    return;
  }
  // precache 된 자산(오프라인 안내의 청크·아이콘·manifest)만 네트워크 실패 시 캐시로 대신한다. 런타임 저장은 없다.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith(ASSET_PREFIX)) {
    event.respondWith(fetch(request).catch(() => caches.match(request).then((hit) => hit ?? Response.error())));
  }
});

/** push 페이로드 → 알림 재료. 서버가 준 url 도 same-origin 만 받는다(외부로 열지 않는다). 예전 /hoondok/* 주소는 서버가 308 로 루트에 보낸다. */
function notificationContent(event) {
  let data = null;
  try {
    data = event.data ? event.data.json() : null;
  } catch {
    data = null; // 본문이 JSON 이 아니면 중립 문구로 대신한다
  }
  const source = data && typeof data === "object" ? data : {};
  const url = typeof source.url === "string" ? new URL(source.url, self.location.origin) : null;
  const isSafe = url && url.origin === self.location.origin && url.pathname.startsWith(SCOPE_PATH);
  return {
    title: typeof source.title === "string" && source.title ? source.title : NOTIFICATION_FALLBACK_TITLE,
    body: typeof source.body === "string" ? source.body : "",
    url: isSafe ? url.href : new URL(SCOPE_PATH, self.location.origin).href,
  };
}

async function rememberAppWindow(id) {
  const cache = await caches.open(CACHE_NAME);
  await cache.put(APP_WINDOW_KEY, new Response(id));
}

/** 마지막으로 자기를 알린 앱 창의 client id. 못 읽으면 빈 문자열 — 알림을 누른 사람을 막지 않는다 */
async function readAppWindow() {
  try {
    const saved = await caches.match(APP_WINDOW_KEY);
    return saved ? await saved.text() : "";
  } catch {
    return "";
  }
}

/**
 * 이미 열린 훈독 창을 재사용한다 — 탭이 늘어나면 사용자는 어느 쪽이 최신인지 알 수 없다.
 * 설치한 앱을 쓴 적이 있는 기기는 예외다. 열린 앱 창만 재사용하고, 앱이 닫혀 있으면 브라우저 탭이 있어도 새로 연다.
 * 뒤에 남아 있던 브라우저 탭으로 가면 로그인·읽던 자리가 다른 화면이 열린다.
 */
async function openHoondokWindow(url) {
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const ours = windows.filter((client) => {
    try {
      const current = new URL(client.url);
      return current.origin === self.location.origin && current.pathname.startsWith(SCOPE_PATH);
    } catch {
      return false;
    }
  });
  const appWindow = await readAppWindow();
  // 새로 열면 설치한 앱으로 열린다 `[확인 필요: 실제 Android 폰]`
  const existing = appWindow ? ours.find((client) => client.id === appWindow) : ours[0];
  if (!existing) return self.clients.openWindow(url);
  await existing.focus();
  // navigate 는 SW 가 제어하는 창에서만 되고 브라우저에 따라 없다 — 실패해도 focus 까지는 지킨다.
  if (typeof existing.navigate === "function" && existing.url !== url) {
    try {
      await existing.navigate(url);
    } catch {
      // 이동 실패: 사용자가 이미 훈독 창을 보고 있으므로 그대로 둔다
    }
  }
  return existing;
}

self.addEventListener("push", (event) => {
  if (SW_KILL) return;
  const { title, body, url } = notificationContent(event);
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: NOTIFICATION_ICON,
      badge: NOTIFICATION_BADGE,
      tag: NOTIFICATION_TAG,
      data: { url },
    }),
  );
});

self.addEventListener("message", (event) => {
  if (SW_KILL || event.data?.type !== APP_WINDOW_MESSAGE || !event.source?.id) return;
  event.waitUntil(rememberAppWindow(event.source.id));
});

self.addEventListener("notificationclick", (event) => {
  if (SW_KILL) return;
  event.notification.close();
  const data = event.notification.data;
  const url = data && typeof data.url === "string" ? data.url : new URL(SCOPE_PATH, self.location.origin).href;
  event.waitUntil(openHoondokWindow(url));
});
