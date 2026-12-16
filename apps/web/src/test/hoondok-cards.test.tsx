import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ReactNode, StrictMode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardPublic, CardReceiptItem } from "@/features/hoondok/cards/api";
import { bookName, bookParts } from "@/features/hoondok/cards/components/book";
import { markParagraphs } from "@/features/hoondok/cards/components/words-card";
import {
  dragPosition,
  fanGeometry,
  fanPose,
  fitFan,
  releaseIndex,
  stepIndex,
} from "@/features/hoondok/cards/fan-geometry";
import {
  bookColorIndex,
  defaultBackground,
  parseCollageQuery,
  parseImageQuery,
  sourceText,
  toLook,
} from "@/features/hoondok/cards/look";
import { findCardSentence, normalizeForMatch } from "@/features/hoondok/cards/match";
import {
  foldSteps,
  pageSteps,
  pulloutEnterSteps,
  pulloutExitSteps,
  receiveSteps,
  type Step,
  totalDuration,
} from "@/features/hoondok/cards/motion";
import { collageQuoteSize, collageRows } from "@/features/hoondok/cards/og/card-image";
import {
  cardCopyText,
  cardImagePath,
  cardWordsHref,
  collageImagePath,
  photoCardImagePath,
  shareCard,
  shareImageFile,
} from "@/features/hoondok/cards/share";
import {
  isReceivedToday,
  readCardLook,
  readLocalReceipt,
  writeCardLook,
  writeLocalReceipt,
} from "@/features/hoondok/cards/storage";
import { formatKstDate } from "@/features/hoondok/today";

// 오늘의 책갈피 (PLAN-HD-012) — 매칭 정규화 · 공유 폴백 3단계 · 동작 줄이기 분기 · 오늘 받음 판정 · 화면 흐름.
const TODAY = formatKstDate().iso;
const CARD: CardPublic = {
  id: "11111111-1111-4111-8111-111111111111",
  text: "우리가 원수를 대하여 분하고 절통한 마음이 우러날 때마다 하나님은 용서의 눈물을 흘리신다는 것을 알아야 합니다.",
  volume: "천성경 제1편",
  chunk_id: "chunk-42",
  chunk_index: 41,
  work_title: "천성경",
  source_label: "천성경 제1편 하나님 p.42",
  topic: "용서",
  can_read_full_text: true,
};

afterEach(() => {
  window.localStorage.clear();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.restoreAllMocks();
});

describe("책 이름 (표지·홈 카드 제목)", () => {
  it("volume 이 파일명이어도 확장자를 붙여 보이지 않는다 — 운영 '천성경 .pdf' 재현", () => {
    expect(bookName({ work_title: "천성경", volume: "천성경.pdf" })).toBe("천성경");
    expect(bookParts({ work_title: "천성경", volume: "천성경.pdf" })).toEqual({ title: "천성경", sub: "" });
    expect(bookName({ work_title: "말씀선집", volume: "말씀선집 355권.PDF" })).toBe("말씀선집 355권");
    expect(bookName({ work_title: "평화경", volume: " 평화경 .docx " })).toBe("평화경");
    expect(bookName({ work_title: "천성경", volume: "천성경 제1편" })).toBe("천성경 제1편");
  });
});

describe("원문 문장 매칭 (공백·문장부호 느슨한 정규화)", () => {
  it("공백·문장부호·기호를 지우고 원래 위치를 기억한다", () => {
    const { chars, positions } = normalizeForMatch("“하나님, 사랑!”  이다");
    expect(chars).toBe("하나님사랑이다");
    expect(positions[0]).toBe(1);
  });

  it("줄바꿈·따옴표·쉼표가 달라도 찾고, 닫는 마침표까지 밑줄 범위에 넣는다", () => {
    const display = `앞 문장입니다. ‘우리가 원수를 대하여’ 분하고 절통한 마음이\n우러날 때마다, 하나님은 용서의 눈물을 흘리신다는 것을 알아야 합니다. 뒤 문장.`;
    const range = findCardSentence(display, CARD.text);
    expect(range).not.toBeNull();
    const marked = display.slice(range?.start, range?.end);
    expect(marked.startsWith("우리가")).toBe(true);
    expect(marked.endsWith("합니다.")).toBe(true);
    expect(marked).not.toContain("뒤 문장");
  });

  it("글자가 다르면 null — 화면은 단락 전체를 강조한다", () => {
    expect(findCardSentence("전혀 다른 원문입니다.", CARD.text)).toBeNull();
    expect(findCardSentence("아무 글", "  … ")).toBeNull();
    expect(markParagraphs("전혀 다른 원문입니다.", CARD.text).isMatched).toBe(false);
  });

  it("문단(\\n\\n)을 가로지르는 문장은 문단마다 밑줄 조각으로 나뉜다", () => {
    const { paragraphs, isMatched } = markParagraphs("첫 문단 가나다\n\n라마바 끝 문단", "가나다 라마바");
    expect(isMatched).toBe(true);
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0].parts).toEqual([
      { text: "첫 문단 ", isMarked: false },
      { text: "가나다", isMarked: true },
    ]);
    expect(paragraphs[1].parts[0]).toEqual({ text: "라마바", isMarked: true });
  });
});

describe("건네기 공유 폴백 (파일 → 링크 → 클립보드 → 직접 표시)", () => {
  const link = "https://example.test/hoondok/c/1";
  const file = new File(["png"], "card.png", { type: "image/png" });

  it("파일을 받을 수 있으면 이미지 + 링크를 보낸다", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const result = await shareCard({ card: CARD, link, file, nav: { share, canShare: () => true } });
    expect(result).toBe("file");
    expect(share).toHaveBeenCalledWith({ title: "오늘의 책갈피 · 천성경", url: link, files: [file] });
  });

  it("파일 공유를 못 하면 링크만 보낸다", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const result = await shareCard({ card: CARD, link, file, nav: { share, canShare: () => false } });
    expect(result).toBe("link");
    expect(share).toHaveBeenCalledWith({ title: "오늘의 책갈피 · 천성경", url: link });
  });

  it("공유 시트가 없으면 본문·출처·훈독·링크를 클립보드로", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const result = await shareCard({ card: CARD, link, file, nav: { clipboard: { writeText } as never } });
    expect(result).toBe("clipboard");
    expect(writeText).toHaveBeenCalledWith(cardCopyText(CARD, link));
    expect(cardCopyText(CARD, link)).toBe(`“${CARD.text}”\n천성경 제1편 하나님 p.42 · 훈독\n${link}`);
  });

  it("둘 다 없으면 none(링크 직접 표시), 사용자가 시트를 닫으면 cancelled(복사하지 않음)", async () => {
    expect(await shareCard({ card: CARD, link, file: null, nav: {} })).toBe("none");
    const writeText = vi.fn();
    const share = vi.fn().mockRejectedValue(new DOMException("closed", "AbortError"));
    const result = await shareCard({ card: CARD, link, file: null, nav: { share, clipboard: { writeText } as never } });
    expect(result).toBe("cancelled");
    expect(writeText).not.toHaveBeenCalled();
  });

  it("공유가 다른 이유로 실패하면 클립보드로 내려간다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const share = vi.fn().mockRejectedValue(new DOMException("denied", "NotAllowedError"));
    expect(
      await shareCard({
        card: CARD,
        link,
        file,
        nav: { share, canShare: () => true, clipboard: { writeText } as never },
      }),
    ).toBe("clipboard");
  });

  it("원문 연결 주소는 인용 단락 + card 파라미터", () => {
    expect(cardWordsHref(CARD)).toBe(`/words/${encodeURIComponent("천성경 제1편")}?chunk_id=chunk-42&card=${CARD.id}`);
  });
});

describe("사진 카드 이미지 쿼리 (허용 목록)", () => {
  const q = (query: string) => parseImageQuery(new URLSearchParams(query));

  it("쿼리 없는 주소와 예전 형식은 그대로 — OG·보낸 링크 호환", () => {
    expect(q("")).toEqual({ format: "link" });
    expect(q("f=link&bg=lake")).toEqual({ format: "link" });
    expect(q("f=square&src=book")).toEqual({ format: "square" });
    expect(q("f=story")).toEqual({ format: "story", bg: "field", src: "full" });
  });

  it("feed·story 는 bg·src 를 목록 안에서만 받고, 모르는 값은 기본값", () => {
    expect(q("f=feed&bg=orchard&src=book")).toEqual({ format: "feed", bg: "orchard", src: "book" });
    expect(q("f=feed&bg=book")).toEqual({ format: "feed", bg: "book", src: "full" });
    expect(q("f=feed&bg=../../etc&src=none")).toEqual({ format: "feed", bg: "field", src: "full" });
    expect(q("f=gif")).toEqual({ format: "link" });
  });

  it("출처: 자세히는 source_label, 책 이름만은 편·권까지의 책 이름. 빼기는 없다", () => {
    expect(sourceText(CARD, "full")).toBe("천성경 제1편 하나님 p.42");
    expect(sourceText(CARD, "book")).toBe("천성경 제1편");
  });

  it("기기에 저장된 모양은 하나라도 목록 밖이면 버린다", () => {
    expect(toLook({ format: "story", bg: "lake", src: "book" })).toEqual({ format: "story", bg: "lake", src: "book" });
    expect(toLook({ format: "story", bg: "lake", src: "none" })).toBeNull();
    expect(toLook("feed")).toBeNull();
  });

  it("같은 책은 늘 같은 색, 같은 카드는 늘 같은 기본 사진", () => {
    expect(bookColorIndex("천성경")).toBe(bookColorIndex(" 천성경 "));
    expect(bookColorIndex("천성경")).toBeGreaterThanOrEqual(1);
    expect(bookColorIndex("천성경")).toBeLessThanOrEqual(6);
    expect(defaultBackground(CARD.id)).toBe(defaultBackground(CARD.id));
  });

  it("앞자리가 비슷한 id(md5 기반 UUID)도 기본 사진이 한쪽으로 쏠리지 않는다", () => {
    // md5('p4view-1'..'p4view-7')::uuid
    const ids = [
      "96112c68-2d87-742e-e68b-5ce1b90a2d34",
      "99c69b66-da44-df8c-23b5-02531868dfce",
      "920ca1cb-84f2-befa-aef0-a8dfe9a2d0ee",
      "8670ac1a-828f-53bf-6814-12801e67488d",
      "f7f4aae7-8adc-5a24-9c1a-aa2ac2aa31e1",
      "2ee526dc-e111-eba9-2cb1-41fbca408f80",
      "d9354273-74a7-b80b-9998-3bc904da0187",
    ];
    expect(new Set(ids.map(defaultBackground)).size).toBeGreaterThanOrEqual(3);
  });
});

describe("이번 달 모은 말씀 콜라주", () => {
  const ids = ["a", "b", "c", "d", "e"].map((c) => `${c.repeat(8)}-1111-4111-8111-111111111111`);

  it("ids 는 UUID 꼴만, 겹치면 하나로, 4장까지", () => {
    const parsed = parseCollageQuery(
      new URLSearchParams(`ids=${[ids[0], ids[0].toUpperCase(), "x", ...ids.slice(1)].join(",")}`),
    );
    expect(parsed.ids).toEqual(ids.slice(0, 4));
    expect(parsed).toMatchObject({ theme: "paper", format: "feed" });
    expect(parseCollageQuery(new URLSearchParams("ids=../x&theme=red&f=link"))).toEqual({
      ids: [],
      theme: "paper",
      format: "feed",
    });
    expect(parseCollageQuery(new URLSearchParams(`ids=${ids[1]}&theme=night&f=story`))).toMatchObject({
      theme: "night",
      format: "story",
    });
  });

  it("배치: 피드는 2열(3장이면 첫 장 한 줄), 스토리는 한 줄에 한 장", () => {
    expect(collageRows(1, "feed")).toEqual([1]);
    expect(collageRows(3, "feed")).toEqual([1, 2]);
    expect(collageRows(4, "feed")).toEqual([2, 2]);
    expect(collageRows(4, "story")).toEqual([1, 1, 1, 1]);
  });

  it("긴 말씀은 줄이지 않고 글자를 줄인다 (22~52px)", () => {
    const box = { width: 400, height: 380 };
    expect(collageQuoteSize("짧은 말씀", box)).toBe(52);
    expect(collageQuoteSize("가".repeat(400), box)).toBe(22);
  });

  it("ids 가 없으면 400, 플래그 OFF 면 404", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_ENABLED", "1");
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "1");
    const { GET } = await import("../app/(hoondok)/c/collage/image/route");
    expect((await GET(new Request("http://x/c/collage/image?ids=nope"))).status).toBe(400);
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "");
    expect((await GET(new Request(`http://x/c/collage/image?ids=${ids[0]}`))).status).toBe(404);
  });
});

describe("사진 카드 주소 · 이미지 파일 공유", () => {
  it("예전 link·square 주소는 그대로, 사진 카드는 f·bg·src 를 모두 싣는다", () => {
    expect(cardImagePath(CARD.id, "link")).toBe(`/c/${CARD.id}/image?f=link`);
    expect(photoCardImagePath(CARD.id, { format: "story", bg: "lake", src: "book" })).toBe(
      `/c/${CARD.id}/image?f=story&bg=lake&src=book`,
    );
    expect(collageImagePath(["a", "b"], "night", "feed")).toBe("/c/collage/image?ids=a,b&theme=night&f=feed");
  });

  it("콜라주는 파일만 건넨다 — 파일 공유가 안 되면 링크·클립보드로 내려가지 않고 none", async () => {
    const file = new File(["png"], "c.png", { type: "image/png" });
    const share = vi.fn().mockResolvedValue(undefined);
    expect(await shareImageFile({ file, title: "t", nav: { share, canShare: () => true } })).toBe("file");
    expect(share).toHaveBeenCalledWith({ title: "t", files: [file] });
    expect(await shareImageFile({ file, title: "t", nav: { share, canShare: () => false } })).toBe("none");
    expect(await shareImageFile({ file: null, title: "t", nav: { share, canShare: () => true } })).toBe("none");
    const closed = vi.fn().mockRejectedValue(new DOMException("closed", "AbortError"));
    expect(await shareImageFile({ file, title: "t", nav: { share: closed, canShare: () => true } })).toBe("cancelled");
  });
});

describe("동작 줄이기 분기 (transform·opacity 만, 줄이면 페이드만)", () => {
  const onlyOpacity = (steps: Step[]) =>
    steps.every((step) =>
      step.keyframes.every((frame) => Object.keys(frame).every((k) => ["opacity", "offset", "easing"].includes(k))),
    );
  const onlyTransformOpacity = (steps: Step[]) =>
    steps.every((step) =>
      step.keyframes.every((frame) =>
        Object.keys(frame).every((k) => ["opacity", "transform", "offset", "easing"].includes(k)),
      ),
    );

  it("받는 순간: 기본은 약 1.56초 · 줄이면 400ms 페이드", () => {
    const full = receiveSteps({ reduced: false, flipStart: "translate(1px, 2px) scale(0.1, 0.2)" });
    expect(onlyTransformOpacity(full)).toBe(true);
    expect(totalDuration(full)).toBe(1560);
    const reduced = receiveSteps({ reduced: true, flipStart: "none" });
    expect(onlyOpacity(reduced)).toBe(true);
    expect(totalDuration(reduced)).toBeLessThanOrEqual(400);
  });

  it("책에 다시 꽂기·원문 펼침·다시 꺼내기도 같은 규칙", () => {
    expect(totalDuration(foldSteps({ reduced: false, flipEnd: "none" }))).toBe(900);
    expect(totalDuration(pageSteps(false))).toBe(900);
    for (const steps of [
      foldSteps({ reduced: false, flipEnd: "none" }),
      pageSteps(false),
      pulloutExitSteps(false),
      pulloutEnterSteps(false),
    ])
      expect(onlyTransformOpacity(steps)).toBe(true);
    for (const steps of [foldSteps({ reduced: true, flipEnd: "none" }), pageSteps(true), pulloutEnterSteps(true)]) {
      expect(onlyOpacity(steps)).toBe(true);
      expect(totalDuration(steps)).toBeLessThanOrEqual(400);
    }
    expect(pulloutExitSteps(true)).toEqual([]);
  });
});

describe("오늘 받음 판정", () => {
  const item = (received_on: string, id = CARD.id): CardReceiptItem => ({
    card: { ...CARD, id },
    received_on,
    shared_at: null,
  });

  it("비로그인: 이 기기의 오늘 기록이 같은 카드일 때만", () => {
    expect(isReceivedToday({ today: TODAY, cardId: CARD.id, localReceipt: { date: TODAY, cardId: CARD.id } })).toBe(
      true,
    );
    expect(isReceivedToday({ today: TODAY, cardId: CARD.id, localReceipt: { date: TODAY, cardId: "other" } })).toBe(
      false,
    );
    expect(isReceivedToday({ today: TODAY, cardId: CARD.id, localReceipt: null })).toBe(false);
  });

  it("로그인: 서버 receipt 가 오늘 날짜일 때 — 회전으로 예전에 받은 카드가 다시 온 날은 아직 안 받음", () => {
    expect(isReceivedToday({ today: TODAY, cardId: CARD.id, localReceipt: null, serverItems: [item(TODAY)] })).toBe(
      true,
    );
    expect(
      isReceivedToday({ today: TODAY, cardId: CARD.id, localReceipt: null, serverItems: [item("2026-01-01")] }),
    ).toBe(false);
    expect(
      isReceivedToday({ today: TODAY, cardId: CARD.id, localReceipt: null, serverItems: [item(TODAY, "x")] }),
    ).toBe(false);
  });

  it("기기 기록은 KST 날짜 키 — 지난 날짜는 읽을 때 지운다", () => {
    writeLocalReceipt({ date: "2026-01-01", cardId: CARD.id });
    expect(readLocalReceipt(TODAY)).toBeNull();
    expect(window.localStorage.getItem("hoondok:card:received")).toBeNull();
    writeLocalReceipt({ date: TODAY, cardId: CARD.id }, "user-1");
    expect(readLocalReceipt(TODAY, "user-1")).toEqual({ date: TODAY, cardId: CARD.id });
    expect(readLocalReceipt(TODAY)).toBeNull();
  });
});

// ---------- 화면 ----------
const push = vi.fn();
const replace = vi.fn();
let searchParams = new URLSearchParams();
const fetchMock = vi.fn<typeof fetch>();
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe("받기·읽기 화면 (SCR-PWA-023)", () => {
  beforeEach(() => {
    push.mockReset();
    replace.mockReset();
    searchParams = new URLSearchParams();
    vi.doMock("next/navigation", () => ({
      useRouter: () => ({ push, replace }),
      usePathname: () => "/bookmark",
      useSearchParams: () => searchParams,
    }));
    // 비로그인
    fetchMock.mockImplementation(async () => json({ detail: "unauthorized" }, 401));
    vi.stubGlobal("fetch", fetchMock);
  });

  it("오늘 처음이면 받은 기록을 남기고 읽기로 넘어간다 → 책에 다시 꽂기는 원문(밑줄)으로", async () => {
    const { BookmarkScreen } = await import("@/features/hoondok/cards/components/bookmark-screen");
    render(wrap(<BookmarkScreen card={CARD} today={TODAY} />));
    const reinsert = await screen.findByRole("button", { name: /책에 다시 꽂기/ });
    await waitFor(() => expect(reinsert).toBeEnabled());
    expect(readLocalReceipt(TODAY)).toEqual({ date: TODAY, cardId: CARD.id });
    expect(screen.getByText(CARD.text)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "나의 책갈피" })).toHaveAttribute("href", "/bookmarks");
    fireEvent.click(reinsert);
    await waitFor(() => expect(push).toHaveBeenCalledWith(cardWordsHref(CARD)));
  });

  it("오늘 이미 받았으면 받는 순간 무대를 그리지 않는다", async () => {
    writeLocalReceipt({ date: TODAY, cardId: CARD.id });
    const { BookmarkScreen } = await import("@/features/hoondok/cards/components/bookmark-screen");
    const { container } = render(wrap(<BookmarkScreen card={CARD} today={TODAY} />));
    await waitFor(() => expect(container.querySelector(".bmk--read")).not.toBeNull());
    expect(container.querySelector(".bmk-moment")).toHaveAttribute("hidden");
  });

  it("홈 오늘의 책갈피(비로그인): 닫힌 판엔 본문이 없고, 꺼내면 같은 자리에서 카드·이어 읽기·한 사람에게 보내기가 열린다", async () => {
    const { HomeBookmarkBoard } = await import("@/features/hoondok/cards/components/home-board");
    const { container } = render(wrap(<HomeBookmarkBoard card={CARD} dateLabel="9월 28일 월요일" serverSlot="day" />));
    const pull = await screen.findByRole("button", { name: "오늘의 책갈피 꺼내기" });
    expect(screen.getByRole("heading", { name: "오늘의 책갈피" })).toBeInTheDocument();
    expect(screen.getByText("천성경 제1편에서 고른 한 장")).toBeInTheDocument();
    // 꺼내기 전에는 본문·출처를 DOM 에 넣지 않는다
    expect(container).not.toHaveTextContent(CARD.text);
    expect(container).not.toHaveTextContent(CARD.source_label);
    // 비로그인에게는 장수 대신 로그인 안내 줄
    expect(screen.getByRole("link", { name: "로그인하고 책갈피 모아 두기" })).toHaveAttribute(
      "href",
      "/onboarding?returnTo=%2F",
    );
    fireEvent.click(pull);
    expect(readLocalReceipt(TODAY)).toEqual({ date: TODAY, cardId: CARD.id });
    expect(await screen.findByRole("link", { name: "이 문장에서 이어 읽기" })).toHaveAttribute(
      "href",
      cardWordsHref(CARD),
    );
    expect(container.querySelector(".home-board")).toHaveAttribute("data-state", "open");
    expect(screen.getByText(CARD.text)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "한 사람에게 보내기" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "오늘의 책갈피 꺼내기" })).toBeNull();
    expect(cardWordsHref(CARD)).toContain("card=");
  });

  it("홈 오늘의 책갈피: 오늘 이미 꺼냈으면 처음부터 연 판이다", async () => {
    writeLocalReceipt({ date: TODAY, cardId: CARD.id });
    const { HomeBookmarkBoard } = await import("@/features/hoondok/cards/components/home-board");
    render(wrap(<HomeBookmarkBoard card={CARD} dateLabel="9월 28일 월요일" serverSlot="day" />));
    expect(await screen.findByRole("link", { name: "이 문장에서 이어 읽기" })).toHaveAttribute(
      "href",
      cardWordsHref(CARD),
    );
    expect(screen.queryByRole("button", { name: "오늘의 책갈피 꺼내기" })).toBeNull();
  });

  it("홈 오늘의 책갈피: 원문이 닫힌 책이면 이어 읽기를 두지 않는다", async () => {
    const locked = { ...CARD, can_read_full_text: false };
    writeLocalReceipt({ date: TODAY, cardId: locked.id });
    const { HomeBookmarkBoard } = await import("@/features/hoondok/cards/components/home-board");
    render(wrap(<HomeBookmarkBoard card={locked} dateLabel="9월 28일 월요일" serverSlot="day" />));
    expect(await screen.findByText(locked.text)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "이 문장에서 이어 읽기" })).toBeNull();
  });

  it("책갈피 화면: 원문이 닫힌 책이면 책에 다시 꽂기 버튼이 없다", async () => {
    const locked = { ...CARD, can_read_full_text: false };
    const { BookmarkScreen } = await import("@/features/hoondok/cards/components/bookmark-screen");
    const { container } = render(wrap(<BookmarkScreen card={locked} today={TODAY} />));
    await waitFor(() => expect(container.querySelector(".bmk--read")).not.toBeNull());
    expect(screen.queryByRole("button", { name: /책에 다시 꽂기/ })).toBeNull();
    expect(screen.getByRole("button", { name: "보내기" })).toBeInTheDocument();
  });

  it("홈 오늘의 책갈피(로그인): 받은 장수는 서버 값이고, 꺼내면 서버에 받은 기록을 남긴다", async () => {
    const item = { card: CARD, received_on: "2026-01-02", shared_at: null, collection_ids: [] };
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/hoondok/auth/me")) return json({ user: { id: "u1", email: "a@b.c", display_name: "효진" } });
      if (url.includes("/receive") && init?.method === "POST") return json(item);
      if (url.includes("/hoondok/me/cards"))
        return json({ items: [item, item, item], shelves: [{ work_title: "천성경", count: 3 }] });
      return json({ detail: "not found" }, 404);
    });
    const { HomeBookmarkBoard } = await import("@/features/hoondok/cards/components/home-board");
    render(wrap(<HomeBookmarkBoard card={CARD} dateLabel="9월 28일 월요일" serverSlot="day" />));
    expect(await screen.findByRole("link", { name: /나의 책갈피\s*3\s*장/ })).toHaveAttribute("href", "/bookmarks");
    expect(screen.queryByRole("link", { name: /로그인하면/ })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "오늘의 책갈피 꺼내기" }));
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([input, init]) => String(input).includes("/receive") && init?.method === "POST"),
      ).toBe(true),
    );
    expect(await screen.findByRole("link", { name: "이 문장에서 이어 읽기" })).toBeInTheDocument();
  });

  it("홈 ?pull=1: 아직 안 꺼냈으면 판으로 스크롤해 한 번 꺼내고, 주소에서 pull 만 지운다", async () => {
    searchParams = new URLSearchParams("pull=1&from=c");
    const scrollIntoView = vi.mocked(Element.prototype.scrollIntoView);
    scrollIntoView.mockClear();
    const { HomeBookmarkBoard } = await import("@/features/hoondok/cards/components/home-board");
    render(wrap(<HomeBookmarkBoard card={CARD} dateLabel="9월 28일 월요일" serverSlot="day" />));
    expect(await screen.findByRole("link", { name: "이 문장에서 이어 읽기" })).toBeInTheDocument();
    expect(readLocalReceipt(TODAY)).toEqual({ date: TODAY, cardId: CARD.id });
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith("/bookmark?from=c", { scroll: false });
  });

  it("홈 ?pull=1: 이미 꺼냈으면 스크롤도 꺼내기도 하지 않고 pull 만 지운다", async () => {
    writeLocalReceipt({ date: TODAY, cardId: CARD.id });
    searchParams = new URLSearchParams("pull=1");
    const scrollIntoView = vi.mocked(Element.prototype.scrollIntoView);
    scrollIntoView.mockClear();
    const { HomeBookmarkBoard } = await import("@/features/hoondok/cards/components/home-board");
    render(wrap(<HomeBookmarkBoard card={CARD} dateLabel="9월 28일 월요일" serverSlot="day" />));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/bookmark", { scroll: false }));
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("홈 이번 주 책갈피: 고를 장도 오늘 카드도 없으면 서고·검색으로 안내한다", async () => {
    const { PersonalBookmarkHome } = await import("@/features/hoondok/personal/components/home-bookmark");
    render(wrap(<PersonalBookmarkHome todayCard={null} serverSlot="day" />));
    // 카드 목록은 한 번 다시 받아 본 뒤에 안내로 넘어간다(useCardList retry 1)
    expect(await screen.findByRole("heading", { name: "말씀 서고" }, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "서고에서 고르기" })).toHaveAttribute("href", "/library");
    expect(screen.getByRole("link", { name: "말씀 검색" })).toHaveAttribute("href", "/search");
    expect(screen.queryByRole("button", { name: "오늘의 책갈피 꺼내기" })).toBeNull();
  });
});

describe("사진 카드로 건네기 시트 (SCR-PWA-024)", () => {
  beforeEach(() => {
    fetchMock.mockImplementation(async () => json({ detail: "unauthorized" }, 401));
    vi.stubGlobal("fetch", fetchMock);
  });

  it("고른 크기·바탕·출처가 미리보기와 사진 저장 주소에 그대로 실린다", async () => {
    const { ShareSheet } = await import("@/features/hoondok/cards/components/share-sheet");
    const onDone = vi.fn();
    render(wrap(<ShareSheet card={CARD} onClose={() => {}} onDone={onDone} />));
    const preview = screen.getByRole("img", { name: /건넬 사진 카드/ });
    expect(preview.getAttribute("src")).toMatch(/f=feed&bg=\w+&src=full$/);
    fireEvent.click(screen.getByRole("radio", { name: "9:16 스토리" }));
    fireEvent.click(screen.getByRole("radio", { name: "책 색" }));
    fireEvent.click(screen.getByRole("radio", { name: "책 이름만" }));
    const url = `/c/${CARD.id}/image?f=story&bg=book&src=book`;
    expect(screen.getByRole("img", { name: /건넬 사진 카드/ })).toHaveAttribute("src", url);
    expect(screen.getByRole("link", { name: "사진 저장" })).toHaveAttribute("href", url);
    expect(screen.getByRole("radio", { name: "책 색" })).toHaveAttribute("aria-checked", "true");
    // 빼기는 없다
    expect(screen.queryByRole("radio", { name: "빼기" })).toBeNull();
    expect(screen.getByText("출처와 훈독 표시는 카드에 늘 함께 가요")).toBeInTheDocument();
  });

  it("글로 복사하면 고른 모양을 이 카드에 남기고, 다음에 같은 모양으로 연다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { ShareSheet } = await import("@/features/hoondok/cards/components/share-sheet");
    const onDone = vi.fn();
    const { unmount } = render(wrap(<ShareSheet card={CARD} onClose={() => {}} onDone={onDone} />));
    fireEvent.click(screen.getByRole("radio", { name: "호수" }));
    fireEvent.click(screen.getByRole("button", { name: "글로 복사" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("copied"));
    expect(readCardLook(CARD.id)).toEqual({ format: "feed", bg: "lake", src: "full" });
    unmount();
    writeCardLook(CARD.id, { format: "story", bg: "orchard", src: "book" });
    render(wrap(<ShareSheet card={CARD} onClose={() => {}} onDone={onDone} />));
    expect(screen.getByRole("img", { name: /건넬 사진 카드/ })).toHaveAttribute(
      "src",
      `/c/${CARD.id}/image?f=story&bg=orchard&src=book`,
    );
  });

  it("미리보기를 못 불러오면 다시 시도를 보인다", async () => {
    const { ShareSheet } = await import("@/features/hoondok/cards/components/share-sheet");
    render(wrap(<ShareSheet card={CARD} onClose={() => {}} onDone={() => {}} />));
    fireEvent.error(screen.getByRole("img", { name: /건넬 사진 카드/ }));
    expect(await screen.findByText("미리보기를 불러오지 못했어요")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(screen.getByRole("img", { name: /건넬 사진 카드/ })).toBeInTheDocument();
  });
});

describe("사진 준비 전에는 건네지 않는다 (SCR-PWA-024·026)", () => {
  // jsdom 의 File 은 undici Response 의 Blob 을 못 받아 jsdom Blob 을 주는 응답으로 흉내 낸다
  const pngResponse = () =>
    ({ ok: true, status: 200, blob: async () => new Blob(["png"], { type: "image/png" }) }) as Response;
  afterEach(() => {
    Reflect.deleteProperty(navigator, "share");
    Reflect.deleteProperty(navigator, "canShare");
  });

  it("이미지를 받는 동안 보내기 버튼은 '사진 준비 중' 으로 막히고, 준비되면 파일로 건넨다", async () => {
    let release: (response: Response) => void = () => {};
    fetchMock.mockImplementation((input) => {
      if (String(input).includes("/image?"))
        return new Promise<Response>((resolve) => {
          release = resolve;
        });
      return Promise.resolve(json({ detail: "unauthorized" }, 401));
    });
    vi.stubGlobal("fetch", fetchMock);
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    Object.defineProperty(navigator, "canShare", { value: () => true, configurable: true });
    const { ShareSheet } = await import("@/features/hoondok/cards/components/share-sheet");
    const onDone = vi.fn();
    render(wrap(<ShareSheet card={CARD} onClose={() => {}} onDone={onDone} />));
    const button = screen.getByRole("button", { name: /사진 준비 중/ });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(share).not.toHaveBeenCalled();
    release(pngResponse());
    const ready = await screen.findByRole("button", { name: /카카오톡·다른 앱으로 건네기/ });
    expect(ready).toBeEnabled();
    fireEvent.click(ready);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("file"));
    expect(share.mock.calls[0][0].files[0]).toBeInstanceOf(File);
  });

  it("이미지를 못 받으면 실패를 알리고 다시 준비하기로 새로 받는다", async () => {
    let calls = 0;
    fetchMock.mockImplementation(async (input) => {
      if (String(input).includes("/image?")) {
        calls += 1;
        return calls === 1 ? new Response("boom", { status: 502 }) : pngResponse();
      }
      return json({ detail: "unauthorized" }, 401);
    });
    vi.stubGlobal("fetch", fetchMock);
    const { ShareSheet } = await import("@/features/hoondok/cards/components/share-sheet");
    render(wrap(<ShareSheet card={CARD} onClose={() => {}} onDone={() => {}} />));
    expect(await screen.findByText("사진을 준비하지 못했어요")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /카카오톡·다른 앱으로 건네기/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "다시 준비하기" }));
    await waitFor(() => expect(screen.getByRole("button", { name: /카카오톡·다른 앱으로 건네기/ })).toBeEnabled());
    expect(screen.queryByText("사진을 준비하지 못했어요")).toBeNull();
  });
});

describe("부채 돌리기 모양 계산 (SCR-PWA-026)", () => {
  it("끝에서 더 넘기면 돌아 감지 않고 멈춘다", () => {
    expect(stepIndex(0, -1, 7)).toBeNull();
    expect(stepIndex(6, 1, 7)).toBeNull();
    expect(stepIndex(2, 1, 7)).toBe(3);
    expect(stepIndex(0, 1, 1)).toBeNull();
  });

  it("휙 넘겨도 한 번에 한 장만 더 가고, 끝 너머로는 고무줄처럼 덜 따라간다", () => {
    expect(releaseIndex(2, -50, 100, 7)).toBe(3);
    expect(releaseIndex(2, 50, 100, 7)).toBe(1);
    expect(releaseIndex(6.2, -50, 100, 7)).toBe(6);
    expect(dragPosition(0, 100, 100, 7)).toBeCloseTo(-0.3);
    expect(dragPosition(3, -100, 100, 7)).toBe(4);
  });

  it("1장이면 펼치지 않고 똑바로 선다", () => {
    const g = fitFan({ count: 1, availW: 367, availH: 330, isWide: false });
    expect(g.s).toBe(0);
    expect(fanPose(0, g).angle).toBe(0);
    expect(g.maxX - g.minX).toBeCloseTo(g.W);
  });

  it("고른 카드는 가운데 똑바로, 멀수록 더 기울고 작고 어둡다", () => {
    const g = fanGeometry(240, 7, false);
    const [mid, one, two] = [0, 1, 2].map((o) => fanPose(o, g));
    expect(mid.angle).toBe(0);
    expect(fanPose(-1, g).angle).toBe(-one.angle);
    expect(two.angle).toBeGreaterThan(one.angle);
    expect(two.scale).toBeLessThan(one.scale);
    expect(two.dim).toBeGreaterThan(one.dim);
  });

  it("7장 부채는 무대 가로를 넘지 않는다 (모바일은 맨 바깥 한 장만 화면 끝에 걸친다)", () => {
    const wide = fitFan({ count: 7, availW: 1280 - 350 - 112 - 144, availH: 700, isWide: true });
    expect(wide.maxX - wide.minX).toBeLessThanOrEqual(1280 - 350 - 112 - 144);
    const narrow = fitFan({ count: 7, availW: 367, availH: 330, isWide: false });
    expect(narrow.maxX - narrow.minX).toBeLessThanOrEqual(367);
    expect(narrow.maxY - narrow.minY).toBeLessThanOrEqual(330);
    // 옆 카드가 누를 수 있는 띠만큼 가운데 카드 밖으로 나와 있다
    expect(narrow.s).toBeGreaterThan(0);
    expect(narrow.W).toBeGreaterThan(150);
  });
});

describe("부채꼴 포커스 복원 (SCR-PWA-026)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  });

  it("StrictMode 에서도 닫기를 누르면 열었던 책등으로 포커스가 돌아간다", async () => {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
      configurable: true,
      writable: true,
      value(this: HTMLDialogElement) {
        this.setAttribute("open", "");
        this.querySelector<HTMLButtonElement>("button")?.focus();
      },
    });
    const { FanDialog } = await import("@/features/hoondok/cards/components/fan-dialog");
    const items: CardReceiptItem[] = [{ card: CARD, received_on: TODAY, shared_at: null }];
    function Example() {
      const [isOpen, setIsOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setIsOpen(true)}>
            책등
          </button>
          {isOpen && <FanDialog title="천성경" items={items} onShare={() => {}} onClose={() => setIsOpen(false)} />}
        </>
      );
    }
    render(
      <StrictMode>
        <Example />
      </StrictMode>,
    );
    const opener = screen.getByRole("button", { name: "책등" });
    opener.focus();
    fireEvent.click(opener);
    // 사용자가 실제로 닫기까지의 틈 — StrictMode 재설정의 마이크로태스크가 먼저 끝나야 한다
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(opener).not.toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(opener).toHaveFocus());
  });
});

describe("나의 책갈피 책장·부채꼴·갤러리·콜라주 (SCR-PWA-026)", () => {
  const card = (n: number, work = "천성경"): CardPublic => ({
    ...CARD,
    id: `${String(n).repeat(8)}-1111-4111-8111-111111111111`,
    text: `말씀 ${n}번입니다`,
    work_title: work,
  });
  const MONTH = TODAY.slice(0, 7);
  const received = [1, 2, 3, 4, 5].map((n) => ({
    card: card(n, n === 5 ? "평화경" : "천성경"),
    received_on: n === 5 ? "2020-01-01" : TODAY,
    shared_at: null,
    collection_ids: n === 1 ? ["c1"] : [],
  }));
  const sharedItem = { card: card(2), received_on: TODAY, shared_at: `${MONTH}-03T01:00:00Z`, collection_ids: [] };
  const meditationCard = {
    record_id: "rec-1",
    open_date: TODAY,
    sentence: "오늘 고른 말씀 한 문장",
    source_label: "천성경 1권",
    work_title: "천성경",
    include_vow: true,
    vow: "먼저 웃어 주기",
    kept_at: `${MONTH}-02T01:00:00Z`,
    shared_at: null,
    collection_ids: [],
  };

  beforeEach(() => {
    vi.doMock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/bookmarks" }));
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/hoondok/auth/me")) return json({ user: { id: "u1", email: "a@b.c", display_name: "효진" } });
      if (url.includes("/meditate/record/cards")) return json({ items: [meditationCard] });
      if (url.includes("filter=shared"))
        return json({ items: [sharedItem], shelves: [{ work_title: "천성경", count: 1 }] });
      if (url.includes("/hoondok/me/cards"))
        return json({
          items: received,
          shelves: [
            { work_title: "천성경", count: 4 },
            { work_title: "평화경", count: 1 },
          ],
        });
      return json({ detail: "not found" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  it("책등 두께는 장수에 비례하고 44px 아래로 내려가지 않는다", async () => {
    const { spineWidth } = await import("@/features/hoondok/cards/components/bookmarks-screen");
    expect(spineWidth(4, 4)).toBe(84);
    expect(spineWidth(1, 4)).toBe(54);
    expect(spineWidth(0, 0)).toBe(44);
  });

  it("책등을 누르면 그 책의 카드가 부채꼴로 펼쳐지고, 이 말씀 건네기는 사진 카드 시트를 연다", async () => {
    const { BookmarksScreen } = await import("@/features/hoondok/cards/components/bookmarks-screen");
    render(wrap(<BookmarksScreen initialFilter="received" />));
    const spine = await screen.findByRole("button", { name: "천성경, 책갈피 4장 펼치기" });
    expect(spine).toHaveStyle({ width: "84px" });
    expect(screen.getByRole("button", { name: "평화경, 책갈피 1장 펼치기" })).toHaveStyle({ width: "54px" });
    fireEvent.click(spine);
    const fan = screen.getByRole("dialog", { name: "천성경" });
    expect(within(fan).getByRole("button", { name: "말씀 1번입니다" })).toHaveAttribute("aria-current", "true");
    // 첫 장에서 이전은 흐려지고, 더 넘기면 돌아 감지 않고 알려 준다
    const prev = within(fan).getByRole("button", { name: "이전 말씀" });
    expect(prev).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(prev);
    expect(within(fan).getByText("첫 번째 말씀이에요")).toBeInTheDocument();
    // 다음 버튼 · 방향키 · 보이는 카드 누르기로 넘긴다
    fireEvent.click(within(fan).getByRole("button", { name: "다음 말씀" }));
    expect(within(fan).getByRole("button", { name: "말씀 2번입니다" })).toHaveAttribute("aria-current", "true");
    fireEvent.keyDown(fan, { key: "End" });
    expect(within(fan).getByRole("button", { name: "다음 말씀" })).toHaveAttribute("aria-disabled", "true");
    fireEvent.keyDown(fan, { key: "ArrowRight" });
    expect(within(fan).getByText("마지막 말씀이에요")).toBeInTheDocument();
    fireEvent.click(within(fan).getByRole("button", { name: "말씀 3번입니다" }));
    expect(within(fan).getByRole("button", { name: "말씀 3번입니다" })).toHaveAttribute("aria-current", "true");
    fireEvent.click(within(fan).getByRole("button", { name: "이 말씀 건네기" }));
    const sheet = await screen.findByRole("dialog", { name: "사진 카드로 건네기" });
    expect(within(sheet).getByRole("img", { name: /말씀 3번입니다/ })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "천성경" })).toBeNull();
  });

  it("이번 달 받은 카드로만 콜라주를 만들고, 기본 최근 4장 · 4장 넘게는 못 고른다", async () => {
    const { BookmarksScreen } = await import("@/features/hoondok/cards/components/bookmarks-screen");
    render(wrap(<BookmarksScreen initialFilter="received" />));
    expect(await screen.findByText("4장을 한 장에 담아 건네요")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "한 장으로 만들기" }));
    const sheet = screen.getByRole("dialog", { name: "이번 달 모은 말씀" });
    const picks = within(sheet).getAllByRole("button", { pressed: true });
    expect(picks).toHaveLength(4);
    const ids = received.slice(0, 4).map((item) => item.card.id);
    expect(within(sheet).getByRole("img", { name: /모은 말씀 4장/ })).toHaveAttribute(
      "src",
      `/c/collage/image?ids=${ids.join(",")}&theme=paper&f=feed`,
    );
    fireEvent.click(within(sheet).getByRole("radio", { name: "짙은 밤" }));
    fireEvent.click(within(sheet).getByRole("button", { name: /말씀 2번입니다/ }));
    expect(within(sheet).getByRole("link", { name: "사진 저장" })).toHaveAttribute(
      "href",
      `/c/collage/image?ids=${[ids[0], ids[2], ids[3]].join(",")}&theme=night&f=feed`,
    );
    fireEvent.click(within(sheet).getByRole("button", { name: /말씀 2번입니다/ }));
    expect(within(sheet).queryByText(/말씀 5번입니다/)).toBeNull();
  });

  it("받은 책갈피 고르기: 모음에 담은 것만 추리고, 담긴 줄에는 '모음에 담음' 표시가 붙는다", async () => {
    const { BookmarksScreen } = await import("@/features/hoondok/cards/components/bookmarks-screen");
    render(wrap(<BookmarksScreen initialFilter="received" />));
    expect(await screen.findByRole("button", { name: /전체\s*5/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByText("모음에 담음")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /모음에 담은 것\s*1/ }));
    expect(screen.getByText("말씀 1번입니다")).toBeInTheDocument();
    expect(screen.queryByText("말씀 3번입니다")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /건넨 것\s*0/ }));
    expect(screen.getByText("아직 건넨 책갈피가 없어요.")).toBeInTheDocument();
  });

  it("이번 달 받은 카드가 콜라주 상한보다 많으면 그 가운데 4장까지 고른다고 알린다", async () => {
    const many = [1, 2, 3, 4, 5, 6].map((n) => ({
      card: card(n),
      received_on: TODAY,
      shared_at: null,
      collection_ids: [],
    }));
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/hoondok/auth/me")) return json({ user: { id: "u1", email: "a@b.c", display_name: "효진" } });
      if (url.includes("/hoondok/me/cards"))
        return json({ items: many, shelves: [{ work_title: "천성경", count: 6 }] });
      return json({ detail: "not found" }, 404);
    });
    const { BookmarksScreen } = await import("@/features/hoondok/cards/components/bookmarks-screen");
    render(wrap(<BookmarksScreen initialFilter="received" />));
    expect(await screen.findByText("이번 달 6장 가운데 4장까지 골라 한 장에 담아요")).toBeInTheDocument();
  });

  it("내 카드 갤러리: 건넨 카드를 마지막 모양 그대로 다시 건네기 시트로 연다", async () => {
    writeCardLook(sharedItem.card.id, { format: "story", bg: "lake", src: "book" });
    const { BookmarksScreen } = await import("@/features/hoondok/cards/components/bookmarks-screen");
    render(wrap(<BookmarksScreen initialFilter="shared" />));
    expect(await screen.findByRole("tab", { name: /내 카드\s*2/ })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(await screen.findByRole("button", { name: /3일에 건넨 카드, 그대로 다시 건네기/ }));
    const sheet = screen.getByRole("dialog", { name: "사진 카드로 건네기" });
    expect(within(sheet).getByRole("img", { name: /건넬 사진 카드/ })).toHaveAttribute(
      "src",
      `/c/${sharedItem.card.id}/image?f=story&bg=lake&src=book`,
    );
  });

  it("내 카드: 훈독 카드와 건넨 책갈피를 최근 순으로 섞고, 훈독 카드는 다짐과 함께 시트로 연다", async () => {
    const { BookmarksScreen } = await import("@/features/hoondok/cards/components/bookmarks-screen");
    render(wrap(<BookmarksScreen initialFilter="shared" />));
    const meditation = await screen.findByRole("button", { name: /훈독 카드, 아직 건네지 않음/ });
    const bookmark = screen.getByRole("button", { name: /3일에 건넨 카드, 그대로 다시 건네기/ });
    // 건넨 책갈피(3일)가 남긴 훈독 카드(2일)보다 앞에 온다
    expect(bookmark.compareDocumentPosition(meditation) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /아직 안 건넨 카드\s*1/ }));
    expect(screen.queryByRole("button", { name: /그대로 다시 건네기/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /훈독 카드, 아직 건네지 않음/ }));
    const sheet = screen.getByRole("dialog", { name: "훈독 카드" });
    expect(within(sheet).getByText(/먼저 웃어 주기/)).toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: /건네기/ })).toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: /모음에 담기/ })).toBeInTheDocument();
  });

  it("목록을 못 불러오면 다시 시도, 건넨 카드가 없으면 빈 갤러리 안내", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/hoondok/auth/me")) return json({ user: { id: "u1", email: "a@b.c", display_name: "효진" } });
      if (url.includes("/meditate/record/cards")) return json({ items: [] });
      if (url.includes("filter=shared")) return json({ items: [], shelves: [] });
      return json({ detail: "down" }, 503);
    });
    const { BookmarksScreen } = await import("@/features/hoondok/cards/components/bookmarks-screen");
    render(wrap(<BookmarksScreen initialFilter="received" />));
    // useMyCards 는 한 번 다시 시도한 뒤 실패를 보인다
    expect(await screen.findByText("책갈피를 불러오지 못했어요", {}, { timeout: 4000 })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: /내 카드/ }));
    expect(await screen.findByText("아직 남은 카드가 없어요")).toBeInTheDocument();
  });
});

describe("받은 사람 화면 (SCR-PWA-025)", () => {
  const OTHER: CardPublic = { ...CARD, id: "22222222-2222-4222-8222-222222222222" };
  function serve(todayCard: CardPublic | null) {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/hoondok/cards/today")) return json({ card: todayCard });
      if (url.includes(`/hoondok/cards/${CARD.id}`)) return json(CARD);
      return json({ detail: "unauthorized" }, 401);
    });
  }
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "1");
    vi.stubGlobal("fetch", fetchMock);
  });

  it("사진 위에 말씀과 출처를 두고 그 아래 꺼내기 안내를 두며, 원문이 열린 책이면 앞뒤 읽기를 보조로 남긴다", async () => {
    serve(OTHER);
    const page = await import("../app/(hoondok)/c/[id]/page");
    render(wrap(await page.default({ params: Promise.resolve({ id: CARD.id }) })));
    const word = screen.getByRole("figure");
    expect(word).toHaveTextContent(CARD.text);
    expect(word).toHaveTextContent(CARD.source_label);
    expect(screen.getByRole("link", { name: "훈독" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("heading", { name: "건네받은 오늘의 한 장" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "원문에서 앞뒤 읽기" })).toHaveAttribute("href", cardWordsHref(CARD));
    expect(screen.getByRole("link", { name: "나도 이번 주 한 장 꺼내기" })).toHaveAttribute("href", "/bookmark");
    expect(screen.getByText("가입하지 않아도 볼 수 있어요")).toBeInTheDocument();
    expect(screen.queryByText("훈독에서 매일 한 장 받기")).toBeNull();
  });

  it("받은 카드가 이 기기 홈의 오늘 카드와 같으면 주 버튼은 훈독 열어 보기(/)", async () => {
    serve(CARD);
    const { ReceivePrimary } = await import("@/features/hoondok/cards/components/receive-primary");
    render(wrap(<ReceivePrimary cardId={CARD.id} isThemeHome={false} />));
    // 판정 전에는 기본 버튼
    expect(screen.getByRole("link", { name: "나도 이번 주 한 장 꺼내기" })).toHaveAttribute("href", "/bookmark");
    // 카드 목록 조회(retry 1)가 실패로 끝나야 오늘 카드로 판정한다 — 기본 1s 대기로는 짧다
    expect(await screen.findByRole("link", { name: "훈독 열어 보기" }, { timeout: 4000 })).toHaveAttribute("href", "/");
  });

  it("오늘 카드를 못 받으면 기본 버튼 그대로", async () => {
    fetchMock.mockImplementation(async () => json({ detail: "down" }, 500));
    const { ReceivePrimary } = await import("@/features/hoondok/cards/components/receive-primary");
    render(wrap(<ReceivePrimary cardId={CARD.id} isThemeHome={false} />));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.getByRole("link", { name: "나도 이번 주 한 장 꺼내기" })).toHaveAttribute("href", "/bookmark");
    expect(screen.queryByRole("link", { name: "훈독 열어 보기" })).toBeNull();
  });
});

describe("플래그 · 화면 레지스트리", () => {
  it("OFF 면 나의 책갈피·받은 사람 화면은 404, 받기 화면은 홈으로", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "");
    const notFound = vi.fn(() => {
      throw new Error("NEXT_NOT_FOUND");
    });
    const redirect = vi.fn(() => {
      throw new Error("NEXT_REDIRECT");
    });
    vi.doMock("next/navigation", () => ({ notFound, redirect, useRouter: () => ({ push }) }));
    const bookmarks = await import("../app/(hoondok)/bookmarks/page");
    await expect(bookmarks.default({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_NOT_FOUND");
    const recipient = await import("../app/(hoondok)/c/[id]/page");
    await expect(recipient.default({ params: Promise.resolve({ id: CARD.id }) })).rejects.toThrow("NEXT_NOT_FOUND");
    const bookmark = await import("../app/(hoondok)/bookmark/page");
    await expect(bookmark.default({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_REDIRECT");
    expect(redirect).toHaveBeenCalledWith("/");
  });

  it("OFF 면 이미지 라우트도 404", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_ENABLED", "1");
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "");
    const { GET } = await import("../app/(hoondok)/c/[id]/image/route");
    const response = await GET(new Request("http://x/hoondok/c/1/image?f=link"), {
      params: Promise.resolve({ id: "1" }),
    });
    expect(response.status).toBe(404);
  });

  it("나의 책갈피는 나의 정원 탭 · 받은 사람 화면은 뒤로 링크 없음", async () => {
    const { screenFor } = await import("@/features/hoondok/screens");
    expect(screenFor("/bookmarks")).toMatchObject({
      title: "나의 책갈피",
      tabId: "garden",
      backHref: "/garden",
    });
    expect(screenFor("/bookmark")).toMatchObject({
      title: "이번 주 책갈피",
      tabId: "today",
      backHref: "/",
    });
    const recipient = screenFor(`/c/${CARD.id}`);
    expect(recipient).toMatchObject({ title: "오늘의 책갈피", tabId: "today" });
    expect(recipient.backHref).toBeUndefined();
  });
});
