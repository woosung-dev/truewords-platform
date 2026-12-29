import type { MyAskSummary, Source } from "@truewords/api-client-ts/types";
import { stripFileExt } from "@/lib/utils";
import { formatKstCalendarDate, formatKstMonthDay } from "../today";
import { answerModeInfo } from "./modes";

// AI 질문 표시 문구 (순수 함수). 저장된 값은 UTC ISO 라 보여 줄 때만 KST 로 바꾼다.

/** 오늘이면 "오늘", 아니면 "9월 14일". 프로토타입 `.ql-m` 의 표기다. */
export function askDateLabel(createdAt: string, now: Date = new Date()): string {
  const created = new Date(createdAt);
  if (Number.isNaN(created.getTime())) return "";
  const { iso } = formatKstCalendarDate(created);
  if (iso === formatKstCalendarDate(now).iso) return "오늘";
  return formatKstMonthDay(created);
}

/** 상세 제목 아래 날짜 "2026.11.03" (KST). */
export function askFullDate(createdAt: string): string {
  const created = new Date(createdAt);
  if (Number.isNaN(created.getTime())) return "";
  return formatKstCalendarDate(created).iso.replaceAll("-", ".");
}

/**
 * 목록 한 줄의 보조 문구 — 날짜 · 답한 모델 · 이어 물은 수. 같은 질문을 다른 모델로 다시 물은 항목을
 * 모델 이름으로 구분한다(여정 테스트 P2).
 */
export function askMetaLabel(
  item: Pick<MyAskSummary, "created_at" | "answer_mode" | "turn_count">,
  now: Date = new Date(),
): string {
  const parts = [askDateLabel(item.created_at, now), answerModeInfo(item.answer_mode).label];
  if (item.turn_count > 1) parts.push(`이어서 ${item.turn_count - 1}번`);
  return parts.filter(Boolean).join(" · ");
}

/**
 * 근거 카드의 출처 이름. `/chat/stream` 의 sources 는 표시명(display_name)과 권(volume)만 주고 화자·판본·권위
 * 등급은 주지 않으므로 없는 항목을 지어내지 않는다. 관리자가 지정한 표시명이 있으면 그것을 쓰고 없으면 권으로
 * 되돌리는 것, 파일 확장자를 떼는 것 모두 예전 시연 챗 인용 카드(DEC-PWA-026 에서 삭제)와 같은 규칙이다.
 */
export function sourceLabel(source: Pick<Source, "display_name" | "volume">): string {
  return stripFileExt(source.display_name?.trim() || source.volume);
}

/**
 * 답 본문의 `[n]` 을 근거 카드 순서(1부터)로 바꾼다. 서버는 인용한 문단만 원래 번호(citation_number)로 주므로
 * 그대로 보이면 2·5 처럼 건너뛴다. 카드에 없는 번호와 번호 도입 전 기록(null)은 그대로 둔다.
 */
export function renumberCitations(answer: string, sources: readonly { citation_number?: number | null }[]): string {
  const shown = new Map<number, number>();
  sources.forEach((source, order) => {
    if (source.citation_number != null) shown.set(source.citation_number, order + 1);
  });
  if (shown.size === 0) return answer;
  return answer.replace(/\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\]/g, (_, list: string) => {
    const numbers = list.split(",").map((n) => shown.get(Number(n)) ?? Number(n));
    return `[${numbers.join(", ")}]`;
  });
}

/**
 * 답 끝의 고지(가로줄 `---` + 기울임 한 줄)를 본문에서 떼어 낸다. 보관된 답은 서버가 고지를 본문에 붙여 두는데, 그대로
 * 그리면 가로줄과 기울임 문단이 답의 일부처럼 보인다. 고지는 지우지 않고 답 아래 작은 글로 따로 보인다.
 */
export function splitDisclaimer(answer: string): { body: string; disclaimer?: string } {
  const tail = /\n+-{3,}[ \t]*\n+_([^_\n]+)_\s*$/.exec(answer);
  return tail ? { body: answer.slice(0, tail.index), disclaimer: tail[1] } : { body: answer };
}
