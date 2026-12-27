"use client";

import { clearGuestStorage } from "@/features/hoondok/meditate/guest-draft";
import { clearHoondokStorage } from "./clear-hoondok-storage";

// 비로그인 값(기기 localStorage 의 읽음 표시·이어 읽기·화면 설정·맞춤 답, 탭 sessionStorage 의 최근 검색·한 줄 임시본)에는
// 계정 정보가 없고, 로그인하면 계정으로 올린다. 주인 표시가 없으면 앞 사람·둘러보던 값이 아무 계정에나 섞여 들어간다.
// 그래서 새로 가입했거나(주인 표시 없음) 같은 주인일 때만 남겨 올리고, 그 밖에는 로그인 직후 먼저 지운다.
// 올리는 쪽(note-sync·read-sync·recent-searches·account-*)도 주인이 이 계정일 때만 올린다 — 이 정리보다 먼저 돌 수 있어서다.
export const OWNER_KEY = "hoondok:device-owner";

/** 이 기기에 마지막으로 로그인한 계정 id. 없거나 읽을 수 없으면 null */
export function readDeviceOwner(): string | null {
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

/**
 * 로그인·가입 성공 직후 호출. 기기·탭에 남은 비로그인 값의 주인이 이 계정이 아니면 먼저 지운다.
 * 가입이면서 앞선 주인 표시가 없을 때만 남긴다 — 둘러보다 가입한 본인 값이다.
 * 네 단계 훈독 임시본과 간직 표시는 남긴다 — 간직하기 버튼(마침 시트·마친 화면)으로 시작한 로그인이면 같은 날 이 탭에서 하던 훈독을 로그인한 계정으로 넘긴다(handoff.ts, QE).
 * 그런 로그인이면 같은 날 훈독 화면에서 적은 "오늘의 한 줄"도 남긴다.
 * 묵상 답을 저장하려고 로그인하러 간 글(meditate-drafts.ts)도 남긴다 — 이 탭에서 방금 적던 사람이 돌아와 저장 버튼을 누른다.
 */
export function claimDeviceForUser(userId: string, isNewAccount: boolean): void {
  const owner = readDeviceOwner();
  const isOwnAnonymousData = owner === null && isNewAccount;
  if (owner !== userId && !isOwnAnonymousData) {
    clearHoondokStorage();
    clearGuestStorage({ keepMeditateDraft: true });
  }
  writeOwner(userId);
}
