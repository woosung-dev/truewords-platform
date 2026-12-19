import type { HeroBatch, HeroChange, HeroImage, HeroPeriod, HeroSetView } from "@truewords/api-client-ts/types";

export type Slot = HeroPeriod["slot"];
export type Draft = Partial<Record<Slot, string | null>>;
export const slots = ["dawn", "day", "dusk", "night"] as const;

export function assignment(period: HeroPeriod, scope: HeroBatch["scope"]) {
  if (scope === "date") return period.source === "date" ? period.image : null;
  return period.weekly_override ? period.weekly_image : null;
}

// 미수정(undefined)과 지정 해제(null)를 구별해 다른 시간대에 저장된 편성은 건드리지 않는다.
export function changesFor(periods: HeroPeriod[], scope: HeroBatch["scope"], draft: Draft) {
  const changes: HeroChange[] = [];
  for (const period of periods) {
    const image = draft[period.slot];
    if (image !== undefined && image !== assignment(period, scope)) changes.push({ slot: period.slot, image });
  }
  return changes;
}

export function previewImage(period: HeroPeriod, scope: HeroBatch["scope"], draft: Draft) {
  const image = draft[period.slot];
  if (image === undefined) return scope === "date" ? period.image : period.weekly_image;
  return image ?? (scope === "date" ? period.weekly_image : period.default_image);
}

// 업로드한 파일의 이름이 같더라도 서버가 묶은 장면에만 자동 편성을 제공한다.
export function sceneSets(images: HeroImage[], saved: HeroSetView[] = []) {
  const groups = new Map<string, { title: string; category: string; images: Draft }>();
  for (const { scene, slot, category, key } of images) {
    if (!scene || !slot) continue;
    const group = groups.get(scene) ?? { title: scene, category, images: {} as Draft };
    group.images[slot] = key;
    groups.set(scene, group);
  }
  const builtIn = [...groups.values()].filter((group) => slots.every((slot) => group.images[slot]));
  return [
    ...saved.map(({ id, title, category, dawn, day, dusk, night }) => ({
      id,
      title,
      category,
      images: { dawn, day, dusk, night },
    })),
    ...builtIn.map((group) => ({ ...group, id: `default-${group.title}` })),
  ];
}
