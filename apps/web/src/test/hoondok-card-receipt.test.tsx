import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { CardPublic } from "@truewords/api-client-ts/types";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCardReceipt } from "@/features/hoondok/cards/use-cards";
import type { WeeklyBookmarkResponse } from "@/features/hoondok/weekly/api";

// 이번 주 봉투를 한 번 열면 그 주 내내 열린 채다 (SCR-PWA-038). 훅·저장소·요청을 실제로 태운다.
const CARD: CardPublic = {
  id: "c-week",
  text: "사랑은 주고 잊어버리는 것입니다.",
  volume: "천성경 제1편",
  chunk_id: "chunk-1",
  chunk_index: 1,
  work_title: "천성경",
  source_label: "천성경 제1편 1장 1",
  topic: "사랑",
  can_read_full_text: true,
};
const WEEK = "2026-12-20";
const THU = new Date("2026-12-24T03:00:00Z"); // KST 목 12:00
const FRI = new Date("2026-12-25T03:00:00Z"); // KST 금 12:00
const SUN = new Date("2026-12-27T03:00:00Z"); // KST 다음 주일 12:00

/** 계정 서버 흉내. 홈이 카드를 넣기만 해도 받은 기록(received)은 남고, 봉투를 연 표시(opened)는 따로다 */
const server = { loggedIn: false, opened: false, openCalls: 0 };
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
function weekly(): WeeklyBookmarkResponse {
  const empty = { pinned: false, pinned_on: null, lines: [], star_dates: [] };
  return {
    today: "2026-12-24",
    this_week: { ...empty, week_start: WEEK, card: CARD, basis: "general", opened: server.opened },
    last_week: { ...empty, week_start: "2026-12-13", card: null, basis: null, opened: false },
    last_week_topics: [],
    has_pinned_week: false,
  };
}
const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!server.loggedIn) return json({ detail: "unauthorized" }, 401);
  if (url.includes("/hoondok/auth/me")) return json({ user: { id: "u1", email: "a@b.c", display_name: "효진" } });
  if (url.endsWith("/weekly-bookmark/open")) {
    server.openCalls += 1;
    server.opened = true;
    return json(weekly());
  }
  if (url.endsWith("/weekly-bookmark")) return json(weekly());
  const item = { card: CARD, received_on: "2026-12-24", shared_at: null };
  if (url.includes("/receive")) return json(item);
  return json({ shelves: [], items: [{ ...item, collection_ids: [] }] });
});

/** 새 진입(새로고침·재접속)마다 캐시가 빈 화면 */
function visit(cardId = CARD.id) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useCardReceipt(cardId), { wrapper });
}
async function openEnvelope() {
  const view = visit();
  await waitFor(() => expect(view.result.current.isResolved).toBe(true));
  expect(view.result.current.isReceived).toBe(false);
  act(() => view.result.current.markReceived(CARD.id));
  await waitFor(() => expect(view.result.current.isReceived).toBe(true));
  if (server.loggedIn) await waitFor(() => expect(server.opened).toBe(true));
  view.unmount();
}

beforeEach(() => {
  Object.assign(server, { loggedIn: false, opened: false, openCalls: 0 });
  window.localStorage.clear();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(THU);
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("이번 주 봉투는 한 번 열면 그 주 내내 열려 있다", () => {
  it.each([false, true])("같은 기기에서 다음 날 다시 와도 열려 있다 (로그인 %s)", async (loggedIn) => {
    server.loggedIn = loggedIn;
    await openEnvelope();
    vi.setSystemTime(FRI);
    const { result } = visit();
    await waitFor(() => expect(result.current.isResolved).toBe(true));
    expect(result.current.isReceived).toBe(true);
  });

  it("로그인: 다음 날 다른 브라우저(기기 기록 없음)에서도 열려 있다", async () => {
    server.loggedIn = true;
    await openEnvelope();
    window.localStorage.clear();
    vi.setSystemTime(FRI);
    const { result } = visit();
    await waitFor(() => expect(result.current.isResolved).toBe(true));
    expect(result.current.isReceived).toBe(true);
  });

  it("로그인: 카드가 정해지기만 하고 열지 않았으면 새로고침해도 봉투다", async () => {
    server.loggedIn = true;
    const { result } = visit();
    await waitFor(() => expect(result.current.isResolved).toBe(true));
    expect(result.current.isReceived).toBe(false);
  });

  it("로그인: 기기에서 열었는데 계정에 없으면 다시 알리고, 이미 있으면 보내지 않는다", async () => {
    server.loggedIn = true;
    window.localStorage.setItem("hoondok:card:received:u1", `2026-12-24|${CARD.id}`);
    const first = visit();
    await waitFor(() => expect(server.openCalls).toBe(1));
    first.unmount();
    const { result } = visit();
    await waitFor(() => expect(result.current.isResolved).toBe(true));
    expect(server.openCalls).toBe(1);
  });

  it("다음 주일이 되면 같은 카드라도 새 봉투다", async () => {
    await openEnvelope();
    vi.setSystemTime(SUN);
    const { result } = visit();
    await waitFor(() => expect(result.current.isResolved).toBe(true));
    expect(result.current.isReceived).toBe(false);
  });
});
