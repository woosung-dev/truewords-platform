"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { clearLiveAsks } from "@/features/hoondok/ask/live";
import { clearGuestStorage } from "@/features/hoondok/meditate/guest-draft";
import { clearPersonalCache } from "@/features/hoondok/personal/account-personal";
import { clearPrefsCache } from "@/features/hoondok/prefs/account-prefs";
import { removeAccountQueries } from "./after-sign-in";
import { identityAPI } from "./api";
import { clearHoondokStorage } from "./clear-hoondok-storage";
import { CURRENT_USER_KEY } from "./use-current-user";

/**
 * 이 기기의 알림 구독을 해지한다. 로그아웃한 기기로 앞 계정의 훈독 알림이 계속 가지 않게 한다.
 * 서버 기록은 지우지 않는다 — 쿠키가 사라진 뒤라 지울 자격이 없고, 해지된 구독은 다음 발송에서 404/410 을 받아 서버가 지운다(push_sender).
 * `serviceWorker.ready` 는 등록이 없으면 끝나지 않으므로 등록을 직접 찾는다. 실패는 로그아웃을 막지 않는다.
 * 부르는 쪽은 끝나기를 기다리지 않는다 — iPhone 홈 화면 앱은 구독 조회가 응답하지 않을 때가 있어 로그아웃이 멈춘 듯 보인다.
 */
async function unsubscribeThisDevice(): Promise<void> {
  try {
    // 예전 /hoondok 등록(DEC-PWA-026 이관 전)에 남은 구독도 함께 해지한다 — 이 페이지의 등록만 보면 그 구독으로 알림이 계속 간다.
    const registrations = (await navigator.serviceWorker?.getRegistrations()) ?? [];
    await Promise.all(
      registrations.map(async (registration) => {
        const subscription = await registration.pushManager?.getSubscription();
        await subscription?.unsubscribe();
      }),
    );
  } catch {
    // 알림 미지원 브라우저·사생활 모드 — 해지할 구독이 없다
  }
}

/**
 * 훈독 로그아웃. 계정에 저장된 기록은 그대로 두고 이 기기와 계정의 연결만 끊는다. 성공 시:
 * 1. 알림 구독 해지 시작(끝나기를 기다리지 않는다)
 * 2. me 캐시를 null 로 세우고 나머지 ["hoondok"] 캐시 제거 — 화면이 재요청 없이 "비로그인" 을 본다
 * 3. clearDevice 면 localStorage 의 hoondok:* 도 제거(기기 주인 표시 포함, 읽기 설정은 남김). 남겨 두면 다른 계정이 로그인할 때
 *    claimDeviceForUser 가 지운다.
 * 로그아웃 요청이 실패하면 아무것도 건드리지 않는다.
 */
export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ clearDevice }: { clearDevice: boolean }) => {
      await identityAPI.logout();
      void unsubscribeThisDevice();
      return clearDevice;
    },
    onSuccess: (clearDevice) => {
      queryClient.setQueryData(CURRENT_USER_KEY, null);
      removeAccountQueries(queryClient);
      // 받는 중인 AI 질문(메모리)은 계정 것이라 지우기 설정과 상관없이 버린다 — 같은 탭에 다음 계정이 로그인한다
      clearLiveAsks();
      // 이 탭의 비로그인 임시본(sessionStorage hoondok:guest:*)도 버린다 — 다음 사람이 로그인하면 넘겨질 수 있다
      clearGuestStorage();
      // 계정 화면 설정 캐시(hoondok:prefs:*)도 지우기 설정과 상관없이 버린다 — 다음 사람에게 앞 계정의 즐겨찾기가 보이지 않게
      clearPrefsCache();
      clearPersonalCache();
      if (clearDevice) clearHoondokStorage();
    },
  });
}
