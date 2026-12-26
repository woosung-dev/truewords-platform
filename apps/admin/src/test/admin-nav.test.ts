import { describe, expect, it } from "vitest";
import { matchScore, searchByLabel } from "@/components/nav/menu-match";
import {
  DASHBOARD_ITEM,
  findActiveNavItem,
  NAV_GROUPS,
  NAV_ITEMS,
  NAV_SUBGROUPS,
  navItemByHref,
} from "@/components/nav/nav-items";

describe("findActiveNavItem", () => {
  it("하위 경로에서는 가장 긴 메뉴가 활성이다", () => {
    expect(findActiveNavItem("/hoondok/cards")?.label).toBe("오늘의 말씀 카드");
    expect(findActiveNavItem("/hoondok/notices/new")?.label).toBe("공지사항");
    expect(findActiveNavItem("/hoondok/summaries/abc")?.label).toBe("말씀 AI 요약");
    expect(findActiveNavItem("/hoondok")).toBeUndefined();
    expect(findActiveNavItem("/hoondok/ai-daily/x")?.label).toBe("AI 훈독 제작·편성");
  });

  it("세그먼트 경계가 아닌 접두사는 맞추지 않는다", () => {
    expect(findActiveNavItem("/settings-old")).toBeUndefined();
    expect(findActiveNavItem("/login")).toBeUndefined();
  });
});

describe("메뉴 이름 검색", () => {
  it("띄어쓰기를 무시하고 정확 > 시작 > 포함 순으로 매긴다", () => {
    expect(matchScore("감사 로그", "감사로그")).toBe(100);
    expect(matchScore("감사 로그", "감사")).toBe(80);
    expect(matchScore("감사 로그", "로그")).toBe(60);
    expect(matchScore("감사 로그", "")).toBeNull();
  });

  it("초성과 조합 중인 글자로도 찾는다", () => {
    expect(matchScore("오늘의 말씀 카드", "ㅁㅆ")).not.toBeNull();
    expect(matchScore("피드백", "피드ㅂ")).not.toBeNull();
    expect(matchScore("설정", "ㄱㄴ")).toBeNull();
  });

  it("같은 등급이면 즐겨찾기를 먼저 둔다", () => {
    const plain = searchByLabel(NAV_ITEMS, "기").map((i) => i.label);
    expect(plain).toEqual(["추천 질문 검수", "답변 용어 관리"]);
    const starred = searchByLabel(NAV_ITEMS, "기", ["/answer-terms"]).map((i) => i.label);
    expect(starred).toEqual(["답변 용어 관리", "추천 질문 검수"]);
  });

  it.each([
    ["AI 훈독 콘텐츠", "/hoondok/ai-daily"],
    ["추천 질문 고르기", "/hoondok/questions"],
    ["답변 용어 바꾸기", "/answer-terms"],
    ["설정", "/settings"],
  ])("예전 이름 %s와 저장된 경로로 지금 메뉴를 찾는다", (name, href) => {
    expect(searchByLabel(NAV_ITEMS, name)).toEqual([navItemByHref(href)]);
  });

  it("그룹 이름만으로 메뉴를 찾지 않는다", () => {
    expect(searchByLabel(NAV_ITEMS, "시스템")).toEqual([]);
  });
});

it("오늘 운영은 독립 메뉴이고 모든 목적지가 한 번씩 등록된다", () => {
  expect(NAV_ITEMS[0]).toBe(DASHBOARD_ITEM);
  expect(NAV_ITEMS.filter((item) => !item.group)).toEqual([DASHBOARD_ITEM]);
  expect(new Set(NAV_ITEMS.map((item) => item.href)).size).toBe(NAV_ITEMS.length);
  expect(
    NAV_GROUPS.map((group) => [
      group.label,
      NAV_ITEMS.filter((item) => item.group === group.id).map((item) => item.label),
    ]),
  ).toEqual([
    [
      "훈독 운영",
      [
        "AI 훈독 제작·편성",
        "오늘의 말씀 카드",
        "홈 배경",
        "훈독 배경음",
        "공지사항",
        "공식 정성",
        "추천 질문 검수",
        "훈독 나눔",
        "사용자 문의",
        "서고 분류",
        "말씀 AI 요약",
        "훈독 권리",
      ],
    ],
    ["검색·답변 품질", ["검색 분석", "피드백", "답변 용어 관리"]],
    ["챗봇·자료 관리", ["챗봇", "데이터 소스"]],
    ["시스템 관리", ["관리자 계정", "감사 로그"]],
  ]);
});

it("훈독 운영의 모든 메뉴는 하위 묶음 하나에 들고, 다른 그룹은 묶음이 없다", () => {
  expect(
    NAV_SUBGROUPS.map((sub) => [
      sub.label,
      NAV_ITEMS.filter((item) => item.subgroup === sub.id).map((item) => item.label),
    ]),
  ).toEqual([
    ["훈독 편성", ["AI 훈독 제작·편성", "오늘의 말씀 카드", "홈 배경", "훈독 배경음"]],
    ["소식·정성", ["공지사항", "공식 정성"]],
    ["사용자 글", ["추천 질문 검수", "훈독 나눔", "사용자 문의"]],
    ["책·서고", ["서고 분류", "말씀 AI 요약", "훈독 권리"]],
  ]);
  // 묶음 없이 등록하면 메뉴에서 사라지므로 빠진 항목이 없어야 한다
  expect(NAV_ITEMS.filter((item) => Boolean(item.subgroup) !== (item.group === "hoondok"))).toEqual([]);
});
