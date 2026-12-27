// 훈독 카드(API-HD-107~112) 화면 규칙: 모음 상세 섞기, 저절로 남기는 조건, 건네는 글
import { describe, expect, it } from "vitest";
import type { CollectionCardItem, CollectionMeditationItem } from "@/features/hoondok/cards/api";
import { mergeCollectionItems } from "@/features/hoondok/cards/collections";
import { meditationShareText, shouldAutoKeep } from "@/features/hoondok/meditate/card-keep";

describe("모음 상세 섞기", () => {
  it("말씀 카드와 훈독 카드를 담은 때 최근 순으로 섞고, 훈독 카드 목록이 없으면 말씀 카드만 쓴다", () => {
    const bookmark = (id: string, added_at: string) =>
      ({ kind: "bookmark", added_at, card: { id } }) as unknown as CollectionCardItem;
    const meditation = (id: string, added_at: string) =>
      ({ kind: "meditation", added_at, card: { record_id: id } }) as unknown as CollectionMeditationItem;
    const merged = mergeCollectionItems({
      items: [bookmark("b1", "2026-12-01T00:00:00Z"), bookmark("b2", "2026-12-03T00:00:00Z")],
      meditation_items: [meditation("m1", "2026-12-02T00:00:00Z")],
    });
    expect(merged.map((entry) => entry.added_at)).toEqual([
      "2026-12-03T00:00:00Z",
      "2026-12-02T00:00:00Z",
      "2026-12-01T00:00:00Z",
    ]);
    expect(merged[1].kind).toBe("meditation");
    const onlyBookmarks = { items: [bookmark("b1", "2026-12-01T00:00:00Z")] } as unknown as Parameters<
      typeof mergeCollectionItems
    >[0];
    expect(mergeCollectionItems(onlyBookmarks)).toHaveLength(1);
  });
});

describe("저절로 남기는 조건", () => {
  const ready = {
    isSignedIn: true,
    isSaved: true,
    isListReady: true,
    hasCard: false,
    isSkipped: false,
    isStarted: false,
  };

  it("로그인해 저장까지 마치고 목록을 읽었는데 오늘 카드가 없을 때만 남긴다", () => {
    expect(shouldAutoKeep(ready)).toBe(true);
  });

  it.each([
    ["비로그인", { isSignedIn: false }],
    ["진행이 아직 저장 전", { isSaved: false }],
    ["목록을 아직 못 읽음", { isListReady: false }],
    ["오늘 카드가 이미 있음", { hasCard: true }],
    ["이 기기에서 남기지 않기를 고름", { isSkipped: true }],
    ["이미 한 번 시도함", { isStarted: true }],
  ])("%s 이면 남기지 않는다", (_, patch) => {
    expect(shouldAutoKeep({ ...ready, ...patch })).toBe(false);
  });
});

describe("건네는 글", () => {
  it("문장과 출처, 켠 다짐만 싣는다", () => {
    expect(meditationShareText("사랑은 주는 것", "천성경 1권", "먼저 웃어 주기")).toBe(
      "사랑은 주는 것\n— 천성경 1권\n오늘의 다짐 · 먼저 웃어 주기",
    );
    expect(meditationShareText("사랑은 주는 것", "천성경 1권", null)).toBe("사랑은 주는 것\n— 천성경 1권");
  });
});
