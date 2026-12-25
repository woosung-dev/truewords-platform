import { expect, it } from "vitest";
import type { CardPublic, MeditationCard } from "@/features/hoondok/cards/api";
import { periodChoices, weekChoices } from "@/features/hoondok/cards/picker";
import type { WeeklyBookmarkWeek } from "@/features/hoondok/weekly/api";

const card: CardPublic = {
  id: "weekly",
  text: "한 주의 말씀",
  volume: "1",
  work_title: "천성경",
  source_label: "천성경 1",
  chunk_id: "c",
  chunk_index: 1,
  topic: null,
  can_read_full_text: false,
};
const kept: MeditationCard = {
  record_id: "r",
  sentence: "내가 고른 말씀",
  open_date: "2026-12-20",
  work_title: "천성경",
  source_label: "천성경 2",
  vow: "내 개인 다짐",
  include_vow: true,
  shared_at: null,
  kept_at: "2026-12-20T13:00:00Z",
  collection_ids: [],
};
const week: WeeklyBookmarkWeek = {
  card,
  week_start: "2026-12-20",
  basis: "general",
  opened: true,
  pinned: false,
  pinned_on: null,
  star_dates: ["2026-12-20"],
  lines: Array.from({ length: 7 }, (_, i) => ({
    text: kept.sentence,
    work_title: kept.work_title,
    open_date: `2026-12-${20 + i}`,
  })),
};
it("주간 한 장과 날짜별 일곱 줄이 각각 선택 가능하고 다짐과 별은 담지 않는다", () => {
  const choices = weekChoices(week, [kept]);
  expect(choices).toHaveLength(8);
  expect(new Set(choices.map((c) => c.id)).size).toBe(8);
  expect(choices[1]).toMatchObject({ recordId: "r", text: kept.sentence, source_label: kept.source_label });
  expect(choices[2]).not.toHaveProperty("recordId");
  expect(JSON.stringify(choices)).not.toContain(kept.vow);
  expect(JSON.stringify(choices)).not.toContain("star_dates");
  expect(weekChoices({ ...week, card: null })).toHaveLength(7);
});
it("시작일·마지막 날을 포함하고 주간 수령과 보관 중복을 제거한다", () => {
  const receipt = { card, received_on: "2026-12-21", shared_at: null };
  const result = periodChoices(
    "2026-12-20",
    "2026-12-21",
    [receipt],
    [kept, { ...kept, open_date: "2026-12-19" }, { ...kept, open_date: "2026-12-22" }],
    [
      { ...week, lines: [] },
      { ...week, lines: [] },
    ],
  );
  expect(result.map((x) => x.date)).toEqual(["2026-12-21", "2026-12-20"]);
  expect(periodChoices("2026-12-20", "2026-12-21", [], [], [{ ...week, lines: [] }])).toHaveLength(1);
  expect(periodChoices("2026-12-22", "2026-12-26", [receipt], [kept], [{ ...week, lines: [] }])).toEqual([]);
});

it("주 중간에 시작하고 끝나도 해당 기간의 엮인 줄만 가져오며 같은 날짜는 중복하지 않는다", () => {
  const saved = { ...kept, open_date: "2026-12-23" };
  const result = periodChoices("2026-12-22", "2026-12-24", [], [saved], [week, week]);
  expect(result.map((c) => c.date)).toEqual(["2026-12-24", "2026-12-23", "2026-12-22"]);
  expect(result[1]).toMatchObject({ recordId: "r", text: saved.sentence });
  expect(result[0]).not.toHaveProperty("recordId");
  expect(result[2]).not.toHaveProperty("recordId");
});
it("카드를 빼도 주간과 정성에서 같은 첫 밑줄을 고를 수 있고 저장된 카드로 취급하지 않는다", () => {
  const only = { ...week, card: null, lines: [{ ...week.lines[0], text: "첫 밑줄" }] };
  const choices = periodChoices("2026-12-20", "2026-12-26", [], [], [only]);
  expect(choices).toEqual(weekChoices(only));
  expect(choices[0]).toMatchObject({ kind: "line", text: "첫 밑줄" });
  expect(choices[0]).not.toHaveProperty("recordId");
});
