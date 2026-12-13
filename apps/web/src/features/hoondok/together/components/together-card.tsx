"use client";

// 함께 읽는 사람들 — 훈독하기 완료 뒤 익명 한 줄 (PLAN-HD-009). 숫자는 오늘(KST) 훈독 기록을 남긴 서로 다른 사용자 수다.
// 홈 익명 카드(TogetherCard)는 홈 정리로 뺐다 — 실천별 함께한 사람 수는 오늘의 실천 카드(MissionPeople)가 맡는다.
// 서버가 기준 미만이면 count 를 주지 않으므로(is_shown=false) 숫자 대신 문장을 쓴다.
import { UsersThreeIcon } from "@phosphor-icons/react/dist/ssr/UsersThree";
import { formatCount, useTogether } from "../use-together";

// 완료 직후 안내는 본인이 읽었으므로 과거형을 유지한다.
const DONE_FALLBACK = "오늘도 식구들과 함께 읽었어요";

/**
 * 훈독하기 완료 뒤 한 줄 (프로토타입 read `.tg-after__n`). 숫자는 서버 값 그대로다 — 서버 캐시(60초) 때문에
 * 방금 완료한 본인이 아직 빠져 있을 수 있지만 +1 로 보정하지 않는다(PLAN-HD-009 [가정]).
 * `isCounted` 가 false(비로그인·저장 실패)면 본인이 집계에 없으므로 "당신까지" 를 쓰지 않는다.
 */
export function TogetherDoneNotice({ isCounted }: { isCounted: boolean }) {
  const { data, isPending, isError } = useTogether();
  if (isPending || isError) return null;

  const count = data.is_shown ? data.count : null;
  return (
    <p className="tg-after__n">
      <UsersThreeIcon size={20} aria-hidden="true" />
      {isCounted && count !== null ? (
        <span>
          당신까지 <b>{formatCount(count)}명</b>이 함께 읽었어요
        </span>
      ) : (
        <span>{DONE_FALLBACK}</span>
      )}
    </p>
  );
}
