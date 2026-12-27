// 원문 구절 사진(SCR-PWA-009 보내기 → /words-image). 주소에는 글이 없고 라우트가 원문 API(API-HD-016)에서 다시 잘라 그린다.
// 권리(허용 밖 권 = 원문 API 404)와 구간 검증을 본다. 성공은 상태·헤더만 보고 그림(Satori)은 그리지 않는다.
import type { HighlightItem, WordsResponse } from "@truewords/api-client-ts/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { itemRange } from "@/features/hoondok/library/highlight-range";
import {
  cutPhrase,
  PHRASE_MAX,
  parsePhraseQuery,
  phraseImagePath,
  phraseSourceLabel,
} from "@/features/hoondok/library/phrase-image";

// 그림은 그리지 않는다. 응답 헤더만 next/og 와 같게 돌려준다
vi.mock("next/og", () => ({
  ImageResponse: class extends Response {
    constructor(_element: unknown, options: { headers: Record<string, string> }) {
      super("png", { headers: { "content-type": "image/png", ...options.headers } });
    }
  },
}));

const VOLUME = "말씀선집/001권";
const CHUNKS = [
  { chunk_id: "c4", chunk_index: 4, text: "", display_text: "하나님은 사랑이시다.\n\n참사랑은 위하여 사는 것이다." },
  { chunk_id: "c5", chunk_index: 5, text: "", display_text: "둘째 단락의 본문" },
  { chunk_id: "c6", chunk_index: 6, text: "", display_text: "가".repeat(300) },
];
const DOC: WordsResponse = {
  volume: VOLUME,
  work_title: "말씀선집 001권",
  authority_grade: "O1",
  page: 2,
  page_size: 3,
  total_chunks: 10,
  total_pages: 4,
  chunks: CHUNKS,
  body: "",
};
const LOOK = { format: "feed", bg: "lake", src: "full" } as const;
const REF = { volume: VOLUME, page: 2, startChunkIndex: 4, startOffset: 0, endChunkIndex: 5, endOffset: 2 };

describe("구절 자르기·주소", () => {
  it("여러 단락에 걸친 구절은 공백 한 칸으로 잇고, 출처는 단락 번호(1부터) 범위다", () => {
    expect(cutPhrase(CHUNKS, { ...REF, startOffset: 12 })).toEqual({
      ok: true,
      text: "참사랑은 위하여 사는 것이다. 둘째",
    });
    expect(phraseSourceLabel(DOC, REF)).toBe("말씀선집 001권 · 5~6단락");
    expect(phraseSourceLabel(DOC, { startChunkIndex: 4, endChunkIndex: 4 })).toBe("말씀선집 001권 · 5단락");
  });

  it("빠진 단락·뒤집힌 구간·본문 밖 오프셋·빈 구절은 range, 상한을 넘으면 too-long", () => {
    const bad = { reason: "range", ok: false };
    expect(cutPhrase(CHUNKS, { ...REF, endChunkIndex: 7 })).toEqual(bad);
    expect(cutPhrase(CHUNKS, { ...REF, startChunkIndex: 3 })).toEqual(bad);
    expect(cutPhrase(CHUNKS, { ...REF, startChunkIndex: 5, endChunkIndex: 4 })).toEqual(bad);
    expect(cutPhrase(CHUNKS, { ...REF, startChunkIndex: 5, startOffset: 4, endOffset: 4 })).toEqual(bad);
    expect(cutPhrase(CHUNKS, { ...REF, endOffset: 99 })).toEqual(bad);
    expect(cutPhrase(CHUNKS, { ...REF, startChunkIndex: 4, startOffset: 11, endChunkIndex: 4, endOffset: 13 })).toEqual(
      bad,
    );
    const at = (end: number) => ({ ...REF, startChunkIndex: 6, startOffset: 0, endChunkIndex: 6, endOffset: end });
    expect(cutPhrase(CHUNKS, at(PHRASE_MAX))).toMatchObject({ ok: true });
    expect(cutPhrase(CHUNKS, at(PHRASE_MAX + 1))).toEqual({ ok: false, reason: "too-long" });
  });

  it("이미지 주소는 글 없이 위치만 싣고, 읽을 때는 허용 목록 밖 값을 기본값으로 바꾸지 않고 거절한다", () => {
    const path = phraseImagePath(REF, LOOK);
    expect(path).not.toContain(encodeURIComponent("하나님"));
    const params = new URL(path, "http://x").searchParams;
    expect(parsePhraseQuery(params)).toEqual({ ...REF, ...LOOK });
    const broken = (key: string, value: string | null) => {
      const next = new URLSearchParams(params);
      if (value === null) next.delete(key);
      else next.set(key, value);
      return parsePhraseQuery(next);
    };
    expect(broken("v", null)).toBeNull();
    expect(broken("v", "a".repeat(301))).toBeNull();
    expect(broken("p", "0")).toBeNull();
    expect(broken("s", "4")).toBeNull();
    expect(broken("e", "-1:2")).toBeNull();
    expect(broken("f", "link")).toBeNull();
    expect(broken("bg", "night")).toBeNull();
    expect(broken("src", null)).toBeNull();
  });

  it("칠한 구절은 오프셋이 어긋나면 인용을 다시 찾아 구간을 만들고, 못 찾으면 null", () => {
    const item = {
      id: "h1",
      volume: VOLUME,
      chunk_id: "c5",
      start_chunk_index: 5,
      start_offset: 0,
      end_chunk_index: 5,
      end_offset: 2,
      quote: "단락",
    } as HighlightItem;
    expect(itemRange(item, CHUNKS)).toMatchObject({ chunkId: "c5", startOffset: 3, endOffset: 5, quote: "단락" });
    expect(itemRange({ ...item, quote: "없는 말" }, CHUNKS)).toBeNull();
    expect(itemRange({ ...item, start_chunk_index: 1, end_chunk_index: 1 }, CHUNKS)).toBeNull();
  });
});

describe("/words-image 라우트", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const nativeFetch = globalThis.fetch;
  function stubApi(status: number, body: unknown = DOC) {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
    );
    // next/og의 인라인 WASM은 실제 데이터로 읽고 원문 API만 모의한다.
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.startsWith("data:")) return nativeFetch(input, init);
      return fetchMock(input, init);
    });
    return fetchMock;
  }
  async function get(ref: Partial<typeof REF> = {}, init?: RequestInit) {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_ENABLED", "1");
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "1");
    const { GET } = await import("../app/(hoondok)/words-image/route");
    return GET(new Request(`http://x${phraseImagePath({ ...REF, ...ref }, LOOK)}`, init));
  }

  it("원문이 허용되지 않은 권(원문 API 404)은 404 이고, 원문은 화면이 본 구간 번호로 IP 를 넘겨 다시 읽는다", async () => {
    const fetchMock = stubApi(404, { message: "not found" });
    const response = await get({}, { headers: { "cf-connecting-ip": "1.2.3.4", cookie: "hoondok_token=secret" } });
    expect(response.status).toBe(404);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(new RegExp(`/hoondok/words/${encodeURIComponent(VOLUME)}\\?page=2$`));
    const headers = new Headers(init.headers);
    expect(headers.get("cf-connecting-ip")).toBe("1.2.3.4");
    expect(headers.get("cookie")).toBeNull();
  });

  it("허용된 권의 맞는 구간은 200 PNG 이고, 캐시는 브라우저에만 짧게 둔다", async () => {
    stubApi(200);
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toBe("private, max-age=300");
  });

  it("구간이 본문과 맞지 않으면 400, 사진 상한을 넘으면 422 — 원문 요청 제한은 429, 그 밖의 실패는 502", async () => {
    stubApi(200);
    expect((await get({ endChunkIndex: 9 })).status).toBe(400);
    expect((await get({ startChunkIndex: 6, endChunkIndex: 6, endOffset: PHRASE_MAX + 1 })).status).toBe(422);
    stubApi(429, { message: "slow down" });
    expect((await get()).status).toBe(429);
    stubApi(500, { message: "boom" });
    expect((await get()).status).toBe(502);
  });

  it("주소 꼴이 틀리면 원문을 부르지 않고 400, 카드 플래그가 꺼지면 404", async () => {
    const fetchMock = stubApi(200);
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_ENABLED", "1");
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "1");
    const { GET } = await import("../app/(hoondok)/words-image/route");
    expect((await GET(new Request(`http://x/words-image?v=${VOLUME}&p=1`))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "");
    expect((await GET(new Request(`http://x${phraseImagePath(REF, LOOK)}`))).status).toBe(404);
  });
});
