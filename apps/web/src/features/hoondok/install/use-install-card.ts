"use client";

import { useCallback, useSyncExternalStore } from "react";
import { reportClientError } from "../observability/report";
import { inAppBrowser, isIos, isStandalone } from "./platform";
import { consumeDeferredPrompt, getDeferredPrompt } from "./prompt-store";
import { dismissInstallCard, markInstalled, readInstallState, subscribeInstall } from "./storage";

export type InstallVariant = "hidden" | "ios" | "prompt" | "manual";

/**
 * 노출 정책. 기본(홈)은 저장소 3키(자격·30일 숨김·설치 기록)를 모두 본다.
 * `isAlwaysVisible`(설정 화면, PLAN-HD-002 W1-S)은 그 3키를 무시한다 — 설정은 사용자가 스스로 찾아온 자리라
 * "나중에" 로 숨긴 뒤에도 설치 방법을 볼 수 있어야 한다. standalone 판정만 그대로 남는다.
 */
export type InstallVisibility = { isAlwaysVisible?: boolean };

/**
 * 순수 함수 — 저장소(prompt 가 있으면 자격 면제) → standalone → iOS → prompt 캡처 여부 순으로 판정한다.
 * 문자열 하나를 돌려주므로 useSyncExternalStore 스냅샷이 안정적이고, navigator 는 노출 판정을 통과한 뒤에만 읽는다.
 */
export function getInstallVariant(
  now: number = Date.now(),
  { isAlwaysVisible = false }: InstallVisibility = {},
): InstallVariant {
  const { isEligible, isHidden, isInstalled } = readInstallState(now);
  if (!isAlwaysVisible) {
    if (isHidden || isInstalled) return "hidden";
    // Chrome 이 설치 창(beforeinstallprompt)을 내줬으면 두 번째 방문을 기다리지 않는다 — 브라우저가 이미 관심을 확인했고,
    // 버튼 한 번이면 끝나 부담이 작다. 수동 단계(ios·manual)만 자격을 기다린다.
    if (!isEligible && !getDeferredPrompt()) return "hidden";
  }
  // 상시 노출이어도 이미 홈 화면 앱으로 열렸으면 안내할 것이 없다 — 호출자가 한 줄 안내로 바꾼다.
  if (isStandalone()) return "hidden";
  // 인앱 브라우저(카카오톡 등)는 홈 화면 추가가 안 된다 — 상단 인앱 안내가 대신 말한다.
  if (inAppBrowser()) return "hidden";
  if (isIos()) return "ios";
  return getDeferredPrompt() ? "prompt" : "manual";
}

// 서버·hydration 첫 렌더는 숨김 — 클라이언트가 저장소를 읽은 뒤 바뀐다.
const getServerVariant = (): InstallVariant => "hidden";

export function useInstallCard({ isAlwaysVisible = false }: InstallVisibility = {}) {
  // useSyncExternalStore 는 스냅샷 함수 동일성으로 구독을 다시 건다 — 옵션이 바뀔 때만 새로 만든다.
  const getSnapshot = useCallback(() => getInstallVariant(Date.now(), { isAlwaysVisible }), [isAlwaysVisible]);
  const variant = useSyncExternalStore(subscribeInstall, getSnapshot, getServerVariant);

  /** 설치 창을 띄운다. 사용자가 설치를 고르면 true. */
  const promptInstall = useCallback(async (): Promise<boolean> => {
    const deferred = getDeferredPrompt();
    if (!deferred) return false;
    try {
      await deferred.prompt();
      const { outcome } = await deferred.userChoice;
      if (outcome !== "accepted") return false;
      markInstalled();
      return true;
    } catch {
      reportClientError("install_prompt");
      return false;
    } finally {
      // prompt() 는 한 번만 유효하다 — 거절했으면 일반 안내(manual)로 내려간다
      consumeDeferredPrompt();
    }
  }, []);

  const dismiss = useCallback(() => dismissInstallCard(), []);

  return { variant, promptInstall, dismiss };
}
