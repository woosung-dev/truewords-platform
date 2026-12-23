import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("@/features/data-source/api", () => ({
  dataAPI: {
    getJobs: vi.fn().mockResolvedValue([
      {
        volume_key: "말씀.pdf",
        filename: "말씀.pdf",
        display_name: "참부모님 말씀",
        total_chunks: 7,
        status: "completed",
      },
    ]),
  },
  dataSourceCategoryAPI: {},
}));

import { IngestHistory } from "@/features/data-source/components/ingest-history";
import type { IngestionStatus } from "@/features/data-source/types";

it("완료 항목은 표시명 편집기를, 중단 항목은 재개 버튼을 보여준다", async () => {
  const onResume = vi.fn();
  const status = {
    completed: { "말씀.pdf": 7 },
    failed: {},
    in_progress: { "중단.pdf": { next_chunk: 3, total: 10 } },
  } as unknown as IngestionStatus;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <IngestHistory status={status} onResume={onResume} />
    </QueryClientProvider>,
  );

  expect(screen.getByText("7청크")).toBeInTheDocument();
  expect(await screen.findByLabelText("파일 표시명")).toHaveValue("참부모님 말씀");

  fireEvent.click(screen.getByRole("button", { name: "재개 업로드" }));
  expect(onResume).toHaveBeenCalledWith({ filename: "중단.pdf", done: 3, total: 10 });
});
