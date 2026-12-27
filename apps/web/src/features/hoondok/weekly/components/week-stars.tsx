import { STAR_POINTS } from "../../sky";
import { addDaysIso } from "../../today";

// 한 주 별자리 타일 (시안 07 주일 접기 · 시안 10 정원 지난 주들, D7). 켜진 별(훈독을 마친 날)만 그리고, 켜진 별끼리 날짜순으로 잇는다.
// 마지막 별은 조금 크게 빛난다. 일곱 자리는 홈 하늘(STAR_POINTS)과 같은 모양이다. 몇 개인지 세지 않는다(D2).
const WIDTH = 150;
const HEIGHT = 60;
const STAR = 13;
const LAST_STAR = 18.8;
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;
// 별 모양(Phosphor Star fill, 256 격자)
const STAR_PATH =
  "M234.29,114.85l-45,38.83L203,211.75a16.4,16.4,0,0,1-24.5,17.82L128,198.49,77.47,229.57A16.4,16.4,0,0,1,53,211.75l13.76-58.07-45-38.83A16.46,16.46,0,0,1,31.08,86l59-4.76,22.76-55.08a16.36,16.36,0,0,1,30.27,0l22.75,55.08,59,4.76a16.46,16.46,0,0,1,9.37,28.86Z";

/** 0=일 … 6=토 자리의 타일 좌표 */
function point(index: number): [number, number] {
  const [x, y] = STAR_POINTS[index].narrow;
  return [8 + (x / 100) * (WIDTH - 16), y];
}

export function WeekStars({
  weekStart,
  starDates,
  caption,
}: {
  weekStart: string;
  starDates: string[];
  caption: string;
}) {
  const days = Array.from({ length: 7 }, (_, index) => addDaysIso(weekStart, index));
  const lit = days.flatMap((day, index) => (starDates.includes(day) ? [index] : []));
  if (lit.length === 0) return null;
  const points = lit.map(point);
  return (
    <div className="wk-tile" role="img" aria-label={`${caption}: ${lit.map((index) => WEEKDAYS[index]).join("·")}요일`}>
      <svg className="wk-tile__const" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true">
        <g className="wk-tile__ln">
          {points.slice(1).map(([x2, y2], index) => {
            const [x1, y1] = points[index];
            return <line key={lit[index]} x1={x1} y1={y1} x2={x2} y2={y2} />;
          })}
        </g>
        {points.map(([x, y], index) => {
          const size = index === points.length - 1 ? LAST_STAR : STAR;
          return (
            <svg
              key={lit[index]}
              className={index === points.length - 1 ? "wk-tile__star wk-tile__star--last" : "wk-tile__star"}
              x={x - size / 2}
              y={y - size / 2}
              width={size}
              height={size}
              viewBox="0 0 256 256"
              aria-hidden="true"
            >
              <path d={STAR_PATH} />
            </svg>
          );
        })}
      </svg>
      <span className="wk-tile__cap" aria-hidden="true">
        {caption}
      </span>
    </div>
  );
}
