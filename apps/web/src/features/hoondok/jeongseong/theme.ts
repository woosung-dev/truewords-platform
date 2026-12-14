// 정성 주제 (방향 C — 정성 = 책갈피의 기간). 정성 전용 주제(누구를 위해 · 기르고 싶은 마음)와 관심 주제에서 합쳐 두 개까지 고른다.
// 요즘 마음은 새로 고르는 화면에 내지 않지만, 예전에 마음으로 시작한 정성의 topic 을 계속 읽도록 목록에는 남긴다.
// 저장: 서버 정성 기간(API-HD-009)의 topic 칸에 선택지 라벨을 " · " 로 이어 넣는다(40자 안). 고른 id 는 따로 저장하지 않고
// topic 을 라벨로 되읽어 찾는다 — 원본이 서버 한 곳이라 기기를 바꿔도 같고, 라벨을 못 찾으면(예전 자유 입력 주제·라벨 변경)
// 주제 없는 정성으로 보아 책갈피가 요즘 마음·관심 주제로 물러난다.
import { INTEREST_OPTIONS, MOOD_OPTIONS, type TagOption } from "../personal/options";

export const MAX_THEMES = 2;
export const THEME_SEPARATOR = " · ";

export type ThemeOption = { id: string; label: string; kind: "devotion" | "interest" | "mood" };

/** 정성 전용 주제. 태그는 관심 주제와 같이 카드 topic 의 기존 태그 이름 그대로다. */
const FOR_WHOM: readonly TagOption[] = [
  { id: "for_family", label: "가족을 위해", tags: ["가정", "부부", "자녀·부모"] },
  { id: "for_world", label: "이웃과 세상을 위해", tags: ["평화"] },
];

const VIRTUES: readonly TagOption[] = [
  { id: "v_thanks", label: "감사", tags: ["감사"] },
  { id: "v_forgive", label: "용서", tags: ["용서"] },
  { id: "v_persevere", label: "끈기", tags: ["고난·인내"] },
  { id: "v_humble", label: "겸손", tags: ["겸손"] },
  { id: "v_hope", label: "희망", tags: ["희망"] },
  { id: "v_honest", label: "정직", tags: ["양심"] },
  { id: "v_kind", label: "친절", tags: ["위하는 삶"] },
];

export const DEVOTION_TAG_OPTIONS: readonly TagOption[] = [...FOR_WHOM, ...VIRTUES];

function devotion(options: readonly TagOption[]): ThemeOption[] {
  return options.map((o) => ({ id: o.id, label: o.label, kind: "devotion" }));
}

export const THEME_FOR_WHOM_OPTIONS: readonly ThemeOption[] = devotion(FOR_WHOM);
export const THEME_VIRTUE_OPTIONS: readonly ThemeOption[] = devotion(VIRTUES);

export const THEME_INTEREST_OPTIONS: readonly ThemeOption[] = INTEREST_OPTIONS.map((o) => ({
  id: o.id,
  label: o.label,
  kind: "interest",
}));

const THEME_MOOD_OPTIONS: readonly ThemeOption[] = MOOD_OPTIONS.map((o) => ({
  id: o.id,
  label: o.label,
  kind: "mood",
}));

export const THEME_OPTIONS: readonly ThemeOption[] = [
  ...THEME_FOR_WHOM_OPTIONS,
  ...THEME_VIRTUE_OPTIONS,
  ...THEME_INTEREST_OPTIONS,
  ...THEME_MOOD_OPTIONS,
];

const BY_ID = new Map(THEME_OPTIONS.map((o) => [o.id, o]));
const BY_LABEL = new Map(THEME_OPTIONS.map((o) => [o.label, o]));

export function themeOption(id: string): ThemeOption | null {
  return BY_ID.get(id) ?? null;
}

/** 주제 토글. 이미 두 개면 새로 켜지 않고 그대로 돌려준다(화면이 하나를 먼저 풀어 달라고 알린다). */
export function toggleTheme(selected: readonly string[], id: string): string[] {
  if (!BY_ID.has(id)) return [...selected];
  if (selected.includes(id)) return selected.filter((v) => v !== id);
  if (selected.length >= MAX_THEMES) return [...selected];
  return [...selected, id];
}

/** 고른 id → 서버 topic. 선택지 정의 순서(정성 전용 주제 먼저)로 이어 붙인다. 모르는 id 는 버린다. */
export function themeTopic(ids: readonly string[]): string {
  return THEME_OPTIONS.filter((o) => ids.includes(o.id))
    .slice(0, MAX_THEMES)
    .map((o) => o.label)
    .join(THEME_SEPARATOR);
}

/**
 * 서버 topic → 고른 선택지. 조각 하나라도 선택지 라벨이 아니면 [] — 사용자가 직접 적은 주제를
 * 우연히 겹친 낱말로 잘못 읽지 않는다. 결과는 두 개까지다.
 */
export function themeFromTopic(topic: string | null | undefined): ThemeOption[] {
  if (!topic) return [];
  const parts = topic
    .split(THEME_SEPARATOR)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0 || parts.length > MAX_THEMES) return [];
  const options = parts.map((part) => BY_LABEL.get(part));
  if (options.some((o) => !o)) return [];
  return [...new Map(options.map((o) => [(o as ThemeOption).id, o as ThemeOption])).values()];
}

/** 고르는 식(personal/pick.ts)에 넣을 모양 — 정성 전용 주제(extra)·관심 주제·마음으로 나눈다. */
export function themePickInput(options: readonly ThemeOption[]): {
  interests: string[];
  moods: string[];
  extra: TagOption[];
} {
  const ids = new Set(options.filter((o) => o.kind === "devotion").map((o) => o.id));
  return {
    interests: options.filter((o) => o.kind === "interest").map((o) => o.id),
    moods: options.filter((o) => o.kind === "mood").map((o) => o.id),
    extra: DEVOTION_TAG_OPTIONS.filter((o) => ids.has(o.id)),
  };
}
