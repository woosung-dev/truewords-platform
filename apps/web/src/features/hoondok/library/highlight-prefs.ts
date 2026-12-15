// 형광펜 편의 설정. 마지막 색은 로그인하면 계정에 둔다(API-HD-120·121, prefs/account-prefs.ts)·비로그인이면 이 기기에.
// 첫 사용 안내를 닫은 표시는 이 기기에만 둔다. 사생활 창·저장 차단이면 기본값으로 돈다.
import { safeLocalStorage } from "@/lib/safe-storage";
import { HIGHLIGHT_COLOR_DEVICE_KEY as COLOR_KEY, readAccountPrefs, updateAccountPrefs } from "../prefs/account-prefs";
import { type HighlightColor, toHighlightColor } from "./highlight-range";

const HINT_KEY = "hoondok:hl-hint-dismissed";

/** 마지막으로 고른 형광펜 색 — 메모만 남길 때 새 형광펜의 기본색이다. */
export function readLastColor(): HighlightColor {
  const account = readAccountPrefs();
  if (account) return account.highlightColor ?? 1;
  try {
    return toHighlightColor(Number(safeLocalStorage()?.getItem(COLOR_KEY)));
  } catch {
    return 1;
  }
}

export function writeLastColor(color: HighlightColor): void {
  if (updateAccountPrefs({ highlightColor: color })) return;
  try {
    safeLocalStorage()?.setItem(COLOR_KEY, String(color));
  } catch {
    // 저장이 막혀도 이번 선택은 이미 반영됐다
  }
}

/** 첫 사용 안내("글자를 길게 누르면…")를 닫았는가 */
export function readHintDismissed(): boolean {
  try {
    return safeLocalStorage()?.getItem(HINT_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeHintDismissed(): void {
  try {
    safeLocalStorage()?.setItem(HINT_KEY, "1");
  } catch {
    // 저장이 막히면 이번 화면에서만 닫힌다
  }
}
