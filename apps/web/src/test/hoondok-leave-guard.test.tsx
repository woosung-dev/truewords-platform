import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@truewords/api-client-ts";
import { type ReactNode, StrictMode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), prefetch: vi.fn() }),
}));

import { useLeaveGuard } from "@/components/hoondok";
import type { CollectionDetail, CollectionSummary } from "@/features/hoondok/cards/api";
import { collectionsAPI } from "@/features/hoondok/cards/api";
import { CollectionDetailScreen } from "@/features/hoondok/cards/components/collection-detail-screen";
import { CollectionSheet } from "@/features/hoondok/cards/components/collection-sheet";
import { CollectionsPanel } from "@/features/hoondok/cards/components/collections-panel";
import { MemoSheet } from "@/features/hoondok/library/components/memo-sheet";

const summary = (id: string, name: string) =>
  ({ id, name, is_default: id === "c1", card_count: 1, covers: [] }) as unknown as CollectionSummary;
const DEFAULT = summary("c1", "다시 읽고 싶은 말씀");
const DETAIL = { ...DEFAULT, items: [], meditation_items: [] } as unknown as CollectionDetail;

function wrap(children: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } },
  });
  render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
  return client;
}

/** jsdom 의 뒤로 가기는 나중에 일어난다. 가드가 넣은 칸을 되돌리는 이동까지 기다린다 */
const settleHistory = () => act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
async function goBack() {
  window.history.back();
  await settleHistory();
}
const onGuard = () => window.history.state?.hoondokLeaveGuard !== undefined;
/** 저장하는 동안에는 뒤로 가기를 거듭 눌러도 이 화면에 남는다 */
async function goBackTwice() {
  await goBack();
  await goBack();
  expect(onGuard()).toBe(true);
}

function pendingCall<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  push.mockClear();
  vi.spyOn(collectionsAPI, "list").mockResolvedValue({ items: [DEFAULT] });
  vi.spyOn(collectionsAPI, "get").mockResolvedValue(DETAIL);
});
afterEach(async () => {
  cleanup();
  await waitFor(() => expect(onGuard()).toBe(false));
  vi.restoreAllMocks();
});

describe("모음 이름", () => {
  const ASK = { name: "쓰던 모음 이름을 지우고 나갈까요?" };
  const typeName = (name: string) =>
    fireEvent.change(screen.getByRole("textbox", { name: "모음 이름" }), { target: { value: name } });
  async function openNew() {
    fireEvent.click(await screen.findByRole("button", { name: "새 모음 만들기" }));
    typeName("아침 말씀");
  }

  it("적는 중에 목록을 다시 받지 못해도 적던 이름과 창이 남고, 떠날 때 묻는다", async () => {
    const client = wrap(<CollectionsPanel userId="u1" wide={false} />);
    await openNew();
    vi.mocked(collectionsAPI.list).mockRejectedValue(new ApiError(503, { message: "down" }));
    await act(() => client.invalidateQueries());
    expect(await screen.findByText("모음을 불러오지 못했어요")).toBeInTheDocument();

    expect(screen.getByRole("textbox", { name: "모음 이름" })).toHaveValue("아침 말씀");
    await goBack();
    expect(screen.getByRole("dialog", ASK)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "지우고 나가기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("만드는 중에는 닫기·뒤로 가기가 묻지도 닫지도 않고, 다 만들면 묻지 않고 그 모음을 펼친다", async () => {
    const call = pendingCall<CollectionSummary>();
    vi.spyOn(collectionsAPI, "create").mockReturnValue(call.promise);
    wrap(<CollectionsPanel userId="u1" wide />);
    await openNew();
    const sheet = screen.getByRole("dialog", { name: "새 모음 만들기" });
    fireEvent.click(within(sheet).getByRole("button", { name: "만들기" }));
    await waitFor(() => expect(collectionsAPI.create).toHaveBeenCalled());

    fireEvent.click(within(sheet).getByRole("button", { name: "그만두기" }));
    await goBackTwice();
    expect(screen.getAllByRole("dialog")).toEqual([sheet]);

    await act(async () => call.resolve(summary("c2", "아침 말씀")));
    await waitFor(() => expect(push).toHaveBeenCalledExactlyOnceWith("/bookmarks/collections/c2"));
    await settleHistory();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onGuard()).toBe(false);
  });

  it("만들지 못하면 적은 이름과 오류가 남고, 그때부터 다시 묻는다", async () => {
    const call = pendingCall<CollectionSummary>();
    vi.spyOn(collectionsAPI, "create").mockReturnValue(call.promise);
    wrap(<CollectionsPanel userId="u1" wide={false} />);
    await openNew();
    fireEvent.click(screen.getByRole("button", { name: "만들기" }));
    await waitFor(() => expect(collectionsAPI.create).toHaveBeenCalled());
    await goBack();
    await act(async () => call.reject(new ApiError(500, { message: "down" })));
    expect(await screen.findByRole("alert")).toHaveTextContent("모음을 만들지 못했어요");
    expect(screen.getByRole("textbox", { name: "모음 이름" })).toHaveValue("아침 말씀");
    await goBack();
    expect(screen.getByRole("dialog", ASK)).toBeInTheDocument();
  });

  it("모음에 담기 안의 새 모음과 이름 바꾸기도 저장 중에는 닫히지 않는다", async () => {
    const onClose = vi.fn();
    vi.spyOn(collectionsAPI, "create").mockReturnValue(new Promise(() => {}));
    wrap(<CollectionSheet target={{ kind: "bookmark", id: "b1" }} userId="u1" currentIds={[]} onClose={onClose} />);
    await openNew();
    fireEvent.click(screen.getByRole("button", { name: "만들기" }));
    await waitFor(() => expect(collectionsAPI.create).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    fireEvent.click(screen.getByRole("button", { name: "그만두기" }));
    await goBackTwice();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("textbox", { name: "모음 이름" })).toHaveValue("아침 말씀");
    expect(onClose).not.toHaveBeenCalled();
    cleanup();

    vi.spyOn(collectionsAPI, "rename").mockReturnValue(new Promise(() => {}));
    wrap(<CollectionDetailScreen userId="u1" collectionId="c1" />);
    fireEvent.click(await screen.findByRole("button", { name: "모음 이름 바꾸기·지우기" }));
    fireEvent.click(screen.getByRole("button", { name: "이름 바꾸기" }));
    typeName("저녁 말씀");
    fireEvent.click(screen.getByRole("button", { name: "바꾸기" }));
    await waitFor(() => expect(collectionsAPI.rename).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "그만두기" }));
    await goBackTwice();
    expect(screen.getAllByRole("dialog")).toEqual([screen.getByRole("dialog", { name: "모음 이름 바꾸기" })]);
  });

  it("연결이 끊긴 채 저장하면 바로 실패로 알리고, 닫을 때 다시 묻는다", async () => {
    onTestFinished(() => onlineManager.setOnline(true));
    const offline = new TypeError("fetch failed");
    const onClose = vi.fn();
    vi.spyOn(collectionsAPI, "create").mockRejectedValue(offline);
    wrap(<CollectionSheet target={{ kind: "bookmark", id: "b1" }} userId="u1" currentIds={[]} onClose={onClose} />);
    await openNew();
    onlineManager.setOnline(false);
    fireEvent.click(screen.getByRole("button", { name: "만들기" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("모음을 만들지 못했어요");
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(screen.getByRole("dialog", ASK)).toBeInTheDocument();
    cleanup();

    onlineManager.setOnline(true);
    vi.spyOn(collectionsAPI, "rename").mockRejectedValue(offline);
    wrap(<CollectionDetailScreen userId="u1" collectionId="c1" />);
    fireEvent.click(await screen.findByRole("button", { name: "모음 이름 바꾸기·지우기" }));
    fireEvent.click(screen.getByRole("button", { name: "이름 바꾸기" }));
    typeName("저녁 말씀");
    onlineManager.setOnline(false);
    fireEvent.click(screen.getByRole("button", { name: "바꾸기" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("이름을 바꾸지 못했어요");
    fireEvent.click(screen.getByRole("button", { name: "그만두기" }));
    expect(screen.getByRole("dialog", ASK)).toBeInTheDocument();
  });
});

it("원문 노트: 저장 중에는 닫기·뒤로 가기가 묻지도 닫지도 않고, 저장하지 못하면 다시 묻는다", async () => {
  const call = pendingCall<boolean>();
  const onClose = vi.fn();
  onTestFinished(() => window.history.replaceState(null, "", "/"));
  window.history.pushState(null, "", "/library");
  window.history.pushState(null, "", "/words/a");
  render(
    <MemoSheet
      quote="이웃의 이야기를 끝까지 듣고"
      color={1}
      chunkIndex={0}
      initialNote=""
      isNew
      onSave={() => call.promise}
      onDelete={vi.fn()}
      onClose={onClose}
    />,
  );
  const box = screen.getByRole("textbox", { name: "노트" });
  fireEvent.change(box, { target: { value: "먼저 듣기" } });
  fireEvent.click(screen.getByRole("button", { name: "저장" }));
  fireEvent.click(screen.getByRole("button", { name: "닫기" }));
  await goBackTwice();
  expect(window.location.pathname).toBe("/words/a");
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(onClose).not.toHaveBeenCalled();

  await act(async () => call.resolve(false));
  expect(box).toHaveValue("먼저 듣기");
  await goBack();
  expect(screen.getByRole("dialog", { name: "쓰던 노트를 지우고 나갈까요?" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "지우고 나가기" }));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
});

it("맡긴 글을 되읽어 처음부터 지키는 화면은 두 번 붙어도(개발 모드) 칸을 하나만 넣고, 나가려 할 때만 묻는다", async () => {
  const ASK = { name: "쓰던 묵상을 지우고 나갈까요?" };
  function Restored() {
    const [text, setText] = useState("맡긴 글");
    return useLeaveGuard({ isDirty: text !== "", title: ASK.name, body: "", onBack: () => setText("") }).confirm;
  }
  render(
    <StrictMode>
      <Restored />
    </StrictMode>,
  );
  await settleHistory();
  expect(screen.queryByRole("dialog")).toBeNull();
  await goBack();
  expect(screen.getByRole("dialog", ASK)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "지우고 나가기" }));
  await settleHistory();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(onGuard()).toBe(false);
});
