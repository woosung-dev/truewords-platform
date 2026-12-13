import { beforeEach, describe, expect, it, vi } from "vitest";

// fetchAPI 는 fetch 를 감싸므로 fetch 를 mock 해 URL·메서드·CSRF 헤더를 본다
const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

let notices: typeof import("@/features/hoondok/notices-api");
let ApiError: typeof import("@/lib/api").ApiError;

beforeEach(async () => {
  vi.clearAllMocks();
  notices = await import("@/features/hoondok/notices-api");
  ({ ApiError } = await import("@/lib/api"));
});

function jsonResponse(data: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ "content-type": "application/json" }),
    json: () => Promise.resolve(data),
    text: () => Promise.resolve(JSON.stringify(data)),
  };
}

describe("noticesAPI (API-HD-080~082)", () => {
  it("list 는 GET + page·page_size, status·category 는 있을 때만", async () => {
    mockFetch.mockResolvedValue(jsonResponse({ items: [], total: 0, page: 1, page_size: 50 }));
    await notices.noticesAPI.list(null, null, 1);
    const all = new URL(mockFetch.mock.calls[0][0], "http://x");
    expect(all.pathname).toMatch(/\/admin\/hoondok\/notices$/);
    expect(all.searchParams.get("page_size")).toBe("50");
    expect(all.searchParams.has("status")).toBe(false);
    expect(all.searchParams.has("category")).toBe(false);

    await notices.noticesAPI.list("published", "cat-1", 2);
    const filtered = new URL(mockFetch.mock.calls[1][0], "http://x");
    expect(filtered.searchParams.get("status")).toBe("published");
    expect(filtered.searchParams.get("category")).toBe("cat-1");
    expect(filtered.searchParams.get("page")).toBe("2");
  });

  it("쓰기는 메서드·경로·CSRF 헤더가 맞다", async () => {
    mockFetch.mockResolvedValue(jsonResponse({ id: "n1" }));
    await notices.noticesAPI.create({ title: "t", body: "b", status: "draft" });
    await notices.noticesAPI.update("n1", { category_id: null });
    await notices.noticesAPI.createCategory("행사");
    await notices.noticesAPI.updateCategory("c1", { position: 2 });
    const calls = mockFetch.mock.calls.map(([url, options]) => [
      new URL(url, "http://x").pathname.replace(/^.*\/admin/, "/admin"),
      options.method,
      new Headers(options.headers).get("X-Requested-With"),
    ]);
    expect(calls).toEqual([
      ["/admin/hoondok/notices", "POST", "XMLHttpRequest"],
      ["/admin/hoondok/notices/n1", "PATCH", "XMLHttpRequest"],
      ["/admin/hoondok/notice-categories", "POST", "XMLHttpRequest"],
      ["/admin/hoondok/notice-categories/c1", "PATCH", "XMLHttpRequest"],
    ]);
    expect(JSON.parse(mockFetch.mock.calls[1][1].body)).toEqual({ category_id: null });
  });

  it("삭제는 DELETE", async () => {
    mockFetch.mockResolvedValue({ ok: true, status: 204, headers: new Headers(), text: () => Promise.resolve("") });
    await notices.noticesAPI.remove("n1");
    await notices.noticesAPI.deleteCategory("c1");
    expect(mockFetch.mock.calls[0][0]).toMatch(/\/admin\/hoondok\/notices\/n1$/);
    expect(mockFetch.mock.calls[1][0]).toMatch(/\/admin\/hoondok\/notice-categories\/c1$/);
    expect(mockFetch.mock.calls.every(([, o]) => o.method === "DELETE")).toBe(true);
  });
});

describe("도움 함수", () => {
  it("409 는 같은 이름 문구", () => {
    expect(notices.categoryMutationErrorMessage(new ApiError(409, { message: "dup" }), "x")).toBe(
      "같은 이름의 분류가 있어요",
    );
    expect(notices.categoryMutationErrorMessage(new Error("boom"), "실패")).toBe("실패");
  });

  it("kstDateOf 는 UTC 시각을 KST 날짜로 옮긴다", () => {
    expect(notices.kstDateOf("2026-12-28T16:00:00Z")).toBe("2026-12-29");
    expect(notices.kstDateOf("2026-12-28T14:59:00")).toBe("2026-12-28"); // 시간대 없으면 UTC
    expect(notices.kstDateOf(null)).toBe("");
  });
});
