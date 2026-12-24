import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, renderHook, waitFor } from "@testing-library/react";
import { ApiError } from "@truewords/api-client-ts";
import type { UserPrefs } from "@truewords/api-client-ts/types";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/hoondok/prefs/prefs-api", () => ({ prefsAPI: { get: vi.fn(), patch: vi.fn() } }));
vi.mock("@/features/identity/api", () => ({ identityAPI: { me: vi.fn() } }));
vi.mock("@/features/hoondok/note/notes-api", () => ({ notesAPI: { saveDaily: vi.fn(), addPray: vi.fn() } }));
vi.mock("@/features/hoondok/library/api", async (original) => ({
  ...(await original<object>()),
  libraryAPI: {
    recentSearches: vi.fn(),
    addRecentSearches: vi.fn(),
    removeRecentSearch: vi.fn(),
    clearRecentSearches: vi.fn(),
  },
}));

import { readCardLook } from "@/features/hoondok/cards/storage";
import { libraryAPI } from "@/features/hoondok/library/api";
import { readLastColor, writeLastColor } from "@/features/hoondok/library/highlight-prefs";
import {
  appendRecentSearch,
  readRecentSearches,
  uploadDeviceRecentSearches,
} from "@/features/hoondok/library/recent-searches";
import { useRecentSearches } from "@/features/hoondok/library/use-recent-searches";
import { readFavorites, toggleMenuFavorite } from "@/features/hoondok/menu/favorites";
import { notesAPI } from "@/features/hoondok/note/notes-api";
import {
  clearPrefsCache,
  flushPrefs,
  PREFS_SEND_DELAY_MS,
  readAccountPrefs,
  sendPrefsOutbox,
  setPrefsUser,
} from "@/features/hoondok/prefs/account-prefs";
import { prefsAPI } from "@/features/hoondok/prefs/prefs-api";
import { HoondokPrefsSync } from "@/features/hoondok/prefs/prefs-sync";
import { pageReload } from "@/features/hoondok/service-worker";
import { completeSignIn } from "@/features/identity/after-sign-in";
import { identityAPI } from "@/features/identity/api";
import { OWNER_KEY } from "@/features/identity/device-owner";

const CARD = "3f2b8c1e-6d4a-4b7e-9a1c-2e5f8d9b0a17";
const LOOK = { format: "feed", bg: "lake", src: "book" } as const;
const SERVER: UserPrefs = {
  favorites: { menu: ["notes"], works: [] },
  card_looks: {},
  highlight_color: 3,
  updated_at: "2026-12-15T00:00:00Z",
} as UserPrefs;

function storedKeys(store: Storage, prefix: string): string[] {
  return Object.keys(store).filter((key) => key.startsWith(prefix));
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  clearPrefsCache();
  vi.mocked(prefsAPI.patch).mockResolvedValue(SERVER);
  vi.mocked(prefsAPI.get).mockResolvedValue(SERVER);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("화면 설정 — 로그인 여부", () => {
  it("비로그인이면 이 기기에 남고 계정으로 보내지 않는다", () => {
    setPrefsUser(null);
    toggleMenuFavorite("notes");
    writeLastColor(2);
    expect(readAccountPrefs()).toBeNull();
    expect(JSON.parse(localStorage.getItem("hoondok:favorites") ?? "{}").menu).toEqual(["notes"]);
    expect(localStorage.getItem("hoondok:hl-color")).toBe("2");
    expect(prefsAPI.patch).not.toHaveBeenCalled();
  });

  it("로그인이면 화면에 바로 반영하고 잠시 뒤 계정으로 보낸다 — 기기 원본 키에는 쓰지 않는다", async () => {
    vi.useFakeTimers();
    setPrefsUser("u1");
    toggleMenuFavorite("notes");
    writeLastColor(2);
    expect(readFavorites().menu).toEqual(["notes"]);
    expect(readLastColor()).toBe(2);
    expect(localStorage.getItem("hoondok:favorites")).toBeNull();
    expect(localStorage.getItem("hoondok:hl-color")).toBeNull();
    expect(prefsAPI.patch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(PREFS_SEND_DELAY_MS + 10);
    expect(prefsAPI.patch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(prefsAPI.patch).mock.calls[0]?.[0]).toMatchObject({
      source: "user",
      favorites: { menu: ["notes"], works: [] },
      highlight_color: 2,
    });
  });

  it("보내기가 네트워크로 실패해도 값은 남고 다음에 다시 보낸다", async () => {
    vi.useFakeTimers();
    setPrefsUser("u1");
    vi.mocked(prefsAPI.patch).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    writeLastColor(1);
    await vi.advanceTimersByTimeAsync(PREFS_SEND_DELAY_MS + 10);
    expect(prefsAPI.patch).toHaveBeenCalledTimes(1);
    expect(readLastColor()).toBe(1);
    await sendPrefsOutbox("u1");
    expect(prefsAPI.patch).toHaveBeenCalledTimes(2);
    expect(vi.mocked(prefsAPI.patch).mock.calls[1]?.[0]).toMatchObject({ source: "user", highlight_color: 1 });
  });

  it("로그인 뒤 한 번 기기 값을 source=device 로 올리고 원본 키를 지운다", async () => {
    localStorage.setItem("hoondok:device-owner", "u1");
    localStorage.setItem("hoondok:favorites", JSON.stringify({ menu: ["ask"], works: [] }));
    localStorage.setItem(`hoondok:card:look:${CARD}`, JSON.stringify(LOOK));
    localStorage.setItem("hoondok:hl-color", "2");
    vi.mocked(prefsAPI.patch).mockResolvedValueOnce({
      ...SERVER,
      favorites: { menu: ["notes", "ask"], works: [] },
      card_looks: { [CARD]: LOOK },
    });
    setPrefsUser("u1");
    await flushPrefs("u1");
    expect(prefsAPI.patch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(prefsAPI.patch).mock.calls[0]?.[0]).toEqual({
      source: "device",
      favorites: { menu: ["ask"], works: [] },
      card_looks: { [CARD]: LOOK },
      highlight_color: 2,
    });
    expect(localStorage.getItem("hoondok:favorites")).toBeNull();
    expect(localStorage.getItem(`hoondok:card:look:${CARD}`)).toBeNull();
    expect(localStorage.getItem("hoondok:hl-color")).toBeNull();
    // 서버 값(GET)이 화면 값이 된다
    expect(readFavorites().menu).toEqual(["notes"]);
    expect(readLastColor()).toBe(3);
    // 두 번째 진입에는 올릴 것이 없다
    await flushPrefs("u1");
    expect(prefsAPI.patch).toHaveBeenCalledTimes(1);
  });

  it("서버가 4xx 로 거절한 기기 값은 다시 올리지 않고 지운다", async () => {
    localStorage.setItem("hoondok:device-owner", "u1");
    localStorage.setItem("hoondok:hl-color", "2");
    vi.mocked(prefsAPI.patch).mockRejectedValueOnce(new ApiError(422, { message: "invalid" }));
    setPrefsUser("u1");
    await flushPrefs("u1");
    expect(localStorage.getItem("hoondok:hl-color")).toBeNull();
  });

  it("로그아웃하면 계정 설정 캐시를 지워 다음 사람에게 보이지 않는다", async () => {
    vi.mocked(prefsAPI.get).mockResolvedValueOnce({ ...SERVER, card_looks: { [CARD]: LOOK } });
    setPrefsUser("u1");
    await flushPrefs("u1");
    expect(readCardLook(CARD)).toEqual(LOOK);
    clearPrefsCache();
    expect(readAccountPrefs()).toBeNull();
    expect(storedKeys(localStorage, "hoondok:prefs:")).toEqual([]);
    expect(readCardLook(CARD)).toBeNull();
    expect(readFavorites().menu).toEqual([]);
  });
});

describe("최근 검색", () => {
  it("비로그인은 이 탭(sessionStorage)에만 남는다", () => {
    appendRecentSearch("참사랑");
    appendRecentSearch("축복");
    appendRecentSearch("참사랑");
    expect(readRecentSearches()).toEqual(["참사랑", "축복"]);
    expect(localStorage.length).toBe(0);
  });

  it("로그인 뒤 한 번 탭 임시본과 예전 기기 값을 계정으로 올리고 지운다", async () => {
    localStorage.setItem("hoondok:device-owner", "u1");
    appendRecentSearch("축복");
    localStorage.setItem("hoondok:search:recent", JSON.stringify(["참사랑", "축복"]));
    vi.mocked(libraryAPI.addRecentSearches).mockResolvedValue({ items: [] });
    await expect(uploadDeviceRecentSearches("u1")).resolves.toBe(true);
    expect(libraryAPI.addRecentSearches).toHaveBeenCalledWith(["축복", "참사랑"]);
    expect(localStorage.getItem("hoondok:search:recent")).toBeNull();
    expect(readRecentSearches()).toEqual([]);
    await expect(uploadDeviceRecentSearches("u1")).resolves.toBe(false);
    expect(libraryAPI.addRecentSearches).toHaveBeenCalledTimes(1);
  });

  it("올리기가 네트워크로 실패하면 남겨 두고 다음에 다시 올린다", async () => {
    localStorage.setItem("hoondok:device-owner", "u1");
    localStorage.setItem("hoondok:search:recent", JSON.stringify(["참사랑"]));
    vi.mocked(libraryAPI.addRecentSearches).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(uploadDeviceRecentSearches("u1")).resolves.toBe(false);
    expect(localStorage.getItem("hoondok:search:recent")).not.toBeNull();
  });

  it("로그인이면 계정 목록을 쓰고 하나 지우기·모두 지우기를 계정에 보낸다", async () => {
    vi.mocked(identityAPI.me).mockResolvedValue({ user: { id: "u1", email: "a@b.c", display_name: "효진" } } as never);
    vi.mocked(libraryAPI.recentSearches).mockResolvedValue({
      items: [
        { id: "r1", query: "참사랑", searched_at: "2026-12-15T00:00:00Z" },
        { id: "r2", query: "축복", searched_at: "2026-12-14T00:00:00Z" },
      ],
    });
    vi.mocked(libraryAPI.removeRecentSearch).mockResolvedValue(undefined as never);
    vi.mocked(libraryAPI.clearRecentSearches).mockResolvedValue(undefined as never);
    vi.mocked(libraryAPI.addRecentSearches).mockResolvedValue({
      items: [{ id: "r3", query: "평화", searched_at: "2026-12-15T01:00:00Z" }],
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useRecentSearches(), { wrapper });
    await waitFor(() => expect(result.current.items.map((item) => item.query)).toEqual(["참사랑", "축복"]));

    act(() => result.current.remove({ id: "r1", query: "참사랑" }));
    await waitFor(() => expect(result.current.items.map((item) => item.query)).toEqual(["축복"]));
    await waitFor(() => expect(libraryAPI.removeRecentSearch).toHaveBeenCalledWith("r1"));

    act(() => result.current.clear());
    await waitFor(() => expect(result.current.items).toEqual([]));
    await waitFor(() => expect(libraryAPI.clearRecentSearches).toHaveBeenCalledTimes(1));

    act(() => result.current.remember("평화"));
    await waitFor(() => expect(result.current.items.map((item) => item.query)).toEqual(["평화"]));
    await waitFor(() => expect(libraryAPI.addRecentSearches).toHaveBeenCalledWith(["평화"]));
    // 저장 응답 전에 지운 말도 서버에서 지운다
    let resolveAdd: (value: { items: { id: string; query: string; searched_at: string }[] }) => void = () => {};
    vi.mocked(libraryAPI.addRecentSearches).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveAdd = resolve;
      }),
    );
    act(() => result.current.remember("축복"));
    await waitFor(() => expect(result.current.items.map((item) => item.query)).toEqual(["축복", "평화"]));
    act(() => result.current.remove({ id: "", query: "축복" }));
    await act(async () =>
      resolveAdd({
        items: [
          { id: "r4", query: "축복", searched_at: "2026-12-15T02:00:00Z" },
          { id: "r3", query: "평화", searched_at: "2026-12-15T01:00:00Z" },
        ],
      }),
    );
    await waitFor(() => expect(libraryAPI.removeRecentSearch).toHaveBeenCalledWith("r4"));
    expect(result.current.items.map((item) => item.query)).toEqual(["평화"]);
    // 저장 사이 목록 응답이 그 말을 덮어도, 지우지 않은 말은 서버에서 지우지 않는다
    vi.mocked(libraryAPI.removeRecentSearch).mockClear();
    let resolveAdd2: (value: { items: { id: string; query: string; searched_at: string }[] }) => void = () => {};
    vi.mocked(libraryAPI.addRecentSearches).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveAdd2 = resolve;
      }),
    );
    act(() => result.current.remember("말씀"));
    await waitFor(() => expect(result.current.items.map((item) => item.query)).toEqual(["말씀", "평화"]));
    act(() => {
      client.setQueryData(["hoondok", "recent-searches", "u1"], {
        items: [{ id: "r3", query: "평화", searched_at: "2026-12-15T01:00:00Z" }],
      });
    });
    await act(async () =>
      resolveAdd2({
        items: [
          { id: "r5", query: "말씀", searched_at: "2026-12-15T03:00:00Z" },
          { id: "r3", query: "평화", searched_at: "2026-12-15T01:00:00Z" },
        ],
      }),
    );
    await waitFor(() => expect(result.current.items.map((item) => item.query)).toEqual(["말씀", "평화"]));
    expect(libraryAPI.removeRecentSearch).not.toHaveBeenCalled();
    // 로그인 중에는 기기에 남기지 않는다
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.getItem("hoondok:search:recent")).toBeNull();
  });
});

describe("로그인 맞추기(HoondokPrefsSync)", () => {
  function mount(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
    return render(
      <QueryClientProvider client={client}>
        <HoondokPrefsSync />
      </QueryClientProvider>,
    );
  }

  const NEW_USER = { id: "u1", email: "a@b.c", display_name: "효진" } as never;
  const GUEST_NOTE = "hoondok:guest:note:2026-12-15";

  function seedGuestTab() {
    sessionStorage.setItem(GUEST_NOTE, "둘러보며 적은 한 줄");
    sessionStorage.setItem("hoondok:guest:search:recent", JSON.stringify(["둘러본 검색어"]));
  }

  it("새로 가입하면 로그인 정리 뒤 어느 화면에서든 탭의 한 줄·최근 검색을 한 번 올린다", async () => {
    vi.mocked(notesAPI.saveDaily).mockResolvedValue({} as never);
    vi.mocked(libraryAPI.addRecentSearches).mockResolvedValue({ items: [] });
    seedGuestTab();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mount(client);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(notesAPI.saveDaily).not.toHaveBeenCalled();

    act(() => completeSignIn(client, NEW_USER, true));

    await waitFor(() =>
      expect(notesAPI.saveDaily).toHaveBeenCalledWith("2026-12-15", {
        text: "둘러보며 적은 한 줄",
        keep_existing: true,
      }),
    );
    await waitFor(() => expect(libraryAPI.addRecentSearches).toHaveBeenCalledWith(["둘러본 검색어"]));
    expect(notesAPI.saveDaily).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(sessionStorage.getItem(GUEST_NOTE)).toBeNull());
  });

  it("다른 탭에서 다른 계정이 로그인하면 이 탭을 새로고침하고, 남은 대기열을 그 계정 쿠키로 보내지 않는다", async () => {
    const reload = vi.spyOn(pageReload, "run").mockImplementation(() => {});
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mount(client);
    act(() => completeSignIn(client, NEW_USER, false));
    await waitFor(() => expect(prefsAPI.get).toHaveBeenCalled());
    const ownerChanged = (newValue: string | null) =>
      window.dispatchEvent(new StorageEvent("storage", { key: OWNER_KEY, newValue }));

    ownerChanged("u1");
    ownerChanged(null);
    expect(reload).not.toHaveBeenCalled();

    toggleMenuFavorite("notes");
    ownerChanged("u2");
    window.dispatchEvent(new Event("pagehide"));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(prefsAPI.patch).not.toHaveBeenCalled();
    reload.mockRestore();
  });

  it("기존 계정으로 로그인하면 탭의 한 줄·최근 검색을 올리지 않고 지운다", async () => {
    seedGuestTab();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mount(client);

    act(() => completeSignIn(client, NEW_USER, false));

    await waitFor(() => expect(prefsAPI.get).toHaveBeenCalled());
    expect(notesAPI.saveDaily).not.toHaveBeenCalled();
    expect(libraryAPI.addRecentSearches).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(GUEST_NOTE)).toBeNull();
    expect(sessionStorage.getItem("hoondok:guest:search:recent")).toBeNull();
  });

  it("다른 계정 기기에서 /me 가 로그인 정리보다 먼저 와도 탭 값을 그 계정에 올리지 않는다", async () => {
    localStorage.setItem("hoondok:device-owner", "a");
    seedGuestTab();
    vi.mocked(identityAPI.me).mockResolvedValue({ user: NEW_USER } as never);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    mount(client);
    await waitFor(() => expect(prefsAPI.get).toHaveBeenCalled());

    act(() => completeSignIn(client, NEW_USER, false));

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(notesAPI.saveDaily).not.toHaveBeenCalled();
    expect(libraryAPI.addRecentSearches).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(GUEST_NOTE)).toBeNull();
  });

  it("기기 주인이 다른 계정이면 앞 사람의 기기 값을 올리지 않는다", async () => {
    localStorage.setItem("hoondok:device-owner", "a");
    localStorage.setItem("hoondok:favorites", JSON.stringify({ menu: ["ask"], works: [] }));
    localStorage.setItem("hoondok:search:recent", JSON.stringify(["앞 사람 검색어"]));
    vi.mocked(identityAPI.me).mockResolvedValue({ user: { id: "b", email: "b@b.c", display_name: "비" } } as never);
    mount();
    await waitFor(() => expect(prefsAPI.get).toHaveBeenCalled());
    expect(prefsAPI.patch).not.toHaveBeenCalled();
    expect(libraryAPI.addRecentSearches).not.toHaveBeenCalled();
  });

  it("기기 주인이면 한 번 올리고 서버 값을 읽는다", async () => {
    localStorage.setItem("hoondok:device-owner", "u1");
    localStorage.setItem("hoondok:search:recent", JSON.stringify(["참사랑"]));
    vi.mocked(libraryAPI.addRecentSearches).mockResolvedValue({ items: [] });
    vi.mocked(identityAPI.me).mockResolvedValue({ user: { id: "u1", email: "a@b.c", display_name: "효진" } } as never);
    mount();
    await waitFor(() => expect(libraryAPI.addRecentSearches).toHaveBeenCalledWith(["참사랑"]));
    await waitFor(() => expect(prefsAPI.get).toHaveBeenCalled());
  });

  it("이 기기에서 로그인한 적이 없으면 /me 를 묻지 않는다", async () => {
    mount();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(identityAPI.me).not.toHaveBeenCalled();
    expect(prefsAPI.get).not.toHaveBeenCalled();
  });

  it("/me 가 네트워크 오류면 아무것도 바꾸지 않는다", async () => {
    localStorage.setItem("hoondok:device-owner", "u1");
    vi.mocked(prefsAPI.get).mockResolvedValueOnce({ ...SERVER, card_looks: { [CARD]: LOOK } });
    setPrefsUser("u1");
    await flushPrefs("u1");
    vi.clearAllMocks();
    vi.mocked(identityAPI.me).mockRejectedValue(new TypeError("Failed to fetch"));
    mount();
    await waitFor(() => expect(identityAPI.me).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(readCardLook(CARD)).toEqual(LOOK);
    expect(prefsAPI.patch).not.toHaveBeenCalled();
    expect(prefsAPI.get).not.toHaveBeenCalled();
  });
});
