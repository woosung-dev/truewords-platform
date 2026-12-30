import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { ApiError } from "@truewords/api-client-ts";
import type { AiDailyToday, MeditationRecordInput } from "@truewords/api-client-ts/types";
import { type ReactNode, StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/meditate",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/features/hoondok/api-client", () => ({ hoondokRequest: vi.fn() }));

import HoondokMeditatePage from "@/app/(hoondok)/meditate/page";
import { hoondokRequest } from "@/features/hoondok/api-client";
import { HomeHoondok } from "@/features/hoondok/meditate/components/home-hoondok";
import { MeditateFlow } from "@/features/hoondok/meditate/components/meditate-flow";
import { canHandOffToday, parseGuestDraft } from "@/features/hoondok/meditate/guest-draft";
import {
  finish,
  freshProgress,
  isHoondokDone,
  type Progress,
  parseProgress,
} from "@/features/hoondok/meditate/progress";
import { excerptOf, rangeLabel, wordHeadLabel, wordLocLabel } from "@/features/hoondok/meditate/text";
import { TYPING_DELAY_MS } from "@/features/hoondok/meditate/use-meditate-record";
import { HoondokPrefsSync } from "@/features/hoondok/prefs/prefs-sync";
import { meditationCardsKey } from "@/features/hoondok/query-keys";
import { formatKstDate, weekStartOf } from "@/features/hoondok/today";
import { claimDeviceForUser, OWNER_KEY } from "@/features/identity/device-owner";
import { useLogout } from "@/features/identity/use-logout";

// 네 단계 훈독 — 로그인하면 계정 기록(API-HD-094)이 원본, 비로그인 진행은 탭 임시본(sessionStorage)만, 간직하기 버튼(마침 시트·마친 화면)으로 시작한 로그인일 때만 넘긴다.
const CONTENT: AiDailyToday = {
  id: "c1",
  open_date: "2026-12-02",
  location_label: "천성경 1권 1장 1절",
  paragraph_from: 1,
  paragraph_to: 2,
  source_paragraphs: ["1 하나님은 사랑이시다. 사랑은 주는 것이다. (1-1, 59.01.01)", "2 참사랑은 위하여 사는 것이다."],
  images: [
    {
      id: "i2",
      placement: "s2",
      sort_order: 0,
      url: "/api/backend/img/2",
      width: 10,
      height: 10,
      kind: "scene",
      caption: "발견 그림",
    },
    {
      id: "i3",
      placement: "s3",
      sort_order: 0,
      url: "/api/backend/img/3",
      width: 10,
      height: 10,
      kind: "scene",
      caption: "적용 그림",
    },
  ],
  content: {
    title: "사랑은 주는 것",
    opening: "오늘은 주는 사랑을 생각해요.",
    key_paragraph: 1,
    key_sentence: "사랑은 주는 것이다.",
    discover_explanation: "해설 본문",
    discover_question: "하나님이 바라시는 것은?",
    discover_options: ["주는 사랑", "받는 사랑", "모르겠다"],
    apply_explanation: "적용 본문",
    apply_missions: ["전화하기", "편지 쓰기", "안아 주기"],
    prayer: "하늘부모님, 감사합니다.",
  },
} as AiDailyToday;

const USER_ID = "11111111-1111-4111-8111-111111111111";
const DRAFT_KEY = "hoondok:guest:meditate";
// 간직하기 버튼(마침 시트·마친 화면)이 남기는 표시 — 있을 때만 로그인 뒤 임시본을 계정으로 넘긴다
const KEEP_KEY = "hoondok:guest:meditate-keep";
const LEGACY_KEY = `hoondok:meditate:v2:${CONTENT.open_date}:${CONTENT.id}`;
const OUTBOX_KEY = "hoondok:outbox:meditate";

type Routes = Record<string, unknown>;

/** "METHOD 경로" 별 응답. 함수면 보낸 본문으로 부르고, Error 면 던진다 */
function mockApi(routes: Routes) {
  vi.mocked(hoondokRequest).mockImplementation(async (path: string, init?: RequestInit) => {
    const key = `${(init?.method ?? "GET").toUpperCase()} ${path}`;
    if (!(key in routes)) throw new ApiError(404, "없음");
    const value = routes[key];
    const result = typeof value === "function" ? value(init?.body ? JSON.parse(String(init.body)) : undefined) : value;
    if (result instanceof Error) throw result;
    return result;
  });
}

const savedFrom = (body: MeditationRecordInput, kept = false) => ({
  record: {
    content_id: body.content_id,
    open_date: CONTENT.open_date,
    progress: body.progress,
    finished_at: body.progress.finished ? "2026-12-02T01:00:00Z" : null,
    updated_at: "2026-12-02T01:00:00Z",
  },
  kept_existing: kept,
  completion_recorded: body.progress.finished === true,
});

const GUEST: Routes = {
  "GET /hoondok/auth/me": new ApiError(401, "로그인 필요"),
  "GET /hoondok/ai-daily/today": CONTENT,
};
const signedIn = (extra: Routes = {}): Routes => ({
  "GET /hoondok/auth/me": { user: { id: USER_ID, email: "a@b.c", display_name: "효진" } },
  "GET /hoondok/ai-daily/today": CONTENT,
  "GET /hoondok/me/meditate/record": { record: null },
  "PUT /hoondok/me/meditate/record": (body: MeditationRecordInput) => savedFrom(body),
  ...extra,
});

const recordOf = (progress: Partial<Progress>) => ({
  record: {
    content_id: CONTENT.id,
    open_date: CONTENT.open_date,
    progress: { ...freshProgress(), ...progress },
    finished_at: null,
    updated_at: "2026-12-02T00:00:00Z",
  },
});

const puts = () =>
  vi
    .mocked(hoondokRequest)
    .mock.calls.filter(([path, init]) => path === "/hoondok/me/meditate/record" && init?.method === "PUT")
    .map(([, init]) => JSON.parse(String(init?.body)) as MeditationRecordInput);
const missionCalls = () => vi.mocked(hoondokRequest).mock.calls.filter(([path]) => String(path).includes("/missions/"));

function wrap(children: ReactNode, isStrict = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return isStrict ? <StrictMode>{tree}</StrictMode> : tree;
}

function seedDraft(partial: Partial<Progress>, extra: { open_date?: string; saved_at?: number } = {}) {
  sessionStorage.setItem(
    DRAFT_KEY,
    JSON.stringify({
      content_id: CONTENT.id,
      open_date: extra.open_date ?? CONTENT.open_date,
      progress: { ...freshProgress(), ...partial },
      saved_at: extra.saved_at ?? Date.now(),
    }),
  );
}
const draftProgress = () => {
  const raw = sessionStorage.getItem(DRAFT_KEY);
  return raw ? parseProgress(JSON.stringify(JSON.parse(raw).progress)) : null;
};

/** 짧게 하기로 새김 → 기도(기도했어요) → 마치기까지 */
async function finishShort() {
  fireEvent.click(await screen.findByRole("button", { name: /짧게 하기/ }));
  fireEvent.click(screen.getByRole("button", { name: "다음 · 기도" }));
  fireEvent.click(screen.getByRole("button", { name: "기도했어요" }));
  fireEvent.click(screen.getByRole("button", { name: "훈독 마치기" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
});

describe("훈독 완료 조건 (새김 + 기도, 서버 record_service 와 같다)", () => {
  const base = { ...freshProgress(), at: 4 as const };
  it("새김을 했고(건너뜀 아님) 기도했으면 마친다", () => {
    const done = finish({ ...base, completed: [1], skipped: [2, 3], prayed: true });
    expect(done.finished).toBe(true);
    expect(done.completed).toContain(4);
    expect(isHoondokDone(done)).toBe(true);
  });
  it("기도하지 않았으면 마치지 않고 기도 단계에 머문다", () => {
    const next = finish({ ...base, completed: [1, 2, 3], prayed: false });
    expect(next).toMatchObject({ finished: false, at: 4 });
    expect(next.completed).not.toContain(4);
  });
  it("새김을 건너뛰었으면 기도했어도 마치지 않고 새김으로 돌아간다", () => {
    const next = finish({ ...base, completed: [2, 3], skipped: [1], prayed: true });
    expect(next).toMatchObject({ finished: false, at: 1 });
  });
});

describe("홈 오늘의 훈독 판 (SCR-PWA-043)", () => {
  /** 판 안의 채운 버튼(btn-primary) 수 */
  const filledButtons = (container: HTMLElement) => container.querySelectorAll(".hd-home .btn-primary").length;

  it("오늘 공개분이 없으면(null) 그리지 않는다", async () => {
    mockApi({ ...GUEST, "GET /hoondok/ai-daily/today": null });
    const { container } = render(wrap(<HomeHoondok />));
    await waitFor(() => expect(hoondokRequest).toHaveBeenCalledWith("/hoondok/ai-daily/today", expect.anything()));
    expect(container).toBeEmptyDOMElement();
  });

  it("네트워크 오류면 오늘 말씀 오류 안내를 보여준다", async () => {
    mockApi({ ...GUEST, "GET /hoondok/ai-daily/today": new TypeError("Failed to fetch") });
    const { container } = render(wrap(<HomeHoondok />));
    await waitFor(() => expect(hoondokRequest).toHaveBeenCalledWith("/hoondok/ai-daily/today", expect.anything()));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "오늘의 말씀을 불러오지 못했어요. 연결을 확인해 주세요.",
    );
    expect(container.querySelector(".hd-home")).toHaveAttribute("role", "alert");
  });

  it("시작 전에는 시간만 전환하고 선택한 과정으로 시작한다", async () => {
    mockApi(GUEST);
    const { container } = render(wrap(<HomeHoondok />));
    expect(await screen.findByRole("heading", { name: "사랑은 주는 것" })).toBeInTheDocument();
    expect(container.querySelector(".hd-home__open")).toHaveTextContent("오늘은 주는 사랑을 생각해요.");
    expect(container.querySelector(".hd-home__line")).toHaveTextContent("네 단계 약 7분");
    expect(screen.getByRole("link", { name: "훈독 시작하기" })).toHaveAttribute("href", "/meditate");
    const short = screen.getByRole("button", { name: "3분 훈독" });
    fireEvent.click(short);
    expect(short).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelector(".hd-home__line")).toHaveTextContent("두 단계 약 3분");
    expect(screen.getByRole("link", { name: "짧게 시작하기" })).toHaveAttribute("href", "/meditate?short=1");
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "7분 훈독" }));
    expect(screen.getByRole("link", { name: "훈독 시작하기" })).toHaveAttribute("href", "/meditate");
    expect(filledButtons(container)).toBe(1);
  });
  it("본문 제목을 먼저 읽고 책 이름은 구간과 함께 표시한다", async () => {
    mockApi({ ...GUEST, "GET /hoondok/ai-daily/today": { ...CONTENT, work_title: "천성경", source_paragraphs: [] } });
    const { container } = render(wrap(<HomeHoondok />));
    expect(await screen.findByRole("heading", { name: "사랑은 주는 것" })).toBeInTheDocument();
    expect(container.querySelector(".hd-home__line")).toHaveTextContent("천성경");
  });

  it("비로그인 진행 중: 탭 임시본의 단계를 보이고 채운 버튼 '이어 하기' 하나", async () => {
    mockApi(GUEST);
    seedDraft({ at: 3, completed: [1, 2] });
    const { container } = render(wrap(<HomeHoondok />));
    expect(await screen.findByRole("link", { name: "이어 하기" })).toHaveAttribute("href", "/meditate");
    expect(container.querySelector(".hd-home")).toHaveAttribute("data-state", "doing");
    expect(container.querySelector(".hd-home__meta")?.textContent).toMatch(/^적용부터 이어 해요/);
    expect(container.querySelectorAll(".mission__dots > span[data-s='done']")).toHaveLength(2);
    expect(filledButtons(container)).toBe(1);
    // 짧게 하기는 시작 전에만 고른다 — 이미 시작한 흐름을 덮지 않는다
    expect(screen.queryByRole("button", { name: /3분 훈독/ })).not.toBeInTheDocument();
  });

  it("로그인해 마친 날: 막대 대신 ✓ 새김·기도 칩과 오늘 새긴 줄, 채운 버튼 없이 '오늘 기록 보기' 가 훈독 마침 화면으로 간다", async () => {
    const weekStart = weekStartOf(formatKstDate().iso);
    const weekOf = (start: string, lines: { open_date: string; text: string; work_title: string }[] = []) => ({
      week_start: start,
      card: null,
      basis: null,
      pinned: true,
      pinned_on: null,
      lines,
      star_dates: [],
    });
    mockApi(
      signedIn({
        "GET /hoondok/me/meditate/record": recordOf({ at: 4, completed: [1, 2, 3, 4], prayed: true, finished: true }),
        "GET /hoondok/me/weekly-bookmark": {
          today: formatKstDate().iso,
          this_week: weekOf(weekStart, [
            { open_date: "2026-11-30", text: "다른 날 줄", work_title: "천성경" },
            { open_date: CONTENT.open_date, text: "사랑은 주는 것이다.", work_title: "천성경" },
          ]),
          last_week: weekOf("2026-11-22"),
          last_week_topics: [],
          has_pinned_week: true,
        },
      }),
    );
    seedDraft({ at: 2, completed: [1] }); // 로그인 상태에서는 탭 임시본을 보지 않는다
    const { container } = render(wrap(<HomeHoondok />));
    const link = await screen.findByRole("link", { name: "오늘 기록 보기" });
    expect(link).toHaveAttribute("href", "/meditate");
    expect(container.querySelector(".hd-home")).toHaveAttribute("data-state", "done");
    expect(container.querySelector(".hd-home__kind")).toHaveTextContent("오늘 훈독을 마쳤어요");
    const scene = screen.getByRole("img", { name: "발견 그림" });
    expect(scene).toHaveAttribute("src", "/api/backend/img/2");
    fireEvent.error(scene);
    expect(scene).not.toBeVisible();
    expect(container.querySelector(".hd-home__chip")).toHaveTextContent("새김·기도");
    expect(await screen.findByText("오늘 새긴 줄")).toBeInTheDocument();
    expect(container.querySelector(".hd-home__picked .md-mark")).toHaveTextContent("사랑은 주는 것이다.");
    expect(container.querySelector(".mission__dots")).toBeNull();
    expect(container.querySelector(".hd-home__q")).toBeNull();
    expect(filledButtons(container)).toBe(0);
  });

  it("하늘의 오늘 별이 켜졌을 때만 칩 뒤에 별 문구를 잇는다", async () => {
    const finished = recordOf({ at: 4, completed: [1, 2, 3, 4], prayed: true, finished: true });
    const summaryOf = (done: boolean) => ({
      today: { read: false, study: false, pray: true },
      week: [{ date: formatKstDate().iso, done }],
      streak_days: 0,
      best_streak_days: 0,
      total_days: 0,
    });
    mockApi(signedIn({ "GET /hoondok/me/meditate/record": finished, "GET /hoondok/me/summary": summaryOf(true) }));
    const lit = render(wrap(<HomeHoondok />));
    await waitFor(() =>
      expect(lit.container.querySelector(".hd-home__chip")).toHaveTextContent("새김·기도 · 오늘의 별이 켜졌어요"),
    );
    lit.unmount();
    // 요약이 아직 오늘을 켜지 않았으면 칩만 둔다
    mockApi(signedIn({ "GET /hoondok/me/meditate/record": finished, "GET /hoondok/me/summary": summaryOf(false) }));
    const unlit = render(wrap(<HomeHoondok />));
    expect(await screen.findByRole("link", { name: "오늘 기록 보기" })).toBeInTheDocument();
    await waitFor(() =>
      expect(vi.mocked(hoondokRequest).mock.calls.some(([path]) => path === "/hoondok/me/summary")).toBe(true),
    );
    await act(async () => {}); // 요약 응답이 화면에 반영될 틈을 준다
    expect(unlit.container.querySelector(".hd-home__chip")).not.toHaveTextContent("오늘의 별");
    unlit.unmount();
    // 비로그인은 하늘 별이 켜지지 않으니 별 문구도 없다
    mockApi(GUEST);
    seedDraft({ at: 4, completed: [1, 2, 3, 4], prayed: true, finished: true });
    const guest = render(wrap(<HomeHoondok />));
    await waitFor(() => expect(guest.container.querySelector(".hd-home__chip")).toHaveTextContent("새김·기도"));
    expect(guest.container.querySelector(".hd-home__chip")).not.toHaveTextContent("오늘의 별");
  });

  it("로그인해 마친 날 엮인 줄을 못 받으면 '오늘 새긴 줄' 자리를 그리지 않는다", async () => {
    mockApi(
      signedIn({
        "GET /hoondok/me/meditate/record": recordOf({ at: 4, completed: [1, 2, 3, 4], prayed: true, finished: true }),
      }),
    );
    const { container } = render(wrap(<HomeHoondok />));
    expect(await screen.findByRole("link", { name: "오늘 기록 보기" })).toBeInTheDocument();
    await waitFor(() =>
      expect(vi.mocked(hoondokRequest).mock.calls.some(([path]) => path === "/hoondok/me/weekly-bookmark")).toBe(true),
    );
    expect(screen.queryByText("오늘 새긴 줄")).not.toBeInTheDocument();
    expect(container.querySelector(".hd-home__picked")).toBeNull();
  });

  it("비로그인 마친 날: 이 탭 임시본의 첫 밑줄을 오늘 새긴 줄로 보인다", async () => {
    mockApi(GUEST);
    seedDraft({ at: 4, completed: [1, 2, 3, 4], prayed: true, finished: true, marks: ["0-1"] });
    const { container } = render(wrap(<HomeHoondok />));
    expect(await screen.findByText("오늘 새긴 줄")).toBeInTheDocument();
    expect(container.querySelector(".hd-home__picked .md-mark")).toHaveTextContent("사랑은 주는 것이다.");
    expect(screen.getByRole("link", { name: "오늘 기록 보기" })).toHaveAttribute("href", "/meditate");
  });
});

describe("홈 판 발췌 excerptOf", () => {
  it("번호 붙은 첫 단락에서 앞 번호와 끝 출처 괄호를 뗀다", () => {
    expect(excerptOf(CONTENT.source_paragraphs)).toBe("하나님은 사랑이시다. 사랑은 주는 것이다.");
  });
  it("소제목 줄은 건너뛰고, 출처가 없으면 그대로 둔다", () => {
    expect(excerptOf(["가운데 소제목", "2 참사랑은 위하여 사는 것이다."])).toBe("참사랑은 위하여 사는 것이다.");
  });
  it("번호 단락이 없거나 비면 null", () => {
    expect(excerptOf([])).toBeNull();
    expect(excerptOf(["소제목만"])).toBeNull();
  });
});

describe("/meditate 비로그인", () => {
  it("공개분이 없으면(null) 쉬는 날 화면이다", async () => {
    mockApi({ ...GUEST, "GET /hoondok/ai-daily/today": null });
    render(wrap(<MeditateFlow serverSlot="day" />));
    expect(await screen.findByRole("heading", { name: "오늘은 쉬는 날이에요" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "홈으로" })).toHaveAttribute("href", "/");
  });

  it("탭 임시본에서 이어하면 멈춘 단계와 고른 답·적은 글이 돌아온다", async () => {
    mockApi(GUEST);
    seedDraft({ at: 2, completed: [1], choice: { find: 1, act: null }, lines: { find: "나는 오늘", act: "" } });
    render(wrap(<MeditateFlow serverSlot="day" />));
    fireEvent.click(await screen.findByRole("button", { name: "발견부터 이어하기" }));
    expect(screen.getByRole("heading", { name: "하늘부모님의 뜻을 찾아요" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "받는 사랑" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("textbox")).toHaveValue("나는 오늘");
    expect(screen.getByText("마친 뒤 ‘간직하기’를 눌러 로그인하면 적은 글이 계정에 남아요")).toBeInTheDocument();
  });

  it("진행은 sessionStorage 에만 두고 localStorage·서버에는 남기지 않는다", async () => {
    mockApi(GUEST);
    render(wrap(<MeditateFlow serverSlot="day" />));
    fireEvent.click(await screen.findByRole("button", { name: /네 단계로 시작/ }));
    fireEvent.click(screen.getByRole("button", { name: "다음 · 발견" }));
    fireEvent.click(screen.getByRole("radio", { name: "주는 사랑" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "나는 오늘 준다" } });
    fireEvent.click(screen.getByRole("button", { name: "다음 · 적용" }));
    const saved = draftProgress();
    expect(saved?.at).toBe(3);
    expect(saved?.completed).toEqual([1, 2]);
    expect(saved?.choice.find).toBe(0);
    expect(saved?.lines.find).toBe("나는 오늘 준다");
    expect(Object.keys(localStorage).filter((key) => key.startsWith("hoondok:"))).toEqual([]);
    expect(puts()).toHaveLength(0);
  });

  it("같은 글이 다른 날 다시 나오면 지난 날 임시본과 상관없이 처음부터 한다", async () => {
    seedDraft({ at: 4, completed: [1, 2, 3, 4], finished: true });
    mockApi({ ...GUEST, "GET /hoondok/ai-daily/today": { ...CONTENT, open_date: "2026-12-09" } });
    render(wrap(<MeditateFlow serverSlot="day" />));
    expect(await screen.findByRole("button", { name: /네 단계로 시작/ })).toBeInTheDocument();
  });

  it("깨진 임시본은 처음 상태로 본다", async () => {
    mockApi(GUEST);
    sessionStorage.setItem(DRAFT_KEY, "{not json");
    render(wrap(<MeditateFlow serverSlot="day" />));
    expect(await screen.findByRole("button", { name: /네 단계로 시작/ })).toBeInTheDocument();
    expect(parseProgress(JSON.stringify({ v: 99, at: 3 }))).toEqual(freshProgress());
  });

  it("밑줄이 없던 예전 저장본은 빈 밑줄로 읽고, 잘못된 밑줄 키는 버린다", () => {
    const old = { ...freshProgress(), at: 2, completed: [1] } as Record<string, unknown>;
    delete old.marks;
    expect(parseProgress(JSON.stringify(old)).marks).toEqual([]);
    expect(parseProgress(JSON.stringify({ ...old, marks: ["0-1", "x", 3, "0-1", "1-0"] })).marks).toEqual([
      "0-1",
      "1-0",
    ]);
  });

  it("발견 해설에서 문단·강조·소제목을 읽고 인용한 항으로 돌아가도 선택과 밑줄이 남는다", async () => {
    const content = {
      ...CONTENT,
      work_title: "천성경",
      location_label: "천성경 제3편 참사랑 · 제2장 참사랑의 유형 · 2절 부모의 사랑 · 말씀 1–2",
      content: {
        ...CONTENT.content,
        discover_explanation: "먼저 멈춰요.\n\n## 사랑을 주는 자리\n\n**먼저** 인사해요.\n\n오늘 만날 사람을 떠올려요.",
        grounds: [1, 2],
      },
    };
    mockApi({ ...GUEST, "GET /hoondok/ai-daily/today": content });
    seedDraft({ at: 2, completed: [1], marks: ["0:0-3"] });
    render(wrap(<MeditateFlow serverSlot="day" />));
    fireEvent.click(await screen.findByRole("button", { name: "발견부터 이어하기" }));
    const article = screen.getByRole("article", { name: "말씀 해설" });
    expect(article).toHaveTextContent("천성경 3편 2장 2절 · 1–2항");
    expect(article.querySelector("h4")).toHaveTextContent("사랑을 주는 자리");
    expect(article.querySelector("strong")).toHaveTextContent("먼저");
    expect(article.querySelector("blockquote")).toHaveTextContent(content.content.key_sentence);
    expect(article.querySelector("figure + p")).toHaveTextContent("오늘 만날 사람을 떠올려요.");
    fireEvent.click(screen.getByRole("radio", { name: "주는 사랑" }));
    fireEvent.click(screen.getByRole("button", { name: /천성경 · 1항 원문 보기/ }));
    const target = screen.getByRole("dialog").querySelector("[data-citation]");
    expect(target).toHaveTextContent(content.content.key_sentence);
    expect(target?.querySelector("mark")).toHaveTextContent("하나님");
    fireEvent.click(screen.getByRole("button", { name: "말씀 보기 닫기" }));
    expect(screen.getByRole("radio", { name: "주는 사랑" })).toHaveAttribute("aria-checked", "true");
  });

  it("서고 설정을 보존하고 정렬·문단·삽화를 각각 바꾼 뒤 다음 훈독에도 적용한다", async () => {
    const library = JSON.stringify({ align: "left", font: "serif" });
    localStorage.setItem("hoondok:reader", library);
    localStorage.setItem("hoondok:meditate-reader", "{");
    mockApi(GUEST);
    seedDraft({ at: 2, completed: [1] });
    const view = render(wrap(<MeditateFlow serverSlot="day" />));
    fireEvent.click(await screen.findByRole("button", { name: "발견부터 이어하기" }));
    const open = () => fireEvent.click(screen.getByRole("button", { name: "글자 크기" }));
    const done = () => fireEvent.click(screen.getByRole("button", { name: "완료" }));
    open();
    expect(screen.getByRole("radio", { name: "양쪽 맞춤" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("radio", { name: "왼쪽 맞춤" }));
    fireEvent.click(screen.getByRole("switch", { name: "삽화 보기" }));
    done();
    expect(screen.queryByRole("img", { name: "발견 그림" })).toBeNull();
    expect(screen.getByRole("blockquote")).toBeInTheDocument();
    open();
    fireEvent.click(screen.getByRole("switch", { name: "문단과 큰 인용문" }));
    done();
    expect(screen.queryByRole("blockquote")).toBeNull();
    expect(screen.getByText("해설 본문")).toBeInTheDocument();
    view.unmount();
    render(wrap(<MeditateFlow serverSlot="day" />));
    fireEvent.click(await screen.findByRole("button", { name: "발견부터 이어하기" }));
    open();
    expect(screen.getByRole("radio", { name: "왼쪽 맞춤" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("switch", { name: "문단과 큰 인용문" })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("switch", { name: "삽화 보기" })).toHaveAttribute("aria-checked", "false");
    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    done();
    expect(screen.getByRole("img", { name: "발견 그림" })).toBeInTheDocument();
    expect(localStorage.getItem("hoondok:reader")).toBe(library);
    expect(puts()).toHaveLength(0);
  });

  it("핵심 문장이 지정한 항에 없으면 큰 인용을 생략하고 해설을 유지한다", async () => {
    const content = { ...CONTENT, content: { ...CONTENT.content, key_paragraph: 2 } };
    mockApi({ ...GUEST, "GET /hoondok/ai-daily/today": content });
    seedDraft({ at: 2, completed: [1] });
    render(wrap(<MeditateFlow serverSlot="day" />));
    fireEvent.click(await screen.findByRole("button", { name: "발견부터 이어하기" }));
    expect(screen.queryByRole("blockquote")).toBeNull();
    expect(screen.getByText("해설 본문")).toBeInTheDocument();
  });

  it("짧게 하기에서는 발견 그림을 새김에서 확대하고 로딩에 실패해도 원문을 읽을 수 있다", async () => {
    mockApi(GUEST);
    render(wrap(<MeditateFlow serverSlot="day" isShort />));
    const image = await screen.findByRole("img", { name: "발견 그림" });
    fireEvent.click(screen.getByRole("button", { name: /그림 크게 보기/ }));
    expect(screen.getByRole("dialog", { name: "그림 크게 보기" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "크게 보기 닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.error(image);
    expect(screen.queryByRole("img", { name: "발견 그림" })).toBeNull();
    expect(screen.getByRole("article", { name: "오늘의 말씀 원문" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "다음 · 기도" }));
    expect(screen.getByText(CONTENT.content.prayer)).toBeInTheDocument();
  });

  it("그림은 자기 단계(s2 발견 · s3 적용)에만 나온다", async () => {
    mockApi(GUEST);
    seedDraft({ at: 2, completed: [1] });
    render(wrap(<MeditateFlow serverSlot="day" />));
    fireEvent.click(await screen.findByRole("button", { name: "발견부터 이어하기" }));
    expect(screen.getByRole("img", { name: "발견 그림" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "적용 그림" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "다음 · 적용" }));
    expect(screen.getByRole("img", { name: "적용 그림" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "발견 그림" })).not.toBeInTheDocument();
  });

  it("처음 마치면 한 번만 간직하기 시트를 묻고, 그냥 마쳐도 마친 진행을 탭 임시본에 둔 채 마침 화면으로 간다", async () => {
    mockApi(GUEST);
    render(wrap(<MeditateFlow serverSlot="day" />));
    fireEvent.click(await screen.findByRole("button", { name: /짧게 하기/ }));
    fireEvent.click(screen.getByRole("button", { name: "다음 · 기도" }));
    expect(screen.getByRole("heading", { name: "기도로 마무리해요" })).toBeInTheDocument();
    expect(
      screen.getByText("‘간직하기’를 눌러 로그인하면 적은 글까지 계정에 남아요. 그냥 마치면 이 창을 닫을 때 사라져요."),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "기도했어요" }));
    fireEvent.click(screen.getByRole("button", { name: "훈독 마치기" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("적은 글을 간직하려면");
    expect(screen.getByRole("button", { name: "간직하기" })).toBeInTheDocument();
    // 시트를 연 순간 이 기기에 "물었음"을 적는다 — 다음 마침부터는 묻지 않는다
    expect(localStorage.getItem("hoondok:keep-ask-shown")).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "이번엔 그냥 마칠게요" }));
    expect(screen.getByRole("heading", { name: "오늘 훈독을 마쳤어요" })).toBeInTheDocument();
    // 다시 묻지 않는 다음 마침과 같다 — 홈이 오늘 마친 것을 안다. 간직 표시는 남기지 않는다(나중에 로그인해도 넘기지 않는다)
    expect(draftProgress()?.finished).toBe(true);
    expect(sessionStorage.getItem(KEEP_KEY)).toBeNull();
    expect(localStorage.getItem("hoondok:pending:meditate")).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(missionCalls()).toHaveLength(0);
  });

  it("이미 한 번 물었으면 다시 묻지 않고, 마친 진행을 탭 임시본에 둔 채 마침 화면으로 간다", async () => {
    localStorage.setItem("hoondok:keep-ask-shown", "1");
    mockApi(GUEST);
    render(wrap(<MeditateFlow serverSlot="day" />));
    await finishShort();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { name: "오늘 훈독을 마쳤어요" })).toBeInTheDocument();
    // 간직하기를 누르지 않았으니 간직 표시가 없다 — 로그인해도 계정으로 넘기지 않는다
    expect(draftProgress()?.finished).toBe(true);
    expect(sessionStorage.getItem(KEEP_KEY)).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it("마친 화면에서 보내기를 누르면 먼저 사진 카드의 비율과 배경을 고른다", async () => {
    localStorage.setItem("hoondok:keep-ask-shown", "1");
    mockApi(GUEST);
    render(wrap(<MeditateFlow serverSlot="day" />));
    await finishShort();
    fireEvent.click(screen.getByRole("button", { name: "보내기" }));
    const sheet = await screen.findByRole("dialog", { name: "사진 카드로 보내기" });
    expect(sheet).toHaveTextContent("4:5");
    expect(sheet).toHaveTextContent("9:16");
    expect(sheet).toHaveTextContent("바탕");
  });

  it("기도했어요를 누르기 전에는 마치기를 막고 이유를 알린다(완료 = 새김 + 기도)", async () => {
    mockApi(GUEST);
    render(wrap(<MeditateFlow serverSlot="day" />));
    fireEvent.click(await screen.findByRole("button", { name: /짧게 하기/ }));
    fireEvent.click(screen.getByRole("button", { name: "다음 · 기도" }));
    const finish = screen.getByRole("button", { name: "훈독 마치기" });
    expect(finish).toBeDisabled();
    expect(finish).toHaveAccessibleDescription("‘기도했어요’를 누르면 훈독을 마칠 수 있어요.");
    fireEvent.click(screen.getByRole("button", { name: "기도했어요" }));
    expect(screen.getByRole("button", { name: "훈독 마치기" })).toBeEnabled();
  });

  it("예전 기기 진행(localStorage)은 탭 임시본으로 옮기고 지운다", async () => {
    mockApi(GUEST);
    localStorage.setItem(LEGACY_KEY, JSON.stringify({ ...freshProgress(), at: 2, completed: [1] }));
    localStorage.setItem("hoondok:meditate:v2:2026-12-01:c0", JSON.stringify(freshProgress()));
    render(wrap(<MeditateFlow serverSlot="day" />));
    expect(await screen.findByRole("button", { name: "발견부터 이어하기" })).toBeInTheDocument();
    await waitFor(() => expect(draftProgress()?.at).toBe(2));
    expect(Object.keys(localStorage).filter((key) => key.startsWith("hoondok:meditate:"))).toEqual([]);
  });
});

describe("/meditate?short=1 짧게 하기로 바로 시작", () => {
  const renderPage = async (query: Record<string, unknown>) =>
    render(wrap(await HoondokMeditatePage({ searchParams: Promise.resolve(query) })));

  it('short 가 정확히 "1" 이면 표지 없이 짧게 하기 새김에서 시작한다(다음은 발견이 아니라 기도)', async () => {
    mockApi(GUEST);
    await renderPage({ short: "1" });
    expect(await screen.findByRole("button", { name: "다음 · 기도" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /네 단계로 시작/ })).toBeNull();
    // 들어오기만 해서는 저장하지 않는다
    expect(draftProgress()).toBeNull();
  });

  it.each([{}, { short: "0" }, { short: "true" }, { short: ["1"] }])(
    "그 밖의 값(%j)은 무시하고 표지에서 보통 흐름이다",
    async (query) => {
      mockApi(GUEST);
      await renderPage(query);
      expect(await screen.findByRole("button", { name: /네 단계로 시작/ })).toBeInTheDocument();
    },
  );

  it("진행 중인 기록이 있으면 덮지 않고 이어하기를 보인다", async () => {
    mockApi(GUEST);
    seedDraft({ at: 2, completed: [1] });
    await renderPage({ short: "1" });
    fireEvent.click(await screen.findByRole("button", { name: "발견부터 이어하기" }));
    expect(screen.getByRole("heading", { name: "하늘부모님의 뜻을 찾아요" })).toBeInTheDocument();
    expect(draftProgress()?.short).toBe(false);
  });

  it("로그인해 서버에 진행 중인 기록이 있으면 짧게 하기로 덮지 않고 이어하기를 보인다", async () => {
    mockApi(signedIn({ "GET /hoondok/me/meditate/record": recordOf({ at: 2, completed: [1] }) }));
    await renderPage({ short: "1" });
    fireEvent.click(await screen.findByRole("button", { name: "발견부터 이어하기" }));
    expect(screen.getByRole("heading", { name: "하늘부모님의 뜻을 찾아요" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "다음 · 기도" })).toBeNull();
    // 들어오거나 이어하기만 해서는 서버 기록을 바꾸지 않는다
    expect(puts()).toHaveLength(0);
  });

  it("마친 기록이 있으면 새로 시작하지 않고 마친 화면을 보인다", async () => {
    mockApi(GUEST);
    seedDraft({ at: 4, completed: [1, 4], prayed: true, finished: true });
    await renderPage({ short: "1" });
    expect(await screen.findByRole("heading", { name: "오늘 훈독을 마쳤어요" })).toBeInTheDocument();
    expect(draftProgress()?.finished).toBe(true);
  });
});

describe("/meditate 로그인", () => {
  it("서버 기록에서 이어하고, 고르면 바로 PUT(source=user) 한다", async () => {
    mockApi(signedIn({ "GET /hoondok/me/meditate/record": recordOf({ at: 2, completed: [1] }) }));
    render(wrap(<MeditateFlow serverSlot="day" />));
    fireEvent.click(await screen.findByRole("button", { name: "발견부터 이어하기" }));
    fireEvent.click(screen.getByRole("radio", { name: "주는 사랑" }));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0]).toMatchObject({
      content_id: CONTENT.id,
      source: "user",
      progress: { at: 2, choice: { find: 0 } },
    });
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull();
  });

  it("글 입력은 1.5초 멈추면 마지막 값만 보내고, 저장했어요를 보인다", async () => {
    mockApi(
      signedIn({
        "GET /hoondok/me/meditate/record": recordOf({ at: 2, completed: [1], choice: { find: 0, act: null } }),
      }),
    );
    render(wrap(<MeditateFlow serverSlot="day" />));
    fireEvent.click(await screen.findByRole("button", { name: "발견부터 이어하기" }));
    vi.useFakeTimers();
    const box = screen.getByRole("textbox");
    fireEvent.change(box, { target: { value: "나" } });
    fireEvent.change(box, { target: { value: "나는" } });
    act(() => vi.advanceTimersByTime(TYPING_DELAY_MS - 100));
    fireEvent.change(box, { target: { value: "나는 오늘" } });
    act(() => vi.advanceTimersByTime(TYPING_DELAY_MS - 1));
    expect(puts()).toHaveLength(0);
    act(() => vi.advanceTimersByTime(1));
    expect(puts()).toHaveLength(1);
    expect(puts()[0].progress.lines?.find).toBe("나는 오늘");
    vi.useRealTimers();
    expect(await screen.findByText("저장했어요")).toBeInTheDocument();
  });

  describe("적던 글을 두고 창을 떠날 때", () => {
    /** 실제 요청 옵션 — puts() 는 본문만 돌려준다 */
    const putKeepalives = () =>
      vi
        .mocked(hoondokRequest)
        .mock.calls.filter(([path, init]) => path === "/hoondok/me/meditate/record" && init?.method === "PUT")
        .map(([, init]) => init?.keepalive);

    /** 발견 단계에서 글을 적고 1.5초가 지나기 전에 멈춘다 */
    async function typeLine() {
      mockApi(
        signedIn({
          "GET /hoondok/me/meditate/record": recordOf({ at: 2, completed: [1], choice: { find: 0, act: null } }),
        }),
      );
      render(wrap(<MeditateFlow serverSlot="day" />));
      fireEvent.click(await screen.findByRole("button", { name: "발견부터 이어하기" }));
      vi.useFakeTimers();
      fireEvent.change(screen.getByRole("textbox"), { target: { value: "나는 오늘" } });
      act(() => vi.advanceTimersByTime(TYPING_DELAY_MS - 1));
      expect(puts()).toHaveLength(0);
    }
    const leave = () => act(() => void window.dispatchEvent(new Event("pagehide")));

    it("1.5초를 기다리지 않고 마지막 글을 keepalive 로 한 번 보낸다", async () => {
      await typeLine();
      leave();
      expect(puts().map((body) => body.progress.lines?.find)).toEqual(["나는 오늘"]);
      expect(putKeepalives()).toEqual([true]);
    });

    it("숨김과 pagehide 가 잇달아 와도 한 번만 보낸다", async () => {
      await typeLine();
      Object.defineProperty(document, "visibilityState", { get: () => "hidden", configurable: true });
      try {
        act(() => void document.dispatchEvent(new Event("visibilitychange")));
        expect(putKeepalives()).toEqual([true]);
        leave();
        // 두 번째 전송이 있었다면 첫 응답 뒤에 이어 나간다
        await act(async () => {});
        expect(putKeepalives()).toEqual([true]);
      } finally {
        Reflect.deleteProperty(document, "visibilityState");
      }
    });

    it.each([
      ["이 계정으로 바뀌면", () => localStorage.setItem(OWNER_KEY, USER_ID)],
      ["지워지면", () => localStorage.removeItem(OWNER_KEY)],
    ])("연 뒤 기기 주인 표시가 %s 그대로 보낸다", async (_, changeOwner) => {
      localStorage.setItem(OWNER_KEY, "someone-else");
      await typeLine();
      changeOwner();
      leave();
      expect(puts().map((body) => body.progress.lines?.find)).toEqual(["나는 오늘"]);
      expect(putKeepalives()).toEqual([true]);
    });

    // 앞 사람이 기기를 비우지 않고 로그아웃한 뒤 주인 표시를 바꾸지 못한 채 로그인한 경우
    it.each([
      ["1.5초를 멈추면", () => act(() => void vi.advanceTimersByTime(1))],
      ["창을 떠나면", leave],
    ])("주인 표시가 처음부터 다른 계정이면 그대로 보낸다 — %s", async (_, trigger) => {
      localStorage.setItem(OWNER_KEY, "someone-else");
      await typeLine();
      trigger();
      expect(puts().map((body) => body.progress.lines?.find)).toEqual(["나는 오늘"]);
    });

    it("다른 창에서 다른 계정이 로그인했으면 앞 사람의 글을 보내지 않는다", async () => {
      localStorage.setItem(OWNER_KEY, USER_ID);
      await typeLine();
      localStorage.setItem(OWNER_KEY, "someone-else");
      leave();
      act(() => vi.advanceTimersByTime(TYPING_DELAY_MS));
      expect(puts()).toHaveLength(0);
    });
  });

  it("마치면 묻지 않고 PUT(finished) 한 번 — 미션 완료는 따로 보내지 않는다", async () => {
    mockApi(signedIn());
    render(wrap(<MeditateFlow serverSlot="day" />));
    fireEvent.click(await screen.findByRole("button", { name: /짧게 하기/ }));
    fireEvent.click(screen.getByRole("button", { name: "다음 · 기도" }));
    expect(screen.getByText("고른 답과 적은 글은 내 계정에 저장돼요.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "기도했어요" }));
    fireEvent.click(screen.getByRole("button", { name: "훈독 마치기" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { name: "오늘 훈독을 마쳤어요" })).toBeInTheDocument();
    await waitFor(() => expect(puts().some((body) => body.progress.finished)).toBe(true));
    expect(puts().filter((body) => body.progress.finished)).toHaveLength(1);
    expect(puts().every((body) => body.source === "user")).toBe(true);
    expect(missionCalls()).toHaveLength(0);
  });

  it("마친 화면의 처음부터 다시는 먼저 묻고, 그만두면 기록을 그대로 둔다", async () => {
    mockApi(
      signedIn({
        "GET /hoondok/me/meditate/record": recordOf({ at: 4, completed: [1, 4], prayed: true, finished: true }),
      }),
    );
    render(wrap(<MeditateFlow serverSlot="day" />));
    const restart = await screen.findByRole("button", { name: "처음부터 다시" });
    fireEvent.click(restart);
    expect(screen.getByRole("dialog", { name: "처음부터 다시 할까요?" })).toBeInTheDocument();
    expect(puts()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "그만두기" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { name: "오늘 훈독을 마쳤어요" })).toBeInTheDocument();
    expect(puts()).toHaveLength(0);

    fireEvent.click(restart);
    fireEvent.click(screen.getByRole("button", { name: "지우고 다시 하기" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].progress).toMatchObject({ finished: false, completed: [], marks: [] });
  });

  it("하던 중 표지의 처음부터도 먼저 묻는다", async () => {
    mockApi(signedIn({ "GET /hoondok/me/meditate/record": recordOf({ at: 2, completed: [1] }) }));
    render(wrap(<MeditateFlow serverSlot="day" />));
    fireEvent.click(await screen.findByRole("button", { name: "처음부터" }));
    expect(screen.getByRole("dialog", { name: "처음부터 다시 할까요?" })).toBeInTheDocument();
    expect(puts()).toHaveLength(0);
  });

  it("저장에 실패하면 대기열에 한 건 두고, 다시 연결되면 보내고 지운다", async () => {
    let isOnline = false;
    mockApi(
      signedIn({
        "PUT /hoondok/me/meditate/record": (body: MeditationRecordInput) =>
          isOnline ? savedFrom(body) : new TypeError("Failed to fetch"),
      }),
    );
    render(wrap(<MeditateFlow serverSlot="day" />));
    fireEvent.click(await screen.findByRole("button", { name: /네 단계로 시작/ }));
    fireEvent.click(screen.getByRole("button", { name: "다음 · 발견" }));
    fireEvent.click(screen.getByRole("radio", { name: "주는 사랑" }));
    expect(await screen.findByText("저장하지 못했어요. 다시 연결되면 저장할게요")).toBeInTheDocument();
    const box = JSON.parse(localStorage.getItem(OUTBOX_KEY) ?? "null");
    expect(box).toMatchObject({
      user_id: USER_ID,
      content_id: CONTENT.id,
      source: "user",
      progress: { choice: { find: 0 } },
    });
    isOnline = true;
    const before = puts().length;
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(localStorage.getItem(OUTBOX_KEY)).toBeNull());
    expect(puts()).toHaveLength(before + 1);
  });

  it("예전 기기 진행은 서버 기록이 없으면 PUT(source=guest) 한 번 올리고 예전 키를 모두 지운다", async () => {
    localStorage.setItem(LEGACY_KEY, JSON.stringify({ ...freshProgress(), at: 2, completed: [1] }));
    localStorage.setItem("hoondok:meditate:v2:2026-12-01:c0", JSON.stringify(freshProgress()));
    mockApi(signedIn());
    render(wrap(<MeditateFlow serverSlot="day" />, true));
    expect(await screen.findByRole("button", { name: "발견부터 이어하기" })).toBeInTheDocument();
    expect(puts()).toHaveLength(1);
    expect(puts()[0]).toMatchObject({ source: "guest", progress: { at: 2, completed: [1] } });
    expect(Object.keys(localStorage).filter((key) => key.startsWith("hoondok:meditate:"))).toEqual([]);
  });

  it("예전 기기 진행이 있어도 서버 기록이 있으면 올리지 않고 지운다", async () => {
    localStorage.setItem(LEGACY_KEY, JSON.stringify({ ...freshProgress(), at: 2, completed: [1] }));
    mockApi(signedIn({ "GET /hoondok/me/meditate/record": recordOf({ at: 3, completed: [1, 2] }) }));
    render(wrap(<MeditateFlow serverSlot="day" />));
    expect(await screen.findByRole("button", { name: "적용부터 이어하기" })).toBeInTheDocument();
    await waitFor(() => expect(localStorage.getItem(LEGACY_KEY)).toBeNull());
    expect(puts()).toHaveLength(0);
  });
});

describe("말씀 카드 머리·위치 줄과 마친 화면 (s02·s03)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  const wordCard = () => screen.getByRole("article", { name: "오늘의 말씀 원문" });

  it("말씀 카드 머리는 책 이름(work_title)이고, 바로 아래(구절 위)에 '참부모님 · 위치' 가 책 이름을 떼고 온다", async () => {
    mockApi({ ...GUEST, "GET /hoondok/ai-daily/today": { ...CONTENT, work_title: "천성경" } });
    render(wrap(<MeditateFlow serverSlot="day" />));
    fireEvent.click(await screen.findByRole("button", { name: /짧게 하기/ }));
    const card = wordCard();
    expect(card.querySelector(".md-word__src")).toHaveTextContent(/^천성경$/);
    const loc = card.querySelector(".md-word__loc");
    expect(loc).toHaveTextContent(/^참부모님 · 1권 1장 1절$/);
    // 머리 바로 다음, 구절보다 앞
    expect(loc?.previousElementSibling).toHaveClass("md-word__head");
    expect(card.querySelectorAll(".md-word__loc")).toHaveLength(1);
  });

  it("책 이름이 없으면 머리는 단락 범위, 위치 줄은 위치를 그대로 쓴다", async () => {
    mockApi(GUEST);
    render(wrap(<MeditateFlow serverSlot="day" />));
    fireEvent.click(await screen.findByRole("button", { name: /짧게 하기/ }));
    expect(wordCard().querySelector(".md-word__src")).toHaveTextContent(rangeLabel(CONTENT));
    expect(wordCard().querySelector(".md-word__loc")).toHaveTextContent(/^참부모님 · 천성경 1권 1장 1절$/);
  });

  it("위치가 없거나 책 이름만이면 '참부모님' 만 쓴다", () => {
    expect(wordLocLabel({ work_title: "천성경", location_label: "천성경" })).toBe("참부모님");
    expect(wordLocLabel({ work_title: null, location_label: "" })).toBe("참부모님");
    expect(wordHeadLabel({ work_title: "  ", paragraph_from: 3, paragraph_to: 3 })).toBe("말씀 3");
  });

  it("주간 카드와 관계없이 오늘 훈독의 문장과 출처를 미리 보여 준다", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "1");
    localStorage.setItem("hoondok:keep-ask-shown", "1");
    mockApi(GUEST);
    render(wrap(<MeditateFlow serverSlot="day" />));
    await finishShort();
    const card = screen.getByRole("figure", { name: "말씀 카드 미리보기" });
    expect(card).toHaveTextContent("오늘 훈독");
    expect(card.querySelector("blockquote")).toHaveTextContent(CONTENT.content.key_sentence);
    expect(card).toHaveTextContent(CONTENT.location_label);
    expect(card).not.toHaveTextContent("오늘의 다짐");
    expect(screen.getByRole("button", { name: "간직하기" })).toBeInTheDocument();
    expect(vi.mocked(hoondokRequest).mock.calls.some(([path]) => path === "/hoondok/cards")).toBe(false);
  });

  it.each([
    ["2026-12-17T10:00:00+09:00", "welcome"],
    ["2026-12-17T22:00:00+09:00", "rest"],
  ])("마친 화면 부엉이는 시간대를 따른다(%s → %s), 하트 자세는 쓰지 않는다", async (iso, pose) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(iso));
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_MASCOT", "1");
    localStorage.setItem("hoondok:keep-ask-shown", "1");
    mockApi(GUEST);
    const { container } = render(wrap(<MeditateFlow serverSlot="day" />));
    await finishShort();
    const sky = screen.getByRole("heading", { name: "오늘 훈독을 마쳤어요" }).closest(".pagesky");
    expect(sky?.querySelector("img[data-pose]")).toHaveAttribute("data-pose", pose);
    expect(container.querySelector("img[data-pose='heart']")).toBeNull();
  });

  it("오늘의 금별은 로그인해서 마친 화면에만 켜지고 읽지 않는다", async () => {
    mockApi(
      signedIn({ "GET /hoondok/me/meditate/record": recordOf({ completed: [1, 4], prayed: true, finished: true }) }),
    );
    const { container, unmount } = render(wrap(<MeditateFlow serverSlot="day" />));
    expect(await screen.findByRole("heading", { name: "오늘 훈독을 마쳤어요" })).toBeInTheDocument();
    expect(container.querySelector(".md-todaystar")).toHaveAttribute("aria-hidden", "true");
    unmount();
    localStorage.setItem("hoondok:keep-ask-shown", "1");
    mockApi(GUEST);
    const guest = render(wrap(<MeditateFlow serverSlot="day" />));
    await finishShort();
    expect(guest.container.querySelector(".md-todaystar")).toBeNull();
  });
});

describe("비로그인 진행을 로그인 뒤 계정으로 넘기기", () => {
  async function finishAsGuestAndLogIn() {
    mockApi(GUEST);
    const view = render(wrap(<MeditateFlow serverSlot="day" />));
    await finishShort();
    fireEvent.click(screen.getByRole("button", { name: "간직하기" }));
    expect(push).toHaveBeenCalledWith("/onboarding?returnTo=%2Fmeditate");
    expect(draftProgress()?.finished).toBe(true);
    expect(sessionStorage.getItem(KEEP_KEY)).toBe("1");
    // 기기에 마침 표시(pending)를 쓰지 않는다
    expect(localStorage.getItem("hoondok:pending:meditate")).toBeNull();
    view.unmount();
  }

  it("돌아오면 PUT(source=guest) 한 번 보내고 임시본을 지운 뒤 마침 화면을 보인다", async () => {
    await finishAsGuestAndLogIn();
    mockApi(signedIn());
    render(wrap(<MeditateFlow serverSlot="day" />, true));
    expect(await screen.findByRole("heading", { name: "오늘 훈독을 마쳤어요" })).toBeInTheDocument();
    expect(puts()).toHaveLength(1);
    expect(puts()[0]).toMatchObject({ content_id: CONTENT.id, source: "guest", progress: { finished: true } });
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
    expect(sessionStorage.getItem(KEEP_KEY)).toBeNull();
  });

  it("간직하기 시트를 이미 본 기기에서도 마친 화면의 간직하기로 로그인하면 PUT(source=guest) 한 번 넘기고 임시본·표시를 지운다", async () => {
    localStorage.setItem("hoondok:keep-ask-shown", "1");
    mockApi(GUEST);
    const view = render(wrap(<MeditateFlow serverSlot="day" />));
    await finishShort();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { name: "오늘 훈독을 마쳤어요" })).toBeInTheDocument();
    expect(screen.getByText("‘간직하기’를 눌러 로그인하면 오늘 훈독과 적은 글이 계정에 남아요.")).toBeInTheDocument();
    expect(sessionStorage.getItem(KEEP_KEY)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "간직하기" }));
    expect(push).toHaveBeenCalledWith("/onboarding?returnTo=%2Fmeditate");
    expect(sessionStorage.getItem(KEEP_KEY)).toBe("1");
    expect(draftProgress()?.finished).toBe(true);
    view.unmount();
    mockApi(signedIn());
    render(wrap(<MeditateFlow serverSlot="day" />, true));
    expect(await screen.findByRole("heading", { name: "오늘 훈독을 마쳤어요" })).toBeInTheDocument();
    expect(puts()).toEqual([
      expect.objectContaining({
        content_id: CONTENT.id,
        source: "guest",
        progress: expect.objectContaining({ finished: true }),
      }),
    ]);
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
    expect(sessionStorage.getItem(KEEP_KEY)).toBeNull();
  });

  it("간직하기로 로그인하러 갔다가 그냥 돌아오면 표시를 지우고, 로그인 여부를 못 읽었으면 표시를 남긴다", async () => {
    sessionStorage.setItem(KEEP_KEY, "1");
    mockApi({ ...GUEST, "GET /hoondok/auth/me": new ApiError(500, "서버 오류") });
    const failed = render(wrap(<MeditateFlow serverSlot="day" />));
    await screen.findByRole("button", { name: /짧게 하기/ });
    expect(sessionStorage.getItem(KEEP_KEY)).toBe("1");
    failed.unmount();

    mockApi(GUEST);
    render(wrap(<MeditateFlow serverSlot="day" />));
    await screen.findByRole("button", { name: /짧게 하기/ });
    await waitFor(() => expect(sessionStorage.getItem(KEEP_KEY)).toBeNull());
  });

  it("나눔의 로그인은 간직 의사를 표시하고 돌아오면 완료 기록을 한 번 저장한다", async () => {
    mockApi(GUEST);
    const view = render(wrap(<MeditateFlow serverSlot="day" />));
    await finishShort();
    fireEvent.click(screen.getByRole("button", { name: "이번엔 그냥 마칠게요" }));
    const login = screen.getByRole("link", { name: "로그인하고 오늘 훈독 간직하기" });
    login.addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(login);
    expect(sessionStorage.getItem(KEEP_KEY)).toBe("1");
    view.unmount();
    mockApi(signedIn());
    render(wrap(<MeditateFlow serverSlot="day" />, true));
    expect(await screen.findByRole("heading", { name: "훈독 나눔" })).toBeInTheDocument();
    expect(puts()).toHaveLength(1);
  });

  it("일반 로그인은 자동으로 넘기지 않고 직접 간직하면 완료 화면을 복원한다", async () => {
    mockApi(GUEST);
    const view = render(wrap(<MeditateFlow serverSlot="day" />));
    await finishShort();
    fireEvent.click(screen.getByRole("button", { name: "이번엔 그냥 마칠게요" }));
    view.unmount();
    // 헤더·설정 등 다른 길로 로그인하고 /meditate 를 연다
    mockApi(signedIn());
    const home = render(wrap(<HomeHoondok />, true));
    expect(await screen.findByRole("link", { name: "간직 여부 확인하기" })).toHaveAttribute("href", "/meditate");
    expect(puts()).toHaveLength(0);
    home.unmount();
    render(wrap(<MeditateFlow serverSlot="day" />, true));
    expect(await screen.findByRole("button", { name: /네 단계로 시작/ })).toBeInTheDocument();
    expect(puts()).toHaveLength(0);
    expect(draftProgress()?.finished).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "마친 훈독 간직하기" }));
    expect(await screen.findByRole("heading", { name: "훈독 나눔" })).toBeInTheDocument();
    expect(puts()).toHaveLength(1);
    expect(draftProgress()).toBeFalsy();
  });

  it("기존 회원이 주인 표시 없는 기기에서 로그인해도(기기 기록 정리) 임시본이 살아남아 저장된다", async () => {
    localStorage.setItem("hoondok:read:last", JSON.stringify({ volume: "말씀선집 1권", page: 1 }));
    await finishAsGuestAndLogIn();
    // 로그인 직후 onboarding 이 부르는 기기 주인 정리 — 기존 회원(isNewAccount=false)·주인 표시 없음이라 hoondok:* 를 지운다
    claimDeviceForUser(USER_ID, false);
    expect(localStorage.getItem("hoondok:read:last")).toBeNull();
    expect(draftProgress()?.finished).toBe(true);
    expect(sessionStorage.getItem(KEEP_KEY)).toBe("1");
    mockApi(signedIn());
    render(wrap(<MeditateFlow serverSlot="day" />, true));
    expect(await screen.findByRole("heading", { name: "오늘 훈독을 마쳤어요" })).toBeInTheDocument();
    expect(puts()).toEqual([
      expect.objectContaining({ source: "guest", progress: expect.objectContaining({ finished: true }) }),
    ]);
  });

  it("오늘 이미 마친 기록이 있으면(kept_existing) 그 기록을 보이며 한 줄 알린다", async () => {
    seedDraft({ at: 2, completed: [1] });
    sessionStorage.setItem(KEEP_KEY, "1");
    mockApi(
      signedIn({
        "PUT /hoondok/me/meditate/record": (body: MeditationRecordInput) =>
          savedFrom({ ...body, progress: { ...freshProgress(), completed: [1, 2, 3, 4], finished: true } }, true),
      }),
    );
    render(wrap(<MeditateFlow serverSlot="day" />));
    expect(await screen.findByRole("heading", { name: "오늘 훈독을 마쳤어요" })).toBeInTheDocument();
    expect(screen.getByText("오늘 이미 남긴 훈독이 있어 그 기록을 보여 드려요")).toBeInTheDocument();
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it("날짜가 바뀌어 409 면 임시본을 지우고 한 줄 알린다", async () => {
    seedDraft({ at: 2, completed: [1] });
    sessionStorage.setItem(KEEP_KEY, "1");
    mockApi(signedIn({ "PUT /hoondok/me/meditate/record": new ApiError(409, "오늘 훈독만 저장할 수 있어요") }));
    render(wrap(<MeditateFlow serverSlot="day" />));
    expect(await screen.findByText("날짜가 바뀌어 지난 훈독은 옮기지 못했어요")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /네 단계로 시작/ })).toBeInTheDocument();
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
    expect(sessionStorage.getItem(KEEP_KEY)).toBeNull();
  });

  it("네트워크 실패면 임시본을 남기고 다시 저장을 둔다", async () => {
    seedDraft({ at: 4, completed: [1, 2, 3, 4], finished: true });
    sessionStorage.setItem(KEEP_KEY, "1");
    let isOnline = false;
    mockApi(
      signedIn({
        "PUT /hoondok/me/meditate/record": (body: MeditationRecordInput) =>
          isOnline ? savedFrom(body) : new TypeError("Failed to fetch"),
      }),
    );
    render(wrap(<MeditateFlow serverSlot="day" />));
    expect(await screen.findByText("아직 저장하지 못했어요")).toBeInTheDocument();
    expect(draftProgress()?.finished).toBe(true);
    isOnline = true;
    fireEvent.click(screen.getByRole("button", { name: "다시 저장" }));
    expect(await screen.findByRole("heading", { name: "오늘 훈독을 마쳤어요" })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("아직 저장하지 못했어요")).toBeNull());
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
    expect(puts().filter((body) => body.source === "guest")).toHaveLength(2);
  });

  it("같은 훈독 날짜면 몇 시간이 지난 임시본도 넘긴다", async () => {
    seedDraft({ at: 2, completed: [1] }, { saved_at: Date.now() - 3 * 60 * 60 * 1000 });
    sessionStorage.setItem(KEEP_KEY, "1");
    mockApi(signedIn());
    render(wrap(<MeditateFlow serverSlot="day" />));
    expect(await screen.findByRole("button", { name: "발견부터 이어하기" })).toBeInTheDocument();
    expect(puts()).toEqual([expect.objectContaining({ source: "guest" })]);
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it("다른 날 임시본은 넘기지 않고 지운다", async () => {
    seedDraft({ at: 2, completed: [1] }, { open_date: "2026-12-01" });
    sessionStorage.setItem(KEEP_KEY, "1");
    mockApi(signedIn());
    render(wrap(<MeditateFlow serverSlot="day" />));
    expect(await screen.findByRole("button", { name: /네 단계로 시작/ })).toBeInTheDocument();
    expect(puts()).toHaveLength(0);
    await waitFor(() => expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull());
  });

  describe("레이아웃(prefs-sync)이 로그인 직후 넘긴다", () => {
    /** 서버처럼 PUT 한 기록을 GET 이 돌려준다 */
    function serverWithRecord(): Routes {
      let stored: ReturnType<typeof savedFrom>["record"] | null = null;
      return signedIn({
        "GET /hoondok/me/meditate/record": () => ({ record: stored }),
        "PUT /hoondok/me/meditate/record": (body: MeditationRecordInput) => {
          const saved = savedFrom(body);
          stored = saved.record;
          return saved;
        },
      });
    }

    beforeEach(() => {
      // 훈독 날짜(05시 경계)를 CONTENT.open_date 로 맞춘다 — KST 12시
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-02T03:00:00Z"));
      localStorage.setItem("hoondok:device-owner", USER_ID);
    });

    it("/meditate 에 들어가기 전에 넘기고, 뒤에 열면 새 표지가 아니라 마친 기록을 보인다", async () => {
      seedDraft({ at: 4, completed: [1, 2, 3, 4], prayed: true, finished: true });
      sessionStorage.setItem(KEEP_KEY, "1");
      mockApi(serverWithRecord());
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const view = render(
        <QueryClientProvider client={client}>
          <HoondokPrefsSync />
        </QueryClientProvider>,
      );
      await waitFor(() => expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull());
      expect(puts()).toEqual([
        expect.objectContaining({ source: "guest", progress: expect.objectContaining({ finished: true }) }),
      ]);
      view.rerender(
        <QueryClientProvider client={client}>
          <HoondokPrefsSync />
          <MeditateFlow serverSlot="day" />
        </QueryClientProvider>,
      );
      expect(await screen.findByRole("heading", { name: "오늘 훈독을 마쳤어요" })).toBeInTheDocument();
      expect(puts()).toHaveLength(1);
    });

    it("임시본은 다음 날 새벽 5시(KST) 전까지만 넘길 수 있다", () => {
      const draft = parseGuestDraft(
        JSON.stringify({
          content_id: CONTENT.id,
          open_date: CONTENT.open_date,
          progress: { ...freshProgress(), at: 2, completed: [1] },
          saved_at: 0,
        }),
      );
      expect(canHandOffToday(draft, new Date("2026-12-02T19:59:59Z"))).toBe(true);
      expect(canHandOffToday(draft, new Date("2026-12-02T20:00:00Z"))).toBe(false);
      // 전날 새벽(05시 전)은 아직 그 전날이다
      expect(canHandOffToday(draft, new Date("2026-12-01T19:59:59Z"))).toBe(false);
      // 시작하지 않은 진행은 넘기지 않는다
      const blank = draft && { ...draft, progress: freshProgress() };
      expect(canHandOffToday(blank, new Date("2026-12-02T03:00:00Z"))).toBe(false);
    });

    /** flush 가 돌 때까지(맞춤 답 조회) 기다린다 — 임시본 넘기기는 그 앞에서 판단한다 */
    async function waitFlush() {
      await waitFor(() =>
        expect(vi.mocked(hoondokRequest).mock.calls.some(([path]) => path === "/hoondok/me/personal")).toBe(true),
      );
      await act(async () => {
        await Promise.resolve();
      });
    }

    it("간직하기 버튼으로 로그인하면 레이아웃이 임시본을 넘기고 간직 표시를 지운다", async () => {
      await finishAsGuestAndLogIn();
      mockApi(serverWithRecord());
      render(wrap(<HoondokPrefsSync />));
      await waitFor(() => expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull());
      expect(puts()).toEqual([
        expect.objectContaining({ source: "guest", progress: expect.objectContaining({ finished: true }) }),
      ]);
      expect(sessionStorage.getItem(KEEP_KEY)).toBeNull();
    });

    it("간직 표시 없이 로그인하면 레이아웃이 넘기지 않고 임시본도 그대로 둔다", async () => {
      seedDraft({ at: 4, completed: [1, 2, 3, 4], prayed: true, finished: true });
      const before = sessionStorage.getItem(DRAFT_KEY);
      mockApi(serverWithRecord());
      render(wrap(<HoondokPrefsSync />));
      await waitFlush();
      expect(puts()).toHaveLength(0);
      expect(sessionStorage.getItem(DRAFT_KEY)).toBe(before);
    });

    it("한 번 넘긴 뒤에는 간직 표시가 없어 다음 로그인에서 새 임시본을 다시 넘기지 않는다", async () => {
      await finishAsGuestAndLogIn();
      mockApi(serverWithRecord());
      const first = render(wrap(<HoondokPrefsSync />));
      await waitFor(() => expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull());
      expect(puts()).toHaveLength(1);
      first.unmount();
      // 같은 탭에 다시 생긴 오늘 임시본 — 간직하기를 누르지 않았다
      seedDraft({ at: 2, completed: [1] }, { saved_at: Date.now() + 1 });
      vi.mocked(hoondokRequest).mockClear();
      render(wrap(<HoondokPrefsSync />));
      await waitFlush();
      expect(puts()).toHaveLength(0);
      expect(draftProgress()?.completed).toEqual([1]);
    });

    it("다른 날 임시본은 레이아웃이 넘기지 않는다", async () => {
      seedDraft({ at: 2, completed: [1] }, { open_date: "2026-12-01" });
      sessionStorage.setItem(KEEP_KEY, "1");
      mockApi(serverWithRecord());
      render(wrap(<HoondokPrefsSync />));
      // flush 가 돌았다(맞춤 답 조회) — 임시본 넘기기는 그 앞에서 판단한다
      await waitFor(() =>
        expect(vi.mocked(hoondokRequest).mock.calls.some(([path]) => path === "/hoondok/me/personal")).toBe(true),
      );
      await act(async () => {
        await Promise.resolve();
      });
      expect(puts()).toHaveLength(0);
      expect(sessionStorage.getItem(DRAFT_KEY)).not.toBeNull();
    });
  });
});

describe("마치고 남기는 훈독 카드", () => {
  const cardFrom = (body: { content_id: string; sentence: string; include_vow: boolean }) => ({
    record_id: "rec-1",
    open_date: CONTENT.open_date,
    sentence: body.sentence,
    source_label: "천성경 1권",
    work_title: "천성경",
    include_vow: body.include_vow,
    vow: null,
    kept_at: "2026-12-02T01:00:00Z",
    shared_at: null,
    collection_ids: [],
  });
  const cardPuts = () =>
    vi
      .mocked(hoondokRequest)
      .mock.calls.filter(([path, init]) => path === "/hoondok/me/meditate/record/card" && init?.method === "PUT");
  const withCards = (extra: Routes = {}) =>
    signedIn({
      "GET /hoondok/me/meditate/record/cards": { items: [] },
      "PUT /hoondok/me/meditate/record/card": cardFrom,
      "DELETE /hoondok/me/meditate/record/cards/rec-1": undefined,
      ...extra,
    });

  it("로그인해 마치면 저절로 한 번 남기고, 남기지 않기를 고르면 빼고 이 기기에 표시한 뒤 다시 남길 수 있다", async () => {
    mockApi(withCards());
    render(wrap(<MeditateFlow serverSlot="day" />));
    await finishShort();
    expect(await screen.findByText("내 카드에 남겼어요")).toBeInTheDocument();
    // 로그인 마침 화면에는 비로그인 간직하기 줄이 없다
    expect(screen.queryByRole("button", { name: "간직하기" })).toBeNull();
    expect(screen.queryByText(/‘간직하기’를 눌러 로그인하면/)).toBeNull();
    expect(cardPuts()).toHaveLength(1);
    expect(JSON.parse(String(cardPuts()[0][1]?.body))).toMatchObject({ content_id: CONTENT.id });
    fireEvent.click(screen.getByRole("button", { name: "내 카드에서 빼기" }));
    expect(await screen.findByText("내 카드에서 뺐어요. 밑줄과 훈독 기록은 남아요.")).toBeInTheDocument();
    expect(hoondokRequest).toHaveBeenCalledWith(
      "/hoondok/me/meditate/record/cards/rec-1",
      expect.objectContaining({ method: "DELETE" }),
    );
    expect(localStorage.getItem(`hoondok:card-off:meditate:${USER_ID}`)).toBe(CONTENT.open_date);
    fireEvent.click(screen.getByRole("button", { name: "다시 남기기" }));
    expect(await screen.findByText("내 카드에 남겼어요")).toBeInTheDocument();
    expect(cardPuts()).toHaveLength(2);
    expect(localStorage.getItem(`hoondok:card-off:meditate:${USER_ID}`)).toBeNull();
  });

  it("남기지 않기를 고른 날은 다시 열어도(예전 기기 진행 정리 뒤에도) 저절로 남기지 않는다", async () => {
    localStorage.setItem(`hoondok:card-off:meditate:${USER_ID}`, CONTENT.open_date);
    localStorage.setItem(LEGACY_KEY, JSON.stringify({ ...freshProgress(), at: 2, completed: [1] }));
    mockApi(
      withCards({
        "GET /hoondok/me/meditate/record": recordOf({
          at: 4,
          short: true,
          completed: [1, 4],
          prayed: true,
          finished: true,
        }),
      }),
    );
    render(wrap(<MeditateFlow serverSlot="day" />));
    expect(await screen.findByText("내 카드에서 뺐어요. 밑줄과 훈독 기록은 남아요.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "다시 남기기" })).toBeInTheDocument();
    await waitFor(() => expect(localStorage.getItem(LEGACY_KEY)).toBeNull());
    expect(cardPuts()).toHaveLength(0);
    expect(localStorage.getItem(`hoondok:card-off:meditate:${USER_ID}`)).toBe(CONTENT.open_date);
  });

  it("서버가 남길 수 없다고 하면(422) 카드 줄을 조용히 숨긴다", async () => {
    mockApi(withCards({ "PUT /hoondok/me/meditate/record/card": new ApiError(422, "그날 문장이 아니에요") }));
    render(wrap(<MeditateFlow serverSlot="day" />));
    await finishShort();
    await waitFor(() => expect(cardPuts()).toHaveLength(1));
    expect(screen.queryByText("내 카드에 남겼어요")).toBeNull();
    expect(screen.queryByText(/카드를 남기지 못했어요/)).toBeNull();
  });

  it("내 카드 목록을 못 읽은 동안은 저절로 남기지 않고(이미 고른 문장·다짐을 덮어쓰지 않게), 다시 읽히면 남긴다", async () => {
    const routes = withCards({
      "GET /hoondok/me/meditate/record/cards": new ApiError(503, "잠시 뒤"),
      "GET /hoondok/me/meditate/record": recordOf({
        at: 4,
        short: true,
        completed: [1, 4],
        prayed: true,
        finished: true,
      }),
    });
    mockApi(routes);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MeditateFlow serverSlot="day" />
      </QueryClientProvider>,
    );
    // 훅의 retry: 1 까지 모두 실패해 오류로 끝난 뒤에 본다
    const listKey = meditationCardsKey(USER_ID);
    await waitFor(() => expect(client.getQueryState(listKey)?.status).toBe("error"), { timeout: 4000 });
    await act(async () => {});
    expect(cardPuts()).toHaveLength(0);

    routes["GET /hoondok/me/meditate/record/cards"] = { items: [] };
    await act(() => client.refetchQueries({ queryKey: listKey }));
    expect(await screen.findByText("내 카드에 남겼어요")).toBeInTheDocument();
    expect(cardPuts()).toHaveLength(1);
  });

  it("비로그인 마침 화면에는 카드 줄이 없고 카드 API 를 부르지 않는다", async () => {
    mockApi(GUEST);
    render(wrap(<MeditateFlow serverSlot="day" />));
    await finishShort();
    expect(await screen.findByRole("button", { name: "간직하기" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "내 카드에서 빼기" })).toBeNull();
    expect(vi.mocked(hoondokRequest).mock.calls.some(([path]) => String(path).includes("/record/card"))).toBe(false);
  });
});

describe("로그아웃", () => {
  it("탭의 비로그인 임시본(hoondok:guest:*)을 지운다", async () => {
    mockApi({ "POST /hoondok/auth/logout": {} });
    seedDraft({ at: 2, completed: [1] });
    sessionStorage.setItem("hoondok:guest:other", "1");
    sessionStorage.setItem("keep:me", "1");
    const client = new QueryClient();
    const { result } = renderHook(() => useLogout(), {
      wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
    });
    await act(() => result.current.mutateAsync({ clearDevice: false }));
    expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull();
    expect(sessionStorage.getItem("hoondok:guest:other")).toBeNull();
    expect(sessionStorage.getItem("keep:me")).toBe("1");
  });

  it("알림 구독 해지가 끝나지 않아도 로그아웃은 끝난다", async () => {
    mockApi({ "POST /hoondok/auth/logout": {} });
    const getRegistrations = vi.fn(() => new Promise<never>(() => {}));
    vi.stubGlobal("navigator", { ...navigator, serviceWorker: { getRegistrations } });
    try {
      const client = new QueryClient();
      client.setQueryData(["hoondok", "me"], { id: "u1" });
      const { result } = renderHook(() => useLogout(), {
        wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
      });
      await act(() => result.current.mutateAsync({ clearDevice: false }));
      expect(getRegistrations).toHaveBeenCalledOnce();
      expect(client.getQueryData(["hoondok", "me"])).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
