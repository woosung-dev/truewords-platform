"use client";

import { clearHoondokStorage } from "./use-delete-me";

// 기기 저장 기록(이어 읽기·최근 검색·한 줄)에는 계정 정보가 없다. AI 질문은 계정에 보관한다(DEC-PWA-025 2차).
// 주인 표시가 없으면 앞 사람이 남긴 질문·답·읽던 위치가 다음에 로그인한 계정 화면에 그대로 보인다.
const OWNER_KEY = "hoondok:device-owner";

function readOwner(): string | null {
  try {
    return window.localStorage.getItem(OWNER_KEY);
  } catch {
    // 사생활 모드·차단 — 주인을 모르면 남의 것으로 본다
    return null;
  }
}

function writeOwner(userId: string): void {
  try {
    window.localStorage.setItem(OWNER_KEY, userId);
  } catch {
    // 표시를 못 남겨도 로그인은 계속된다
  }
}

// 계정 없이 남긴 오늘 완료 표시(`hoondok:pending:{kind}`). 계정이 붙은 키는 `:{userId}` 가 더 붙는다.
const ANONYMOUS_PENDING = /^hoondok:pending:[^:]+$/;

/** 익명 완료 표시를 꺼내 둔다. 날짜가 지난 값은 소급 때 pending.ts 가 버린다. */
function takeAnonymousPending(): [string, string][] {
  try {
    const store = window.localStorage;
    const entries: [string, string][] = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      const value = key && ANONYMOUS_PENDING.test(key) ? store.getItem(key) : null;
      if (key && value) entries.push([key, value]);
    }
    return entries;
  } catch {
    return [];
  }
}

/**
 * 로그인·가입 성공 직후 호출. 기기에 남은 기록의 주인이 다르면 먼저 지운다.
 * 가입이면서 앞선 주인 표시가 없을 때만 남긴다 — 둘러보기로 질문한 본인 기록이다.
 * 주인 표시가 없으면(첫 로그인·"기기 기록 지우기" 로그아웃 뒤) 기존 계정이라도 로그인 시트로 이어진
 * 오늘 익명 완료는 남긴다 — 지우면 방금 한 훈독이 별로 소급되지 않는다. 앞 계정이 있던 기기면 같이 지운다.
 */
export function claimDeviceForUser(userId: string, isNewAccount: boolean): void {
  const owner = readOwner();
  const isOwnAnonymousData = owner === null && isNewAccount;
  if (owner !== userId && !isOwnAnonymousData) {
    const kept = owner === null ? takeAnonymousPending() : [];
    clearHoondokStorage();
    try {
      for (const [key, value] of kept) window.localStorage.setItem(key, value);
    } catch {
      // 되돌리지 못하면 소급만 빠진다
    }
  }
  writeOwner(userId);
}
