import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatKstDate } from "@/features/hoondok/today";
import { MissionPeople } from "@/features/hoondok/together/components/mission-people";
import { TogetherDoneNotice } from "@/features/hoondok/together/components/together-card";
import { TogetherLine } from "@/features/hoondok/together/components/together-line";

// 함께 읽는 사람들 1단계 (PLAN-HD-009, API-HD-029). fetch 만 바꿔 끼워 실제 API 경로로 검증한다.
const fetchMock = vi.fn<typeof fetch>();
const TODAY = formatKstDate().iso;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
function respond(make: () => Response) {
  fetchMock.mockImplementation(async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("/hoondok/today/together")) return make();
    return json({ detail: "not found" }, 404);
  });
}
const shown = (count: number) => () => json({ date: TODAY, count, is_shown: true, threshold: 10 });
const hidden = () => json({ date: TODAY, count: null, is_shown: false, threshold: 10 });

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("TogetherDoneNotice (훈독하기 완료 뒤)", () => {
  it("기록된 완료 + 기준 이상이면 '당신까지 N명'", async () => {
    respond(shown(1285));
    render(wrap(<TogetherDoneNotice isCounted />));
    const line = await screen.findByText(/당신까지/);
    expect(line).toHaveTextContent("당신까지 1,285명이 함께 읽었어요");
  });

  it("기준 미만이면 대체 문구", async () => {
    respond(hidden);
    render(wrap(<TogetherDoneNotice isCounted />));
    expect(await screen.findByText("오늘도 식구들과 함께 읽었어요")).toBeInTheDocument();
    expect(screen.queryByText(/당신까지/)).toBeNull();
  });

  it("집계에 없는 완료(비로그인·저장 실패)는 숫자가 있어도 '당신까지' 를 쓰지 않는다", async () => {
    respond(shown(40));
    render(wrap(<TogetherDoneNotice isCounted={false} />));
    expect(await screen.findByText("오늘도 식구들과 함께 읽었어요")).toBeInTheDocument();
    expect(screen.queryByText(/당신까지/)).toBeNull();
  });

  it("오류면 한 줄을 그리지 않는다", async () => {
    respond(() => json({ detail: "boom" }, 503));
    const { container } = render(wrap(<TogetherDoneNotice isCounted />));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() => expect(container).toBeEmptyDOMElement(), { timeout: 4000 }); // 훅의 retry 1회(1초) 뒤
  });
});

describe("MissionPeople (홈 실천 카드 N명)", () => {
  const withMissions = () =>
    json({
      date: TODAY,
      count: null,
      is_shown: false,
      threshold: 10,
      missions: [
        { kind: "meditate", count: 4748, is_shown: true },
        { kind: "study", count: null, is_shown: false },
      ],
    });

  it("기준 이상인 미션만 숫자를 그린다", async () => {
    respond(withMissions);
    render(
      wrap(
        <>
          <MissionPeople kind="meditate" />
          <MissionPeople kind="study" />
          <MissionPeople kind="pray" />
        </>,
      ),
    );
    expect(await screen.findByText("오늘 4,748명이 훈독을 마쳤어요")).toBeInTheDocument();
    expect(screen.queryByTestId("mission-people-study")).toBeNull();
    expect(screen.queryByTestId("mission-people-pray")).toBeNull();
  });

  it("훈독과 별이 같은 수면 함께한 식구 문장만 남긴다", async () => {
    respond(() =>
      json({
        date: TODAY,
        count: 14,
        is_shown: true,
        threshold: 10,
        any_is_shown: true,
        any_count: 14,
        missions: [{ kind: "meditate", count: 14, is_shown: true }],
      }),
    );
    render(
      wrap(
        <>
          <MissionPeople kind="meditate" />
          <TogetherLine />
        </>,
      ),
    );
    expect(await screen.findByTestId("together-line")).toHaveTextContent("14명");
    expect(screen.queryByTestId("mission-people-meditate")).toBeNull();
  });

  it("예전 응답(missions 없음)이면 아무것도 그리지 않는다", async () => {
    respond(shown(1284));
    render(wrap(<MissionPeople kind="meditate" />));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByTestId("mission-people-meditate")).toBeNull();
  });
});

describe("TogetherLine (홈 실천 카드 아래 합친 한 줄)", () => {
  const withAny = (any_count: number | null) => () =>
    json({
      date: TODAY,
      count: null,
      is_shown: false,
      threshold: 3,
      missions: [],
      any_count,
      any_is_shown: any_count !== null,
    });

  it("기준 이상이면 서버 합계를 그대로 쓴다 (+1 보정 없음)", async () => {
    respond(withAny(1204));
    render(wrap(<TogetherLine />));
    expect(await screen.findByTestId("together-line")).toHaveTextContent("오늘 식구 1,204명이 말씀과 함께했어요");
  });

  it("기준 미만이면 아무것도 그리지 않는다", async () => {
    respond(withAny(null));
    render(wrap(<TogetherLine />));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByTestId("together-line")).toBeNull();
  });

  it("예전 응답(any_count 없음)이면 아무것도 그리지 않는다", async () => {
    respond(shown(1284));
    render(wrap(<TogetherLine />));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByTestId("together-line")).toBeNull();
  });
});
