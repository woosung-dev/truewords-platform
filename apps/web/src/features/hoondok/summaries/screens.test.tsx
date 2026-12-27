import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@truewords/api-client-ts";
import type { SummaryDetail } from "@truewords/api-client-ts/types";
import type { ReactNode } from "react";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { notesAPI } from "../note/notes-api";
import { summariesAPI } from "./api";
import { SummaryMarks } from "./marks";
import { AI_NOTICE, readingMinutes, SummaryDetailScreen, SummaryListScreen } from "./screens";

vi.mock("./api", () => ({ summariesAPI: { list: vi.fn(), detail: vi.fn(), evidence: vi.fn() } }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => window.location.pathname,
}));
const session = vi.hoisted(() => ({ user: null as { id: string } | null }));
vi.mock("@/features/identity/use-current-user", () => ({
  useCurrentUser: () => ({ user: session.user, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("../note/notes-api", () => ({
  notesAPI: { listMeditate: vi.fn(async () => ({ items: [], next_before: null })), saveMeditate: vi.fn() },
}));
vi.mock("../library/library-query", () => ({
  libraryQueryOptions: {
    queryKey: ["hoondok", "library"],
    queryFn: async () => ({ items: [], works: [{ series: "malssum-seonjip", title: "문선명선생말씀선집" }] }),
  },
}));

function wrap(node: ReactNode) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {node}
    </QueryClientProvider>,
  );
}

const detail: SummaryDetail = {
  id: "one",
  content_right_id: "book",
  work_title: "천성경",
  volume: "천성경.pdf",
  slug: "cheon-01-01-01",
  group_title: "제1편 하나님 · 제1장 하나님의 존재와 속성 · 1절 하나님의 실존",
  position: 1,
  title: "하나님의 실존",
  lead: "결과가 있으면 원인이 있듯 하나님은 계십니다.",
  key_points: ["요점 하나", "요점 둘", "요점 셋"],
  body: {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: "차근히 읽는 해설 (말씀 5–7)" }] }],
  },
  body_version: 1,
  evidence: [{ claim: "하나님은 원인적 존재다", from: 5, to: 7 }],
  reflection_questions: ["오늘 무엇에서 원인을 느꼈나요?"],
  source: {
    edition: "천성경 증보판",
    locator: "제1편 1장 1절 말씀 1–43",
    text: "",
    paragraph_from: 1,
    paragraph_to: 43,
    chunk_ids: [],
  },
  section_position: 2,
  images: [
    { kind: "concept", asset_id: "a", alt: "원인과 결과를 잇는 도해", caption: "개념 캡션", url: "/c.webp" },
    { kind: "scene", asset_id: "b", alt: "창가에서 생각하는 사람", caption: "장면 캡션", url: "/s.webp" },
  ],
  assets: [],
  next_id: null,
};

it("공개 요약을 링크로 보여주고 AI 안내를 붙인다", async () => {
  vi.mocked(summariesAPI.list).mockResolvedValue([
    {
      id: "one",
      content_right_id: "book",
      work_title: "천성경",
      slug: "cheon-01-01-01",
      group_title: "제1편 하나님",
      position: 1,
      title: "하나님의 실존",
      lead: "핵심",
      section_position: 2,
    },
  ]);
  wrap(<SummaryListScreen />);
  expect(await screen.findByRole("link", { name: /하나님의 실존/ })).toHaveAttribute("href", "/summaries/one");
  expect(screen.getByText(AI_NOTICE)).toBeInTheDocument();
});

it("같은 시리즈의 다른 work_title 이 한 묶음으로 모인다", async () => {
  const base = { content_right_id: "r", group_title: "제1편 · 1절", position: 1, lead: "핵심" };
  vi.mocked(summariesAPI.list).mockResolvedValue([
    { ...base, id: "a", slug: "a", title: "첫 요약", work_title: "말씀선집 001권", book_series: "malssum-seonjip" },
    { ...base, id: "b", slug: "b", title: "둘째 요약", work_title: "말씀선집 002권", book_series: "malssum-seonjip" },
    { ...base, id: "c", slug: "c", title: "셋째 요약", work_title: "평화경", book_series: null },
  ]);
  wrap(<SummaryListScreen />);
  const book = await screen.findByRole("region", { name: /문선명선생말씀선집/ });
  expect(within(book).getAllByRole("link")).toHaveLength(2);
  expect(within(book).getByText("2개")).toBeInTheDocument();
  // 책 키가 없는 요약은 권 제목으로 따로 묶인다
  const other = screen.getByRole("region", { name: /평화경/ });
  expect(within(other).getByRole("link", { name: /셋째 요약/ })).toBeInTheDocument();
});

it("권을 골랐는데 요약이 없으면 아직 없다고 알리고 원문으로 보낸다", async () => {
  vi.mocked(summariesAPI.list).mockResolvedValue([]);
  wrap(<SummaryListScreen volume="평화경.pdf" />);
  expect(await screen.findByText("AI 요약은 아직 없어요")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "원문 읽기" })).toHaveAttribute("href", expect.stringContaining("/words/"));
});

it("상세는 카드 5장(그림·핵심 → 요점 → 차근히 → 근거 → 물음)을 한 장씩 넘기고 카드마다 AI 안내를 단다", async () => {
  vi.mocked(summariesAPI.detail).mockResolvedValue(detail);
  wrap(<SummaryDetailScreen id="one" />);
  const title = await screen.findByRole("heading", { level: 2, name: "하나님의 실존" });
  expect(title).toBeInTheDocument();
  const crumb = screen.getByRole("navigation", { name: "위치" });
  expect(within(crumb).getByRole("link", { name: "천성경" })).toHaveAttribute(
    "href",
    "/words/%EC%B2%9C%EC%84%B1%EA%B2%BD.pdf",
  );
  expect(crumb).toHaveTextContent("1절 하나님의 실존");
  expect(screen.getByText("AI 요약 · 약 1분 · 그림·핵심")).toBeInTheDocument();
  const steps = [
    ["그림·핵심", "핵심 한 줄"],
    ["요점", "요점"],
    ["차근히 이해하기", "차근히 이해하기"],
    ["근거 확인하기", "근거 확인하기"],
    ["되새길 물음", "되새길 물음"],
  ];
  for (const [index, [card, heading]] of steps.entries()) {
    const region = screen.getByRole("region", { name: card });
    expect(within(region).getByRole("heading", { name: heading })).toBeInTheDocument();
    expect(within(region).getByRole("note")).toHaveTextContent(AI_NOTICE);
    // 한 번에 한 장만 보인다
    expect(screen.getAllByRole("note")).toHaveLength(1);
    expect(screen.getByRole("button", { name: card })).toHaveAttribute("aria-current", "step");
    if (index < steps.length - 1) fireEvent.click(screen.getByRole("button", { name: "다음" }));
  }
  // 마지막 카드에만 원문 읽기·다음 요약 자리가 있다
  expect(screen.queryByRole("button", { name: "다음" })).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "원문 읽기" })).toHaveAttribute(
    "href",
    "/words/%EC%B2%9C%EC%84%B1%EA%B2%BD.pdf?section=2",
  );
  expect(screen.getByText("천성경 증보판 · 제1편 1장 1절 말씀 1–43")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "이전 카드" }));
  const evidence = screen.getByRole("link", { name: "말씀 5–7 원문에서 확인하기" });
  expect(evidence).toHaveAttribute("href", "/words/%EC%B2%9C%EC%84%B1%EA%B2%BD.pdf?section=2");
});

it("마지막 요약이면 '…의 마지막 요약이에요'와 권 전체 요약 링크를 보인다", async () => {
  vi.mocked(summariesAPI.detail).mockResolvedValue(detail);
  wrap(<SummaryDetailScreen id="one" />);
  fireEvent.click(await screen.findByRole("button", { name: "되새길 물음" }));
  expect(screen.getByText("천성경의 마지막 요약이에요")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "전체 요약" })).toHaveAttribute(
    "href",
    "/summaries?volume=%EC%B2%9C%EC%84%B1%EA%B2%BD.pdf",
  );
});

it("다음 요약이 있으면 마지막 카드에 '다음 요약 · 제목' 줄을 보인다", async () => {
  vi.mocked(summariesAPI.detail).mockImplementation(async (id: string) =>
    id === "one" ? { ...detail, next_id: "two" } : { ...detail, id: "two", title: "하나님의 속성", next_id: null },
  );
  wrap(<SummaryDetailScreen id="one" />);
  fireEvent.click(await screen.findByRole("button", { name: "되새길 물음" }));
  const line = await screen.findByText("하나님의 속성");
  expect(line.closest("p")).toHaveTextContent("다음 요약 · 하나님의 속성");
  expect(screen.queryByText("천성경의 마지막 요약이에요")).not.toBeInTheDocument();
});

it("화살표 키로 카드를 넘기고, 답 칸 안에서는 넘기지 않는다", async () => {
  vi.mocked(summariesAPI.detail).mockResolvedValue(detail);
  wrap(<SummaryDetailScreen id="one" />);
  await screen.findByRole("heading", { level: 2, name: "하나님의 실존" });
  fireEvent.keyDown(document, { key: "ArrowRight" });
  expect(screen.getByRole("button", { name: "요점" })).toHaveAttribute("aria-current", "step");
  fireEvent.keyDown(document, { key: "ArrowLeft" });
  expect(screen.getByRole("button", { name: "그림·핵심" })).toHaveAttribute("aria-current", "step");
  fireEvent.click(screen.getByRole("button", { name: "되새길 물음" }));
  const box = screen.getByRole("textbox", { name: "오늘 무엇에서 원인을 느꼈나요?" });
  fireEvent.keyDown(box, { key: "ArrowLeft" });
  expect(screen.getByRole("button", { name: "되새길 물음" })).toHaveAttribute("aria-current", "step");
});

it("좁은 화면에서는 첫 카드 뒤 카드마다 '핵심 다시 보기'로 핵심 한 줄을 다시 펼친다", async () => {
  vi.mocked(summariesAPI.detail).mockResolvedValue(detail);
  wrap(<SummaryDetailScreen id="one" />);
  await screen.findByRole("heading", { level: 2, name: "하나님의 실존" });
  expect(screen.queryByText("핵심 다시 보기")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "다음" }));
  const region = screen.getByRole("region", { name: "요점" });
  expect(within(region).getByText("핵심 다시 보기")).toBeInTheDocument();
  expect(within(region).getByText(detail.lead)).toBeInTheDocument();
});

it("⑤에서 저장하면 묵상 노트가 된다", async () => {
  session.user = { id: "u1" };
  vi.mocked(notesAPI.saveMeditate).mockImplementation(async (body) => ({
    note: {
      id: "n1",
      summary_id: body.summary_id,
      question_index: body.question_index,
      question: body.question,
      text: body.text ?? "",
      volume: body.volume,
      section_position: body.section_position ?? null,
      summary_title: "하나님의 실존",
      created_at: "2026-12-20T00:00:00Z",
      updated_at: "2026-12-20T00:00:00Z",
    } as never,
  }));
  vi.mocked(summariesAPI.detail).mockResolvedValue(detail);
  wrap(<SummaryDetailScreen id="one" />);
  fireEvent.click(await screen.findByRole("button", { name: "되새길 물음" }));
  const card = within(screen.getByRole("region", { name: "되새길 물음" }));
  fireEvent.change(card.getByRole("textbox", { name: "오늘 무엇에서 원인을 느꼈나요?" }), {
    target: { value: "아침 햇살" },
  });
  fireEvent.click(card.getByRole("button", { name: "저장" }));
  expect(await card.findByText("내 계정에 저장했어요")).toBeInTheDocument();
  expect(notesAPI.saveMeditate).toHaveBeenCalledWith({
    summary_id: "one",
    question_index: 0,
    question: "오늘 무엇에서 원인을 느꼈나요?",
    volume: "천성경.pdf",
    section_position: 2,
    text: "아침 햇살",
  });
  session.user = null;
});

it("근거 주소(?ev=)로 들어오면 근거 카드에서 시작한다", async () => {
  window.history.replaceState(null, "", "/summaries/one?ev=1");
  vi.mocked(summariesAPI.detail).mockResolvedValue({
    ...detail,
    evidence: [{ claim: "첫 근거", from: 5, to: 7, chunk_index: 13, chunk_id: "c-13" }],
  });
  vi.mocked(summariesAPI.evidence).mockResolvedValue({ exact: true, paragraphs: ["5 첫 말씀"] });
  wrap(<SummaryDetailScreen id="one" />);
  expect(await screen.findByRole("dialog", { name: "말씀 5–7" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "근거 확인하기" })).toHaveAttribute("aria-current", "step");
  window.history.replaceState(null, "", "/summaries/one");
});

const ASK = "쓰던 묵상을 지우고 나갈까요?";
const PREVIEWABLE = { ...detail, evidence: [{ claim: "첫 근거", from: 5, to: 7, chunk_index: 13, chunk_id: "c-13" }] };

it("되새길 물음에 적고 다른 화면 링크를 누르면 묻고, 이 화면에서 열리는 근거 링크는 묻지 않는다", async () => {
  vi.mocked(summariesAPI.detail).mockResolvedValue(PREVIEWABLE);
  vi.mocked(summariesAPI.evidence).mockResolvedValue({ exact: true, paragraphs: ["5 첫 말씀"] });
  wrap(<SummaryDetailScreen id="one" />);
  fireEvent.click(await screen.findByRole("button", { name: "되새길 물음" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "아침 햇살" } });
  fireEvent.click(screen.getByRole("link", { name: "전체 요약" }));
  expect(screen.getByRole("dialog", { name: ASK })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "계속 쓰기" }));
  expect(screen.getByRole("textbox")).toHaveValue("아침 햇살");

  fireEvent.click(screen.getByRole("button", { name: "근거 확인하기" }));
  fireEvent.click(screen.getByRole("link", { name: "말씀 5–7 원문에서 확인하기" }));
  expect(await screen.findByRole("dialog", { name: "말씀 5–7" })).toBeInTheDocument();
  expect(screen.queryByRole("dialog", { name: ASK })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "닫기" }));
  await waitFor(() => expect(window.location.search).toBe(""));
});

it("앞 기록이 같은 요약이어도 나가기를 고르면 적은 답을 비우고, 다시 적으면 다시 묻는다", async () => {
  // 근거를 연 주소(?ev=)로 돌아와 근거를 닫으면 같은 요약 주소가 두 칸 쌓인다
  window.history.pushState(null, "", "/summaries/one");
  window.history.pushState(null, "", "/summaries/one?ev=1");
  onTestFinished(() => window.history.replaceState(null, "", "/"));
  vi.mocked(summariesAPI.detail).mockResolvedValue(PREVIEWABLE);
  vi.mocked(summariesAPI.evidence).mockResolvedValue({ exact: true, paragraphs: ["5 첫 말씀"] });
  wrap(<SummaryDetailScreen id="one" />);
  fireEvent.click(await screen.findByRole("button", { name: "닫기" }));
  fireEvent.click(screen.getByRole("button", { name: "되새길 물음" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "아침 햇살" } });

  window.history.back();
  expect(await screen.findByRole("dialog", { name: ASK })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "지우고 나가기" }));
  // jsdom 의 뒤로 가기는 나중에 일어난다. 앞 기록까지 돌아가기를 기다린다
  await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(screen.getByRole("textbox")).toHaveValue("");

  fireEvent.change(screen.getByRole("textbox"), { target: { value: "저녁 바람" } });
  window.history.back();
  expect(await screen.findByRole("dialog", { name: ASK })).toBeInTheDocument();
});

it("적은 뒤 요약을 다시 받지 못한 화면에서도 떠날 때 묻는다", async () => {
  vi.mocked(summariesAPI.detail).mockResolvedValueOnce(detail);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SummaryDetailScreen id="one" />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "되새길 물음" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "아침 햇살" } });
  vi.mocked(summariesAPI.detail).mockRejectedValue(new ApiError(404, { message: "gone" }));
  await act(() => client.invalidateQueries());
  fireEvent.click(await screen.findByRole("link", { name: "요약 목록" }));
  expect(screen.getByRole("dialog", { name: ASK })).toBeInTheDocument();
});

it("넓은 화면에서 근거를 연 채 되새길 물음으로 가면 근거를 닫는다", async () => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }),
  });
  onTestFinished(() => void Reflect.deleteProperty(window, "matchMedia"));
  vi.mocked(summariesAPI.detail).mockResolvedValue(PREVIEWABLE);
  vi.mocked(summariesAPI.evidence).mockResolvedValue({ exact: true, paragraphs: ["5 첫 말씀"] });
  wrap(<SummaryDetailScreen id="one" />);
  fireEvent.click(await screen.findByRole("button", { name: "근거 확인하기" }));
  fireEvent.click(screen.getByRole("link", { name: "말씀 5–7 원문에서 확인하기" }));
  expect(await screen.findByRole("button", { name: "원문 미리보기 닫기" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "되새길 물음" }));
  expect(screen.queryByRole("button", { name: "원문 미리보기 닫기" })).not.toBeInTheDocument();
  await waitFor(() => expect(window.location.search).toBe(""));
});

it("그림은 개념/장면 토글로 바꾸고 대체 텍스트를 지킨다", async () => {
  vi.mocked(summariesAPI.detail).mockResolvedValue(detail);
  wrap(<SummaryDetailScreen id="one" />);
  expect(await screen.findByRole("img", { name: "원인과 결과를 잇는 도해" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "개념 그림" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: "장면 그림" }));
  expect(screen.getByRole("img", { name: "창가에서 생각하는 사람" })).toBeInTheDocument();
  expect(screen.getByText("장면 캡션")).toBeInTheDocument();
});

it("근거에 단락이 연결돼 있으면 그 단락으로, 없으면 장 첫머리로 간다", async () => {
  vi.mocked(summariesAPI.detail).mockResolvedValue({
    ...detail,
    evidence: [
      { claim: "단락 연결", from: 5, to: 7, chunk_index: 13, chunk_id: "c-13" },
      { claim: "단락 없음", from: 9, to: 9 },
    ],
  });
  wrap(<SummaryDetailScreen id="one" />);
  fireEvent.click(await screen.findByRole("button", { name: "근거 확인하기" }));
  expect(screen.getByRole("link", { name: "말씀 5–7 원문에서 확인하기" })).toHaveAttribute(
    "href",
    "/words/%EC%B2%9C%EC%84%B1%EA%B2%BD.pdf?chunk_id=c-13",
  );
  expect(screen.getByRole("link", { name: "말씀 9 원문에서 확인하기" })).toHaveAttribute(
    "href",
    "/words/%EC%B2%9C%EC%84%B1%EA%B2%BD.pdf?section=2",
  );
});

it("근거를 누르면 요약을 떠나지 않고 서버가 자른 원문을 시트로 보여주고, 닫으면 주소를 되돌린다", async () => {
  window.history.replaceState(null, "", "/summaries/one");
  vi.mocked(summariesAPI.detail).mockResolvedValue({
    ...detail,
    evidence: [
      { claim: "첫 근거", from: 5, to: 7, chunk_index: 13, chunk_id: "c-13" },
      { claim: "단락 없음", from: 9, to: 9 },
      { claim: "둘째 근거", from: 10, to: 10, chunk_index: 18, chunk_id: "c-18" },
    ],
  });
  vi.mocked(summariesAPI.evidence).mockImplementation(async (_id, index) =>
    index === 0
      ? { exact: true, paragraphs: ["5 첫 말씀 (1-1, 70.1.1)", "6 둘째 말씀 (1-2, 70.1.1)"] }
      : { exact: false, paragraphs: ["근처 단락"] },
  );
  wrap(<SummaryDetailScreen id="one" />);
  fireEvent.click(await screen.findByRole("button", { name: "근거 확인하기" }));
  const link = screen.getByRole("link", { name: "말씀 5–7 원문에서 확인하기" });
  // 보조키 클릭은 가로채지 않는다(새 탭 열기)
  fireEvent.click(link, { metaKey: true });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  fireEvent.click(link);
  const sheet = await screen.findByRole("dialog", { name: "말씀 5–7" });
  expect(window.location.search).toBe("?ev=1");
  expect(await within(sheet).findByText("6 둘째 말씀 (1-2, 70.1.1)")).toBeInTheDocument();
  expect(within(sheet).queryByText(/근처 원문이에요/)).not.toBeInTheDocument();
  // 단락 없는 근거는 건너뛰고 다음 근거로 넘긴다
  fireEvent.click(within(sheet).getByRole("button", { name: "다음 근거" }));
  expect(await screen.findByRole("dialog", { name: "말씀 10" })).toBeInTheDocument();
  // 원문 API 는 요약 근거 목록 전체 순번(단락 없는 근거 포함)으로 부른다
  expect(await screen.findByText("근처 단락")).toBeInTheDocument();
  expect(vi.mocked(summariesAPI.evidence)).toHaveBeenLastCalledWith("one", 2, expect.anything());
  expect(screen.getByText("말씀 10 근처 원문이에요. 정확한 범위는 원문에서 확인해 주세요.")).toBeInTheDocument();
  expect(window.location.search).toBe("?ev=2");
  fireEvent.click(screen.getByRole("button", { name: "닫기" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await waitFor(() => expect(window.location.search).toBe(""));
});

it("평화경은 위치를 편 › 연설문(날짜)로 보이고 근거를 문단 번호로 읽는다", async () => {
  vi.mocked(summariesAPI.detail).mockResolvedValue({
    ...detail,
    work_title: "평화경",
    volume: "평화경.txt",
    slug: "peace-01-01",
    group_title: "제1편 참평화의 근본원리 · 1. 하나님과 인간을 위한 이상세계 (1972.2.4)",
    title: "하나님과 인간을 위한 이상세계",
    paragraph_label: "문단",
    body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "해설 (문단 5–7)" }] }] },
  });
  wrap(<SummaryDetailScreen id="one" />);
  const crumb = await screen.findByRole("navigation", { name: "위치" });
  expect(crumb).toHaveTextContent("평화경제1편 참평화의 근본원리1. 하나님과 인간을 위한 이상세계 (1972.2.4)");
  fireEvent.click(screen.getByRole("button", { name: "차근히 이해하기" }));
  expect(screen.getByText("(문단 5–7)")).toHaveClass("sum-cite");
  fireEvent.click(screen.getByRole("button", { name: "근거 확인하기" }));
  expect(screen.getByRole("link", { name: "문단 5–7 원문에서 확인하기" })).toBeInTheDocument();
});

it("장 위치가 없으면 원문 첫 화면으로 폴백한다", async () => {
  vi.mocked(summariesAPI.detail).mockResolvedValue({ ...detail, section_position: null });
  wrap(<SummaryDetailScreen id="one" />);
  fireEvent.click(await screen.findByRole("button", { name: "되새길 물음" }));
  expect(screen.getByRole("link", { name: "원문 읽기" })).toHaveAttribute(
    "href",
    "/words/%EC%B2%9C%EC%84%B1%EA%B2%BD.pdf",
  );
});

it("원문 뷰 표지는 요약이 있을 때만 링크로 보인다", () => {
  const { container } = render(<SummaryMarks items={[]} />);
  expect(container).toBeEmptyDOMElement();
  render(<SummaryMarks items={[{ id: "one", title: "하나님의 실존" }]} />);
  expect(screen.getByRole("link", { name: /AI 요약.*하나님의 실존/ })).toHaveAttribute("href", "/summaries/one");
});

it("읽기 시간은 최소 1분이다", () => {
  expect(
    readingMinutes({ lead: "", key_points: [], body: { type: "doc" }, evidence: [], reflection_questions: [] }),
  ).toBe(1);
  expect(
    readingMinutes({
      lead: "가".repeat(1500),
      key_points: [],
      body: { type: "doc" },
      evidence: [],
      reflection_questions: [],
    }),
  ).toBe(3);
});

afterEach(async () => {
  // 적던 글을 둔 채 끝난 시험은 화면이 내려가며 가드가 넣은 기록 칸을 되돌린다 — 다음 시험의 주소를 바꾸지 않게 기다린다
  cleanup();
  await waitFor(() => expect(window.history.state?.hoondokLeaveGuard).toBeUndefined());
  vi.clearAllMocks();
});
