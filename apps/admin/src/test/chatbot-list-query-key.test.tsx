import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chatbotListKey } from "@/features/chatbot/api";
import type { ChatbotConfig } from "@/features/chatbot/types";

const mockList = vi.fn();
vi.mock("@/features/chatbot/api", async () => ({
  ...(await vi.importActual<typeof import("@/features/chatbot/api")>("@/features/chatbot/api")),
  chatbotAPI: { list: (...args: unknown[]) => mockList(...args) },
}));

import ChatbotsPage from "@/app/(dashboard)/chatbots/page";

afterEach(() => {
  cleanup();
  mockList.mockReset();
});

function bot(name: string): ChatbotConfig {
  return { id: name, chatbot_id: name, display_name: name, is_active: true } as ChatbotConfig;
}

describe("챗봇 목록 쿼리 키", () => {
  it("다른 화면이 채운 (100,0) 캐시를 챗봇 목록(20,0)이 자기 데이터로 쓰지 않는다", async () => {
    // 답변 용어·RAG 추적 화면은 100건 키를 쓴다. 목록 화면(20건)은 끝나지 않게 둬 캐시 재사용 여부만 본다.
    mockList.mockImplementation(() => new Promise(() => {}));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(chatbotListKey(100, 0), { total: 777, items: [bot("dashboard-only-bot")] });
    const wrap = (ui: ReactNode) => <QueryClientProvider client={client}>{ui}</QueryClientProvider>;

    render(wrap(<ChatbotsPage />));

    expect(mockList).toHaveBeenCalledWith(20, 0, true);
    expect(screen.queryByText("dashboard-only-bot")).not.toBeInTheDocument();
    expect(screen.queryByText("활성 777개")).not.toBeInTheDocument();
  });

  it("기본은 서버에 활성만 요청하고, 비활성 포함으로 바꾸면 전체를 첫 페이지부터 요청한다", async () => {
    mockList.mockImplementation((_l: number, _o: number, activeOnly: boolean) =>
      Promise.resolve(activeOnly ? { total: 1, items: [bot("active-bot")] } : { total: 24, items: [bot("any-bot")] }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <ChatbotsPage />
      </QueryClientProvider>,
    );

    expect((await screen.findAllByText("active-bot")).length).toBeGreaterThan(0);
    expect(screen.getByText("활성 1개")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "비활성 포함해 보기" }));

    expect((await screen.findAllByText("any-bot")).length).toBeGreaterThan(0);
    expect(screen.getByText("전체 24개")).toBeInTheDocument();
    expect(mockList).toHaveBeenLastCalledWith(20, 0, false);
  });
});
