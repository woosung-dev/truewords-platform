// 훈독하기 알림의 추천 시각 4칸. 모두 15분 격자라 발송기(cron */15)가 그 시각 즈음 보낸다.
// 저녁은 21:30 — 22:00 이면 조용한 시간 안내("오후 10시부터")와 부딪힌다.
// 서버 기본값 06:00 은 칸에 없다 — 그 사용자는 '직접 고른 시각' 으로 보인다.
export type ReadTimePreset = { time: string; label: string };

export const READ_TIME_PRESETS: readonly ReadTimePreset[] = [
  { time: "05:30", label: "새벽" },
  { time: "07:30", label: "아침" },
  { time: "12:30", label: "점심" },
  { time: "21:30", label: "저녁" },
];

const DAY_MINUTES = 24 * 60;

function toMinutes(time: string): number {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

export function isPresetTime(time: string): boolean {
  return READ_TIME_PRESETS.some((preset) => preset.time === time);
}

const KST_HOUR_MINUTE = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Seoul",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** 지금 KST 의 하루 중 분(0~1439). 서버 발송 기준이 KST 라 기기 시간대와 무관하게 KST 로 잰다. */
export function kstMinutesNow(now: Date = new Date()): number {
  const parts = KST_HOUR_MINUTE.formatToParts(now);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return get("hour") * 60 + get("minute");
}

/**
 * 하루를 원으로 보고 가장 가까운 칸. 자정 무렵(00:00)은 전날 저녁 칸이 더 가깝다.
 * 거리가 같으면 지금보다 앞선 칸 — 알림은 평소 읽는 때보다 먼저 와야 쓸모가 있다.
 */
export function nearestPreset(minutes: number): ReadTimePreset {
  let best = READ_TIME_PRESETS[0];
  let bestScore = Number.POSITIVE_INFINITY;
  for (const preset of READ_TIME_PRESETS) {
    const since = (((minutes - toMinutes(preset.time)) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
    const until = (DAY_MINUTES - since) % DAY_MINUTES;
    // 거리 × 2 + (앞선 칸이면 0, 뒤 칸이면 1) — 동률만 앞선 칸으로 가른다
    const score = Math.min(since, until) * 2 + (since <= until ? 0 : 1);
    if (score < bestScore) {
      best = preset;
      bestScore = score;
    }
  }
  return best;
}

/** 직접 고르는 시트의 분 칸 — 발송기 격자(15분)와 같다. */
export const READ_TIME_MINUTES = [0, 15, 30, 45] as const;

export type ReadTimeParts = { meridiem: "am" | "pm"; hour12: number; minute: number };

const pad2 = (value: number) => String(value).padStart(2, "0");

/**
 * "HH:MM" → 오전·오후 / 1~12시 / 15분 칸. 격자 밖 시각(예전 직접 입력 06:47)은 가장 가까운 칸으로 맞춘다.
 * 23:53 처럼 반올림이 자정을 넘으면 24:00 이 아니라 오전 12:00 으로 돈다.
 */
export function toReadTimeParts(time: string): ReadTimeParts {
  const total = (Math.round(toMinutes(time) / 15) * 15) % DAY_MINUTES;
  const hour = Math.floor(total / 60);
  return { meridiem: hour < 12 ? "am" : "pm", hour12: hour % 12 === 0 ? 12 : hour % 12, minute: total % 60 };
}

/** 오전·오후 / 1~12시 / 분 → "HH:MM". 오전 12시는 00시, 오후 12시는 12시다. */
export function fromReadTimeParts({ meridiem, hour12, minute }: ReadTimeParts): string {
  const hour = (hour12 % 12) + (meridiem === "pm" ? 12 : 0);
  return `${pad2(hour)}:${pad2(minute)}`;
}
