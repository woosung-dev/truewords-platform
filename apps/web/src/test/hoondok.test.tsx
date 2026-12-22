import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.restoreAllMocks();
});

describe("훈독 기능 플래그", () => {
  it("OFF(기본) 이면 / 레이아웃이 notFound 를 호출한다", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_ENABLED", "");
    vi.resetModules();
    const notFound = vi.fn(() => {
      throw new Error("NEXT_NOT_FOUND");
    });
    vi.doMock("next/navigation", () => ({ notFound, usePathname: () => "/" }));
    const { default: Layout } = await import("../app/(hoondok)/layout");
    await expect(Layout({ children: null })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalledOnce();
  });

  it("ON 이면 [data-app=hoondok] 스코프 래퍼로 감싼다", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_ENABLED", "1");
    vi.resetModules();
    vi.doMock("next/navigation", () => ({
      notFound: vi.fn(),
      usePathname: () => "/ask",
      useRouter: () => ({ push: vi.fn() }),
      useSearchParams: () => new URLSearchParams(),
    }));
    vi.doMock("next/headers", () => ({ headers: async () => new Headers() }));
    const { default: Layout } = await import("../app/(hoondok)/layout");
    // 계정 설정 동기화가 React Query 를 쓴다 — 실제 앱에서는 루트 layout 의 Provider 가 감싼다
    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>{await Layout({ children: <p>본문</p> })}</QueryClientProvider>,
    );
    expect(container.querySelector('.hd-app[data-app="hoondok"]')).not.toBeNull();
    expect(screen.getByRole("navigation", { name: "주 메뉴" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "부엉이 도우미 열기" })).toBeInTheDocument();
  });

  it("훈독 경로 헤더: noindex 전체 · 폰트 immutable · sw.js·manifest no-cache · 은퇴 sw.js Service-Worker-Allowed", async () => {
    const { default: config } = await import("../../next.config");
    const headers = (await config.headers?.()) ?? [];
    const bySource = new Map(
      headers.map((h) => [h.source, Object.fromEntries(h.headers.map((x) => [x.key, x.value]))] as const),
    );
    // 웹 루트가 훈독이라(DEC-PWA-026) 색인 금지는 모든 경로에 붙는다
    // 프레임 금지도 모든 경로(보안 점검 web-missing-frame-protection-samesite-none)
    expect(bySource.get("/:path*")).toEqual({
      "X-Robots-Tag": "noindex, nofollow",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": "frame-ancestors 'none'",
    });
    expect(bySource.get("/hoondok/fonts/:path*")).toEqual({ "Cache-Control": "public, max-age=31536000, immutable" });
    expect(bySource.get("/sw.js")).toEqual({ "Cache-Control": "no-cache, must-revalidate" });
    // 예전 scope(/hoondok) 등록이 은퇴 스크립트로 업데이트되려면 같은 scope 허용이 남아 있어야 한다
    expect(bySource.get("/hoondok/sw.js")).toEqual({
      "Cache-Control": "no-cache, must-revalidate",
      "Service-Worker-Allowed": "/hoondok",
    });
    expect(bySource.get("/hoondok/manifest.webmanifest")).toEqual({ "Cache-Control": "no-cache, must-revalidate" });
  });
});

describe("훈독 탭 정의", () => {
  it("4탭 · href 유일 · 오늘 훈독·AI 질문·나의 정원 활성", async () => {
    const { HOONDOK_TABS, activeTabId } = await import("../features/hoondok/tabs");
    expect(HOONDOK_TABS).toHaveLength(4);
    expect(new Set(HOONDOK_TABS.map((t) => t.href)).size).toBe(4);
    expect(HOONDOK_TABS.map((t) => t.label)).toEqual(["오늘 훈독", "AI 질문", "말씀", "나의 정원"]);
    expect(activeTabId("/read")).toBe("today");
    expect(HOONDOK_TABS.filter((t) => !t.isDisabled).map((t) => t.id)).toEqual(["today", "ask", "library", "garden"]);
  });
});

describe("404 화면", () => {
  it("한국어 안내와 홈 링크를 훈독 스코프 안에 그린다", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_ENABLED", "1");
    const { default: NotFound } = await import("../app/not-found");
    const { container } = render(<NotFound />);
    expect(screen.getByRole("heading", { name: "찾는 화면이 없어요" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "홈으로" })).toHaveAttribute("href", "/");
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByText("독립 운영 베타")).toBeInTheDocument();
    expect(container.querySelector('.hd-app[data-app="hoondok"]')).not.toBeNull();
    expect(container).not.toHaveTextContent("could not be found");
  });

  it("플래그 OFF 면 홈도 404 라 이동 링크를 두지 않는다", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_ENABLED", "");
    const { default: NotFound } = await import("../app/not-found");
    render(<NotFound />);
    expect(screen.getByRole("heading", { name: "찾는 화면이 없어요" })).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });
});

describe("훈독 컴포넌트", () => {
  it("권위 배지는 숫자 + 한국어 라벨, R 은 점선", async () => {
    const { AuthorityBadge } = await import("../components/hoondok");
    const { container } = render(
      <>
        <AuthorityBadge grade="O1" />
        <AuthorityBadge grade="R" />
      </>,
    );
    expect(screen.getByText("O1 공식 원문")).toHaveClass("badge--rank");
    expect(screen.getByText("권리 확인 중")).toHaveClass("badge--dashed");
    expect(container.querySelector("[aria-hidden]")).toBeNull();
  });

  it("미션 카드는 링크와 체크 버튼이 형제이고, 준비 중이면 둘 다 비활성", async () => {
    vi.doMock("next/navigation", () => ({ notFound: vi.fn(), usePathname: () => "/" }));
    const { MissionCard } = await import("../components/hoondok");
    const { BookOpenText } = await import("lucide-react");
    render(
      <>
        <MissionCard kind="훈독하기 · 3분" title="A" meta="m" icon={BookOpenText} href="/read" onToggle={() => {}} />
        <MissionCard kind="기도하기 · 1분" title="B" meta="m" icon={BookOpenText} isDisabled />
      </>,
    );
    const link = screen.getByRole("link", { name: /훈독하기/ });
    expect(link).toHaveAttribute("href", "/read");
    expect(link.querySelector("button")).toBeNull();
    expect(screen.getByRole("button", { name: "훈독하기 · 3분 완료" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "기도하기 · 1분 완료" })).toBeDisabled();
    expect(screen.queryByRole("link", { name: /기도하기/ })).toBeNull();
  });

  it("말씀 카드는 편성 없음 상태에서 대체 본문을 만들지 않는다 (AC-016-04)", async () => {
    const { MalssumCard } = await import("../components/hoondok");
    render(<MalssumCard status="none" />);
    expect(screen.getByRole("status")).toHaveTextContent("오늘은 정해진 말씀이 없어요");
    expect(document.querySelector(".scripture")).toBeNull();
  });

  it('출처 줄은 모르는 화자·날짜·판본을 "확인되지 않음" 으로 채우지 않고 그 칸을 뺀다', async () => {
    const { SourceLine } = await import("../components/hoondok");
    const { container } = render(
      <SourceLine
        reading={
          {
            speaker: "확인되지 않음",
            spoken_on: null,
            work_title: "천성경",
            edition: "",
            authority_grade: "O1",
            review_status: "approved",
          } as unknown as import("../features/hoondok/today").TodayReading
        }
      />,
    );
    const parts = [...container.querySelectorAll(".src__part")].map((part) => part.textContent);
    expect(parts).toEqual(["천성경"]);
    expect(container).not.toHaveTextContent("확인되지 않음");
  });

  it("말씀 카드는 미확인 검수 상태 배지를 그리지 않고 아는 등급만 보이며, 문단 안 줄바꿈은 화면에서만 공백으로 잇는다", async () => {
    const { MalssumCard } = await import("../components/hoondok");
    const body = "아버지 앞에\n다시 봉헌할 수 있는 목적\n을 위해 살아요.\n\n둘째 문단이에요.";
    const reading = {
      id: "r1",
      title: "제목",
      body,
      speaker: "문선명",
      spoken_on: null,
      work_title: "천성경",
      edition: null,
      authority_grade: "O1",
      review_status: "unverified",
    } as unknown as import("../features/hoondok/today").TodayReading;
    const { container } = render(<MalssumCard status="available" reading={reading} isFull />);
    expect(screen.getByText("O1 공식 원문")).toBeInTheDocument();
    expect(container).not.toHaveTextContent("확인되지 않음");
    expect(container.querySelectorAll(".badge--dashed")).toHaveLength(0);
    expect(container.querySelector(".scripture")?.textContent).toBe(
      "아버지 앞에 다시 봉헌할 수 있는 목적 을 위해 살아요.\n\n둘째 문단이에요.",
    );
    // 원본 값은 바꾸지 않는다
    expect(reading.body).toBe(body);
  });

  it("joinSoftLineBreaks: 한 줄 바꿈은 공백 하나, 빈 줄(여러 줄·공백 섞임)은 문단 나눔 하나, CRLF 도 같다", async () => {
    const { joinSoftLineBreaks } = await import("../features/hoondok/scripture-text");
    expect(joinSoftLineBreaks("가\n나")).toBe("가 나");
    expect(joinSoftLineBreaks("가  \n  나")).toBe("가 나");
    expect(joinSoftLineBreaks("가\r\n나\r\n\r\n다")).toBe("가 나\n\n다");
    expect(joinSoftLineBreaks("가\n \n\n\n나\n다")).toBe("가\n\n나 다");
    expect(joinSoftLineBreaks("\n가\n")).toBe("가");
    expect(joinSoftLineBreaks("줄바꿈 없음")).toBe("줄바꿈 없음");
  });

  it("KST 날짜 계산은 UTC 20:00(KST 05시)부터 다음 날로 본다", async () => {
    const { formatKstDate } = await import("../features/hoondok/today");
    const { iso, weekday } = formatKstDate(new Date("2026-09-16T20:00:00Z"));
    expect(iso).toBe("2026-09-17");
    expect(weekday).toBe(4); // 2026-09-17 목
    expect(formatKstDate(new Date("2026-09-16T19:59:59Z")).iso).toBe("2026-09-16");
  });
});

// hoondok.css 원문 검사 — 브라우저에서만 드러나는 두 결함의 회귀를 막는다.
describe("훈독 CSS 원문", () => {
  const HOONDOK_CSS = readFileSync(path.resolve(__dirname, "../app/hoondok.css"), "utf8");

  it("미션 제목은 .ql-q 와 같이 두 줄에서 자른다", () => {
    const rule = HOONDOK_CSS.match(/\.mission__title\s*\{([^}]*)\}/)?.[1];
    expect(rule).toBeDefined();
    expect(rule).toMatch(/display:\s*-webkit-box;/);
    expect(rule).toMatch(/-webkit-box-orient:\s*vertical;/);
    expect(rule).toMatch(/-webkit-line-clamp:\s*2;/);
    expect(rule).toMatch(/overflow:\s*hidden;/);
  });
});

// reduced-motion 에서도 유지되는 스피너 (DES-PWA-003 §1.5).
// globals.css 의 `@layer base` 안에 `* { animation-duration: 0.01ms !important;
// animation-iteration-count: 1 !important }` 가 있고, 캐스케이드 레이어에서 !important 는
// 우선순위가 뒤집혀 레이어 안이 레이어 밖을 이긴다. 되살림 규칙이 레이어 밖으로 나가는 순간
// 스피너는 다시 0.01ms × 1회 로 멈춘다 — import 순서로는 되돌릴 수 없다.
describe("reduced-motion 스피너 되살림", () => {
  const WEB_ROOT = path.resolve(__dirname, "../..");
  const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

  /** index 를 감싸는 최상위 `@layer <name>` 의 이름. 레이어 밖이면 null. 주석은 걷어낸 뒤 넘긴다. */
  function enclosingLayer(css: string, index: number) {
    for (const match of css.matchAll(/@layer\s+([\w-]+)\s*\{/g)) {
      const start = match.index;
      let depth = 1;
      let i = start + match[0].length;
      while (i < css.length && depth > 0) {
        if (css[i] === "{") depth += 1;
        else if (css[i] === "}") depth -= 1;
        i += 1;
      }
      if (index > start && index < i) return match[1];
    }
    return null;
  }

  it.each([
    ["src/app/hoondok.css", ".btn__spinner"],
    ["src/app/_hoondok/ask.css", ".ask-spinner"],
  ])("%s 의 %s 되살림은 @layer base 안 · 스코프 아래에 있다", (file, selector) => {
    const css = stripComments(readFileSync(path.join(WEB_ROOT, file), "utf8"));
    const nesting = new RegExp(
      [
        "@layer\\s+base\\s*\\{",
        "\\s*\\.hd-app\\s*\\{",
        "\\s*@media\\s*\\(prefers-reduced-motion:\\s*reduce\\)\\s*\\{",
        `\\s*${selector.replace(".", "\\.")}\\s*\\{`,
        "\\s*animation:\\s*hoondok-spin\\s+1\\.2s\\s+linear\\s+infinite\\s*!important;",
      ].join(""),
    );
    expect(css).toMatch(nesting);

    // 되살림은 파일당 하나뿐이고, 그 하나가 base 레이어 안에 있어야 한다.
    const revivals = [...css.matchAll(/animation:\s*hoondok-spin[^;]*!important/g)];
    expect(revivals).toHaveLength(1);
    expect(enclosingLayer(css, revivals[0].index)).toBe("base");
  });

  it("훈독 CSS 는 data-app 값에 기대지 않는다 (Clarity 엄격 가림이 data-* 값을 지워 녹화 화면이 깨진다)", () => {
    const dir = path.join(WEB_ROOT, "src/app/_hoondok");
    const files = [path.join(WEB_ROOT, "src/app/hoondok.css"), ...readdirSync(dir).map((name) => path.join(dir, name))];
    const offenders = files.filter((file) => file.endsWith(".css") && readFileSync(file, "utf8").includes("[data-app"));
    expect(offenders).toEqual([]);
  });

  it("globals.css 의 reduced-motion 포괄 규칙이 @layer base 안에 있다 (되살림을 레이어에 둔 이유)", () => {
    const css = stripComments(readFileSync(path.join(WEB_ROOT, "src/app/globals.css"), "utf8"));
    const index = css.indexOf("animation-iteration-count: 1 !important");
    expect(index).toBeGreaterThan(-1);
    expect(enclosingLayer(css, index)).toBe("base");
  });
});
