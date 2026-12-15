import { ApiError } from "@truewords/api-client-ts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { libraryAPI } from "@/features/hoondok/library/api";
import { writeLastReading } from "@/features/hoondok/library/last-reading";
import { markRead } from "@/features/hoondok/library/read-ranges";
import { flushReading, readOutboxRaw, SEND_DELAY_MS, sendReadOutbox } from "@/features/hoondok/library/read-sync";
import { recordRead } from "@/features/hoondok/library/use-read-sync";

vi.mock("@/features/hoondok/library/api", () => ({
  libraryAPI: {
    addReadRanges: vi.fn(),
    readingPositions: vi.fn(),
    saveReadingPosition: vi.fn(),
  },
}));

const USER = "user-1";
const RANGES_KEY = "hoondok:read:ranges";
const LAST_KEY = "hoondok:read:last";
const position = (updated_at: string) => ({
  volume: "다른 권",
  chunk_index: 3,
  updated_at,
  work_title: "다른 권",
  series: null,
  label: "다른 권",
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.mocked(libraryAPI.addReadRanges).mockResolvedValue({ items: [] });
  vi.mocked(libraryAPI.readingPositions).mockResolvedValue({ items: [] });
});
afterEach(() => vi.useRealTimers());

describe("읽음 표시 — 로그인/비로그인 갈래", () => {
  it("비로그인은 기기에만 남기고 서버를 부르지 않는다", () => {
    recordRead(null, "말씀 1권", 0, 19);
    expect(JSON.parse(localStorage.getItem(RANGES_KEY) ?? "null").ranges["말씀 1권"]).toEqual([[0, 19]]);
    expect(libraryAPI.addReadRanges).not.toHaveBeenCalled();
  });

  it("로그인은 기기 키를 쓰지 않고 모았다가 잠시 뒤 한 번에 보낸다", async () => {
    vi.useFakeTimers();
    recordRead(USER, "말씀 1권", 0, 19);
    recordRead(USER, "말씀 1권", 20, 39);
    recordRead(USER, "말씀 2권", 0, 9);
    expect(localStorage.getItem(RANGES_KEY)).toBeNull();
    expect(libraryAPI.addReadRanges).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(SEND_DELAY_MS);
    expect(libraryAPI.addReadRanges).toHaveBeenCalledTimes(1);
    const [body] = vi.mocked(libraryAPI.addReadRanges).mock.calls[0] ?? [];
    expect(body?.items).toEqual(
      expect.arrayContaining([
        { volume: "말씀 1권", ranges: [[0, 39]] },
        { volume: "말씀 2권", ranges: [[0, 9]] },
      ]),
    );
    expect(readOutboxRaw(USER)).toBeNull();
  });

  it("떠날 때는 기다리지 않고 keepalive 로 보낸다", async () => {
    vi.useFakeTimers();
    recordRead(USER, "말씀 1권", 0, 19);
    await sendReadOutbox(USER, { keepalive: true });
    expect(libraryAPI.addReadRanges).toHaveBeenCalledWith({ items: [{ volume: "말씀 1권", ranges: [[0, 19]] }] }, true);
    await vi.advanceTimersByTimeAsync(SEND_DELAY_MS);
    expect(libraryAPI.addReadRanges).toHaveBeenCalledTimes(1);
  });

  it("다시 보낼 수 있는 실패는 outbox 를 남기고 다음에 보낸다", async () => {
    vi.mocked(libraryAPI.addReadRanges).mockRejectedValueOnce(new ApiError(503, { message: "down" }));
    vi.useFakeTimers();
    recordRead(USER, "말씀 1권", 0, 19);
    await vi.advanceTimersByTimeAsync(SEND_DELAY_MS);
    expect(readOutboxRaw(USER)).not.toBeNull();
    await sendReadOutbox(USER);
    expect(libraryAPI.addReadRanges).toHaveBeenCalledTimes(2);
    expect(readOutboxRaw(USER)).toBeNull();
  });

  it("비어 있으면 요청하지 않는다", async () => {
    await sendReadOutbox(USER, { keepalive: true });
    expect(libraryAPI.addReadRanges).not.toHaveBeenCalled();
  });
});

describe("로그인 뒤 1회 올리기", () => {
  beforeEach(() => {
    localStorage.setItem("hoondok:device-owner", USER);
  });

  it("기기 주인이 이 계정이 아니면(로그인 정리 전·다른 계정) 기기 값을 올리지 않는다", async () => {
    localStorage.setItem("hoondok:device-owner", "someone-else");
    markRead("말씀 1권", 0, 19);
    expect(await flushReading(USER)).toBe(0);
    expect(libraryAPI.addReadRanges).not.toHaveBeenCalled();
    expect(localStorage.getItem(RANGES_KEY)).not.toBeNull();
  });

  it("기기 읽음 표시를 한 번 올리고 기기 키를 지운다", async () => {
    markRead("말씀 1권", 0, 19);
    expect(await flushReading(USER)).toBe(1);
    expect(libraryAPI.addReadRanges).toHaveBeenCalledWith({ items: [{ volume: "말씀 1권", ranges: [[0, 19]] }] });
    expect(localStorage.getItem(RANGES_KEY)).toBeNull();
    expect(await flushReading(USER)).toBe(0);
    expect(libraryAPI.addReadRanges).toHaveBeenCalledTimes(1);
  });

  it("다시 보낼 수 있는 실패면 기기 값을 남긴다", async () => {
    vi.mocked(libraryAPI.addReadRanges).mockRejectedValueOnce(new TypeError("offline"));
    markRead("말씀 1권", 0, 19);
    expect(await flushReading(USER)).toBe(0);
    expect(localStorage.getItem(RANGES_KEY)).not.toBeNull();
  });

  it("계정에 이어 읽기가 없으면 기기 위치를 올리고 지운다", async () => {
    writeLastReading({ volume: "말씀 1권", chunkIndex: 20 });
    expect(await flushReading(USER)).toBe(1);
    expect(libraryAPI.saveReadingPosition).toHaveBeenCalledWith("말씀 1권", 20);
    expect(localStorage.getItem(LAST_KEY)).toBeNull();
  });

  it("계정 기록이 더 최근이면 기기 위치를 올리지 않고 지운다", async () => {
    vi.mocked(libraryAPI.readingPositions).mockResolvedValue({ items: [position("2026-12-15T10:00:00")] });
    writeLastReading({ volume: "말씀 1권", chunkIndex: 20, at: Date.parse("2026-12-15T09:00:00Z") });
    expect(await flushReading(USER)).toBe(0);
    expect(libraryAPI.saveReadingPosition).not.toHaveBeenCalled();
    expect(localStorage.getItem(LAST_KEY)).toBeNull();
  });

  it("기기 위치가 더 최근이면 올린다", async () => {
    vi.mocked(libraryAPI.readingPositions).mockResolvedValue({ items: [position("2026-12-15T10:00:00Z")] });
    writeLastReading({ volume: "말씀 1권", chunkIndex: 20, at: Date.parse("2026-12-15T11:00:00Z") });
    expect(await flushReading(USER)).toBe(1);
    expect(libraryAPI.saveReadingPosition).toHaveBeenCalledWith("말씀 1권", 20);
  });

  it("시각이 없는 예전 기기 위치는 계정 기록이 있으면 올리지 않는다", async () => {
    vi.mocked(libraryAPI.readingPositions).mockResolvedValue({ items: [position("2026-12-15T10:00:00Z")] });
    localStorage.setItem(LAST_KEY, JSON.stringify({ volume: "말씀 1권", chunk_index: 20 }));
    expect(await flushReading(USER)).toBe(0);
    expect(libraryAPI.saveReadingPosition).not.toHaveBeenCalled();
    expect(localStorage.getItem(LAST_KEY)).toBeNull();
  });
});
