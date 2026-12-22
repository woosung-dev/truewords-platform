import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadHero, loadToday } from "@/features/hoondok/api";
import { loadCard, loadTodayCard } from "@/features/hoondok/cards/api";
import { loadNotice } from "@/features/hoondok/notices/api";

// 서버 공개 읽기 로더 — 백엔드가 오류 없이 멈춰도 제한 시간에 각 로더의 실패 경로로 끝난다.

/** 응답하지 않는 백엔드. 실제 fetch 처럼 signal 이 끊기면 그 이유로 거부한다. */
const hang = vi.fn(
  (_input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
    }),
);
const respond = (status: number) => async () => Response.json({ message: "실패" }, { status });

beforeEach(() => {
  vi.useFakeTimers();
  // AbortSignal.timeout 은 가짜 타이머를 따르지 않으므로 setTimeout 으로 바꿔 끼운다
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException("timed out", "TimeoutError")), ms);
    return controller.signal;
  });
  vi.stubGlobal("fetch", hang);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** 제한 직전까지는 기다리고, 제한 시각에 끝난 결과를 돌려준다. */
async function settleAt(promise: Promise<unknown>, ms: number) {
  const settled = vi.fn();
  promise.then(
    (value) => settled({ value }),
    (error: unknown) => settled({ error }),
  );
  await vi.advanceTimersByTimeAsync(ms - 1);
  expect(settled).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(settled).toHaveBeenCalledTimes(1);
  return settled.mock.calls[0][0] as { value?: unknown; error?: unknown };
}

describe("서버 로더 시간 제한", () => {
  it("오늘 말씀은 5초 뒤 none + error — 편성 없는 날과 구분된다", async () => {
    const { value } = await settleAt(loadToday(), 5000);
    expect(value).toMatchObject({ status: "none", reading: null, error: expect.any(String) });
  });

  it("첫 화면 문구는 2초, 오늘 카드는 5초 뒤 null", async () => {
    expect(await settleAt(loadHero(), 2000)).toEqual({ value: null });
    expect(await settleAt(loadTodayCard(), 5000)).toEqual({ value: null });
  });

  it.each([
    ["카드", loadCard],
    ["공지", loadNotice],
  ])("%s 1건은 10초 뒤 던진다 — null(404)로 바꾸지 않는다", async (_name, load) => {
    const { error } = await settleAt(load("id"), 10_000);
    expect(error).toMatchObject({ name: "TimeoutError" });
  });
});

describe("서버 로더 응답 실패", () => {
  it.each([
    ["카드", loadCard],
    ["공지", loadNotice],
  ])("%s 1건은 404·422 만 null, 5xx 는 던진다", async (_name, load) => {
    expect(await load("id", respond(404))).toBeNull();
    expect(await load("id", respond(422))).toBeNull();
    await expect(load("id", respond(503))).rejects.toMatchObject({ status: 503 });
  });

  it("첫 화면 문구·오늘 카드는 5xx 도 null", async () => {
    vi.stubGlobal("fetch", respond(503));
    expect(await loadHero()).toBeNull();
    expect(await loadTodayCard()).toBeNull();
  });
});
