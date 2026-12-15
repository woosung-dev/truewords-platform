// SCR-PWA-003 "오늘의 한 줄" — 계정 저장(API-HD-113)·비로그인 탭 임시본·예전 기기 값 넘기기(note-sync).
// 저장소 모킹은 hoondok-install.test.tsx 의 Storage.prototype spy 방식을 따른다.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiError } from "@truewords/api-client-ts";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TodayNote } from "@/features/hoondok/note/components/today-note";
import { flushNotes, readNoteOutbox } from "@/features/hoondok/note/note-sync";
import { NOTE_MAX, readNote, subscribeNote, writeNote } from "@/features/hoondok/note/storage";
import { NOTE_KEY as PRAY_KEY } from "@/features/hoondok/personal/storage";

const api = vi.hoisted(() => ({ saveDaily: vi.fn(), list: vi.fn(), addPray: vi.fn(), remove: vi.fn() }));
vi.mock("@/features/hoondok/note/notes-api", () => ({ notesAPI: api }));
const session = vi.hoisted(() => ({ user: null as { id: string; email: string; display_name: string } | null }));
vi.mock("@/features/identity/use-current-user", () => ({
  useCurrentUser: () => ({ user: session.user, isLoading: false, isError: false }),
}));

const DATE = "2026-09-20";
const KEY = `hoondok:note:${DATE}`;
const GUEST_KEY = `hoondok:guest:note:${DATE}`;
const USER = { id: "user-1", email: "a@example.com", display_name: "가" };
const SAVE_DEBOUNCE_MS = 300;
const SAVED_VISIBLE_MS = 1500;

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function serverNote(date: string, text: string) {
  return { id: `n-${date}`, kind: "daily", note_date: date, text, card_id: null, created_at: "", updated_at: "" };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  session.user = null;
  api.saveDaily.mockReset().mockResolvedValue({});
  api.addPray.mockReset().mockResolvedValue({});
  api.list.mockReset().mockResolvedValue({ items: [], next_before: null });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetModules();
});

describe("note/storage (예전 기기 값)", () => {
  it("KST 날짜 키에 저장하고 200자에서 자르며 빈 값은 키를 지운다", () => {
    writeNote(DATE, "오늘은 감사로 시작하기");
    expect(localStorage.getItem(KEY)).toBe("오늘은 감사로 시작하기");
    expect(readNote(DATE)).toBe("오늘은 감사로 시작하기");
    // 날짜가 바뀌면 다른 키라 빈 칸이다 (자정 전환)
    expect(readNote("2026-09-21")).toBe("");

    writeNote(DATE, "가".repeat(NOTE_MAX + 10));
    expect(localStorage.getItem(KEY)).toHaveLength(NOTE_MAX);

    // 밖에서 길이가 깨진 값이 들어와도 읽을 때 잘라 준다
    localStorage.setItem(KEY, "나".repeat(NOTE_MAX + 10));
    expect(readNote(DATE)).toHaveLength(NOTE_MAX);

    writeNote(DATE, "");
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("같은 탭의 저장도 구독자에게 알리고, 해제하면 더 부르지 않는다", () => {
    const onChange = vi.fn();
    const unsubscribe = subscribeNote(onChange);
    writeNote(DATE, "한 줄");
    expect(onChange).toHaveBeenCalledOnce();
    unsubscribe();
    writeNote(DATE, "두 줄");
    expect(onChange).toHaveBeenCalledOnce();
  });
});

describe("TodayNote (비로그인 탭 임시본)", () => {
  it("입력 후 300ms 가 지나야 탭에 저장되고, 저장됨 안내는 1.5초 뒤 사라진다 — 서버·기기 저장소에는 쓰지 않는다", () => {
    vi.useFakeTimers();
    render(wrap(<TodayNote readingDate={DATE} />));
    expect(screen.getByText("로그인하면 계정에 남아요")).toBeInTheDocument();

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "오늘은 감사" } });
    act(() => {
      vi.advanceTimersByTime(SAVE_DEBOUNCE_MS - 1);
    });
    expect(sessionStorage.getItem(GUEST_KEY)).toBeNull();
    expect(screen.getByTestId("note-saved").textContent).toBe("");

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(sessionStorage.getItem(GUEST_KEY)).toBe("오늘은 감사");
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(screen.getByTestId("note-saved").textContent).toBe("저장됨");

    act(() => {
      vi.advanceTimersByTime(SAVED_VISIBLE_MS);
    });
    expect(screen.getByTestId("note-saved").textContent).toBe("");
    expect(api.saveDaily).not.toHaveBeenCalled();
  });

  it("언마운트 뒤 다시 마운트하면 탭에 둔 값과 카운터가 복원된다", () => {
    vi.useFakeTimers();
    const { unmount } = render(wrap(<TodayNote readingDate={DATE} />));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "한 줄" } });
    act(() => {
      vi.advanceTimersByTime(SAVE_DEBOUNCE_MS);
    });
    unmount();

    render(wrap(<TodayNote readingDate={DATE} />));
    expect(screen.getByRole("textbox")).toHaveValue("한 줄");
    expect(screen.getByText(`3 / ${NOTE_MAX}`)).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveAttribute("maxlength", String(NOTE_MAX));
  });

  it("저장소가 던져도 렌더와 입력에 예외가 없다 (사생활 모드·차단)", () => {
    vi.useFakeTimers();
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });

    expect(() => render(wrap(<TodayNote readingDate={DATE} />))).not.toThrow();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "차단된 기기" } });
    expect(() =>
      act(() => {
        vi.advanceTimersByTime(SAVE_DEBOUNCE_MS);
      }),
    ).not.toThrow();
    expect(screen.getByRole("textbox")).toHaveValue("차단된 기기");
    expect(screen.getByText(`6 / ${NOTE_MAX}`)).toBeInTheDocument();
  });
});

describe("TodayNote (로그인 — 계정 저장)", () => {
  it("그날 한 줄을 서버에서 읽고, 고친 글을 계정에 저장한 뒤 저장됨을 띄운다", async () => {
    session.user = USER;
    api.list.mockResolvedValue({ items: [serverNote(DATE, "서버 한 줄")], next_before: null });
    render(wrap(<TodayNote readingDate={DATE} />));

    expect(await screen.findByDisplayValue("서버 한 줄")).toBeEnabled();
    expect(api.list).toHaveBeenCalledWith("daily", "2026-09-21", 1);
    expect(screen.getByText("내 계정에 남아요")).toBeInTheDocument();

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "고친 한 줄" } });
    await waitFor(() => expect(screen.getByTestId("note-saved").textContent).toBe("저장됨"));
    expect(api.saveDaily).toHaveBeenCalledWith(DATE, { text: "고친 한 줄" });
    expect(readNoteOutbox(USER.id).daily).toEqual({});
    // 기기 저장소에는 글을 남기지 않는다
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("연결이 끊겨 못 보내면 조용히 버리지 않는다 — 알리고 남겨 두었다가 다시 시도로 보낸다", async () => {
    session.user = USER;
    api.saveDaily.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(wrap(<TodayNote readingDate={DATE} />));
    await waitFor(() => expect(screen.getByRole("textbox")).toBeEnabled());

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "끊긴 한 줄" } });
    expect(await screen.findByText("아직 저장하지 못했어요. 연결되면 다시 보내요.")).toBeInTheDocument();
    expect(readNoteOutbox(USER.id).daily).toEqual({ [DATE]: "끊긴 한 줄" });

    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    await waitFor(() => expect(screen.getByTestId("note-saved").textContent).toBe("저장됨"));
    expect(api.saveDaily).toHaveBeenLastCalledWith(DATE, { text: "끊긴 한 줄" });
    expect(readNoteOutbox(USER.id).daily).toEqual({});
  });
});

describe("note-sync — 로그인하면 계정으로 넘기기", () => {
  beforeEach(() => {
    localStorage.setItem("hoondok:device-owner", USER.id);
  });

  it("기기 주인이 이 계정이 아니면(로그인 정리 전·다른 계정) 탭 임시본·예전 값을 올리지 않는다", async () => {
    localStorage.setItem("hoondok:device-owner", "someone-else");
    sessionStorage.setItem(GUEST_KEY, "둘러보며 적은 한 줄");
    writeNote("2026-09-20", "앞사람 한 줄");

    expect(await flushNotes(USER.id)).toBe(0);
    expect(api.saveDaily).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(GUEST_KEY)).toBe("둘러보며 적은 한 줄");
  });

  it("예전 기기 한 줄은 서버 값을 덮지 않게 올리고, 성공한 날짜 키만 지운다", async () => {
    writeNote("2026-09-20", "올라갈 한 줄");
    writeNote("2026-09-21", "거절될 한 줄");
    api.saveDaily.mockImplementation(async (date: string) => {
      if (date === "2026-09-21") throw new ApiError(422, "날짜");
      return {};
    });

    expect(await flushNotes(USER.id)).toBe(1);
    expect(api.saveDaily).toHaveBeenCalledWith("2026-09-20", { text: "올라갈 한 줄", keep_existing: true });
    expect(localStorage.getItem("hoondok:note:2026-09-20")).toBeNull();
    expect(localStorage.getItem("hoondok:note:2026-09-21")).toBe("거절될 한 줄");
  });

  it("탭 임시본은 계정으로 넘기고 지운다", async () => {
    sessionStorage.setItem(GUEST_KEY, "탭에 적은 한 줄");
    expect(await flushNotes(USER.id)).toBe(1);
    expect(api.saveDaily).toHaveBeenCalledWith(DATE, { text: "탭에 적은 한 줄", keep_existing: true });
    expect(sessionStorage.getItem(GUEST_KEY)).toBeNull();
  });

  it("예전 마음 한 장 한 줄은 실패하면 남기고, 다시 보낼 때 같은 id 를 써 한 건만 생긴다", async () => {
    localStorage.setItem(PRAY_KEY, JSON.stringify({ date: DATE, cardId: "not-a-uuid", text: " 먼저 듣기 " }));
    api.addPray.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    expect(await flushNotes(USER.id)).toBe(0);
    expect(localStorage.getItem(PRAY_KEY)).not.toBeNull();
    expect(await flushNotes(USER.id)).toBe(1);
    expect(localStorage.getItem(PRAY_KEY)).toBeNull();

    const [first, second] = api.addPray.mock.calls.map(([body]) => body);
    expect(first).toEqual(second);
    expect(first).toMatchObject({ note_date: DATE, card_id: null, text: "먼저 듣기" });
  });
});

describe("/read 조건부 렌더", () => {
  it("편성이 없으면 한 줄 입력을 그리지 않는다", async () => {
    vi.resetModules();
    vi.doMock("@/features/hoondok/api", () => ({
      loadToday: vi.fn(async () => ({ date: DATE, status: "none", reading: null })),
    }));
    vi.doMock("@/features/identity/use-current-user", () => ({
      useCurrentUser: () => ({ user: null, isLoading: false, isError: false }),
    }));
    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
    const { default: HoondokReadPage } = await import("../app/(hoondok)/read/page");

    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        {await HoondokReadPage()}
      </QueryClientProvider>,
    );
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText("오늘의 한 줄")).toBeNull();
  });
});
