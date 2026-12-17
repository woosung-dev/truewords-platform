import type {
  OfficialJeongseongAdminItem,
  OfficialJeongseongAdminListResponse,
  OfficialJeongseongCreate,
  OfficialJeongseongUpdate,
} from "@truewords/api-client-ts/types";
import type { StatusTone } from "@/components/status-badge";
import { ApiError, fetchAPI } from "@/lib/api";
import { mutationErrorMessage } from "./api-errors";

export type { OfficialJeongseongAdminItem, OfficialJeongseongCreate, OfficialJeongseongUpdate };
export type OfficialState = OfficialJeongseongAdminItem["state"];

export const OFFICIAL_NAME_MAX = 40;
export const OFFICIAL_INTRO_MAX = 80;
export const OFFICIAL_DURATION_MAX = 365;

export const OFFICIALS_KEY = ["hoondok", "official-jeongseongs"] as const;

const BASE = "/admin/hoondok/official-jeongseongs";

// 공식 정성 admin API (API-HD-129~131). 목록은 뷰어도 보고, 쓰기는 관리자 이상만 서버가 받는다.
export const officialJeongseongsAPI = {
  list: () => fetchAPI<OfficialJeongseongAdminListResponse>(BASE),
  create: (data: OfficialJeongseongCreate) =>
    fetchAPI<OfficialJeongseongAdminItem>(BASE, { method: "POST", body: JSON.stringify(data) }),
  /** 보낸 필드만 바꾼다. 시작한 뒤에는 이름·소개만 받는다(나머지는 409). */
  update: (id: string, data: OfficialJeongseongUpdate) =>
    fetchAPI<OfficialJeongseongAdminItem>(`${BASE}/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
};

/** 상태 배지 — 상태는 날짜로 저절로 바뀐다. */
export function officialStateBadge(item: Pick<OfficialJeongseongAdminItem, "state" | "today_day">): {
  label: string;
  tone: StatusTone;
  className?: string;
} {
  if (item.state === "ongoing") return { label: `진행 · ${item.today_day ?? 1}일째`, tone: "success" };
  if (item.state === "upcoming") return { label: "예정", tone: "info" };
  // 마침은 지나간 일이라 채우지 않고 점선 테두리로만 보인다.
  return { label: "마침", tone: "neutral", className: "border-dashed bg-transparent" };
}

const STATE_ORDER: Record<OfficialState, number> = { ongoing: 0, upcoming: 1, ended: 2 };

/** 목록 순서: 진행 → 예정 → 마침. 같은 상태 안에서는 서버 순서(시작일 최근 순)를 그대로 둔다. */
export function sortOfficials<T extends Pick<OfficialJeongseongAdminItem, "state">>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state]);
}

export const officialMonthDay = (iso: string) => `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일`;

/** "12월 6일 ~ 1월 14일 · 40일" — 날짜는 KST `YYYY-MM-DD` 문자열 그대로 읽는다. */
export function officialPeriodLabel(
  item: Pick<OfficialJeongseongAdminItem, "started_on" | "end_on" | "duration_days">,
) {
  return `${officialMonthDay(item.started_on)} ~ ${officialMonthDay(item.end_on)} · ${item.duration_days}일`;
}

/** 저장 실패 문구. 409(기간 겹침·시작 뒤 잠금)는 서버 문구가 정확해 그대로 보여 준다. */
export function officialMutationErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.status === 409) return err.message;
  return mutationErrorMessage(err, fallback);
}
