import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AnswerTermRuleResponse } from "@truewords/api-client-ts/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerTermAPI } from "@/features/answer-terms/api";
import RuleDialog from "@/features/answer-terms/rule-dialog";

vi.mock("@/features/answer-terms/api", () => ({
  answerTermAPI: { create: vi.fn(), update: vi.fn(), remove: vi.fn() },
}));

const rule: AnswerTermRuleResponse = {
  id: "rule-1",
  source_term: "원래말",
  target_term: "바꿀말",
  enabled: true,
  chatbot_ids: ["b", "a"],
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};
const bots = [
  { id: "a", name: "가 봇" },
  { id: "b", name: "나 봇" },
];

const QUESTION = "저장하지 않은 내용이 있습니다.";
const user = userEvent.setup();
const button = (name: string) => screen.getByRole("button", { name });
const onClose = vi.fn();
const onSaved = vi.fn();

function open(editing: AnswerTermRuleResponse | null) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RuleDialog rule={editing} bots={bots} onClose={onClose} onSaved={onSaved} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("답변 용어 규칙 창을 저장하지 않고 닫기", () => {
  it("바꾼 것이 없으면 바로 닫고, 챗봇을 껐다 다시 켠 것은 바꾼 것으로 세지 않는다", async () => {
    open(rule);
    await user.click(screen.getByRole("checkbox", { name: "나 봇" }));
    await user.click(screen.getByRole("checkbox", { name: "나 봇" }));
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("글이나 챗봇을 바꿨으면 묻고 [저장하지 않기]로만 닫는다", async () => {
    open(rule);
    await user.click(screen.getByRole("radio", { name: "모든 챗봇" }));
    await user.click(button("취소"));
    expect(screen.getByText(QUESTION)).toBeInTheDocument();
    await user.click(button("계속 고치기"));
    await user.type(screen.getByLabelText("바꿀 표현"), "!");
    await user.keyboard("{Escape}");
    await user.keyboard("{Escape}");
    expect(screen.getByText(QUESTION)).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    await user.click(button("저장하지 않기"));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(answerTermAPI.update).not.toHaveBeenCalled();
  });

  it("띠의 [저장]이 입력 검사에 걸리면 창에 남아 이유를 보여 준다", async () => {
    open(null);
    await user.type(screen.getByLabelText("원래 표현"), "가");
    await user.keyboard("{Escape}");
    expect(screen.getByText(QUESTION)).toBeInTheDocument();
    await user.click(button("저장"));
    expect(screen.queryByText(QUESTION)).toBeNull();

    await user.type(screen.getByLabelText("바꿀 표현"), "나");
    await user.click(screen.getByRole("radio", { name: "고른 챗봇만" }));
    await user.keyboard("{Escape}");
    expect(screen.getByText(QUESTION)).toBeInTheDocument();
    await user.click(button("저장"));
    expect(screen.getByText("챗봇을 하나 이상 고르세요.")).toBeInTheDocument();
    expect(screen.queryByText(QUESTION)).toBeNull();
    expect(answerTermAPI.create).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("띠의 [저장]은 원래 저장을 그대로 부른다", async () => {
    vi.mocked(answerTermAPI.update).mockResolvedValue(rule);
    open(rule);
    await user.type(screen.getByLabelText("바꿀 표현"), "! ");
    await user.keyboard("{Escape}");
    expect(screen.getByText(QUESTION)).toBeInTheDocument();
    await user.click(button("저장"));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(answerTermAPI.update).toHaveBeenCalledExactlyOnceWith("rule-1", {
      source_term: "원래말",
      target_term: "바꿀말!",
      enabled: true,
      chatbot_ids: ["b", "a"],
    });
  });
});
