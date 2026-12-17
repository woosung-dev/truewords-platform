// 네 단계 훈독의 "처음 한 번" 표시. 이 기기에만 두는 안내 상태다(계정에 올리지 않는다).
// - 간직하기 권유: 비로그인으로 처음 마칠 때 한 번만 "적은 글을 간직하려면" 시트를 연다.
// - 줄 날리기: 고른 줄이 책갈피로 날아가는 연출을 처음 한 번만 천천히 보인다.
// 사생활 창·저장 차단이면 읽기는 "처음", 쓰기는 조용히 넘어간다(매번 한 번 더 볼 수 있다).
import { safeLocalStorage } from "@/lib/safe-storage";

const KEEP_ASK_KEY = "hoondok:keep-ask-shown";
const PICK_FLY_KEY = "hoondok:pick-fly-seen";

function readFlag(key: string): boolean {
  try {
    return safeLocalStorage()?.getItem(key) === "1";
  } catch {
    return false;
  }
}

function writeFlag(key: string): void {
  try {
    safeLocalStorage()?.setItem(key, "1");
  } catch {
    // 저장이 막히면 다음에 한 번 더 보인다
  }
}

/** 비로그인 간직하기 권유를 이미 보였는가 */
export const hasAskedKeep = (): boolean => readFlag(KEEP_ASK_KEY);
export const markKeepAsked = (): void => writeFlag(KEEP_ASK_KEY);

/** 줄 날리기 연출을 이미 (천천히) 보였는가 */
export const hasSeenPickFly = (): boolean => readFlag(PICK_FLY_KEY);
export const markPickFlySeen = (): void => writeFlag(PICK_FLY_KEY);
