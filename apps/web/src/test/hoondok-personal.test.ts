import type { CardPublic } from "@truewords/api-client-ts/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
vi.mock("@/features/hoondok/personal/api", () => ({ personalizationAPI: api }));

import { INTEREST_OPTIONS, MOOD_OPTIONS, toggleMood } from "@/features/hoondok/personal/options";
import {
  buildReason,
  cardTags,
  FALLBACK_REASON,
  firstWordTitle,
  pickPersonalCard,
  scoreCard,
  tieHash,
} from "@/features/hoondok/personal/pick";
import {
  EMPTY_ANSWERS,
  LEGACY_ANSWERS_KEY,
  LEGACY_NOTE_KEY,
  parseAnswers,
  readLegacyAnswers,
} from "@/features/hoondok/personal/storage";
import { loadAccountAnswers } from "@/features/hoondok/personal/use-personal";
import { clearHoondokStorage } from "@/features/identity/use-delete-me";

// 맞춤 첫 말씀 — 기기 안 카드 고르기(점수·동점·0점 폴백)·까닭 문장·예전 기기 값을 계정으로 한 번 옮기기.
const DAY = "2026-10-23";

function card(n: number, topic: string | null, workTitle = "천성경"): CardPublic {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    text: `본문 ${n}`,
    volume: workTitle,
    chunk_id: `c-${n}`,
    chunk_index: n,
    work_title: workTitle,
    source_label: `${workTitle} ${n}`,
    topic,
    can_read_full_text: true,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("선택지 정의", () => {
  it("관심 주제 12개·마음 8개, id 가 겹치지 않고 '많이 힘들어요'는 없다", () => {
    expect(INTEREST_OPTIONS).toHaveLength(12);
    expect(MOOD_OPTIONS).toHaveLength(8);
    expect(new Set(INTEREST_OPTIONS.map((o) => o.id)).size).toBe(12);
    expect(new Set(MOOD_OPTIONS.map((o) => o.id)).size).toBe(8);
    expect(MOOD_OPTIONS.map((o) => o.label)).not.toContain("많이 힘들어요");
  });

  it("id 는 서버 검사 목록(API-HD-093)과 같다", () => {
    // apps/api/app/modules/hoondok/personal/personalization_schemas.py 의 InterestId·MoodId
    expect(INTEREST_OPTIONS.map((o) => o.id)).toEqual([
      "family",
      "children",
      "tp_life",
      "prayer",
      "heart",
      "blessing",
      "daily",
      "others",
      "principle",
      "spirit",
      "peace",
      "forgive",
    ]);
    expect(MOOD_OPTIONS.map((o) => o.id)).toEqual([
      "tired",
      "thankful",
      "worry",
      "lonely",
      "seeking",
      "relation",
      "restart",
      "joy",
    ]);
  });

  it("매핑 태그는 기존 카드 태그 23종 안에서만 쓴다", () => {
    const known = new Set(
      "사랑, 하나님(하늘부모님), 위하는 삶, 자녀·부모, 희망, 가정, 부부, 감사, 자연·만물, 고난·인내, 효정, 위로, 기쁨, 기도, 평화, 참부모님, 믿음, 사명, 양심, 용서, 영계·영원, 겸손, 청년".split(
        ", ",
      ),
    );
    expect(known.size).toBe(23);
    for (const option of [...INTEREST_OPTIONS, ...MOOD_OPTIONS]) {
      for (const tag of option.tags) expect(known.has(tag), `${option.id}:${tag}`).toBe(true);
    }
  });
});

describe("마음 두 개 제한", () => {
  it("마음은 두 개까지만 켜진다", () => {
    let selected = toggleMood([], "tired");
    selected = toggleMood(selected, "thankful");
    expect(toggleMood(selected, "joy")).toEqual(["tired", "thankful"]);
    expect(toggleMood(selected, "tired")).toEqual(["thankful"]);
  });

  it("모르는 id·없앤 위기 선택지는 무시한다", () => {
    expect(toggleMood(["tired"], "unknown")).toEqual(["tired"]);
    expect(toggleMood(["tired"], "hard")).toEqual(["tired"]);
  });
});

describe("카드 점수", () => {
  it("topic 은 쉼표 구분 태그다", () => {
    expect(cardTags(" 사랑, 기도 ,,")).toEqual(["사랑", "기도"]);
    expect(cardTags(null)).toEqual([]);
  });

  it("겹치는 마음은 2점, 겹치는 관심 주제는 1점", () => {
    const scored = scoreCard(card(1, "가정, 위로"), { interests: ["family"], moods: ["tired"] });
    expect(scored.score).toBe(3);
    expect(scored.interests.map((o) => o.id)).toEqual(["family"]);
    expect(scored.moods.map((o) => o.id)).toEqual(["tired"]);
    // 한 선택지의 태그가 여럿 겹쳐도 한 번만 센다
    expect(scoreCard(card(2, "가정, 부부"), { interests: ["family"], moods: [] }).score).toBe(1);
  });

  it("마음 일치가 주제 일치보다 앞선다", () => {
    const cards = [card(1, "가정"), card(2, "감사")];
    const pick = pickPersonalCard(cards, { interests: ["family", "blessing"], moods: ["thankful"] }, DAY);
    expect(pick?.card.id).toBe(cards[1].id);
  });

  it("원리 공부는 태그 대신 work_title 로 겹친다", () => {
    const principle = { interests: ["principle"], moods: [] };
    expect(scoreCard(card(1, "사랑", "원리강론"), principle).score).toBe(1);
    expect(scoreCard(card(2, null, "통일사상요강"), principle).score).toBe(1);
    expect(scoreCard(card(3, "사랑", "천성경"), principle).score).toBe(0);
  });
});

describe("동점과 폴백", () => {
  const ties = [card(1, "기도"), card(2, "기도"), card(3, "기도"), card(4, "기도")];
  const input = { interests: ["prayer"], moods: [] };

  it("무작위가 없다 — 같은 날·같은 입력이면 순서를 바꿔도 같은 카드", () => {
    vi.spyOn(Math, "random").mockImplementation(() => {
      throw new Error("Math.random 을 쓰면 안 된다");
    });
    const first = pickPersonalCard(ties, input, DAY)?.card.id;
    expect(pickPersonalCard([...ties].reverse(), input, DAY)?.card.id).toBe(first);
    const expected = [...ties].sort((a, b) => tieHash(DAY, a.id) - tieHash(DAY, b.id))[0].id;
    expect(first).toBe(expected);
  });

  it("동점 카드는 날마다 바뀐다", () => {
    const days = Array.from({ length: 14 }, (_, i) => `2026-10-${String(i + 1).padStart(2, "0")}`);
    const picks = new Set(days.map((d) => pickPersonalCard(ties, input, d)?.card.id));
    expect(picks.size).toBeGreaterThan(1);
  });

  it("더 높은 점수는 해시와 무관하게 이긴다", () => {
    const best = card(9, "기도, 양심");
    expect(pickPersonalCard([...ties, best], { interests: ["prayer", "daily"], moods: ["worry"] }, DAY)?.card.id).toBe(
      best.id,
    );
  });

  it("고른 답이 없거나 모두 0점이면 null(→ 오늘 편성 카드)", () => {
    expect(pickPersonalCard(ties, { interests: [], moods: [] }, DAY)).toBeNull();
    expect(pickPersonalCard(ties, { interests: ["peace"], moods: ["joy"] }, DAY)).toBeNull();
    expect(pickPersonalCard([], input, DAY)).toBeNull();
  });
});

function option<T extends { id: string }>(list: readonly T[], id: string): T {
  const found = list.find((o) => o.id === id);
  if (!found) throw new Error(`선택지 없음: ${id}`);
  return found;
}

describe("까닭 문장", () => {
  const family = option(INTEREST_OPTIONS, "family");
  const prayer = option(INTEREST_OPTIONS, "prayer");
  const tired = option(MOOD_OPTIONS, "tired");
  const lonely = option(MOOD_OPTIONS, "lonely");

  it("겹친 이름을 따옴표로 인용하고 조사를 받침에 맞춘다", () => {
    expect(buildReason({ interests: [family], moods: [tired] })).toBe(
      "‘가정과 부부’와 ‘지쳤어요’를 고르셔서 주제와 마음이 함께 겹치는 단락을 먼저 골랐어요.",
    );
    expect(buildReason({ interests: [prayer], moods: [] })).toBe(
      "‘기도와 정성’을 고르셔서 그 주제와 겹치는 단락을 먼저 골랐어요.",
    );
    expect(buildReason({ interests: [], moods: [lonely] })).toBe(
      "‘외로워요’를 고르셔서 그 마음과 겹치는 단락을 먼저 골랐어요.",
    );
  });

  it("세 개까지만 인용한다", () => {
    expect(buildReason({ interests: [family, prayer], moods: [tired, lonely] })).toBe(
      "‘가정과 부부’, ‘지쳤어요’와 ‘외로워요’를 고르셔서 주제와 마음이 함께 겹치는 단락을 먼저 골랐어요.",
    );
  });

  it("겹친 것이 없으면 폴백 문장", () => {
    expect(buildReason(null)).toBe(FALLBACK_REASON);
    expect(buildReason({ interests: [], moods: [] })).toBe(FALLBACK_REASON);
  });

  it("문구 규칙: 긴 대시·느낌표·금지어 없음", () => {
    const sentences = [
      buildReason({ interests: [family, prayer], moods: [tired] }),
      buildReason({ interests: [prayer], moods: [] }),
      buildReason({ interests: [], moods: [lonely] }),
      FALLBACK_REASON,
    ];
    for (const s of sentences) {
      expect(s).not.toMatch(/[—–!]/);
      expect(s).not.toMatch(/뽑|운세|랜덤|AI/);
    }
  });

  it("이름이 있을 때만 부른다", () => {
    expect(firstWordTitle("은혜")).toBe("은혜님을 위해 고른 첫 말씀");
    expect(firstWordTitle("  ")).toBe("오늘의 첫 말씀");
    expect(firstWordTitle(null)).toBe("오늘의 첫 말씀");
  });
});

describe("예전 기기 값", () => {
  it("깨진 값·다른 형식은 빈 답으로, 예전 위기 표시·읽는 때·길이는 버리고 마음은 두 개로 읽는다", () => {
    expect(parseAnswers("{not json")).toEqual(EMPTY_ANSWERS);
    expect(parseAnswers("[1,2]").interests).toEqual([]);
    expect(parseAnswers(JSON.stringify({ interests: "family", moods: [1, "tired"] }))).toEqual({
      interests: [],
      moods: ["tired"],
    });
    const old = {
      interests: ["family", "nope"],
      moods: ["hard", "tired", "joy", "lonely"],
      crisisOn: DAY,
      readingTime: "dawn",
    };
    expect(parseAnswers(JSON.stringify(old))).toEqual({ interests: ["family"], moods: ["tired", "joy"] });
  });

  it("키가 없으면 null, 저장소가 막혀도 터지지 않는다", () => {
    expect(readLegacyAnswers()).toBeNull();
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    expect(readLegacyAnswers()).toBeNull();
  });

  it("로그아웃 '이 기기 기록 지우기'가 예전 답과 한 줄도 함께 지운다", () => {
    localStorage.setItem(LEGACY_ANSWERS_KEY, JSON.stringify({ interests: ["family"] }));
    localStorage.setItem(LEGACY_NOTE_KEY, JSON.stringify({ date: DAY, text: "한 줄" }));
    localStorage.setItem("other:key", "keep");
    clearHoondokStorage();
    expect(localStorage.getItem(LEGACY_ANSWERS_KEY)).toBeNull();
    expect(localStorage.getItem(LEGACY_NOTE_KEY)).toBeNull();
    expect(localStorage.getItem("other:key")).toBe("keep");
  });
});

describe("첫 로그인 때 기기 값을 계정으로 한 번 옮기기", () => {
  const ME = "user-me";
  const EMPTY_ACCOUNT = { interests: [], moods: [], updated_at: null };
  const legacy = { interests: ["family"], moods: ["tired", "hard"], crisisOn: DAY, readingTime: "dawn" };

  beforeEach(() => {
    api.get.mockReset();
    api.put.mockReset();
    api.put.mockImplementation(async (body: { interests: string[]; moods: string[] }) => ({
      ...body,
      updated_at: "2026-12-14T00:00:00Z",
    }));
  });

  function storeLegacy(owner: string | null) {
    localStorage.setItem(LEGACY_ANSWERS_KEY, JSON.stringify(legacy));
    localStorage.setItem(LEGACY_NOTE_KEY, JSON.stringify({ date: DAY, text: "한 줄" }));
    if (owner) localStorage.setItem("hoondok:device-owner", owner);
  }

  it("계정에 값이 없고 이 계정의 기기 값이 있으면 한 번 올리고 기기 키를 지운다", async () => {
    storeLegacy(ME);
    api.get.mockResolvedValue(EMPTY_ACCOUNT);
    const result = await loadAccountAnswers(ME);
    // 위기 선택지·읽는 때는 올리지 않는다
    expect(api.put).toHaveBeenCalledWith({ interests: ["family"], moods: ["tired"] });
    expect(result.answers).toEqual({ interests: ["family"], moods: ["tired"] });
    expect(localStorage.getItem(LEGACY_ANSWERS_KEY)).toBeNull();
    expect(localStorage.getItem(LEGACY_NOTE_KEY)).toBeNull();
    // 다음 조회는 올릴 것이 없다
    api.get.mockResolvedValue({ interests: ["family"], moods: ["tired"], updated_at: "2026-12-14T00:00:00Z" });
    await loadAccountAnswers(ME);
    expect(api.put).toHaveBeenCalledTimes(1);
  });

  it("계정에 값이 있으면(빈 값으로 저장했어도) 계정 값을 따르고 기기 키만 지운다", async () => {
    storeLegacy(ME);
    api.get.mockResolvedValue({ interests: [], moods: [], updated_at: "2026-12-01T00:00:00Z" });
    const result = await loadAccountAnswers(ME);
    expect(api.put).not.toHaveBeenCalled();
    expect(result.answers).toEqual(EMPTY_ANSWERS);
    expect(localStorage.getItem(LEGACY_ANSWERS_KEY)).toBeNull();
  });

  it("기기 주인이 다른 계정이거나 주인 표시가 없으면 올리지 않는다", async () => {
    for (const owner of ["user-other", null]) {
      storeLegacy(owner);
      api.get.mockResolvedValue(EMPTY_ACCOUNT);
      await loadAccountAnswers(ME);
      expect(api.put).not.toHaveBeenCalled();
      expect(localStorage.getItem(LEGACY_ANSWERS_KEY)).toBeNull();
      localStorage.clear();
    }
  });

  it("올리기가 실패하면 기기 키를 남겨 다음 조회에서 다시 한다", async () => {
    storeLegacy(ME);
    api.get.mockResolvedValue(EMPTY_ACCOUNT);
    api.put.mockRejectedValue(new Error("network"));
    await expect(loadAccountAnswers(ME)).rejects.toThrow("network");
    expect(localStorage.getItem(LEGACY_ANSWERS_KEY)).not.toBeNull();
  });

  it("기기 값이 없으면 계정 값만 읽는다", async () => {
    api.get.mockResolvedValue({ interests: ["peace"], moods: ["joy"], updated_at: "2026-12-01T00:00:00Z" });
    expect((await loadAccountAnswers(ME)).answers).toEqual({ interests: ["peace"], moods: ["joy"] });
    expect(api.put).not.toHaveBeenCalled();
  });
});
