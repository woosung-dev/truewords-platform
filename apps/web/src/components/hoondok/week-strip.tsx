import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check";

// 요일 스트립 (DES-PWA-003 §2.11 · 홈 "이번 주"). 일요일 시작 7칸(DEC-PWA-035).
// 연속일은 섹션 머리(`.sect__meta`)가 한 번만 말한다 — 스트립 옆에도 두면 같은 숫자가 두 번 보이고,
// 로그인 여부에 따라 요일 원이 쓸 폭이 달라져 원 크기가 바뀐다.
const DAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"] as const;

export type WeekStripProps = {
  /** 0=일 … 6=토 */
  todayWeekday: number;
  /** 일요일부터 7개 */
  doneByDay?: readonly boolean[];
  /** 목록 이름 · 완료 표시 이름 (보조기기용) */
  label?: string;
  doneLabel?: string;
};

export function WeekStrip({
  todayWeekday,
  doneByDay = [],
  label = "이번 주 훈독",
  doneLabel = "훈독 완료",
}: WeekStripProps) {
  const todayIndex = todayWeekday; // 일=0
  return (
    <div className="week">
      <ol className="week__days" aria-label={label}>
        {DAY_LABELS.map((day, index) => (
          <li
            key={day}
            className="week__day"
            aria-label={`${day}요일${doneByDay[index] ? ` · ${doneLabel}` : ""}`}
            data-done={doneByDay[index] ? "" : undefined}
            data-today={index === todayIndex ? "" : undefined}
            aria-current={index === todayIndex ? "date" : undefined}
          >
            {day}
            {doneByDay[index] && <CheckIcon className="week__check" size={10} aria-hidden="true" />}
          </li>
        ))}
      </ol>
    </div>
  );
}
