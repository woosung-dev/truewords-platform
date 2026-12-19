// 훈독을 마치고 남기는 카드 (API-HD-107~110) 화면 규칙. 순수 함수와 기기 표시만 두어 마침 화면·내 카드·테스트가 같이 쓴다.
import { safeLocalStorage } from "@/lib/safe-storage";

/**
 * 마침 화면이 카드를 저절로 남겨도 되는가. 로그인해서 마친 진행이 서버에 저장됐고(API-HD-094 뒤에만 107),
 * 내 카드 목록을 다 읽었는데 오늘 카드가 없고, 이 기기에서 "남기지 않기"를 고르지 않았고, 아직 한 번도 시도하지 않았을 때만.
 */
export function shouldAutoKeep(state: {
  isSignedIn: boolean;
  isSaved: boolean;
  isListReady: boolean;
  hasCard: boolean;
  isSkipped: boolean;
  isStarted: boolean;
}): boolean {
  return (
    state.isSignedIn && state.isSaved && state.isListReady && !state.hasCard && !state.isSkipped && !state.isStarted
  );
}

/** 보내기·다시 보내기 글. 카드에 실린 말씀 문장·출처와, 켠 경우에만 오늘의 다짐을 싣는다(적은 글·고른 답은 싣지 않는다) */
export function meditationShareText(sentence: string, sourceLabel: string, vow: string | null): string {
  return [sentence, `— ${sourceLabel}`, vow ? `오늘의 다짐 · ${vow}` : null].filter(Boolean).join("\n");
}

export type TextShareResult = "shared" | "copied" | "failed" | "aborted";

/** 기기 공유 창, 없거나 실패하면 클립보드 복사. 취소(AbortError)는 건넨 것으로 보지 않는다 */
export async function shareText(text: string): Promise<TextShareResult> {
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ text });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "aborted";
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    return "failed";
  }
}

// "남기지 않기"를 고른 날. 새로고침해도 다시 저절로 남기지 않도록 이 기기에 그 날짜만 둔다 [가정].
// "hoondok:" 접두라 로그아웃·기기 정리가 함께 지운다. 예전 기기 진행 정리(hoondok:meditate:*)에 지워지지 않게 그 접두 밖에 둔다.
const OFF_KEY = "hoondok:card-off:meditate";

export function readCardOff(userId: string): string | null {
  try {
    return safeLocalStorage()?.getItem(`${OFF_KEY}:${userId}`) ?? null;
  } catch {
    return null;
  }
}

export function writeCardOff(userId: string, openDate: string | null): void {
  try {
    const store = safeLocalStorage();
    if (openDate) store?.setItem(`${OFF_KEY}:${userId}`, openDate);
    else store?.removeItem(`${OFF_KEY}:${userId}`);
  } catch {
    // 저장이 막혀도 화면은 그대로 둔다(새로고침하면 다시 남을 뿐)
  }
}
