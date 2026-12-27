import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { safeSessionStorage } from "@/lib/safe-storage";
import { ANSWER_DRAFTS_KEY } from "../meditate/guest-draft";
import { MEDITATE_MAX } from "../note/use-meditate-notes";

// 묵상 답 중 아직 저장하지 않은 글(요약·질문 번호마다). 원본은 화면 상태다(원문 화면·요약 상세).
// 로그인하러 떠날 때만(비로그인 '로그인하고 저장하기', 세션 만료) 이 탭 sessionStorage 에 맡기고, 돌아온 화면이 한 번 되읽고 지운다.
// 되살리기만 한다 — 로그인 뒤 저절로 저장하지 않는다(자동 저장 없음). 키가 hoondok:guest: 로 시작해 로그아웃이 함께 지운다.
// 저장소는 없거나 던질 수 있으므로 모든 접근을 try/catch 로 감싼다. 적은 글은 로그로 보내지 않는다.

export type MeditateDrafts = Readonly<Record<string, string>>;
const EMPTY: MeditateDrafts = {};

function readStashed(pathname: string): MeditateDrafts {
  try {
    const raw = safeSessionStorage()?.getItem(ANSWER_DRAFTS_KEY);
    if (!raw) return EMPTY;
    const data: unknown = JSON.parse(raw);
    if (typeof data !== "object" || data === null) return EMPTY;
    const stashed = data as Record<string, unknown>;
    // 다른 화면에서 맡긴 글은 버린다 — 여기에는 보일 답 칸이 없는데 떠날 때 묻게 된다
    if (stashed.path !== pathname) return EMPTY;
    if (typeof stashed.drafts !== "object" || stashed.drafts === null) return EMPTY;
    const drafts: Record<string, string> = {};
    for (const [key, value] of Object.entries(stashed.drafts)) {
      if (typeof value === "string") drafts[key] = value.slice(0, MEDITATE_MAX);
    }
    return drafts;
  } catch {
    return EMPTY;
  }
}

/** 로그인하러 떠나기 직전 — 적던 글을 이 탭에 맡긴다. 돌아올 화면의 경로를 함께 적는다 */
export function stashMeditateDrafts(drafts: MeditateDrafts): void {
  try {
    const store = safeSessionStorage();
    if (Object.keys(drafts).length === 0) store?.removeItem(ANSWER_DRAFTS_KEY);
    else store?.setItem(ANSWER_DRAFTS_KEY, JSON.stringify({ path: window.location.pathname, drafts }));
  } catch {
    // 용량·차단 — 돌아와도 글은 없지만 로그인은 이어진다
  }
}

/** 적는 중인 묵상 답. 맡겨 둔 글이 있으면 처음 값으로 쓰고 저장소에서 지운다(새로고침이 저장한 글을 덮지 않게) */
export function useMeditateDrafts() {
  // 서버 렌더에는 저장소가 없어 빈 값이다. 답 칸은 요약을 받은 뒤 브라우저에서만 그려진다.
  // 로그인하고 돌아온 첫 그림에서는 window.location 이 아직 앞 화면이라 라우터가 아는 경로로 견준다.
  const pathname = usePathname();
  const [drafts, setDrafts] = useState<MeditateDrafts>(() => readStashed(pathname));
  // 글마다 적을 때 저장돼 있던 답. 되읽은 글은 비로그인 때 적은 것이라 없다
  const [savedTexts, setSavedTexts] = useState<MeditateDrafts>(EMPTY);
  useEffect(() => {
    try {
      safeSessionStorage()?.removeItem(ANSWER_DRAFTS_KEY);
    } catch {
      // 차단 — 탭을 닫으면 사라진다
    }
  }, []);
  /** 글과 지금 저장된 답(saved)을 함께 준다. text 가 null 이면 저장한 글을 치우고, 저장을 기다리는 사이 더 적은 글은 남긴다 */
  const onDraft = (key: string, text: string | null, saved = "") => {
    setDrafts((prev) => {
      const next = { ...prev };
      if (text !== null) next[key] = text;
      else if (next[key]?.trim() === saved) delete next[key];
      return next;
    });
    setSavedTexts((prev) => ({ ...prev, [key]: saved }));
  };
  // 답 칸의 저장 버튼(MeditateWrite)과 같은 식이다 — 끝에 띄어쓰기만 더한 것은 바꾼 것이 아니다
  const isDirty = Object.entries(drafts).some(([key, text]) => text.trim() !== (savedTexts[key] ?? ""));
  /** 적던 글을 모두 버린다(지우고 나가기) */
  const clear = () => setDrafts(EMPTY);
  return { drafts, onDraft, isDirty, clear };
}
