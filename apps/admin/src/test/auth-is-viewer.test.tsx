import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { authAPI } from "@/features/auth/api";
import { useIsViewer } from "@/features/auth/hooks";

vi.mock("@/features/auth/api", () => ({ authAPI: { me: vi.fn() } }));

function isViewer() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => useIsViewer(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}

describe("useIsViewer", () => {
  it.each([
    ["viewer", true],
    ["VIEWER", true],
    ["admin", false],
    ["super_admin", false],
  ])("role %s 이면 %s", async (role, expected) => {
    vi.mocked(authAPI.me).mockResolvedValue({ role } as Awaited<ReturnType<typeof authAPI.me>>);
    const { result } = isViewer();
    await waitFor(() => expect(authAPI.me).toHaveBeenCalled());
    await waitFor(() => expect(result.current).toBe(expected));
  });

  it("계정을 불러오기 전에는 viewer 로 보지 않는다", () => {
    vi.mocked(authAPI.me).mockReturnValue(new Promise(() => {}));
    expect(isViewer().result.current).toBe(false);
  });
});
