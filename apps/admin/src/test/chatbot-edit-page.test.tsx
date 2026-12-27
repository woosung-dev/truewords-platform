import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Suspense } from "react";
import { describe, expect, it, vi } from "vitest";
import { LeaveGuardProvider } from "@/components/leave-guard";
import type { ChatbotConfig } from "@/features/chatbot/types";

const router = { push: vi.fn() };
vi.mock("next/navigation", () => ({ usePathname: () => window.location.pathname, useRouter: () => router }));

vi.mock("@/features/data-source/hooks", () => ({
  useSearchableCategories: () => ({
    data: [{ key: "A", name: "말씀선집", color: "indigo", is_searchable: true }],
    isLoading: false,
  }),
}));

const mockGet = vi.fn();
const mockUpdate = vi.fn();
vi.mock("@/features/chatbot/api", () => ({
  chatbotAPI: {
    get: (...args: unknown[]) => mockGet(...args),
    update: (...args: unknown[]) => mockUpdate(...args),
  },
}));

import EditChatbotPage from "@/app/(dashboard)/chatbots/[id]/edit/page";

function config(searchTiers: ChatbotConfig["search_tiers"]): ChatbotConfig {
  return {
    id: "cfg-1",
    chatbot_id: "all",
    display_name: "전체 검색",
    description: "",
    system_prompt: "",
    persona_name: "",
    search_tiers: searchTiers,
    is_active: true,
    streaming_enabled: true,
    created_at: "2026-10-01T00:00:00Z",
    updated_at: "2026-10-01T00:00:00Z",
  };
}

// React use() 가 기다리지 않고 바로 읽도록 이미 풀린 Promise 로 표시한다.
function resolvedParams(id: string): Promise<{ id: string }> {
  return Object.assign(Promise.resolve({ id }), { status: "fulfilled", value: { id } });
}

async function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const { container } = render(
    <QueryClientProvider client={client}>
      <LeaveGuardProvider>
        <Suspense fallback={null}>
          <EditChatbotPage params={resolvedParams("cfg-1")} />
        </Suspense>
      </LeaveGuardProvider>
    </QueryClientProvider>,
  );
  await screen.findByLabelText(/표시 이름/);
  return container;
}

async function renderAndSave() {
  const container = await renderPage();
  fireEvent.submit(container.querySelector("form")!);
  await waitFor(() => expect(mockUpdate).toHaveBeenCalledTimes(1));
  return mockUpdate.mock.calls[0][1] as { search_tiers: Record<string, unknown> };
}

describe("챗봇 수정 화면", () => {
  it("손대지 않고 저장하면 서버가 보낸 rerank·rewrite 값을 그대로 돌려보낸다", async () => {
    const saved = config({
      search_mode: "cascading",
      tiers: [{ sources: ["A"], min_results: 3, score_threshold: 0.1 }],
      weighted_sources: [],
      rerank_enabled: true,
      dictionary_enabled: false,
      query_rewrite_enabled: false,
      multiturn_enabled: true,
      raw_rag_only: false,
    });
    mockGet.mockReset().mockResolvedValue(saved);
    mockUpdate.mockReset().mockResolvedValue(saved);

    const body = await renderAndSave();

    expect(screen.getByRole("checkbox", { name: /Rerank/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Query Rewriting/ })).not.toBeChecked();
    expect(body.search_tiers).toMatchObject({ rerank_enabled: true, query_rewrite_enabled: false });
  });

  it("저장된 rerank OFF 도 그대로 보여 주고 보낸다", async () => {
    const saved = config({ tiers: [], rerank_enabled: false, query_rewrite_enabled: true });
    mockGet.mockReset().mockResolvedValue(saved);
    mockUpdate.mockReset().mockResolvedValue(saved);

    const body = await renderAndSave();

    expect(screen.getByRole("checkbox", { name: /Rerank/ })).not.toBeChecked();
    // 응답에 없던 키는 서버 기본값으로 채워 보낸다.
    expect(body.search_tiers).toEqual({
      search_mode: "cascading",
      tiers: [],
      weighted_sources: [],
      rerank_enabled: false,
      dictionary_enabled: false,
      query_rewrite_enabled: true,
      multiturn_enabled: true,
      doctrine_slot_enabled: false,
      equal_slots_enabled: false,
      raw_rag_only: false,
    });
  });

  it("저장한 뒤에는 다시 받기 전이라도 묻지 않고 목록으로 나간다", async () => {
    window.history.pushState(null, "", "/chatbots/cfg-1/edit");
    const saved = config({ tiers: [] });
    mockGet
      .mockReset()
      .mockResolvedValueOnce(saved)
      .mockReturnValue(new Promise(() => {}));
    mockUpdate.mockReset().mockResolvedValue({ ...saved, display_name: "새 이름" });
    await renderPage();

    fireEvent.change(screen.getByLabelText(/표시 이름/), { target: { value: "새 이름" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole("button", { name: "저장" })).toBeEnabled());

    fireEvent.click(screen.getByRole("button", { name: "목록으로" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/chatbots"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});
