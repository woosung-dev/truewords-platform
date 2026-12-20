"use client";

// 홈 실천 카드의 "👤 N명" — 오늘(KST) 그 미션을 마친 서로 다른 사용자 수 (API-HD-029 `missions`).
// 서버가 기준 미만이면 count 를 주지 않으므로 아무것도 그리지 않는다. +1 보정·누가 했는지는 그리지 않는다.
import { UserIcon } from "@phosphor-icons/react/dist/ssr/User";
import type { TogetherMissionCount } from "@truewords/api-client-ts/types";
import { formatCount, useTogether } from "../use-together";

export type MissionKind = TogetherMissionCount["kind"];

/** 미션 하나의 오늘 완료자 수. 숨김·불러오는 중·오류면 null */
export function useMissionPeople(kind: MissionKind): number | null {
  const { data } = useTogether();
  const row = data?.missions?.find((m) => m.kind === kind);
  // 별 인원이 훈독 완료 인원과 같으면 홈의 함께한 식구 안내 한 곳에서만 전한다.
  if (kind === "meditate" && data?.any_is_shown && data.any_count === row?.count) return null;
  return row?.is_shown && typeof row.count === "number" ? row.count : null;
}

export function MissionPeople({ kind }: { kind: MissionKind }) {
  const count = useMissionPeople(kind);
  if (count === null) return null;
  return (
    <span className="mission__people" data-testid={`mission-people-${kind}`}>
      <UserIcon size={16} aria-hidden="true" />
      <span>
        오늘 {formatCount(count)}명{kind === "study" ? "이 읽었어요" : kind === "meditate" ? "이 훈독을 마쳤어요" : ""}
      </span>
    </span>
  );
}
