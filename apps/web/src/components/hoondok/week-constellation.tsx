import { StarIcon } from "@phosphor-icons/react/dist/ssr/Star";
import type { CSSProperties } from "react";
import { litChain, STAR_POINTS } from "@/features/hoondok/sky";

// 홈 "오늘의 하늘" 별 (SCR-PWA-002). 평소에는 오늘의 별 하나만 둔다 — 빈 날은 점선 빈 별, 훈독한 날은 금색 별.
// 토요일 밤(isWeekShown)에만 오늘 별과 함께 이번 주(일요일 시작, DEC-PWA-035) 켠 별을 모두 띄우고, 켠 별을 요일 순서대로 이어 별자리를 그린다.
// 요일 글자·날수는 쓰지 않는다 — 별이 말한다. 색은 하늘 시간대(.sky[data-sky])가 정한다.
const DAY_NAMES = ["일", "월", "화", "수", "목", "금", "토"] as const;

export type WeekConstellationProps = {
  /** 0=일 … 6=토 */
  todayWeekday: number;
  /** 일요일부터 7개 */
  doneByDay?: readonly boolean[];
  /** true 면 이번 주 켠 별만 이어 별자리로 그린다(토요일 밤) */
  isWeekShown?: boolean;
};

/** 별자리 선. 좁은 화면(별자리 상자)과 넓은 화면(하늘 전체) 좌표가 달라 두 벌을 그리고 CSS 가 하나만 보인다 */
function Lines({ links, layout }: { links: [number, number][]; layout: "narrow" | "wide" }) {
  return (
    <svg
      className={`week__lines week__lines--${layout}`}
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {links.map(([from, to]) => (
        <line
          key={from}
          x1={STAR_POINTS[from][layout][0]}
          y1={STAR_POINTS[from][layout][1]}
          x2={STAR_POINTS[to][layout][0]}
          y2={STAR_POINTS[to][layout][1]}
        />
      ))}
    </svg>
  );
}

export function WeekConstellation({ todayWeekday, doneByDay = [], isWeekShown = false }: WeekConstellationProps) {
  const shown = DAY_NAMES.map((_, index) => index).filter(
    (index) => index === todayWeekday || (isWeekShown && Boolean(doneByDay[index])),
  );
  const links = isWeekShown ? litChain(doneByDay) : [];
  return (
    <div className="week">
      {links.length > 0 && (
        <>
          <Lines links={links} layout="narrow" />
          <Lines links={links} layout="wide" />
        </>
      )}
      <ol className="week__days" aria-label={isWeekShown ? "이번 주 별자리" : "오늘의 별"}>
        {shown.map((index) => {
          const point = STAR_POINTS[index];
          const isToday = index === todayWeekday;
          const name = isToday ? "오늘" : `${DAY_NAMES[index]}요일`;
          return (
            <li
              key={index}
              className="week__day"
              style={
                {
                  "--nx": point.narrow[0],
                  "--ny": point.narrow[1],
                  "--wx": point.wide[0],
                  "--wy": point.wide[1],
                } as CSSProperties
              }
              aria-label={`${name}${doneByDay[index] ? " · 훈독 완료" : ""}`}
              data-done={doneByDay[index] ? "" : undefined}
              data-today={isToday ? "" : undefined}
              aria-current={isToday ? "date" : undefined}
            >
              <span className="week__ring" aria-hidden="true" />
              <StarIcon className="week__star" weight="fill" aria-hidden="true" />
            </li>
          );
        })}
      </ol>
    </div>
  );
}
