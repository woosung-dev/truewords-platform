import type { CardPublic, CardReceiptItem, JeongseongPeriodResponse } from "@truewords/api-client-ts/types";
import { afterEach, describe, expect, it } from "vitest";
import {
  addClosing,
  CLOSINGS_KEY,
  closingCandidates,
  type JeongseongClosingRecord,
  parseClosings,
  readClosingsRaw,
} from "@/features/hoondok/jeongseong/closings";
import { lastVisitDay, shouldOfferReturnDay } from "@/features/hoondok/jeongseong/return-day";
import {
  DEVOTION_TAG_OPTIONS,
  MAX_THEMES,
  THEME_FOR_WHOM_OPTIONS,
  THEME_OPTIONS,
  THEME_SEPARATOR,
  THEME_VIRTUE_OPTIONS,
  themeFromTopic,
  themePickInput,
  themeTopic,
  toggleTheme,
} from "@/features/hoondok/jeongseong/theme";
import { dayOfText, themeJeongseongState, themeLabels } from "@/features/hoondok/jeongseong/theme-state";
import { FALLBACK_REASON, pickThemedCard, themedReason } from "@/features/hoondok/personal/pick";

// 방향 C — 정성 = 책갈피의 기간. 정성 주제 저장·되읽기, 정성 주제가 먼저인 책갈피 고르기, 돌아온 날 판단, 맺기 후보.
const DAY = "2026-12-13";

function card(n: number, topic: string | null): CardPublic {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    text: `본문 ${n}`,
    volume: "천성경",
    chunk_id: `c-${n}`,
    chunk_index: n,
    work_title: "천성경",
    source_label: `천성경 ${n}`,
    topic,
    can_read_full_text: true,
  };
}

function receipt(n: number, receivedOn: string): CardReceiptItem {
  return { card: card(n, null), received_on: receivedOn, shared_at: null };
}

function period(over: Partial<JeongseongPeriodResponse> = {}, remaining = 4): JeongseongPeriodResponse {
  return {
    id: "p-1",
    topic: "가정과 부부 · 감사해요",
    resolution: "어머니의 건강을 위해",
    duration_days: 7,
    started_on: "2026-12-11",
    reminder_time: null,
    status: "active",
    progress: {
      end_on: "2026-12-17",
      done_days: 0,
      missed_days: 0,
      remaining_days: remaining,
      percent: 0,
      state: "active",
    },
    ...over,
  };
}

describe("정성 주제 — 서버 topic 에 라벨로 넣고 되읽는다", () => {
  it("고른 id 를 선택지 순서(관심 주제 먼저)로 이어 40자 안에 넣는다", () => {
    expect(themeTopic(["thankful", "family"])).toBe("가정과 부부 · 감사해요");
    // 어떤 두 개를 골라도 API topic 상한(40자) 안이다
    for (const a of THEME_OPTIONS)
      for (const b of THEME_OPTIONS) expect(themeTopic([a.id, b.id]).length).toBeLessThanOrEqual(40);
  });

  it("되읽으면 같은 선택지가 나온다 — 기기를 바꿔도 서버 topic 하나로 복원된다", () => {
    const topic = themeTopic(["family", "thankful"]);
    expect(themeFromTopic(topic).map((o) => o.id)).toEqual(["family", "thankful"]);
    expect(themePickInput(themeFromTopic(topic))).toEqual({
      interests: ["family"],
      moods: ["thankful"],
      extra: [],
    });
  });

  it("예전 자유 입력 주제·일부만 라벨인 주제는 선택지로 읽지 않는다", () => {
    expect(themeFromTopic("건강")).toEqual([]);
    expect(themeFromTopic("가정과 부부 · 건강")).toEqual([]);
    expect(themeFromTopic("가정과 부부 · 감사해요 · 지쳤어요")).toEqual([]);
    expect(themeFromTopic("")).toEqual([]);
    expect(themeLabels("가정의 화목")).toEqual(["가정의 화목"]);
  });

  it("라벨·id 는 서로 다르고 구분자를 품지 않는다 — 서버 topic 한 줄로 되읽으려면 겹치면 안 된다", () => {
    const labels = THEME_OPTIONS.map((o) => o.label);
    expect(new Set(labels).size).toBe(labels.length);
    expect(new Set(THEME_OPTIONS.map((o) => o.id)).size).toBe(THEME_OPTIONS.length);
    for (const label of labels) expect(label.includes(THEME_SEPARATOR.trim())).toBe(false);
    expect(THEME_OPTIONS.some((o) => o.id === "hard")).toBe(false);
  });

  it("정성 전용 주제는 누구를 위해 2개·기르고 싶은 마음 7개이고, 주제 목록 맨 앞에 선다", () => {
    expect(THEME_FOR_WHOM_OPTIONS.map((o) => o.label)).toEqual(["가족을 위해", "이웃과 세상을 위해"]);
    expect(THEME_VIRTUE_OPTIONS).toHaveLength(7);
    expect(THEME_OPTIONS.slice(0, 9).every((o) => o.kind === "devotion")).toBe(true);
    for (const option of DEVOTION_TAG_OPTIONS) expect(option.tags.length, option.id).toBeGreaterThan(0);
  });

  it("정성 전용 주제도 서버 topic 으로 되읽고, 고르기에는 extra 로 들어간다", () => {
    const topic = themeTopic(["v_thanks", "for_family"]);
    expect(topic).toBe("가족을 위해 · 감사");
    const theme = themeFromTopic(topic);
    expect(theme.map((o) => o.id)).toEqual(["for_family", "v_thanks"]);
    const input = themePickInput(theme);
    expect(input.interests).toEqual([]);
    expect(input.extra?.map((o) => o.id)).toEqual(["for_family", "v_thanks"]);
    // 관심 주제와 섞어 골라도 된다
    expect(themeFromTopic("감사 · 가정과 부부").map((o) => o.id)).toEqual(["v_thanks", "family"]);
  });

  it("두 개까지만 켠다", () => {
    expect(toggleTheme(["family", "thankful"], "tired")).toEqual(["family", "thankful"]);
    expect(toggleTheme(["family"], "family")).toEqual([]);
    expect(toggleTheme([], "hard")).toEqual([]);
    expect(MAX_THEMES).toBe(2);
  });
});

describe("정성 주제가 들어간 책갈피 고르기", () => {
  const cards = [card(1, "감사"), card(2, "위로, 고난·인내"), card(3, "가정, 부부"), card(4, "평화")];
  const answers = { interests: [], moods: ["tired"] };

  it("정성 중에는 정성 주제가 요즘 마음보다 먼저다", () => {
    const pick = pickThemedCard(cards, { ...answers, theme: { interests: ["family"], moods: [] } }, DAY);
    expect(pick?.card.id).toBe(cards[2].id);
    expect(pick?.source).toBe("jeongseong");
    expect(themedReason(pick)).toBe("정성 ‘가정과 부부’에 맞춘 한 장");
  });

  it("정성 주제에 맞는 장이 없으면 요즘 마음으로 고른다", () => {
    const pick = pickThemedCard(cards, { ...answers, theme: { interests: ["principle"], moods: [] } }, DAY);
    expect(pick?.card.id).toBe(cards[1].id);
    expect(pick?.source).toBe("personal");
    expect(themedReason(pick)).toBe("‘지쳤어요’에 맞춘 한 장");
  });

  it("어디에도 맞지 않으면 null — 화면은 그날 공통 카드와 기본 까닭 문구", () => {
    const pick = pickThemedCard(
      cards,
      { interests: [], moods: [], theme: { interests: ["principle"], moods: [] } },
      DAY,
    );
    expect(pick).toBeNull();
    expect(themedReason(pick)).toBe(FALLBACK_REASON);
  });

  it("정성 전용 주제로 장을 고르고 까닭 줄에 그 이름을 적는다", () => {
    const theme = themePickInput(themeFromTopic("가족을 위해 · 감사"));
    const pick = pickThemedCard([...cards, card(5, "가정, 감사")], { ...answers, theme }, DAY);
    expect(pick?.card.id).toBe(card(5, null).id);
    expect(pick?.source).toBe("jeongseong");
    expect(themedReason(pick)).toBe("정성 ‘가족을 위해’ · ‘감사’에 맞춘 한 장");
  });

  it("정성이 없으면 평소 맞춤 고르기와 같다 — 관심 주제가 장을 고르고 까닭 줄도 주제 이름이 먼저다", () => {
    const pick = pickThemedCard(cards, { interests: ["family"], moods: ["thankful"] }, DAY);
    expect(pick?.source).toBe("personal");
    expect(pick?.card.id).toBe(cards[2].id);
    expect(themedReason(pick)).toBe("‘가정과 부부’에 맞춘 한 장");
    const both = pickThemedCard([card(7, "가정, 감사")], { interests: ["family"], moods: ["thankful"] }, DAY);
    expect(themedReason(both)).toBe("‘가정과 부부’ · ‘감사해요’에 맞춘 한 장");
  });
});

describe("돌아온 날 — 이틀 넘게 쉬고 처음 연 날 한 번", () => {
  const base = { today: DAY, startedOn: "2026-12-01", receivedOn: [] as string[] };

  it("다녀간 날과 오늘 사이에 빈 날이 사흘 이상이면 묻는다", () => {
    expect(shouldOfferReturnDay({ ...base, lastSeen: "2026-12-09" })).toBe(true); // 10·11·12 쉼
    expect(shouldOfferReturnDay({ ...base, lastSeen: "2026-12-10" })).toBe(false); // 11·12 쉼 = 이틀
    expect(shouldOfferReturnDay({ ...base, lastSeen: "2026-12-12" })).toBe(false);
  });

  it("오늘 이미 다녀갔으면(홈을 열었거나 책갈피를 받음) 다시 묻지 않는다", () => {
    expect(shouldOfferReturnDay({ ...base, lastSeen: DAY })).toBe(false);
    expect(shouldOfferReturnDay({ ...base, lastSeen: "2026-12-02", receivedOn: [DAY] })).toBe(false);
  });

  it("기기 기록이 없으면 받은 날·시작일로 본다", () => {
    expect(shouldOfferReturnDay({ ...base, lastSeen: null, receivedOn: ["2026-12-11"] })).toBe(false);
    expect(shouldOfferReturnDay({ ...base, lastSeen: null, receivedOn: ["2026-12-05"] })).toBe(true);
    expect(shouldOfferReturnDay({ ...base, startedOn: "2026-12-11", lastSeen: null })).toBe(false);
  });

  it("시작 전·오늘 시작이면 묻지 않고, 기간 전에 받은 장은 세지 않는다", () => {
    expect(shouldOfferReturnDay({ ...base, startedOn: DAY, lastSeen: null })).toBe(false);
    expect(shouldOfferReturnDay({ ...base, startedOn: "2026-12-20", lastSeen: null })).toBe(false);
    expect(lastVisitDay({ ...base, startedOn: "2026-12-05", lastSeen: null, receivedOn: ["2026-11-30"] })).toBe(
      "2026-12-05",
    );
  });
});

describe("맺기 — 이 기간에 받은 책갈피 후보와 기기 기록", () => {
  afterEach(() => window.localStorage.clear());

  it("기간 안(오늘까지)에 받은 장만 받은 날 순으로, 같은 장은 한 번", () => {
    const items = [
      receipt(3, "2026-12-13"),
      receipt(1, "2026-12-10"),
      receipt(9, "2026-12-09"), // 시작 전
      receipt(2, "2026-12-12"),
      receipt(1, "2026-12-12"), // 같은 장을 다시 받음
      receipt(8, "2026-12-14"), // 오늘 뒤(기기 시계가 늦은 경우)
    ];
    const got = closingCandidates(items, { startedOn: "2026-12-10", endOn: "2026-12-16" }, DAY);
    expect(got.map((i) => [i.card.id.slice(-1), i.received_on])).toEqual([
      ["1", "2026-12-10"],
      ["2", "2026-12-12"],
      ["3", "2026-12-13"],
    ]);
  });

  it("끝난 정성은 끝날 뒤에 받은 장을 넣지 않는다", () => {
    const got = closingCandidates(
      [receipt(1, "2026-12-05"), receipt(2, "2026-12-08")],
      { startedOn: "2026-12-01", endOn: "2026-12-07" },
      DAY,
    );
    expect(got).toHaveLength(1);
  });

  it("맺은 기록은 기간마다 한 줄이고, 지금 마음 한 줄은 40자로 자르며, 잘못된 줄은 버린다", () => {
    const record: JeongseongClosingRecord = {
      periodId: "p-1",
      topic: "가정과 부부 · 감사해요",
      durationDays: 7,
      startedOn: "2026-12-07",
      closedOn: DAY,
      cardId: null,
      note: "  조급하던 마음이 조금 풀렸어요  ",
      way: "keep",
    };
    addClosing(record);
    addClosing({ ...record, way: "share", note: "가".repeat(60) });
    const saved = parseClosings(readClosingsRaw());
    expect(saved).toHaveLength(1);
    expect(saved[0].way).toBe("share");
    expect(saved[0].note).toHaveLength(40);
    expect(CLOSINGS_KEY.startsWith("hoondok:")).toBe(true);
    expect(parseClosings('[{"periodId":1}, "x"]')).toEqual([]);
    expect(parseClosings("not json")).toEqual([]);
  });
});

describe("방향 C 정성 상태", () => {
  it("진행 중이면 'N일 중 M일째' 와 마지막 날을 날짜로만 정한다", () => {
    const state = themeJeongseongState({ period: period({}, 4), last_ended: null }, []);
    expect(state.kind).toBe("active");
    if (state.kind !== "active") return;
    expect(dayOfText(state.period.duration_days, state.day)).toBe("7일 중 3일째");
    expect(state.isLastDay).toBe(false);
    expect(state.theme.map((o) => o.id)).toEqual(["family", "thankful"]);
    const last = themeJeongseongState({ period: period({}, 0), last_ended: null }, []);
    expect(last.kind === "active" && last.isLastDay).toBe(true);
  });

  it("이 기기에서 맺은 정성은 닫힌 것으로 보고, 끝난 정성도 맺었으면 다시 맺자고 하지 않는다", () => {
    const closing = {
      periodId: "p-1",
      topic: "t",
      durationDays: 7,
      startedOn: "2026-12-07",
      closedOn: DAY,
      cardId: null,
      note: "",
      way: "keep" as const,
    };
    const active = themeJeongseongState({ period: period({}, 0), last_ended: null }, [closing]);
    expect(active.kind === "active" && active.isClosed).toBe(true);
    const ended = {
      id: "p-1",
      topic: "t",
      resolution: null,
      duration_days: 7,
      started_on: "2026-12-01",
      end_on: "2026-12-07",
    };
    expect(themeJeongseongState({ period: null, last_ended: ended }, [])).toEqual({ kind: "none", ended });
    expect(themeJeongseongState({ period: null, last_ended: ended }, [closing])).toEqual({ kind: "none", ended: null });
  });

  it("시작일이 아직이면 upcoming", () => {
    const state = themeJeongseongState(
      { period: period({ progress: { ...period().progress, state: "upcoming" } }), last_ended: null },
      [],
    );
    expect(state.kind).toBe("upcoming");
  });
});
