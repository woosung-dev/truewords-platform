import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { ApiError } from "@truewords/api-client-ts";
import type { PersonalAnswers as AccountAnswers } from "@truewords/api-client-ts/types";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 맞춤 첫 말씀 답의 계정 저장 (API-HD-126~128) — 로그인/비로그인 분기·1회 올리기(계정 값 우선)·로그아웃·문구.
vi.mock("@/features/hoondok/personal/personal-api", () => ({
  personalAPI: { get: vi.fn(), put: vi.fn(), clear: vi.fn() },
}));
const session = vi.hoisted(() => ({ user: null as { id: string; email: string; display_name: string } | null }));
vi.mock("@/features/identity/use-current-user", () => ({
  CURRENT_USER_KEY: ["hoondok", "me"],
  useCurrentUser: () => ({ user: session.user, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("@/features/hoondok/cards/api", () => ({
  cardsAPI: { list: vi.fn(async () => ({ items: [] })), today: vi.fn() },
}));

import {
  clearPersonalCache,
  flushPersonal,
  PERSONAL_SEND_DELAY_MS,
  sendPersonalOutbox,
  setPersonalUser,
} from "@/features/hoondok/personal/account-personal";
import { InterestsScreen } from "@/features/hoondok/personal/components/interests-screen";
import { MoodSettingsCard } from "@/features/hoondok/personal/components/mood-settings";
import { personalAPI } from "@/features/hoondok/personal/personal-api";
import { ANSWERS_KEY } from "@/features/hoondok/personal/storage";
import { usePersonalAnswers } from "@/features/hoondok/personal/use-personal";

const EMPTY: AccountAnswers = {
  interests: [],
  moods: [],
  reading_time: null,
  reading_length: null,
  updated_at: null,
} as AccountAnswers;
const ACCOUNT: AccountAnswers = { ...EMPTY, interests: ["prayer"], moods: ["thankful"] };

function storedKeys(prefix: string): string[] {
  return Object.keys(localStorage).filter((key) => key.startsWith(prefix));
}

function answers() {
  return renderHook(() => usePersonalAnswers()).result;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  clearPersonalCache();
  session.user = null;
  vi.mocked(personalAPI.get).mockResolvedValue(EMPTY);
  vi.mocked(personalAPI.put).mockImplementation(async (body) => ({
    ...EMPTY,
    interests: body.interests ?? [],
    moods: body.moods ?? [],
    reading_time: body.reading_time ?? null,
    reading_length: body.reading_length ?? null,
  }));
  vi.mocked(personalAPI.clear).mockResolvedValue(undefined);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("맞춤 첫 말씀 답 — 로그인 여부", () => {
  it("비로그인이면 이 기기에 남고 계정으로 보내지 않는다", () => {
    const result = answers();
    act(() => result.current.save({ interests: ["family"], moods: ["tired"] }));
    expect(JSON.parse(localStorage.getItem(ANSWERS_KEY) ?? "{}").interests).toEqual(["family"]);
    expect(result.current.answers.moods).toEqual(["tired"]);
    expect(storedKeys("hoondok:outbox:personal:")).toEqual([]);
    expect(personalAPI.put).not.toHaveBeenCalled();
  });

  it("로그인이면 화면에 바로 반영하고 잠시 뒤 계정으로 보낸다 — 기기 원본 키에는 쓰지 않는다", async () => {
    vi.useFakeTimers();
    setPersonalUser("u1");
    const result = answers();
    act(() => result.current.save({ interests: ["family"], moods: ["tired"], readingTime: "dawn" }));
    expect(result.current.answers.interests).toEqual(["family"]);
    expect(localStorage.getItem(ANSWERS_KEY)).toBeNull();
    expect(personalAPI.put).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(PERSONAL_SEND_DELAY_MS + 10);
    expect(personalAPI.put).toHaveBeenCalledTimes(1);
    expect(vi.mocked(personalAPI.put).mock.calls[0]?.[0]).toEqual({
      interests: ["family"],
      moods: ["tired"],
      reading_time: "dawn",
      reading_length: null,
      source: "user",
    });
    expect(storedKeys("hoondok:outbox:personal:")).toEqual([]);
  });

  it("보내기가 네트워크로 실패해도 값은 남고 다음에 다시 보낸다", async () => {
    vi.useFakeTimers();
    setPersonalUser("u1");
    vi.mocked(personalAPI.put).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const result = answers();
    act(() => result.current.save({ moods: ["lonely"] }));
    await vi.advanceTimersByTimeAsync(PERSONAL_SEND_DELAY_MS + 10);
    expect(personalAPI.put).toHaveBeenCalledTimes(1);
    expect(result.current.answers.moods).toEqual(["lonely"]);
    await sendPersonalOutbox("u1");
    expect(personalAPI.put).toHaveBeenCalledTimes(2);
    expect(vi.mocked(personalAPI.put).mock.calls[1]?.[0]).toMatchObject({ moods: ["lonely"], source: "user" });
  });

  it("모두 지우면 계정에서도 지운다(DELETE)", async () => {
    setPersonalUser("u1");
    vi.mocked(personalAPI.get).mockResolvedValueOnce(ACCOUNT);
    await flushPersonal("u1");
    const result = answers();
    expect(result.current.answers.interests).toEqual(["prayer"]);
    act(() => result.current.clear());
    expect(result.current.answers.interests).toEqual([]);
    await sendPersonalOutbox("u1");
    expect(personalAPI.clear).toHaveBeenCalledTimes(1);
    expect(personalAPI.put).not.toHaveBeenCalled();
  });
});

describe("맞춤 첫 말씀 답 — 로그인 뒤 1회 올리기", () => {
  it("계정이 비었으면 기기 답을 source=device 로 올리고 기기 원본 키를 지운다", async () => {
    localStorage.setItem("hoondok:device-owner", "u1");
    localStorage.setItem(ANSWERS_KEY, JSON.stringify({ interests: ["family"], moods: ["tired"] }));
    setPersonalUser("u1");
    // 올리기 전에도 방금 고른 답이 보인다(가입 직후)
    expect(answers().current.answers.interests).toEqual(["family"]);
    vi.mocked(personalAPI.get).mockResolvedValueOnce({ ...EMPTY, interests: ["family"], moods: ["tired"] });
    await flushPersonal("u1");
    expect(vi.mocked(personalAPI.put).mock.calls[0]?.[0]).toMatchObject({
      interests: ["family"],
      moods: ["tired"],
      source: "device",
    });
    expect(localStorage.getItem(ANSWERS_KEY)).toBeNull();
    expect(answers().current.answers.interests).toEqual(["family"]);
    await flushPersonal("u1");
    expect(personalAPI.put).toHaveBeenCalledTimes(1);
  });

  it("계정에 이미 답이 있으면 계정 값이 이기고 기기 값은 버린다", async () => {
    localStorage.setItem("hoondok:device-owner", "u1");
    localStorage.setItem(ANSWERS_KEY, JSON.stringify({ interests: ["family"] }));
    // 서버는 계정에 답이 있으면 device 업로드를 무시하고 계정 값을 돌려준다
    vi.mocked(personalAPI.put).mockResolvedValueOnce(ACCOUNT);
    vi.mocked(personalAPI.get).mockResolvedValueOnce(ACCOUNT);
    setPersonalUser("u1");
    await flushPersonal("u1");
    expect(localStorage.getItem(ANSWERS_KEY)).toBeNull();
    expect(answers().current.answers.interests).toEqual(["prayer"]);
  });

  it("다른 계정의 기기 답은 올리지 않는다", async () => {
    localStorage.setItem("hoondok:device-owner", "u2");
    localStorage.setItem(ANSWERS_KEY, JSON.stringify({ interests: ["family"] }));
    setPersonalUser("u1");
    expect(answers().current.answers.interests).toEqual([]);
    await flushPersonal("u1");
    expect(personalAPI.put).not.toHaveBeenCalled();
  });

  it("서버가 4xx 로 거절한 기기 답은 다시 올리지 않고 지운다", async () => {
    localStorage.setItem("hoondok:device-owner", "u1");
    localStorage.setItem(ANSWERS_KEY, JSON.stringify({ interests: ["family"] }));
    vi.mocked(personalAPI.put).mockRejectedValueOnce(new ApiError(422, { message: "invalid" }));
    setPersonalUser("u1");
    await flushPersonal("u1");
    expect(localStorage.getItem(ANSWERS_KEY)).toBeNull();
  });

  it("로그아웃하면 계정 답 사본과 보낼 몫을 지운다", async () => {
    vi.mocked(personalAPI.get).mockResolvedValueOnce(ACCOUNT);
    setPersonalUser("u1");
    await flushPersonal("u1");
    const result = answers();
    act(() => result.current.save({ moods: ["tired"] }));
    expect(storedKeys("hoondok:personal:account:")).toHaveLength(1);
    expect(storedKeys("hoondok:outbox:personal:")).toHaveLength(1);
    clearPersonalCache();
    expect(storedKeys("hoondok:personal:account:")).toEqual([]);
    expect(storedKeys("hoondok:outbox:personal:")).toEqual([]);
    expect(answers().current.answers).toMatchObject({ interests: [], moods: [] });
  });
});

describe("맞춤 첫 말씀 답 — 저장 위치 문구", () => {
  function wrap(node: ReactNode) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
  }

  it("로그인이면 '내 계정에 남아요', 지우면 계정에서 지웠다고 알린다", async () => {
    session.user = { id: "u1", email: "a@example.com", display_name: "은혜" };
    vi.mocked(personalAPI.get).mockResolvedValueOnce(ACCOUNT);
    setPersonalUser("u1");
    await flushPersonal("u1");
    wrap(<InterestsScreen />);
    expect(screen.getByText("고른 답은 내 계정에 남아요")).toBeInTheDocument();
    expect(screen.queryByText(/이 기기에만|나만 봐요/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "모두 지우기" }));
    expect(screen.getByText(/계정에서 지워져요/)).toBeInTheDocument();
  });

  it("비로그인이면 '로그인하면 계정에 남아요'", () => {
    wrap(<InterestsScreen />);
    expect(screen.getByText("고른 답은 로그인하면 계정에 남아요")).toBeInTheDocument();
  });
});

describe("설정 요즘 마음 — 계정 답을 받기 전", () => {
  it("로그인했는데 계정 답을 아직 못 받았으면 고르기를 막는다 — 빈 답 위에 마음만 저장해 관심 주제가 지워지지 않게", async () => {
    session.user = { id: "u1", email: "a@b.c", display_name: "효진" };
    vi.mocked(personalAPI.get).mockResolvedValue(ACCOUNT);
    setPersonalUser("u1");
    render(<MoodSettingsCard />);
    expect(screen.getByRole("button", { name: "요즘 마음 고르기" })).toBeDisabled();
    expect(personalAPI.put).not.toHaveBeenCalled();

    // 계정 답을 받으면 열리고, 마음만 바꿔도 관심 주제는 그대로 보낸다
    await act(() => flushPersonal("u1"));
    fireEvent.click(screen.getByRole("button", { name: "요즘 마음 바꾸기" }));
    fireEvent.click(screen.getByRole("button", { name: "지쳤어요" }));
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await act(() => sendPersonalOutbox("u1"));
    expect(personalAPI.put).toHaveBeenCalledTimes(1);
    expect(vi.mocked(personalAPI.put).mock.calls[0][0]).toMatchObject({
      interests: ["prayer"],
      moods: ["thankful", "tired"],
      source: "user",
    });
  });

  it("비로그인은 기다리지 않고 바로 고른다", () => {
    render(<MoodSettingsCard />);
    expect(screen.getByRole("button", { name: "요즘 마음 고르기" })).toBeEnabled();
  });
});
