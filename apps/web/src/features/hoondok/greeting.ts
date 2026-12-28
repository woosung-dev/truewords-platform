// 홈 하늘의 인사 (SCR-PWA-002). 큰 인사는 하늘 시간대(sky.ts)마다 묶음에서 고르고, 같은 서비스 하루·같은 시간대에는
// 다시 열어도 같은 문장이다(열 때마다 바뀌면 "오늘의 인사"로 읽히지 않는다).
// 고르는 순서: 다시 시작하는 날(매월 1일 > 주일 > 며칠 만에 돌아온 날) > 오늘 훈독을 마친 뒤 > 시간대 기본 문장.
// 문장 규칙: 마음 상태를 짐작하지 않고, 지시하지 않고, 결과를 약속하지 않고, 칭찬·평가하지 않는다. 분량·연속일·쉰 날 수로
// 재촉하지 않는다(DEC-PWA-019). 시간대 기본 문장만 두 줄이고 나머지(1일·주일·돌아온 날·마친 뒤·토요일 밤)는 한 줄이다.
import type { SkySlot } from "./sky";

/**
 * 시간대 기본 인사. 두 줄이고 줄을 끊을 자리를 문장 안에 적는다:
 * "\n" 은 좁은 화면·넓은 화면 모두, "{m}" 은 좁은 화면에서만, "{pc}" 는 넓은 화면(1024px 이상)에서만 끊는다.
 * "{m}"·"{pc}" 앞에는 끊지 않는 화면에서 보일 띄어쓰기를 둔다. 한 줄은 360px 폭 글자 칸(264px)에 들어가는 길이로 쓴다.
 */
export const SKY_GREETINGS: Record<SkySlot, readonly string[]> = {
  dawn: [
    "고요한 새벽,\n첫 마음을 하늘부모님께 드려요.",
    "해 뜨기 전,\n말씀으로 하루를 열어요.",
    "새벽이슬처럼\n맑은 마음으로 오셨네요.",
    "가장 먼저 하늘부모님과\n마주하는 시간이에요.",
    "아직 어두워도,\n빛은 이미 오고 있어요.",
    "조용한 이 시간이\n하루의 뿌리가 돼요.",
    "새벽을 깨운 마음,\n하늘부모님이 기뻐하세요.",
    "오늘 하루를\n말씀 위에 세워요.",
    "동이 트듯 마음에도\n빛이 들기를 바라요.",
    "새벽의 정성은\n하루를 오래 지켜 줘요.",
  ],
  day: [
    "바쁜 하루 사이,\n잠시 숨을 고르세요.",
    "한낮에도 하늘부모님은\n곁에 계세요.",
    "분주한 마음을\n말씀 앞에 잠시 내려놓아요.",
    "햇살처럼 따뜻한 말씀이\n기다리고 있어요.",
    "일하는 손 사이에도\n기도는 머물 수 있어요.",
    "하늘부모님의 사랑이\n오늘 만나는 사람에게 닿기를.",
    "쉼표 하나 찍듯,\n잠시 머물러 가요.",
    "지친 오후에도\n다시 힘을 얻어요.",
    "오늘 하루의 한가운데서\n하늘부모님을 기억해요.",
    "잠깐 멈춘 이 시간이\n마음을 맑게 해요.",
  ],
  dusk: [
    "오늘 하루를\n말씀 앞에 내려놓아요.",
    "수고한 하루,\n하늘부모님이 다 아세요.",
    "노을처럼 마음도\n천천히 물들어요.",
    "오늘 받은 은혜를\n하나씩 헤아려 봐요.",
    "하루의 끝자락,\n감사로 마음을 채워요.",
    "애쓴 마음을\n하늘부모님 품에 맡겨요.",
    "따뜻한 말씀으로\n오늘을 맺어요.",
    "오늘 만난 사람들을 위해\n잠시 기도해요.",
    "해가 지듯\n무거운 마음도 내려놓아요.",
    "하늘부모님과 함께여서\n오늘도 괜찮았어요.",
  ],
  night: [
    "밤이 깊을수록\n새벽은 가까워요.",
    "고요한 밤,\n하늘부모님이 곁을 지켜 주세요.",
    "잠들기 전,\n말씀 한 구절을 품어요.",
    "깨어 있는 이 밤에도\n혼자가 아니에요.",
    "별빛처럼 작은 말씀이\n마음을 비춰요.",
    "하늘부모님 품에서\n편히 쉬어요.",
    "오늘의 걱정은 내려놓고,\n말씀을 덮고 자요.",
    "잠 못 드는 밤,\n마음을 조용히 기대요.",
    "어둠 속에서도\n사랑은 꺼지지 않아요.",
    "내일 새벽은\n오늘보다 밝을 거예요.",
  ],
};

/** 토요일 밤(이번 주 별자리가 보이는 때)의 인사. 별자리(150px) 옆 좁은 칸에 한 줄로 들어가게 짧다 */
export const CLOSING_NIGHT_GREETINGS: readonly string[] = [
  "편안한 밤 되세요",
  "새벽이 가까워요",
  "하늘부모님 품에서",
  "말씀 한 구절 품어요",
  "혼자가 아니에요",
  "말씀이 마음을 비춰요",
  "걱정은 하늘부모님께",
  "고요히 마음을 기대요",
  "사랑은 꺼지지 않아요",
  "내일도 새벽은 와요",
];

/** 오늘 훈독을 마친 뒤의 인사. 마친 일을 칭찬하지 않고 말씀이 곁에 있다는 것만 말한다 */
export const DONE_GREETINGS: Record<SkySlot, readonly string[]> = {
  dawn: [
    "말씀으로 하루를 열었어요",
    "오늘 한 장을 마음에 담았어요",
    "고른 한 줄과 하루를 걸어요",
    "말씀이 오늘 곁에 있어요",
  ],
  day: ["오늘 말씀을 품고 걸어요", "오늘 담은 한 줄을 떠올려요", "고른 한 줄이 함께해요", "말씀이 하루 곁에 있어요"],
  dusk: [
    "오늘 말씀과 함께한 하루",
    "담아 둔 한 줄을 다시 꺼내요",
    "말씀 안에서 하루를 맺어요",
    "오늘 이어진 마음에 감사해요",
  ],
  night: ["말씀 품고 쉬어요", "한 줄과 함께 잠들어요", "마음에 말씀이 있어요", "오늘 이어졌어요"],
};

/** 매월 1일 인사. 1일이 주일이어도 이 문장이다 */
export const NEW_MONTH_GREETING = "새 달을 말씀으로 열어요";

/** 1일이 토요일 밤(이번 주 별자리가 보이는 때)이면 별자리 옆 좁은 칸에 한 줄로 들어가게 줄인 문장 */
export const NEW_MONTH_NIGHT_GREETING = "새 달을 말씀으로";

/** 주일 인사. 서비스 하루가 일요일이면 시간대와 상관없이 이 문장이다 — [가정] 시안은 주일 아침만 보여 준다 */
export const SUNDAY_GREETING = "새 주를 말씀으로 열어요";

/** 며칠 만에 돌아온 날의 인사. 쉰 날 수는 말하지 않는다 */
export const RETURN_GREETINGS: readonly string[] = ["다시 만나 반가워요", "언제 와도 반가워요"];

/** [가정] 이 기기에서 홈을 마지막으로 연 서비스 하루로부터 3일 이상 지난 첫 방문을 돌아온 날로 본다 */
export const RETURN_GAP_DAYS = 3;

/**
 * 오늘의 순간. isReturning·isDone 은 클라이언트에서만 알아 서버 렌더·hydration 에서는 false 다.
 * isClosingNight 는 한 주 별자리를 완성하는 밤인지 — 홈 별자리(home-sky.tsx HomeWeek)와 같은 판정이다.
 */
export type GreetingMoment = { isReturning: boolean; isDone: boolean; isClosingNight?: boolean };

const NO_MOMENT: GreetingMoment = { isReturning: false, isDone: false };

/** 문자열의 단순 해시로 고른 칸 — 날마다 고르게 흩어지면 되고 예측을 막을 필요는 없다 */
function pickBy(key: string, pool: readonly string[]): string {
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return pool[hash % pool.length];
}

/**
 * 서비스 하루(YYYY-MM-DD)·시간대·오늘의 순간으로 고른 인사. 같은 날·같은 시간대·같은 순간이면 서버·기기 어디서나 같은 문장이다.
 * [가정] 1일·주일은 05시 경계의 서비스 하루로 센다(기존 주일 인사와 같은 기준).
 */
export function pickGreeting(slot: SkySlot, isoDate: string, moment: GreetingMoment = NO_MOMENT): string {
  const weekday = new Date(`${isoDate}T12:00:00+09:00`).getUTCDay();
  if (isoDate.endsWith("-01")) {
    // 토요일 밤에는 오른쪽 위에 이번 주 별자리가 서서 글자 칸이 좁다
    return weekday === 6 && moment.isClosingNight ? NEW_MONTH_NIGHT_GREETING : NEW_MONTH_GREETING;
  }
  if (weekday === 0) return SUNDAY_GREETING;
  // 돌아온 날은 시간대가 바뀌어도 하루 내내 같은 문장이다
  if (moment.isReturning) return pickBy(isoDate, RETURN_GREETINGS);
  if (moment.isDone) return pickBy(`${isoDate}:${slot}`, DONE_GREETINGS[slot]);
  // 토요일 밤에는 오른쪽 위에 이번 주 별자리가 서서 두 줄 문장이 들어가지 않는다
  if (weekday === 6 && moment.isClosingNight) return pickBy(isoDate, CLOSING_NIGHT_GREETINGS);
  return pickBy(`${isoDate}:${slot}`, SKY_GREETINGS[slot]);
}

const VISIT_PATTERN = /^(\d{4}-\d{2}-\d{2})(:back)?$/;

/**
 * 이 기기의 마지막 홈 방문 기록(stored)과 오늘(서비스 하루)로 오늘이 돌아온 날인지 정하고, 저장할 다음 기록을 돌려준다.
 * 기록은 "YYYY-MM-DD", 그날이 돌아온 날이면 "YYYY-MM-DD:back" 이다 — 같은 날 다시 열어도 그날 첫 방문의 판정을 그대로 쓴다.
 * 기록이 없거나 깨졌거나 오늘보다 뒤(기기 시각이 바뀜)이면 첫 방문으로 보고 돌아온 날이 아니다. 같은 날 여러 번 불러도 결과가 같다.
 */
export function visitOn(stored: string | null, today: string): { next: string; isReturning: boolean } {
  const match = stored ? VISIT_PATTERN.exec(stored) : null;
  if (!match || match[1] > today) return { next: today, isReturning: false };
  const [, lastDate, back] = match;
  if (lastDate === today) return { next: `${today}${back ?? ""}`, isReturning: Boolean(back) };
  const gapDays = Math.round((Date.parse(today) - Date.parse(lastDate)) / 86_400_000);
  const isReturning = gapDays >= RETURN_GAP_DAYS;
  return { next: isReturning ? `${today}:back` : today, isReturning };
}
