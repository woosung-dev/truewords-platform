import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/data-source/api", () => ({
  dataAPI: { updateDisplayName: vi.fn() },
}));

import { DisplayNameEditor } from "@/features/data-source/components/display-name-editor";

function ui(initialValue: string | null, client: QueryClient) {
  return (
    <QueryClientProvider client={client}>
      <DisplayNameEditor volumeKey="vol-1" initialValue={initialValue} />
    </QueryClientProvider>
  );
}

describe("DisplayNameEditor", () => {
  afterEach(cleanup);

  it("서버 값(initialValue)이 바뀌면 입력값도 그 값으로 바뀐다", async () => {
    const client = new QueryClient();
    const { rerender } = render(ui("옛 이름", client));
    const input = screen.getByRole("textbox");
    expect(input).toHaveValue("옛 이름");

    await userEvent.clear(input);
    await userEvent.type(input, "편집 중");
    rerender(ui("새 이름", client));

    expect(screen.getByRole("textbox")).toHaveValue("새 이름");
  });

  it("initialValue 가 그대로면 편집 중인 값을 유지한다", async () => {
    const client = new QueryClient();
    const { rerender } = render(ui("이름", client));
    const input = screen.getByRole("textbox");

    await userEvent.type(input, "!");
    rerender(ui("이름", client));

    expect(screen.getByRole("textbox")).toHaveValue("이름!");
  });
});
