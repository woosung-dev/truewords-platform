import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { PreviewBook, VoiceSkipOverview } from "@truewords/api-client-ts/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RightsPage from "@/app/(dashboard)/hoondok/rights/page";
import { rightsAPI } from "@/features/hoondok/rights-api";
import { voiceSkipAPI } from "@/features/hoondok/voice-skip/api";
import { changeSummary, wideWarning } from "@/features/hoondok/voice-skip/summary";
import { pickOption } from "./select-helpers";

vi.mock("@/features/hoondok/rights-api", () => ({
  rightsAPI: { list: vi.fn(), create: vi.fn(), update: vi.fn(), seriesSummary: vi.fn(), bulk: vi.fn() },
}));
vi.mock("@/features/hoondok/voice-skip/api", async (original) => ({
  ...(await original<typeof import("@/features/hoondok/voice-skip/api")>()),
  voiceSkipAPI: {
    overview: vi.fn(),
    counts: vi.fn(),
    book: vi.fn(),
    saveBook: vi.fn(),
    createItem: vi.fn(),
    updateItem: vi.fn(),
    removeItem: vi.fn(),
    preview: vi.fn(),
  },
}));

const series = (key: string, title: string) => ({
  series: key,
  title,
  registered: 1,
  allowed: 1,
  pending: 0,
  withdrawn: 0,
  chunk_count: 10,
});
const overview: VoiceSkipOverview = {
  items: [
    { id: "source", name: "출처", patterns: ["\\(\\d+\\)", "a", "b"], is_builtin: true },
    { id: "mine", name: "한자", patterns: ["漢"], is_builtin: false },
  ],
  books: [
    { volume: "뜻길.pdf", title: "천일국 뜻길", series: "anthology", skip_item_ids: ["source"] },
    { volume: "기도.pdf", title: "참부모님 기도", series: "anthology", skip_item_ids: [] },
    { volume: "천성경.pdf", title: "천성경", series: "cheonseong", skip_item_ids: [] },
  ],
};
const snippet = (skipped: string) => ({ before: "말씀입니다. ", skipped, after: "" });
const change = (data: Partial<PreviewBook>): PreviewBook => ({
  volume: "뜻길.pdf",
  title: "천일국 뜻길",
  is_skipping: false,
  added: 0,
  removed: 0,
  added_percent: 0,
  added_examples: [],
  removed_examples: [],
  ...data,
});

function show() {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}
    >
      <RightsPage />
    </QueryClientProvider>,
  );
}
async function openItems() {
  show();
  fireEvent.click(screen.getByRole("button", { name: "낭독 제외 항목" }));
  await screen.findByRole("button", { name: "출처 고치기" });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(rightsAPI.list).mockResolvedValue([]);
  vi.mocked(rightsAPI.seriesSummary).mockResolvedValue({
    items: [series("anthology", "2020 기념문집"), series("cheonseong", "천성경"), series("closed", "통일세계")],
  });
  vi.mocked(voiceSkipAPI.overview).mockResolvedValue(overview);
  vi.mocked(voiceSkipAPI.counts).mockResolvedValue({
    items: [
      { item_id: "source", count: 23584 },
      { item_id: "mine", count: 3 },
    ],
  });
  vi.mocked(voiceSkipAPI.book).mockResolvedValue({
    items: [
      { item_id: "source", count: 1884, example: snippet("(019-075)") },
      { item_id: "mine", count: 0, example: null },
    ],
  });
  vi.mocked(voiceSkipAPI.preview).mockResolvedValue({
    patterns: [{ count: 5, example: snippet("(1)"), error: null }],
    books: [],
  });
});

describe("책마다 읽을 글자 정하기", () => {
  it("저작물마다 설정한 권을 보여 주고, 원문을 공개한 책이 없으면 설정할 수 없다", async () => {
    show();
    expect(await screen.findByText("2권 중 1권 설정함")).toBeInTheDocument();
    expect(screen.getByText("모두 읽음")).toBeInTheDocument();
    expect(screen.getByText("원문 공개 전")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "통일세계 낭독 제외 항목 설정" })).toBeNull();
  });

  it("고른 권에서 찾은 항목만 보이고, 끄고 저장하면 그 책만 바뀐다", async () => {
    vi.mocked(voiceSkipAPI.saveBook).mockResolvedValue({ ...overview.books[2], skip_item_ids: ["source"] });
    show();
    fireEvent.click(await screen.findByRole("button", { name: "천성경 낭독 제외 항목 설정" }));
    const dialog = await screen.findByRole("dialog");
    const toggle = await within(dialog).findByRole("switch", { name: "출처 읽기" });
    expect(toggle).toBeChecked();
    expect(within(dialog).queryByRole("switch", { name: "한자 읽기" })).toBeNull();
    expect(within(dialog).getByRole("button", { name: "저장" })).toBeDisabled();
    fireEvent.click(toggle);
    expect(within(dialog).getByText("안 읽기")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() =>
      expect(voiceSkipAPI.saveBook).toHaveBeenCalledWith({ volume: "천성경.pdf", skip_item_ids: ["source"] }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("여러 권이면 저장한 뒤에도 창이 열려 있어 다음 권을 이어서 정한다", async () => {
    const [first, second, other] = overview.books;
    vi.mocked(voiceSkipAPI.saveBook).mockImplementation(async (data) => {
      vi.mocked(voiceSkipAPI.overview).mockResolvedValue({
        ...overview,
        books: [{ ...first, skip_item_ids: data.skip_item_ids }, second, other],
      });
      return { ...first, skip_item_ids: data.skip_item_ids };
    });
    show();
    fireEvent.click(await screen.findByRole("button", { name: "2020 기념문집 낭독 제외 항목 설정" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(await within(dialog).findByRole("switch", { name: "출처 읽기" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "저장" })).toBeDisabled());
    expect(voiceSkipAPI.saveBook).toHaveBeenCalledWith({ volume: "뜻길.pdf", skip_item_ids: [] });
    await pickOption(within(dialog).getByRole("combobox", { name: "권" }), "기도.pdf");
    await waitFor(() => expect(voiceSkipAPI.book).toHaveBeenLastCalledWith("기도.pdf"));
    expect(within(dialog).queryByText("저장하지 않은 내용이 있습니다.")).toBeNull();
  });

  it("저장하지 않고 다른 권으로 가려면 한 번 더 묻는다", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "2020 기념문집 낭독 제외 항목 설정" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(await within(dialog).findByRole("switch", { name: "출처 읽기" }));
    await pickOption(within(dialog).getByRole("combobox", { name: "권" }), "기도.pdf");
    expect(await within(dialog).findByText("저장하지 않은 내용이 있습니다.")).toBeInTheDocument();
    expect(voiceSkipAPI.book).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByRole("button", { name: "저장하지 않기" }));
    await waitFor(() => expect(voiceSkipAPI.book).toHaveBeenLastCalledWith("기도.pdf"));
    expect(voiceSkipAPI.saveBook).not.toHaveBeenCalled();
  });

  it("띠의 [저장]은 저장한 뒤 가려던 권으로 가고, 닫으려던 것이면 창을 닫는다", async () => {
    vi.mocked(voiceSkipAPI.saveBook).mockImplementation(async (data) => ({ ...overview.books[0], ...data }));
    show();
    fireEvent.click(await screen.findByRole("button", { name: "2020 기념문집 낭독 제외 항목 설정" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(await within(dialog).findByRole("switch", { name: "출처 읽기" }));
    await pickOption(within(dialog).getByRole("combobox", { name: "권" }), "기도.pdf");
    expect(await within(dialog).findByText("저장하지 않은 내용이 있습니다.")).toBeInTheDocument();
    // 묻는 중에 Esc 를 눌러도 가려던 권은 그대로다.
    fireEvent.keyDown(dialog, { key: "Escape" });
    fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() => expect(voiceSkipAPI.book).toHaveBeenLastCalledWith("기도.pdf"));
    expect(voiceSkipAPI.saveBook).toHaveBeenLastCalledWith({ volume: "뜻길.pdf", skip_item_ids: [] });

    fireEvent.click(await within(dialog).findByRole("switch", { name: "출처 읽기" }));
    fireEvent.keyDown(dialog, { key: "Escape" });
    fireEvent.click(await within(dialog).findByRole("button", { name: "저장" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(voiceSkipAPI.saveBook).toHaveBeenLastCalledWith({ volume: "기도.pdf", skip_item_ids: ["source"] });
  });

  it("스위치를 처음대로 되돌리면 묻던 것도 걷고, 저장에 실패하면 고른 것이 남는다", async () => {
    vi.mocked(voiceSkipAPI.saveBook).mockRejectedValue(new Error("실패"));
    show();
    fireEvent.click(await screen.findByRole("button", { name: "2020 기념문집 낭독 제외 항목 설정" }));
    const dialog = await screen.findByRole("dialog");
    const toggle = await within(dialog).findByRole("switch", { name: "출처 읽기" });
    fireEvent.click(toggle);
    fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
    expect(within(dialog).getByText("저장하지 않은 내용이 있습니다.")).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(within(dialog).queryByText("저장하지 않은 내용이 있습니다.")).toBeNull();

    fireEvent.click(toggle);
    fireEvent.click(within(dialog).getByRole("button", { name: "취소" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("저장하지 못했습니다.");
    expect(within(dialog).queryByText("저장하지 않은 내용이 있습니다.")).toBeNull();
    expect(toggle).toBeChecked();
  });
});

describe("항목과 정규식 고치기", () => {
  it("항목마다 찾은 곳, 정규식, 설정된 책을 보여 준다", async () => {
    await openItems();
    expect(await screen.findByText("23,584곳")).toBeInTheDocument();
    expect(screen.getByText("외 1개")).toBeInTheDocument();
    expect(screen.getByText("천일국 뜻길")).toBeInTheDocument();
    expect(screen.getByText("없음")).toBeInTheDocument();
  });

  it("정규식을 고치면 달라지는 곳을 센 뒤에만 저장할 수 있다", async () => {
    await openItems();
    fireEvent.click(screen.getByRole("button", { name: "한자 고치기" }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(voiceSkipAPI.preview).toHaveBeenCalledTimes(1));
    vi.mocked(voiceSkipAPI.preview).mockResolvedValue({
      patterns: [{ count: 7, example: snippet("(眞)"), error: null }],
      books: [change({ is_skipping: true, added: 2, added_examples: [snippet("(眞)"), snippet("(愛)")] })],
    });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "정규식 1" }), { target: { value: "眞\n|愛" } });
    expect(within(dialog).getByRole("button", { name: "저장" })).toBeDisabled();
    expect(await within(dialog).findByText("천일국 뜻길에서 2곳을 더 읽지 않습니다.")).toBeInTheDocument();
    expect(voiceSkipAPI.preview).toHaveBeenLastCalledWith({ item_id: "mine", patterns: ["眞|愛"] });
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    fireEvent.click(within(dialog).getByRole("button", { name: "문장 보기" }));
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(within(dialog).getByRole("region", { name: "달라지는 곳" })).toHaveFocus();
    vi.mocked(voiceSkipAPI.updateItem).mockResolvedValue(overview.items[1]);
    fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() =>
      expect(voiceSkipAPI.updateItem).toHaveBeenCalledWith("mine", { name: "한자", patterns: ["眞|愛"] }),
    );
  });

  it("쓸 수 없는 정규식과 겹치는 이름은 저장할 수 없다", async () => {
    vi.mocked(voiceSkipAPI.preview).mockResolvedValue({
      patterns: [{ count: 0, example: null, error: "invalid" }],
      books: [],
    });
    await openItems();
    fireEvent.click(screen.getByRole("button", { name: "항목 추가" }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(within(dialog).getByLabelText("이름")).toHaveFocus());
    expect(within(dialog).getByText("이름을 적어 주세요.")).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("이름"), { target: { value: "출처" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "정규식 1" }), { target: { value: "(" } });
    expect(within(dialog).getByText("같은 이름의 항목이 있습니다.")).toBeInTheDocument();
    expect(await within(dialog).findByText(/정규식이 올바르지 않습니다/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "저장" })).toBeDisabled();
    // 닫으려 하면 묻는다. 띠의 [저장]도 꺼져 있고 그 이유가 띠와 함께 보인다.
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(await within(dialog).findByText("저장하지 않은 내용이 있습니다.")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "저장" })).toBeDisabled();
    expect(within(dialog).getByRole("status")).toHaveTextContent("정규식을 다시 확인해 주세요.");
    fireEvent.click(within(dialog).getByRole("button", { name: "저장하지 않기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(voiceSkipAPI.createItem).not.toHaveBeenCalled();
  });

  it("띠의 [저장]이 실패하면 창에 남아 오류를 보여 준다", async () => {
    vi.mocked(voiceSkipAPI.updateItem).mockRejectedValue(new Error("실패"));
    await openItems();
    fireEvent.click(screen.getByRole("button", { name: "한자 고치기" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("이름"), { target: { value: "한자 표기" } });
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "저장" })).toBeEnabled());
    fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));
    expect(await within(dialog).findByText(/저장하지 못했습니다/)).toBeInTheDocument();
    expect(voiceSkipAPI.updateItem).toHaveBeenCalledWith("mine", { name: "한자 표기", patterns: ["漢"] });
    expect(within(dialog).queryByText("저장하지 않은 내용이 있습니다.")).toBeNull();
    expect(within(dialog).getByLabelText("이름")).toHaveValue("한자 표기");
  });

  it("항목을 추가하면 다시 세기를 기다리지 않고 창을 닫는다", async () => {
    const added = { id: "new", name: "쪽 번호", patterns: ["\\d+쪽"], is_builtin: false };
    vi.mocked(voiceSkipAPI.createItem).mockImplementation(async () => {
      vi.mocked(voiceSkipAPI.overview).mockResolvedValue({ ...overview, items: [...overview.items, added] });
      vi.mocked(voiceSkipAPI.counts).mockReturnValue(new Promise(() => {}));
      return added;
    });
    await openItems();
    fireEvent.click(screen.getByRole("button", { name: "항목 추가" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("이름"), { target: { value: added.name } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "정규식 1" }), {
      target: { value: added.patterns[0] },
    });
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "저장" })).toBeEnabled());
    fireEvent.click(within(dialog).getByRole("button", { name: "저장" }));
    // 새 목록이 와도 방금 추가한 항목을 겹치는 이름으로 알리지 않는다.
    expect(await screen.findByRole("button", { name: "쪽 번호 고치기", hidden: true })).toBeInTheDocument();
    expect(screen.queryByText("같은 이름의 항목이 있습니다.")).toBeNull();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("추가한 항목만 지울 수 있고 두 번 눌러야 지워진다", async () => {
    vi.mocked(voiceSkipAPI.removeItem).mockResolvedValue(undefined);
    await openItems();
    fireEvent.click(screen.getByRole("button", { name: "출처 고치기" }));
    expect(within(await screen.findByRole("dialog")).queryByRole("button", { name: "항목 지우기" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "한자 고치기" }));
    fireEvent.click(await screen.findByRole("button", { name: "항목 지우기" }));
    expect(voiceSkipAPI.removeItem).not.toHaveBeenCalled();
    await waitFor(() => expect(voiceSkipAPI.preview).toHaveBeenCalledWith({ item_id: "mine", patterns: ["漢"] }));
    const previews = vi.mocked(voiceSkipAPI.preview).mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "한 번 더 눌러 지우기" }));
    await waitFor(() => expect(voiceSkipAPI.removeItem).toHaveBeenCalledWith("mine"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // 지운 항목을 다시 세면 404 다.
    expect(voiceSkipAPI.preview).toHaveBeenCalledTimes(previews);
  });
});

describe("달라지는 곳 한 줄", () => {
  it("소리가 바로 달라지는 책과 나중에 달라지는 책을 나눠 말한다", () => {
    const now = change({ is_skipping: true, added: 15 });
    const later = change({ title: "천성경", added: 9 });
    expect(changeSummary([now, later], false)).toBe(
      "천일국 뜻길에서 15곳을 더 읽지 않습니다. 다른 책에서는 9곳을 새로 찾았습니다.",
    );
    expect(changeSummary([{ ...now, removed: 3 }], false)).toBe(
      "천일국 뜻길에서 15곳을 더 읽지 않고 3곳을 다시 읽습니다.",
    );
    expect(changeSummary([later], false)).toBe(
      "지금 소리가 달라지는 책은 없습니다. 다른 책에서는 9곳을 새로 찾았습니다.",
    );
    expect(changeSummary([], false)).toBe("찾는 곳이 전과 같습니다.");
    expect(changeSummary([later], true)).toBe("모두 9곳을 찾았습니다.");
  });

  it("본문의 5%를 넘게 걸리면 알린다", () => {
    expect(wideWarning([change({ added_percent: 4 })])).toBe("");
    expect(wideWarning([change({ added_percent: 30 })])).toMatch(/본문의 30%가 걸립니다/);
  });
});
