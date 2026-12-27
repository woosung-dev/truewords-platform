import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AiDailyEditor } from "@/features/hoondok/ai-daily/ai-daily-editor";
import { AiDailyExternal } from "@/features/hoondok/ai-daily/ai-daily-external";
import { type AiDailyResponse, aiDailyAPI, isSubtitle, statusBadge } from "@/features/hoondok/ai-daily/api";
import { ApiError } from "@/lib/api";
import { pickOption } from "./select-helpers";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/features/hoondok/ai-daily/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/hoondok/ai-daily/api")>();
  return {
    ...actual,
    aiDailyAPI: {
      get: vi.fn(),
      update: vi.fn(),
      regenerate: vi.fn(),
      remove: vi.fn(),
      prompt: vi.fn(),
      checkExternal: vi.fn(),
      importExternal: vi.fn(),
      imagePrompt: vi.fn(),
      uploadImage: vi.fn(),
      updateImage: vi.fn(),
      removeImage: vi.fn(),
    },
  };
});

const item: AiDailyResponse = {
  id: "c1",
  volume: "천성경.pdf",
  toc_slug: "cheon-01-01-03",
  location_label: "천성경 제1편 · 말씀 1–3",
  paragraph_from: 1,
  paragraph_to: 3,
  source_paragraphs: ["1 첫째 말씀입니다.", "가운데 소제목", "2 둘째 말씀입니다."],
  status: "ready",
  model: "gemini-4-hydrogen",
  quote_ok: true,
  air_count: 0,
  version: 2,
  title: "빛이신 하늘",
  generated_at: "2026-12-02T01:00:00Z",
  created_at: "2026-12-02T00:59:00Z",
  updated_at: "2026-12-02T01:00:00Z",
  images: [],
  draft: {
    title: "빛이신 하늘",
    opening: "여는 말",
    key_sentence: "첫째 말씀입니다.",
    key_paragraph: 1,
    discover_explanation: "설명",
    discover_question: "질문",
    discover_options: ["가", "나", "다"],
    apply_explanation: "적용",
    apply_missions: ["하나", "둘", "셋"],
    prayer: "기도",
    grounds: [1],
  },
};

function renderWith(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  return client;
}

const renderEditor = () => renderWith(<AiDailyEditor id="c1" />);

describe("AI 훈독 콘텐츠 상태 배지", () => {
  it("생성·실패·준비·편성·오늘·지난 송출을 KST 날짜로 구분한다", () => {
    const today = "2026-12-02";
    expect(statusBadge({ status: "generating" }, today).label).toBe("생성 중");
    expect(statusBadge({ status: "failed" }, today).label).toBe("실패");
    expect(statusBadge({ status: "ready" }, today).label).toBe("준비됨");
    expect(statusBadge({ status: "ready", next_aired: "2026-12-05" }, today).label).toBe("편성 2026-12-05");
    expect(statusBadge({ status: "ready", last_aired: today, next_aired: "2026-12-05" }, today).label).toBe(
      "오늘 나가는 중",
    );
    expect(statusBadge({ status: "ready", last_aired: "2026-11-30" }, today).label).toBe("지난 송출 2026-11-30");
  });

  it("번호로 시작하지 않는 원문 줄은 소제목이다", () => {
    expect(isSubtitle("가운데 소제목")).toBe(true);
    expect(isSubtitle("12 말씀입니다.")).toBe(false);
  });
});

describe("AI 훈독 콘텐츠 편집", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(aiDailyAPI.imagePrompt).mockImplementation(async (_id, options) => ({
      ...options,
      placement: options.kind === "concept" ? "s2" : "s3",
      prompt: `프롬프트 ${options.kind} ${options.style}`,
    }));
  });

  it("그림 옵션으로 프롬프트를 만들고, 올린 그림의 자리를 바꾸며, 4장이면 더 올리지 못한다", async () => {
    vi.mocked(aiDailyAPI.get).mockResolvedValue(item);
    renderEditor();
    await screen.findByLabelText("그림 프롬프트");
    await waitFor(() => expect(screen.getByLabelText("그림 프롬프트")).toHaveValue("프롬프트 scene soft_illust"));

    await pickOption(screen.getByLabelText("그림 종류"), "concept");
    await waitFor(() => expect(screen.getByLabelText("그림 프롬프트")).toHaveValue("프롬프트 concept soft_illust"));
    expect(screen.getByText(/'발견' 화면 AI 해설 위에 먼저 놓여요/)).toBeInTheDocument();

    const image = {
      id: "i1",
      url: "/api/backend/admin/hoondok/ai-daily/c1/images/i1",
      width: 1600,
      height: 900,
      placement: "s2" as const,
      caption: null,
      sort_order: 0,
      kind: "concept" as const,
    };
    vi.mocked(aiDailyAPI.uploadImage).mockResolvedValueOnce({ ...item, images: [image] });
    const file = new File(["png"], "a.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("그림 파일 고르기"), { target: { files: [file] } });
    await waitFor(() => expect(aiDailyAPI.uploadImage).toHaveBeenCalledWith("c1", file, "concept"));
    expect(await screen.findByLabelText("놓을 화면")).toHaveAttribute("data-value", "s2");
    expect(screen.queryByLabelText("글 위·아래")).not.toBeInTheDocument();

    vi.mocked(aiDailyAPI.updateImage).mockResolvedValueOnce({
      ...item,
      images: Array.from({ length: 4 }, (_, i) => ({
        ...image,
        id: `i${i}`,
        placement: "s3" as const,
        sort_order: i,
      })),
    });
    await pickOption(screen.getByLabelText("놓을 화면"), "s3");
    await waitFor(() => expect(aiDailyAPI.updateImage).toHaveBeenCalledWith("c1", "i1", { placement: "s3" }));
    expect(await screen.findByText(/그림은 4장까지예요/)).toBeInTheDocument();
    expect(screen.getByLabelText("그림 파일 고르기")).toBeDisabled();
  });

  it("같은 생성 결과를 다시 받아도 편집 중인 글을 덮지 않는다", async () => {
    vi.mocked(aiDailyAPI.get).mockResolvedValue(item);
    const client = renderEditor();
    const scheduleKey = ["ai-daily", "schedule", "2026-12-01", "2026-12-31"];
    client.setQueryData(scheduleKey, []);
    const title = await screen.findByLabelText("제목");
    fireEvent.change(title, { target: { value: "고친 제목" } });
    expect(screen.getByText("AI가 만든 글 · 공식 해설·기도문 아님")).toBeInTheDocument();

    await client.refetchQueries({ queryKey: ["ai-daily", "detail", "c1"] });
    expect(screen.getByLabelText("제목")).toHaveValue("고친 제목");

    vi.mocked(aiDailyAPI.update).mockResolvedValue({ ...item, version: 3 });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() =>
      expect(aiDailyAPI.update).toHaveBeenCalledWith("c1", 2, expect.objectContaining({ title: "고친 제목" })),
    );
    // 편성 달력도 글 제목을 그린다.
    await waitFor(() => expect(client.getQueryState(scheduleKey)?.isInvalidated).toBe(true));
  });

  it("서버 생성 플래그가 꺼져 있으면 다시 만들기를 숨긴다", async () => {
    vi.mocked(aiDailyAPI.get).mockResolvedValue(item);
    renderEditor();
    expect(await screen.findByRole("button", { name: "삭제" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "다시 만들기" })).not.toBeInTheDocument();
  });

  it("다시 만들기는 화면 안 확인을 거친다", async () => {
    // 서버 생성(Gemini)은 플래그로 켤 때만 보인다
    vi.stubEnv("NEXT_PUBLIC_AI_DAILY_SERVER_GENERATION", "true");
    vi.mocked(aiDailyAPI.get).mockResolvedValue(item);
    vi.mocked(aiDailyAPI.regenerate).mockResolvedValue({
      ...item,
      status: "generating",
      draft: null,
      generated_at: null,
    });
    renderEditor();
    fireEvent.click(await screen.findByRole("button", { name: "다시 만들기" }));
    expect(aiDailyAPI.regenerate).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toHaveTextContent("지금 편집한 글은 사라져요");
    fireEvent.click(screen.getByRole("button", { name: "다시 만들기" }));
    await waitFor(() => expect(aiDailyAPI.regenerate).toHaveBeenCalledWith("c1"));
    expect(await screen.findByText(/AI가 글을 만들고 있어요/)).toBeInTheDocument();
    vi.unstubAllEnvs();
  });

  it("앞으로 편성된 글은 다시 만들기·삭제를 보여 주지 않는다", async () => {
    vi.mocked(aiDailyAPI.get).mockResolvedValue({ ...item, next_aired: "2999-01-01" });
    renderEditor();
    expect(await screen.findByText(/다음 2999-01-01/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "삭제" })).not.toBeInTheDocument();
  });
});

describe("내 AI로 만들기", () => {
  beforeEach(() => vi.clearAllMocks());

  it("외부 AI로 가져온 글은 출처를 보여 주고 생성 시간이 없어도 그린다", async () => {
    vi.mocked(aiDailyAPI.get).mockResolvedValue({
      ...item,
      model: "external:ChatGPT",
      generation_seconds: null,
      quote_ok: false,
    });
    renderEditor();
    expect(await screen.findByText("ChatGPT로 만들어 가져옴")).toBeInTheDocument();
    expect(screen.getByText(/오늘의 문장이 원문 말씀과 글자 그대로 맞지 않아요/)).toBeInTheDocument();
  });

  const promptText = "지시문\n\n[원문]\n1 첫째 말씀입니다.";
  function renderExternal() {
    vi.mocked(aiDailyAPI.prompt).mockResolvedValue({
      slug: "cheon-01-01-03",
      location_label: "천성경 제1편 · 말씀 1–3",
      paragraph_from: 1,
      paragraph_to: 3,
      prompt: promptText,
    });
    renderWith(<AiDailyExternal slug="cheon-01-01-03" from={1} to={3} />);
  }
  const checked = {
    slug: "cheon-01-01-03",
    location_label: "천성경 제1편 · 말씀 1–3",
    paragraph_from: 1,
    paragraph_to: 3,
    source_paragraphs: item.source_paragraphs,
    draft: item.draft as NonNullable<AiDailyResponse["draft"]>,
    quote_ok: false,
  };

  it("붙여넣은 결과를 불러와 폼에서 고친 뒤 등록한다. 형식 오류는 서버 문구를 보여 준다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderExternal();

    expect(await screen.findByLabelText("프롬프트")).toHaveValue(promptText);
    fireEvent.click(screen.getByRole("button", { name: "프롬프트 복사" }));
    expect(await screen.findByText("복사됨")).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(promptText);

    const loadButton = screen.getByRole("button", { name: "결과 검사" });
    expect(loadButton).toBeDisabled();
    fireEvent.change(screen.getByLabelText("AI 결과 붙여넣기"), { target: { value: '{"title": "빛"}' } });
    vi.mocked(aiDailyAPI.checkExternal).mockRejectedValueOnce(
      new ApiError(422, "결과 형식이 맞지 않아요: opening 키가 없어요"),
    );
    fireEvent.click(loadButton);
    expect(await screen.findByText("결과 형식이 맞지 않아요: opening 키가 없어요")).toBeInTheDocument();
    expect(aiDailyAPI.checkExternal).toHaveBeenCalledWith({
      slug: "cheon-01-01-03",
      from: 1,
      to: 3,
      raw: '{"title": "빛"}',
      strict: false,
    });

    // 불러오기는 저장하지 않는다 — 폼에 채워 검토하게 한다
    vi.mocked(aiDailyAPI.checkExternal).mockResolvedValueOnce(checked);
    fireEvent.click(loadButton);
    expect(await screen.findByLabelText("제목")).toHaveValue("빛이신 하늘");
    expect(screen.getByText(/오늘의 문장이 원문 말씀과 글자 그대로 맞지 않아요/)).toBeInTheDocument();
    expect(screen.getByText("2 둘째 말씀입니다.")).toBeInTheDocument();
    expect(aiDailyAPI.importExternal).not.toHaveBeenCalled();

    // 빈 칸은 서버의 영어 422 대신 화면에서 막는다. 오늘의 문장을 고치면 불러올 때의 인용 경고는 내린다
    fireEvent.change(screen.getByLabelText("제목"), { target: { value: " " } });
    expect(screen.getByRole("button", { name: "등록" })).toBeDisabled();
    expect(screen.getByText("제목이(가) 비어 있어요")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("오늘의 문장 (원문 그대로)"), { target: { value: "고친 문장" } });
    expect(screen.queryByText(/오늘의 문장이 원문 말씀과 글자 그대로 맞지 않아요/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("오늘의 문장 (원문 그대로)"), {
      target: { value: checked.draft.key_sentence },
    });

    fireEvent.change(screen.getByLabelText("제목"), { target: { value: "고친 제목" } });
    await pickOption(screen.getByLabelText("쓴 AI"), "Claude");
    vi.mocked(aiDailyAPI.importExternal).mockResolvedValueOnce({ ...item, id: "c9" });
    fireEvent.click(screen.getByRole("button", { name: "등록" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/hoondok/ai-daily/c9"));
    expect(aiDailyAPI.importExternal).toHaveBeenCalledWith({
      slug: "cheon-01-01-03",
      from: 1,
      to: 3,
      draft: { ...checked.draft, title: "고친 제목" },
      source_label: "Claude",
    });
  });

  it("다른 결과 불러오기는 폼을 비우고 입력 단계로 돌아간다", async () => {
    renderExternal();
    fireEvent.change(await screen.findByLabelText("AI 결과 붙여넣기"), { target: { value: "{}" } });
    vi.mocked(aiDailyAPI.checkExternal).mockResolvedValueOnce(checked);
    await waitFor(() => expect(screen.getByRole("button", { name: "결과 검사" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "결과 검사" }));
    fireEvent.click(await screen.findByRole("button", { name: "다른 결과 검사" }));
    expect(screen.queryByLabelText("제목")).not.toBeInTheDocument();
    expect(screen.getByLabelText("AI 결과 붙여넣기")).toBeInTheDocument();
  });

  it("JSON 파일 모드는 .json 이 아닌 파일을 바로 거절하고, 고른 파일은 엄격 검사로 보낸다", async () => {
    renderExternal();
    await screen.findByLabelText("프롬프트");
    fireEvent.click(screen.getByRole("button", { name: "JSON 파일" }));
    const input = screen.getByLabelText(/JSON 파일 \(\.json/);

    fireEvent.change(input, { target: { files: [new File(["{}"], "result.txt", { type: "text/plain" })] } });
    expect(await screen.findByText("JSON 파일(.json)만 올릴 수 있어요")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "결과 검사" })).toBeDisabled();

    const big = new File(["x".repeat(100 * 1024 + 1)], "big.json", { type: "application/json" });
    fireEvent.change(input, { target: { files: [big] } });
    expect(await screen.findByText(/파일이 너무 커요/)).toBeInTheDocument();

    const body = JSON.stringify(checked.draft);
    fireEvent.change(input, { target: { files: [new File([body], "result.json", { type: "application/json" })] } });
    expect(await screen.findByText("선택한 파일: result.json")).toBeInTheDocument();
    vi.mocked(aiDailyAPI.checkExternal).mockResolvedValueOnce(checked);
    fireEvent.click(screen.getByRole("button", { name: "결과 검사" }));
    expect(await screen.findByLabelText("제목")).toHaveValue("빛이신 하늘");
    expect(aiDailyAPI.checkExternal).toHaveBeenCalledWith({
      slug: "cheon-01-01-03",
      from: 1,
      to: 3,
      raw: body,
      strict: true,
    });
  });
});
