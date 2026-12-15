import { BookOpenText, Calendar } from "lucide-react";
import type { ReactNode } from "react";
import { joinSoftLineBreaks } from "@/features/hoondok/scripture-text";
import type { TodayReading, TodayStatus } from "@/features/hoondok/today";
import { AuthorityBadge } from "./authority-badge";

// 말씀 카드 (DES-PWA-003 §2.2): 출처 줄(화자 · 저작물 · 판본 · 등급 배지) + 본문(4px 왼쪽 실선).
// AC-016-01 메타 중 화자·날짜·저작물·판본·공식성을 출처 줄과 배지로 보인다. 미확인 검수 상태는 배지로 그리지 않는다.

// 모르는 값은 "확인되지 않음" 으로 채우지 않고 그 칸(과 구분점)을 통째로 뺀다. API 기본값 "확인되지 않음" 도 모르는 값이다.
const UNKNOWN_META = "확인되지 않음";

function knownMeta(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed && trimmed !== UNKNOWN_META ? trimmed : null;
}

export function SourceLine({ reading }: { reading: TodayReading }) {
  const parts = [reading.speaker, reading.spoken_on, reading.work_title, reading.edition]
    .map(knownMeta)
    .filter((part): part is string => part !== null);
  return (
    <div className="src-line">
      {/* 구분점은 모든 항목 앞에 붙이고 줄 머리의 점은 CSS(.src--clip)가 잘라 낸다 — 줄 끝·줄 머리에 "·" 만 남지 않는다 */}
      {parts.length > 0 && (
        <div className="src src--clip">
          {parts.map((part, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 출처 조각을 정해진 순서로 그리는 읽기 전용 목록이라 순서가 바뀌지 않는다
            <span className="src__part" key={`${index}-${part}`}>
              <span className="src__dot" />
              {part}
            </span>
          ))}
        </div>
      )}
      <div className="src">
        <AuthorityBadge grade={reading.authority_grade} />
      </div>
    </div>
  );
}

type MalssumCardProps =
  | { status: "available"; reading: TodayReading; isFull?: boolean }
  | {
      status: Exclude<TodayStatus, "available">;
      reading?: null;
      isFull?: boolean;
      /** 상태 아래 한 줄. 다음 행동이 무엇인지(이어 읽기 기록 유무)는 부르는 화면이 안다 */
      hint?: ReactNode;
    };

export function MalssumCard(props: MalssumCardProps) {
  if (props.status !== "available") {
    // AC-016-04: 대체 콘텐츠를 만들지 않고 상태만 말한다. "곧 온다" 고 약속하지 않는다.
    // 다음 행동(이어 읽기 → 서고)과 그 안내 문구는 부르는 화면이 정한다(C3, EmptyDayActions).
    return (
      <div className="card empty" role="status">
        <span className="empty__ic">
          {props.status === "withdrawn" ? <BookOpenText size={26} /> : <Calendar size={26} />}
        </span>
        <p className="empty__title">
          {props.status === "withdrawn" ? "오늘 말씀이 철회됐어요" : "오늘은 정해진 말씀이 없어요"}
        </p>
        {props.hint && <p className="empty__body">{props.hint}</p>}
      </div>
    );
  }
  const { reading, isFull } = props;
  const body = joinSoftLineBreaks(reading.body);
  return (
    <article className="card malssum" aria-labelledby={`malssum-${reading.id}`}>
      <SourceLine reading={reading} />
      <h2 id={`malssum-${reading.id}`} className="lede">
        {reading.title}
      </h2>
      {isFull ? (
        <p className="scripture">{body}</p>
      ) : (
        <p className="scripture">{body.length > 120 ? `${body.slice(0, 120)}…` : body}</p>
      )}
    </article>
  );
}
