"use client";

// 홈 실천 카드 아래 한 줄 — 오늘(KST) 훈독하기·말씀 읽기·네 단계 훈독 중 하나라도 마친 서로 다른 사용자 수 (API-HD-029 `any_count`).
// 서버가 기준 미만이면 숫자를 주지 않으므로 아무것도 그리지 않는다. +1 보정·누가 했는지는 그리지 않는다.
import { UsersThreeIcon } from "@phosphor-icons/react/dist/ssr/UsersThree";
import { formatCount, useTogether } from "../use-together";

export function TogetherLine() {
  const { data } = useTogether();
  const count = data?.any_is_shown && typeof data.any_count === "number" ? data.any_count : null;
  if (count === null) return null;
  return (
    <p className="together-line" data-testid="together-line">
      <UsersThreeIcon size={22} weight="duotone" aria-hidden="true" />
      <span>
        오늘 식구 <b>{formatCount(count)}명</b>이 말씀과 함께했어요
      </span>
    </p>
  );
}
