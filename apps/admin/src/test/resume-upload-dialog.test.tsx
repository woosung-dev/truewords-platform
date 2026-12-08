import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import ResumeUploadDialog from "@/features/data-source/components/resume-upload-dialog";
import { ApiError } from "@/lib/api";

const TARGET = { filename: "천성경.pdf", done: 300, total: 1000 };
const VALID_KEY = `AIza${"a".repeat(35)}`;

function setup(onSubmit = vi.fn().mockResolvedValue(undefined)) {
  const onOpenChange = vi.fn();
  render(<ResumeUploadDialog target={TARGET} onOpenChange={onOpenChange} onSubmit={onSubmit} />);
  const pickFile = (name: string) => {
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("file input missing");
    fireEvent.change(input, { target: { files: [new File(["x"], name)] } });
  };
  const typeKey = (value: string) => fireEvent.change(screen.getByLabelText("Gemini API 키"), { target: { value } });
  const startButton = () => screen.getByRole("button", { name: /재개$/ });
  return { onSubmit, onOpenChange, pickFile, typeKey, startButton };
}

describe("ResumeUploadDialog", () => {
  it("같은 파일과 올바른 형식의 키가 있어야 재개할 수 있고, 키는 그 요청에만 넘긴다", async () => {
    const { onSubmit, onOpenChange, pickFile, typeKey, startButton } = setup();

    pickFile("다른파일.pdf");
    typeKey(VALID_KEY);
    expect(startButton()).toBeDisabled();
    expect(screen.getByText(/파일명이 달라 새 파일로 처리됩니다/)).toBeInTheDocument();

    // macOS는 파일명을 NFD로 넘긴다
    pickFile(TARGET.filename.normalize("NFD"));
    expect(startButton()).toBeEnabled();

    fireEvent.click(startButton());
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(onSubmit).toHaveBeenCalledWith(expect.any(File), VALID_KEY);
  });

  it("서버 기본 키를 고르면 키 없이 재개한다", async () => {
    const { onSubmit, pickFile, startButton } = setup();
    fireEvent.click(screen.getByLabelText(/서버 기본 키/));
    pickFile(TARGET.filename);

    fireEvent.click(startButton());
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.any(File), undefined));
  });

  it("서버가 키를 거절하면 키 칸 아래에 이유를 보이고 창을 닫지 않는다", async () => {
    const message = "Google이 이 키를 거절했습니다.";
    const { onOpenChange, pickFile, typeKey, startButton } = setup(
      vi.fn().mockRejectedValue(new ApiError(400, message)),
    );
    pickFile(TARGET.filename);
    typeKey(VALID_KEY);

    fireEvent.click(startButton());
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByLabelText("Gemini API 키")).toHaveAttribute("aria-invalid", "true");
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
