import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";

const { uploadFile, checkDuplicate } = vi.hoisted(() => ({ uploadFile: vi.fn(), checkDuplicate: vi.fn() }));

vi.mock("@/features/data-source/api", async () => ({
  ...(await vi.importActual<typeof import("@/features/data-source/api")>("@/features/data-source/api")),
  dataAPI: {
    uploadFile,
    checkDuplicate,
  },
}));

// 업로드 흐름만 본다 — 화면의 다른 조회는 응답 없이 로딩 상태로 둔다.
vi.mock("@/lib/api", async () => ({
  ...(await vi.importActual<typeof import("@/lib/api")>("@/lib/api")),
  fetchAPI: vi.fn(() => new Promise(() => {})),
}));

import DataSourcesPage from "@/app/(dashboard)/data-sources/page";

const VALID_KEY = `AIza${"a".repeat(35)}`;

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <DataSourcesPage />
    </QueryClientProvider>,
  );
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error("file input missing");
  fireEvent.change(input, { target: { files: ["a.txt", "b.txt", "c.txt"].map((n) => new File(["x"], n)) } });
}

beforeEach(() => {
  uploadFile.mockReset();
  checkDuplicate.mockReset().mockResolvedValue({ exists: false });
});

describe("업로드 화면 외부 Gemini 키", () => {
  it("키 형식이 맞아야 업로드할 수 있고, 키를 각 업로드 요청에 싣는다", async () => {
    uploadFile.mockResolvedValue({ predicted_outcome: "new" });
    setup();
    fireEvent.click(screen.getByText("업로드 옵션"));
    fireEvent.click(screen.getByLabelText(/다른 Gemini 키로 임베딩/));
    const uploadAll = screen.getByRole("button", { name: /전체 업로드/ });
    expect(uploadAll).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Gemini API 키"), { target: { value: VALID_KEY } });
    fireEvent.click(uploadAll);

    await waitFor(() => expect(uploadFile).toHaveBeenCalledTimes(3));
    expect(uploadFile).toHaveBeenCalledWith(expect.any(File), "", "merge", VALID_KEY);
  });

  it("키가 거절되면 일괄 업로드를 멈추고 남은 파일을 대기로 둔다", async () => {
    const message = "Google이 이 키를 거절했습니다.";
    uploadFile.mockResolvedValueOnce({ predicted_outcome: "new" }).mockRejectedValue(new ApiError(422, message));
    setup();
    const options = screen.getByText("업로드 옵션");
    fireEvent.click(options);
    fireEvent.click(screen.getByLabelText(/다른 Gemini 키로 임베딩/));
    fireEvent.change(screen.getByLabelText("Gemini API 키"), { target: { value: VALID_KEY } });
    fireEvent.click(options);
    expect(options.closest("details")).not.toHaveAttribute("open");
    fireEvent.click(screen.getByRole("button", { name: /전체 업로드/ }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(options.closest("details")).toHaveAttribute("open");
    expect(uploadFile).toHaveBeenCalledTimes(2);
    expect(screen.getByText("대기 2")).toBeInTheDocument();
  });

  it("체크하지 않으면 서버 기본 키로 올린다", async () => {
    uploadFile.mockResolvedValue({ predicted_outcome: "new" });
    setup();
    fireEvent.click(screen.getByRole("button", { name: /전체 업로드/ }));
    await waitFor(() => expect(uploadFile).toHaveBeenCalledTimes(3));
    expect(uploadFile).toHaveBeenCalledWith(expect.any(File), "", "merge", undefined);
  });
});

describe("일괄 업로드 사전 검사", () => {
  beforeEach(() => {
    uploadFile.mockResolvedValue({ predicted_outcome: "skipped" });
    checkDuplicate.mockResolvedValue({ exists: true, status: "completed", sources: ["A"], chunk_count: 3 });
  });

  it("'건너뛰기 기본'을 켜면 창에 건너뛰기가 골라져 있고 그대로 올린다", async () => {
    setup();
    fireEvent.click(screen.getByText("업로드 옵션"));
    fireEvent.click(screen.getByLabelText(/중복 파일은 기본으로/));
    fireEvent.click(screen.getByRole("button", { name: /전체 업로드/ }));

    expect(await screen.findByRole("radio", { name: /\(skip\)/ })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "3개 모두 업로드" }));
    await waitFor(() => expect(uploadFile).toHaveBeenCalledTimes(3));
    expect(uploadFile).toHaveBeenCalledWith(expect.any(File), "", "skip", undefined);
  });

  it("지난번에 고른 정책을 다음 업로드까지 끌고 가지 않는다", async () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /전체 업로드/ }));
    fireEvent.click(await screen.findByRole("radio", { name: /덮어쓰기/ }));
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /전체 업로드/ }));
    expect(await screen.findByRole("radio", { name: /\(merge\)/ })).toBeChecked();
  });
});
