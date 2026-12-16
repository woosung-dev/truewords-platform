import { safeLocalStorage as storage } from "@/lib/safe-storage";
import { formatKstDate } from "../today";

// 홈 화면 앱(standalone)에서 로그인하지 않은 사람에게 보이는 로그인 제안의 "나중에" 기록. push-prompt-storage 와 같은 규칙.
const KEY = "hoondok:login-prompt";
const CHANGE_EVENT = "hoondok:login-prompt-change";
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** "나중에" 를 이 횟수만큼 누르면 더 묻지 않는다. */
export const LOGIN_PROMPT_MAX_DECLINES = 2;

type Stored = { declines: number; lastDeclinedOn: string | null };

function readStored(): Stored {
  try {
    const parsed: unknown = JSON.parse(storage()?.getItem(KEY) ?? "null");
    if (typeof parsed !== "object" || parsed === null) return { declines: 0, lastDeclinedOn: null };
    const { declines, lastDeclinedOn } = parsed as { declines?: unknown; lastDeclinedOn?: unknown };
    return {
      declines: typeof declines === "number" && Number.isInteger(declines) && declines > 0 ? declines : 0,
      lastDeclinedOn: typeof lastDeclinedOn === "string" && ISO_DATE.test(lastDeclinedOn) ? lastDeclinedOn : null,
    };
  } catch {
    return { declines: 0, lastDeclinedOn: null };
  }
}

// useSyncExternalStore 스냅샷은 원시값이어야 한다 — 필드별로 따로 읽는다.
export function readLoginPromptDeclines(): number {
  return readStored().declines;
}

export function readLoginPromptLastDeclinedOn(): string | null {
  return readStored().lastDeclinedOn;
}

export function recordLoginPromptDecline(): void {
  try {
    const next = { declines: readLoginPromptDeclines() + 1, lastDeclinedOn: formatKstDate().iso };
    storage()?.setItem(KEY, JSON.stringify(next));
  } catch {
    // 저장 실패해도 화면 상태는 유지한다
  }
  try {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    // SSR·구형 환경
  }
}

export function subscribeLoginPrompt(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
