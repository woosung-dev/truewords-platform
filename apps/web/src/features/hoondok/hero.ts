import type { HeroDay, HeroPeriod } from "@truewords/api-client-ts/types";
import { msUntilNextSlot, type SkySlot, skySlotAt } from "./sky";
import { formatKstDate } from "./today";

export type HeroSchedule = Pick<HeroDay, "day"> & {
  // focus: 넓은 화면에서 보일 위아래 자리(%). 이 값을 내리기 전 API 와 함께 떠 있는 동안에는 없다.
  periods: (Pick<HeroPeriod, "slot" | "starts_at" | "image"> & { focus?: number })[];
};
const slots = ["dawn", "day", "dusk", "night"] as const;
export function validHero(value: unknown): value is HeroSchedule {
  if (
    !value ||
    typeof value !== "object" ||
    !("day" in value) ||
    typeof value.day !== "string" ||
    !("periods" in value) ||
    !Array.isArray(value.periods)
  )
    return false;
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value.day) &&
    value.periods.length === 4 &&
    value.periods.every(
      (p, i, entries) =>
        p?.slot === slots[i] &&
        typeof p.image === "string" &&
        /^[a-zA-Z0-9-]+$/.test(p.image) &&
        (p.focus === undefined || (Number.isInteger(p.focus) && p.focus >= 0 && p.focus <= 100)) &&
        typeof p.starts_at === "string" &&
        Number.isFinite(Date.parse(p.starts_at)) &&
        (i === 0
          ? Date.parse(p.starts_at) === Date.parse(`${value.day}T05:00:00+09:00`)
          : Date.parse(p.starts_at) > Date.parse(entries[i - 1].starts_at) &&
            Date.parse(p.starts_at) < Date.parse(entries[0].starts_at) + 86400000),
    )
  );
}

// 편성을 못 받거나 날짜가 넘어가면 기존 서울 월별 표로 복귀한다.
export function heroClock(hero?: HeroSchedule | null, now = new Date()): { slot: SkySlot; delay: number } {
  if (hero?.day === formatKstDate(now).iso) {
    const active = hero.periods.filter((p) => Date.parse(p.starts_at) <= now.getTime()).at(-1);
    const next = hero.periods.find((p) => Date.parse(p.starts_at) > now.getTime());
    if (active)
      return {
        slot: active.slot,
        delay:
          (next ? Date.parse(next.starts_at) : Date.parse(hero.periods[0]?.starts_at ?? "") + 86400000) - now.getTime(),
      };
  }
  return { slot: skySlotAt(now), delay: msUntilNextSlot(now) };
}
