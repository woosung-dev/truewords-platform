import { readFileSync } from "node:fs";
import path from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LeaveGuardProvider } from "@/components/leave-guard";
import { ChatbotForm, SEARCH_TIERS_DEFAULTS } from "@/features/chatbot/components/chatbot-form";

const router = { push: vi.fn() };
vi.mock("next/navigation", () => ({ usePathname: () => window.location.pathname, useRouter: () => router }));

// SearchTierEditor 가 의존하는 hook mock (기존 test 패턴)
vi.mock("@/features/data-source/hooks", () => ({
  useSearchableCategories: () => ({
    data: [{ key: "A", name: "말씀선집", color: "indigo", is_searchable: true }],
    isLoading: false,
  }),
}));

const baseProps = {
  onSubmit: vi.fn(),
  isSubmitting: false,
  submitLabel: "생성",
  submitPendingLabel: "생성 중...",
  cancelLabel: "취소",
  onCancel: vi.fn(),
};

describe("ChatbotForm", () => {
  it("create 모드에서 챗봇 ID 필드가 렌더된다", () => {
    render(<ChatbotForm mode="create" {...baseProps} />);
    expect(screen.getByLabelText(/챗봇 ID/)).toBeInTheDocument();
  });

  it("중복 ID로 돌아오면 입력란에 초점을 맞추고 변경한 ID에는 오류를 남기지 않는다", () => {
    const { rerender } = render(<ChatbotForm mode="create" {...baseProps} />);
    const id = screen.getByLabelText(/챗봇 ID/);
    fireEvent.change(id, { target: { value: "taken" } });
    rerender(<ChatbotForm mode="create" {...baseProps} duplicateId="taken" />);
    expect(id).toHaveFocus();
    expect(id).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent("이미 사용 중인 챗봇 ID");
    fireEvent.change(id, { target: { value: "other" } });
    expect(id).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("edit 모드에서 챗봇 ID 필드가 렌더되지 않는다", () => {
    render(<ChatbotForm mode="edit" {...baseProps} />);
    expect(screen.queryByLabelText(/챗봇 ID/)).not.toBeInTheDocument();
  });

  it("edit 모드에서 initialValues 의 display_name 이 반영된다", () => {
    render(<ChatbotForm mode="edit" initialValues={{ display_name: "기존챗봇" }} {...baseProps} />);
    const input = screen.getByLabelText(/표시 이름/) as HTMLInputElement;
    expect(input.value).toBe("기존챗봇");
  });

  it("create 모드 submit 시 onSubmit 이 입력값과 함께 호출된다", () => {
    const onSubmit = vi.fn();
    const { container } = render(<ChatbotForm mode="create" {...baseProps} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText(/챗봇 ID/), {
      target: { value: "test_bot" },
    });
    fireEvent.change(screen.getByLabelText(/표시 이름/), {
      target: { value: "테스트 챗봇" },
    });

    const form = container.querySelector("form");
    expect(form).not.toBeNull();
    fireEvent.submit(form!);

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        chatbot_id: "test_bot",
        display_name: "테스트 챗봇",
        is_active: true,
        search_tiers: expect.objectContaining({
          search_mode: "cascading",
          tiers: [],
          weighted_sources: [],
          rerank_enabled: true,
          dictionary_enabled: false,
          query_rewrite_enabled: false,
          multiturn_enabled: true,
        }),
      }),
    );
  });

  it("edit 모드에서 저장된 rerank 값을 보여 주고 바꾼 값을 그대로 보낸다", () => {
    const onSubmit = vi.fn();
    const { container } = render(
      <ChatbotForm
        mode="edit"
        {...baseProps}
        onSubmit={onSubmit}
        initialValues={{
          display_name: "기존챗봇",
          search_tiers: {
            search_mode: "cascading",
            tiers: [],
            weighted_sources: [],
            rerank_enabled: false,
            dictionary_enabled: false,
            query_rewrite_enabled: false,
            multiturn_enabled: true,
            doctrine_slot_enabled: false,
            equal_slots_enabled: false,
            raw_rag_only: false,
          },
        }}
      />,
    );

    fireEvent.click(screen.getByText("검색 세부 옵션"));
    const rerank = screen.getByRole("checkbox", { name: /Rerank/ });
    expect(rerank).not.toBeChecked();
    fireEvent.click(rerank);
    expect(rerank).toBeChecked();

    fireEvent.submit(container.querySelector("form")!);
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        search_tiers: expect.objectContaining({ rerank_enabled: true, query_rewrite_enabled: false }),
      }),
    );
  });

  it("비중 검색에서 고르게 찾기를 켜면 배율이 보이고 그 값을 보낸다", () => {
    const onSubmit = vi.fn();
    const { container } = render(
      <ChatbotForm
        mode="edit"
        {...baseProps}
        onSubmit={onSubmit}
        initialValues={{
          display_name: "기존챗봇",
          search_tiers: {
            ...SEARCH_TIERS_DEFAULTS,
            search_mode: "weighted",
            tiers: [],
            weighted_sources: [{ source: "A", weight: 0.9, score_threshold: 0.1 }],
          },
        }}
      />,
    );

    expect(screen.queryByText("×0.9")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "소스마다 20개씩 고르게 찾기" }));
    expect(screen.getByText("×0.9")).toBeInTheDocument();
    expect(screen.queryByRole("spinbutton", { name: /점수 임계값/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/%$/)).not.toBeInTheDocument();

    fireEvent.submit(container.querySelector("form")!);
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ search_tiers: expect.objectContaining({ equal_slots_enabled: true }) }),
    );
  });

  it("폼 기본값이 API 계약(SearchTiersConfig)의 기본값과 같다", () => {
    // 서버는 키가 없는 봇을 계약 기본값으로 실행한다. 폼 기본값이 다르면 화면 값과 실제 동작이 어긋난다.
    const spec = JSON.parse(readFileSync(path.resolve(__dirname, "../../../../contracts/openapi.json"), "utf8"));
    const properties = spec.components.schemas.SearchTiersConfig.properties as Record<string, { default?: unknown }>;
    for (const [key, value] of Object.entries(SEARCH_TIERS_DEFAULTS)) {
      expect({ key, value: properties[key]?.default }).toEqual({ key, value });
    }
  });

  it("isSubmitting=true 이면 submit·취소 버튼이 비활성화되고 pending 라벨이 노출된다", () => {
    render(<ChatbotForm mode="create" {...baseProps} isSubmitting={true} />);
    const submitBtn = screen.getByRole("button", { name: "생성 중..." });
    expect(submitBtn).toBeDisabled();
    expect(screen.getByRole("button", { name: "취소" })).toBeDisabled();
  });

  it("취소 버튼 클릭 시 onCancel 이 호출된다", () => {
    const onCancel = vi.fn();
    render(<ChatbotForm mode="create" {...baseProps} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("바꾸고 취소하면 묻고, 저장하지 않기를 골라야 나간다. 저장된 값과 같아지면 묻지 않는다", async () => {
    window.history.pushState(null, "", "/chatbots/cfg-1/edit");
    const onCancel = vi.fn();
    const form = (display_name: string) => (
      <LeaveGuardProvider>
        <ChatbotForm mode="edit" initialValues={{ display_name }} {...baseProps} onCancel={onCancel} />
      </LeaveGuardProvider>
    );
    const { rerender } = render(form("기존챗봇"));
    const name = screen.getByLabelText(/표시 이름/);
    const cancel = screen.getByRole("button", { name: "취소" });

    fireEvent.change(name, { target: { value: "새 이름" } });
    fireEvent.click(cancel);
    fireEvent.click(await screen.findByRole("button", { name: "계속 고치기" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(onCancel).not.toHaveBeenCalled();
    expect(name).toHaveValue("새 이름");

    // 저장 뒤 다시 받은 값이 화면 값과 같으면 바로 나간다
    rerender(form("새 이름"));
    fireEvent.click(cancel);
    await waitFor(() => expect(onCancel).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByText("검색 세부 옵션"));
    fireEvent.click(screen.getByRole("checkbox", { name: /Rerank/ }));
    fireEvent.click(cancel);
    fireEvent.click(await screen.findByRole("button", { name: "저장하지 않기" }));
    await waitFor(() => expect(onCancel).toHaveBeenCalledTimes(2));
  });
});
