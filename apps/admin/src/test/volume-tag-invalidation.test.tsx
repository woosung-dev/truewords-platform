import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/data-source/api", async () => ({
  ...(await vi.importActual<typeof import("@/features/data-source/api")>("@/features/data-source/api")),
  dataSourceCategoryAPI: { removeVolumeTag: vi.fn().mockResolvedValue({}) },
}));

import { useRemoveVolumeTag } from "@/features/data-source/hooks";

describe("볼륨 태그 제거", () => {
  it("카테고리 통계와 함께 전체 볼륨 목록도 낡은 것으로 표시한다", async () => {
    const client = new QueryClient();
    // 미분류 목록·태그 칩은 all-volumes 캐시에서 그린다.
    client.setQueryData(["category-stats"], []);
    client.setQueryData(["all-volumes"], []);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useRemoveVolumeTag(), { wrapper });

    await act(() => result.current.mutateAsync({ volume: "v1", source: "A" } as never));

    await waitFor(() => expect(client.getQueryState(["category-stats"])?.isInvalidated).toBe(true));
    expect(client.getQueryState(["all-volumes"])?.isInvalidated).toBe(true);
  });
});
