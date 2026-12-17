// 홈 "오늘의 하늘" (SCR-PWA-002) 순수 함수. 시간대는 그 달 서울 일출·일몰로 고른다(실제 KST 시각 —
// 하루 경계 05시와 무관하게 빛은 실제 시각을 따른다).
// KST 는 서머타임이 없는 UTC+9 고정이라 시각 계산에 Intl 없이 9시간을 더한다.

export type SkySlot = "dawn" | "day" | "dusk" | "night";

const KST_OFFSET_MS = 9 * 3_600_000;
const MINUTE_MS = 60_000;

/**
 * 월별 서울 일출·일몰(KST, 그 달 15일 무렵 5분 단위 근사값, 분). 1월부터 12월.
 * 해마다 1~2분 차이라 고정 표로 둔다.
 */
const SEOUL_SUN_TIMES: readonly (readonly [sunrise: number, sunset: number])[] = [
  [7 * 60 + 45, 17 * 60 + 35],
  [7 * 60 + 20, 18 * 60 + 10],
  [6 * 60 + 45, 18 * 60 + 35],
  [6 * 60, 19 * 60 + 5],
  [5 * 60 + 25, 19 * 60 + 30],
  [5 * 60 + 10, 19 * 60 + 55],
  [5 * 60 + 25, 19 * 60 + 55],
  [5 * 60 + 50, 19 * 60 + 25],
  [6 * 60 + 15, 18 * 60 + 45],
  [6 * 60 + 40, 18 * 60],
  [7 * 60 + 10, 17 * 60 + 25],
  [7 * 60 + 35, 17 * 60 + 15],
];

/** 그 달 시간대 경계(KST 분): 새벽 시작 = 일출 −60, 낮 시작 = 일출 +30, 저녁 시작 = 일몰 −30, 밤 시작 = 일몰 +60 */
function boundariesFor(monthIndex: number): readonly [number, number, number, number] {
  const [sunrise, sunset] = SEOUL_SUN_TIMES[monthIndex] ?? [6 * 60, 18 * 60];
  return [sunrise - 60, sunrise + 30, sunset - 30, sunset + 60];
}

export function skySlotAt(now: Date = new Date()): SkySlot {
  const kst = new Date(now.getTime() + KST_OFFSET_MS);
  const minute = kst.getUTCHours() * 60 + kst.getUTCMinutes();
  const [dawn, day, dusk, night] = boundariesFor(kst.getUTCMonth());
  if (minute >= dawn && minute < day) return "dawn";
  if (minute >= day && minute < dusk) return "day";
  if (minute >= dusk && minute < night) return "dusk";
  return "night";
}

/**
 * 한 주 별자리를 완성하는 "밤"인가. 밤 시간대 가운데 해가 진 뒤부터 하루 경계(05시) 전까지만이다 —
 * 05시부터 새벽 전까지도 하늘은 밤이지만 그날 훈독을 하기 전이라 뺀다(토요일 새벽에 별자리가 먼저 완성되지 않게).
 */
export function isClosingNightAt(now: Date = new Date()): boolean {
  const hour = new Date(now.getTime() + KST_OFFSET_MS).getUTCHours();
  return skySlotAt(now) === "night" && (hour < 5 || hour >= 12);
}

/** 다음 시간대 경계(KST)까지 남은 밀리초. 열어 둔 화면이 경계에서 하늘을 바꿀 때 쓴다 */
export function msUntilNextSlot(now: Date = new Date()): number {
  const kst = new Date(now.getTime() + KST_OFFSET_MS);
  const kstMidnight = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate());
  const minute = (kst.getTime() - kstMidnight) / MINUTE_MS;
  const next = boundariesFor(kst.getUTCMonth()).find((boundary) => boundary > minute);
  if (next !== undefined) return (next - minute) * MINUTE_MS;
  // 밤 → 다음 날 새벽. 다음 날이 새 달이면 그 달 표를 본다.
  const tomorrow = new Date(kstMidnight + 86_400_000);
  return kstMidnight + 86_400_000 + boundariesFor(tomorrow.getUTCMonth())[0] * MINUTE_MS - kst.getTime();
}

/** 토요일 밤 별자리 선: 일요일부터 7칸 중 켠 별만 요일 순서대로 잇는다(빈 날은 별을 그리지 않으므로 건너 잇는다) */
export function litChain(doneByDay: readonly boolean[]): [number, number][] {
  const lit = doneByDay.slice(0, 7).flatMap((isDone, index) => (isDone ? [index] : []));
  return lit.slice(1).map((to, index): [number, number] => [lit[index], to]);
}

/**
 * 별 7개 자리(일→토, %). narrow 는 하늘 안 별자리 상자 기준(좁은 화면),
 * wide 는 1024px 이상에서 하늘 전체 기준 — 왼쪽 아래(일)에서 오른쪽 위(토)로 대각선을 그린다.
 */
export const STAR_POINTS = [
  { narrow: [6, 46], wide: [4, 63] },
  { narrow: [21, 30], wide: [15, 58] },
  { narrow: [36, 48], wide: [27, 64] },
  { narrow: [51, 20], wide: [38, 50] },
  { narrow: [66, 40], wide: [50, 41] },
  { narrow: [80, 14], wide: [62, 30] },
  { narrow: [93, 26], wide: [76, 19] },
] as const satisfies readonly { narrow: readonly [number, number]; wide: readonly [number, number] }[];

/** 바탕 잔별. 고정 씨앗이라 서버·클라이언트가 같은 자리를 그린다(hydration 일치) */
export const FIELD_STARS: readonly { left: string; top: string; size: string; alpha: string; isTwinkle: boolean }[] =
  (() => {
    let seed = 20261109;
    const next = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    return Array.from({ length: 70 }, () => ({
      isTwinkle: next() < 0.2,
      left: `${(next() * 100).toFixed(2)}%`,
      top: `${(next() * 100).toFixed(2)}%`,
      size: `${(1 + next() * 1.6).toFixed(2)}px`,
      alpha: (0.35 + next() * 0.6).toFixed(2),
    }));
  })();
