import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/data-source/api", async () => ({
  ...(await vi.importActual<typeof import("@/features/data-source/api")>("@/features/data-source/api")),
  dataAPI: { deleteVolume: vi.fn().mockResolvedValue({}) },
}));

import { useDeleteVolume } from "@/features/data-source/hooks";

describe("볼륨 영구 삭제", () => {
  it("임베딩 항목·적재 현황·볼륨 목록을 모두 낡은 것으로 표시한다", async () => {
    const client = new QueryClient();
    const keys = [["ingestion-jobs"], ["ingest-status"], ["category-stats"], ["all-volumes"]];
    for (const key of keys) client.setQueryData(key, []);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useDeleteVolume(), { wrapper });

    await act(() => result.current.mutateAsync("v1"));

    for (const key of keys) expect(client.getQueryState(key)?.isInvalidated, key[0]).toBe(true);
  });
});
