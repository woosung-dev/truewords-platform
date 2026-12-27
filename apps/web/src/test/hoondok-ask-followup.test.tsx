import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { MyAskTurn } from "@truewords/api-client-ts/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 이어서 질문하기 칸 — 글자를 칠 때 위의 답(마크다운)을 다시 그리지 않는지와, 칸의 담기·포커스·비우기·보내기 잠금을 확인한다.
const answerRender = vi.hoisted(() => vi.fn());
vi.mock("@/features/hoondok/ask/components/answer-markdown", () => ({
  AnswerMarkdown: ({ answer }: { answer: string }) => {
    answerRender(answer);
    return <p>{answer}</p>;
  },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/features/identity/use-current-user", () => ({
  useCurrentUser: () => ({ user: { id: "u1" }, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("@/features/hoondok/ask/asks-api", async (original) => ({
  ...(await original<object>()),
  asksAPI: { quota: vi.fn(), list: vi.fn(), detail: vi.fn(), setSaved: vi.fn(), remove: vi.fn() },
}));
vi.mock("@/features/hoondok/library/api", () => ({
  libraryAPI: { list: vi.fn(async () => ({ items: [] })) },
  wordsHref: (volume: string) => `/words/${encodeURIComponent(volume)}`,
}));

import { ASK_QUESTION_MAX } from "@/features/hoondok/ask/ask-stream";
import { asksAPI } from "@/features/hoondok/ask/asks-api";
import { AskDetail } from "@/features/hoondok/ask/components/ask-detail";
import { clearLiveAsks } from "@/features/hoondok/ask/live";

const SID = "11111111-1111-4111-8111-111111111111";

function turn(order: number): MyAskTurn {
  return {
    message_id: `6f1c2f3e-0000-4000-8000-00000000000${order}`,
    question: `질문 ${order}`,
    answer_md: `답 ${order}`,
    answer_mode: "standard",
    sources: [{ volume: "천성경 1편 3장", text: "참사랑은 직단거리를 갑니다.", score: 0.7, source: "A" }],
    suggested_followups: ["가족과 함께 하려면요?"],
    public_id: null,
    public_status: null,
    created_at: `2026-11-03T01:00:0${order}Z`,
  };
}

/** 두 답이 있는 대화를 열고, 횟수·원문 권한 응답까지 반영돼 더 그릴 것이 없을 때 입력칸을 돌려준다. */
async function openDetail() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AskDetail id={SID} />
    </QueryClientProvider>,
  );
  await screen.findByText("답 1");
  await screen.findByText("답 2");
  await screen.findByText("오늘 남은 질문 5회");
  await waitFor(() => expect(screen.queryByText("원문 공개 권한을 확인하고 있어요")).toBeNull());
  await waitFor(() => expect(client.isFetching()).toBe(0));
  return screen.getByRole("textbox", { name: "이어서 질문하기" });
}

beforeEach(() => {
  vi.clearAllMocks();
  clearLiveAsks();
  vi.mocked(asksAPI.detail).mockResolvedValue({
    id: SID,
    saved: false,
    created_at: "2026-11-03T01:00:00Z",
    turns: [turn(1), turn(2)],
  });
  vi.mocked(asksAPI.quota).mockResolvedValue({
    limit: 5,
    used: 0,
    remaining: 5,
    resets_at: "2026-11-05T00:00:00+09:00",
  });
  // 보낸 질문은 받는 중으로 둔다
  vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise<Response>(() => {})));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("이어서 질문하기 칸", () => {
  it("글자를 치거나 관련 질문을 담아도 위의 답들을 다시 그리지 않는다", async () => {
    const field = await openDetail();
    expect(answerRender).toHaveBeenCalledWith("답 1");
    expect(answerRender).toHaveBeenCalledWith("답 2");
    answerRender.mockClear();

    for (const value of ["정", "정성", "정성은"]) fireEvent.change(field, { target: { value } });
    expect(field).toHaveValue("정성은");
    fireEvent.click(screen.getByRole("button", { name: "가족과 함께 하려면요?" }));
    expect(field).toHaveValue("가족과 함께 하려면요?");

    expect(answerRender).not.toHaveBeenCalled();
  });

  it("관련 질문은 칸에 담고 포커스만 옮긴다. 보내면 칸을 비우고 받는 동안 잠근다", async () => {
    const field = await openDetail();
    fireEvent.click(screen.getByRole("button", { name: "가족과 함께 하려면요?" }));
    expect(field).toHaveFocus();
    expect(globalThis.fetch).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "이어서 질문 보내기" }));
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(1));
    expect(field).toHaveValue("");
    expect(field).toBeDisabled();
    // 받는 동안 관련 질문은 숨기고 고지는 남긴다
    expect(screen.queryByText("관련 질문")).toBeNull();
    expect(screen.getByText("AI 설명은 참고용이며 교회장의 지도를 대체하지 않습니다")).toBeInTheDocument();
  });

  it("보낼 수 없는 글(1000자 초과)은 엔터로도 보내지 않고 쓰던 글을 남긴다", async () => {
    const field = await openDetail();
    const draft = "가".repeat(ASK_QUESTION_MAX + 1);
    fireEvent.change(field, { target: { value: draft } });
    fireEvent.submit(field.closest("form") as HTMLFormElement);
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(field).toHaveValue(draft);
  });
});
