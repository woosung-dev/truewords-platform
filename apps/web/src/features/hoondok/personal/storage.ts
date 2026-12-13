// 관심 주제·요즘 마음은 계정에 저장한다(API-HD-093). 이 파일은 예전 이 기기 저장값(`hoondok:personal:answers`)을
// 한 번 읽어 계정으로 옮기고 지우는 데만 쓴다 — 새로 쓰지 않는다. 고르는 식(pick.ts)도 이 모양의 답을 받는다.
// 저장소는 없거나 던질 수 있으므로(사생활 모드·차단) 모든 접근을 try/catch 로 감싼다.

import { safeLocalStorage as storage } from "@/lib/safe-storage";
import { isInterestId, isMoodId, MAX_MOODS } from "./options";

/** 예전 기기 저장 키. 첫 로그인 때 계정으로 한 번 옮기고 지운다. */
export const LEGACY_ANSWERS_KEY = "hoondok:personal:answers";
/** 없앤 "마음 한 장" 한 줄 키. 남은 값은 옮기지 않고 지운다. */
export const LEGACY_NOTE_KEY = "hoondok:personal:note";

export type PersonalAnswers = {
  interests: string[];
  /** 두 개까지 */
  moods: string[];
};

export const EMPTY_ANSWERS: PersonalAnswers = { interests: [], moods: [] };

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/** 답 정리. 모르는 id·중복은 버리고 마음은 두 개로 자른다(예전 위기 선택지 "hard" 도 여기서 빠진다). */
export function normalizeAnswers(value: { interests?: unknown; moods?: unknown }): PersonalAnswers {
  return {
    interests: [...new Set(stringList(value.interests).filter(isInterestId))],
    moods: [...new Set(stringList(value.moods).filter(isMoodId))].slice(0, MAX_MOODS),
  };
}

/** 저장 문자열 → 답. 잘못된 형식은 빈 답. 예전 값의 위기 표시·읽는 때·길이는 버린다. */
export function parseAnswers(raw: string): PersonalAnswers {
  if (!raw) return EMPTY_ANSWERS;
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== "object" || data === null) return EMPTY_ANSWERS;
    return normalizeAnswers(data as Record<string, unknown>);
  } catch {
    return EMPTY_ANSWERS;
  }
}

/** 이 기기에 남은 예전 답. 키가 없으면 null(옮길 것도 지울 것도 없다). */
export function readLegacyAnswers(): PersonalAnswers | null {
  try {
    const raw = storage()?.getItem(LEGACY_ANSWERS_KEY);
    return raw == null ? null : parseAnswers(raw);
  } catch {
    return null;
  }
}

/** 예전 기기 키를 지운다. 계정으로 옮긴 뒤(또는 계정 값을 따르기로 한 뒤) 부른다. */
export function clearLegacyAnswers(): void {
  for (const key of [LEGACY_ANSWERS_KEY, LEGACY_NOTE_KEY]) {
    try {
      storage()?.removeItem(key);
    } catch {
      // 무시
    }
  }
}

/** 답을 고른 적이 있는가(관심 주제나 마음이 하나라도 있으면). */
export function hasAnswers(answers: PersonalAnswers): boolean {
  return answers.interests.length > 0 || answers.moods.length > 0;
}
