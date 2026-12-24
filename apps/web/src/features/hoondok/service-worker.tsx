"use client";

import { useEffect, useState } from "react";
import { isHoondokEnabled } from "@/features/hoondok/flag";
import { isStandalone } from "./install/platform";
import { ReaderToast } from "./library/components/reader-toast";
import { retireLegacyRegistration } from "./notifications/legacy-push";
import { reportClientError } from "./observability/report";

export const HOONDOK_SW_URL = "/sw.js";
export const HOONDOK_SW_SCOPE = "/";
// public/sw.js 의 NOTIFICATION_TAG 와 같은 값이다.
export const HOONDOK_NOTIFICATION_TAG = "hoondok-read";
// public/sw.js 의 APP_WINDOW_MESSAGE 와 같은 값이다.
export const HOONDOK_APP_WINDOW_MESSAGE = "hoondok-app-window";
export const UPDATE_READY_MESSAGE = "새 버전이 있어요";
export const UPDATE_RELOAD_LABEL = "새로고침";

/** 띄워 둔 훈독 알림을 닫는다 — 앱을 연 사람에게 알림 목록의 "오늘 훈독" 은 이미 할 일이 아니다. */
async function closeShownNotifications(registration: ServiceWorkerRegistration): Promise<void> {
  if (typeof registration.getNotifications !== "function") return;
  const shown = await registration.getNotifications({ tag: HOONDOK_NOTIFICATION_TAG });
  for (const notification of shown) notification.close();
}

/** 설치한 앱 창이면 SW 에 알려 둔다 — 알림을 눌렀을 때 함께 열린 브라우저 탭보다 이 창을 먼저 연다. */
function announceAppWindow(registration: ServiceWorkerRegistration): void {
  if (isStandalone()) registration.active?.postMessage({ type: HOONDOK_APP_WINDOW_MESSAGE });
}

/** 새로고침 한 곳. 테스트가 `vi.spyOn(pageReload, "run")` 으로 가로챈다 — jsdom 은 location.reload 를 바꿀 수 없다. */
export const pageReload = {
  run(): void {
    window.location.reload();
  },
};

// 훈독 SW 등록 (PLAN-HD-001 Phase 3 D). 웹 루트가 훈독이라(DEC-PWA-026) 스크립트는 /sw.js, scope 는 `/` 다.
//
// updateViaCache: "none" 은 킬스위치의 생명줄이다. Cloudflare 가 sw.js 의 오리진 `no-cache` 를
// Browser Cache TTL 기본값(4시간)으로 덮어쓰기 때문에(2026-09-19 실측, runbook §Cloudflare 캐시),
// 브라우저가 HTTP 캐시를 보면 SW_KILL 배포가 최대 4시간 지연된다. 기본값 "imports" 도 최상위
// 스크립트는 캐시를 우회하지만 importScripts 는 우회하지 않는다 — "none" 은 둘 다 막아서
// 앞으로 sw.js 가 무엇을 import 하든 이 보장이 깨지지 않는다.
//
// 새 버전 반영: 홈 화면 앱은 며칠씩 닫히지 않아 브라우저의 자동 확인(탐색 때)만으로는 늦다. 앱으로 돌아올 때마다
// update() 로 sw.js 를 다시 확인하고, sw.js 가 skipWaiting·clients.claim 하므로 새 SW 가 제어를 넘겨받는다(controllerchange).
// 저절로 새로고침하지 않는다 — 쓰던 AI 질문·받던 답이 사라진다. 토스트로 알리고 사람이 누를 때만 새로고침한다.
// 처음 설치(이전 제어자 없음)는 새 버전이 아니라서 알리지 않는다.
export function HoondokServiceWorker() {
  const [isUpdateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    if (!isHoondokEnabled() || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const container = navigator.serviceWorker;
    const hadController = Boolean(container.controller);

    const registered = container
      .register(HOONDOK_SW_URL, { scope: HOONDOK_SW_SCOPE, updateViaCache: "none" })
      .then((registration) => {
        void closeShownNotifications(registration).catch(() => undefined);
        announceAppWindow(registration);
        return registration;
      })
      .catch(() => {
        reportClientError("sw_register");
        return null;
      });
    // 예전 /hoondok 등록은 알림 구독을 루트 등록으로 옮긴 뒤에만 해제한다. 실패는 무해하다 — 그 등록은 /hoondok/* 만 잡고
    // (서버가 루트로 308 한다) 은퇴 스크립트가 알림을 계속 띄우며, 다음 방문에서 다시 시도한다.
    retireLegacyRegistration(container).catch(() => undefined);

    function onControllerChange() {
      if (hadController) setUpdateReady(true);
      // 새 SW 는 캐시를 새로 만들어 앞에 알려 둔 창을 모른다
      void registered.then((registration) => registration && announceAppWindow(registration));
    }

    function onVisibilityChange() {
      if (document.visibilityState !== "visible") return;
      void registered.then((registration) => {
        if (!registration) return;
        announceAppWindow(registration);
        void registration.update().catch(() => undefined);
        void closeShownNotifications(registration).catch(() => undefined);
      });
    }

    container.addEventListener("controllerchange", onControllerChange);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      container.removeEventListener("controllerchange", onControllerChange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  if (!isUpdateReady) return null;
  // 누를 때까지 남긴다 — 시간이 지나 사라지면 새 버전을 놓친다.
  return (
    <ReaderToast
      toast={{
        key: 0,
        message: UPDATE_READY_MESSAGE,
        action: { label: UPDATE_RELOAD_LABEL, run: () => pageReload.run() },
      }}
      onDismiss={() => setUpdateReady(false)}
    />
  );
}
