import type { CollectionSummary, MyCardItem } from "@truewords/api-client-ts/types";
import { describe, expect, it } from "vitest";
import { collectionName, initialChecked, pickReceived, savedLabel } from "@/features/hoondok/cards/collections";

const card = (id: string) => ({
  id,
  text: "말씀",
  source_label: "천성경",
  work_title: "천성경",
});

function item(id: string, sharedAt: string | null, collectionIds: string[]): MyCardItem {
  return {
    card: card(id) as MyCardItem["card"],
    received_on: "2026-12-01",
    shared_at: sharedAt,
    collection_ids: collectionIds,
  };
}

function collection(id: string, isDefault = false): CollectionSummary {
  return { id, name: id, is_default: isDefault, card_count: 0, covers: [] };
}

describe("받은 말씀 카드 고르기", () => {
  const items = [item("a", null, []), item("b", "2026-12-02T00:00:00Z", []), item("c", null, ["m1"])];

  it("전체는 그대로, 건넨 것은 shared_at 이 있는 것, 모음에 담은 것은 collection_ids 가 있는 것", () => {
    expect(pickReceived(items, "all").map((one) => one.card.id)).toEqual(["a", "b", "c"]);
    expect(pickReceived(items, "shared").map((one) => one.card.id)).toEqual(["b"]);
    expect(pickReceived(items, "collected").map((one) => one.card.id)).toEqual(["c"]);
  });
});

describe("담기 시트 처음 체크", () => {
  const collections = [collection("default", true), collection("m1"), collection("m2")];

  it("아직 어느 모음에도 없으면 기본 모음만 체크한다", () => {
    expect(initialChecked(collections, [])).toEqual(["default"]);
  });

  it("이미 담겼으면 지금 상태 그대로(기본 모음을 더하지 않는다)", () => {
    expect(initialChecked(collections, ["m2"])).toEqual(["m2"]);
  });

  it("목록에 없는(지워진) 모음 id 는 버리고, 남는 게 없으면 기본 모음으로 돌아간다", () => {
    expect(initialChecked(collections, ["gone", "m1"])).toEqual(["m1"]);
    expect(initialChecked(collections, ["gone"])).toEqual(["default"]);
  });

  it("목록을 아직 못 받았으면 아무것도 체크하지 않는다", () => {
    expect(initialChecked([], ["m1"])).toEqual([]);
  });
});

describe("모음 이름", () => {
  it("앞뒤 공백을 지우고 1~20자만 받는다", () => {
    expect(collectionName("  힘들 때 읽는 말씀 ")).toBe("힘들 때 읽는 말씀");
    expect(collectionName("   ")).toBeNull();
    expect(collectionName("가".repeat(20))).toBe("가".repeat(20));
    expect(collectionName("가".repeat(21))).toBeNull();
  });
});

describe("담은 모음 한 줄", () => {
  it("한 곳이면 이름, 여러 곳이면 첫 이름 외 N곳, 없으면 null", () => {
    expect(savedLabel(["가족"])).toBe("‘가족’에 담았어요");
    expect(savedLabel(["가족", "아침", "저녁"])).toBe("‘가족’ 외 2곳에 담았어요");
    expect(savedLabel([])).toBeNull();
  });
});
