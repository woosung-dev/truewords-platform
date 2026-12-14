import { ApiError } from "@truewords/api-client-ts";
import type { JeongseongClosingInput, JeongseongClosingItem } from "@truewords/api-client-ts/types";
import { describe, expect, it, vi } from "vitest";
import {
  closingDetailHref,
  closingRangeText,
  gardenClosingView,
  groupClosingsByYear,
  isPeriodId,
} from "@/features/hoondok/jeongseong/closed";
import {
  CLOSINGS_KEY,
  type JeongseongClosingRecord,
  keepDeviceClosing,
  parseClosings,
  uploadDeviceClosings,
} from "@/features/hoondok/jeongseong/closings";

// 마친 정성 — 예전 기기 기록 올리기 규칙, 해마다 묶기, 정원 한 줄.
function record(periodId: string, over: Partial<JeongseongClosingRecord> = {}): JeongseongClosingRecord {
  return {
    periodId,
    topic: "가정과 부부",
    durationDays: 7,
    startedOn: "2026-11-24",
    closedOn: "2026-11-30",
    cardId: "card-1",
    note: "조급하던 마음이 조금 풀렸어요",
    way: "keep",
    ...over,
  };
}

function item(periodId: string, closedOn: string, over: Partial<JeongseongClosingItem> = {}): JeongseongClosingItem {
  return {
    period_id: periodId,
    topic: "가정과 부부",
    duration_days: 7,
    started_on: "2026-11-24",
    ended_on: "2026-11-30",
    closed_on: closedOn,
    note: "",
    ...over,
  };
}

describe("예전 기기 기록을 계정으로 한 번 올리기", () => {
  it("서버에 이미 있는 기간은 보내지 않고(덮어쓰지 않음), 없는 기간만 맺은 날까지 담아 보낸다", async () => {
    const save = vi.fn(async () => ({}));
    const result = await uploadDeviceClosings([record("p-1"), record("p-2")], new Set(["p-1"]), save);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("p-2", {
      note: "조급하던 마음이 조금 풀렸어요",
      card_id: "card-1",
      way: "keep",
      closed_on: "2026-11-30",
    } satisfies JeongseongClosingInput);
    expect(result).toEqual({ kept: [], saved: 1 });
  });

  it("404·409 는 버리고, 네트워크·5xx 는 다음에 다시 올리도록 남긴다", async () => {
    const failures: Record<string, unknown> = {
      "p-404": new ApiError(404, "없음"),
      "p-409": new ApiError(409, "진행 중"),
      "p-500": new ApiError(503, "점검"),
      "p-net": new TypeError("Failed to fetch"),
    };
    const save = vi.fn(async (periodId: string) => {
      throw failures[periodId];
    });
    const records = Object.keys(failures).map((id) => record(id));
    const result = await uploadDeviceClosings(records, new Set(), save);
    expect(result.saved).toBe(0);
    expect(result.kept.map((r) => r.periodId)).toEqual(["p-500", "p-net"]);
  });

  it("고른 장이 422 면 장 없이 한 번 더 보내고, 그래도 422 면 버린다", async () => {
    const save = vi.fn(async (_periodId: string, body: JeongseongClosingInput) => {
      if (body.card_id) throw new ApiError(422, "받지 않은 카드");
      return {};
    });
    const ok = await uploadDeviceClosings([record("p-1")], new Set(), save);
    expect(save).toHaveBeenNthCalledWith(2, "p-1", expect.objectContaining({ card_id: null }));
    expect(ok).toEqual({ kept: [], saved: 1 });

    const always422 = vi.fn(async () => {
      throw new ApiError(422, "날짜 범위");
    });
    const dropped = await uploadDeviceClosings([record("p-2"), record("p-3", { cardId: null })], new Set(), always422);
    expect(always422).toHaveBeenCalledTimes(3); // p-2 두 번(장 있음 → 장 없이) + p-3 한 번
    expect(dropped).toEqual({ kept: [], saved: 0 });
  });
});

describe("저장만 실패한 맺기를 기기에 남기기", () => {
  it("같은 기간은 새 것으로 바꾸고 다른 기간은 그대로 둔다", () => {
    localStorage.removeItem(CLOSINGS_KEY);
    keepDeviceClosing(record("p-1", { note: "처음" }));
    keepDeviceClosing(record("p-2"));
    keepDeviceClosing(record("p-1", { note: "다시" }));
    const kept = parseClosings(localStorage.getItem(CLOSINGS_KEY) ?? "");
    expect(kept.map((r) => [r.periodId, r.note])).toEqual([
      ["p-1", "다시"],
      ["p-2", "조급하던 마음이 조금 풀렸어요"],
    ]);
    localStorage.removeItem(CLOSINGS_KEY);
  });
});

describe("마친 정성 목록", () => {
  it("맺은 해로 묶고 서버 순서(최근 맺은 순)를 지키며 올해만 펼친다", () => {
    const groups = groupClosingsByYear(
      [item("a", "2026-12-01"), item("b", "2026-03-02"), item("c", "2025-12-30"), item("d", "2024-01-05")],
      "2026-12-15",
    );
    expect(groups.map((g) => [g.year, g.items.map((i) => i.period_id), g.isOpenByDefault])).toEqual([
      [2026, ["a", "b"], true],
      [2025, ["c"], false],
      [2024, ["d"], false],
    ]);
  });

  it("올해 맺은 것이 없으면 펼친 해가 없다", () => {
    const groups = groupClosingsByYear([item("c", "2025-12-30")], "2026-01-02");
    expect(groups.every((g) => !g.isOpenByDefault)).toBe(true);
  });

  it("기간 글자는 같은 달이면 끝 달을 줄이고, 달·해가 바뀌면 적는다", () => {
    expect(closingRangeText("2026-11-24", "2026-11-30")).toBe("11월 24일 ~ 30일");
    expect(closingRangeText("2026-10-12", "2026-11-01")).toBe("10월 12일 ~ 11월 1일");
    expect(closingRangeText("2026-12-28", "2027-01-03")).toBe("12월 28일 ~ 2027년 1월 3일");
  });

  it("주소 id 는 UUID 모양만 받는다", () => {
    const id = "00000000-0000-4000-8000-000000000001";
    expect(isPeriodId(id)).toBe(true);
    expect(isPeriodId("p-1")).toBe(false);
    expect(closingDetailHref(id)).toBe(`/garden/jeongseong/${id}`);
  });
});

describe("나의 정원 정성 묶음", () => {
  it("맺은 것이 없으면 최근 줄도 목록 입구도 없다", () => {
    expect(gardenClosingView([])).toEqual({ recent: null, listCount: null });
  });

  it("하나면 최근 줄만, 둘 이상이면 머리에 '마친 정성 N개' 입구를 붙인다", () => {
    const one = gardenClosingView([item("a", "2026-11-30")]);
    expect(one.recent?.period_id).toBe("a");
    expect(one.listCount).toBeNull();
    const two = gardenClosingView([item("a", "2026-11-30"), item("b", "2026-10-01")]);
    expect(two.recent?.period_id).toBe("a");
    expect(two.listCount).toBe(2);
  });
});
