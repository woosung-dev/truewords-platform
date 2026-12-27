// 요약 본문 편집기의 영상 넣기·이미지 설명 창: 적용하지 않고 닫을 때 한 번 묻는다
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Editor } from "@tiptap/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SummaryEditor } from "@/features/hoondok/summaries/editor";

beforeEach(() => {
  // jsdom 에 없다. 툴바가 넓은 화면으로 그려지게 한다
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => vi.unstubAllGlobals());

const image = {
  type: "image",
  attrs: { asset_id: "asset-1", alt: "새벽 정원", caption: "함께 보기", width_percent: 75, align: "left" },
};
const asked = () => screen.queryByText("저장하지 않은 내용이 있습니다.");

it("영상 주소를 쓰고 닫으면 묻고, 버리면 다시 열 때 빈칸이다", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<SummaryEditor content={{ type: "doc", content: [{ type: "paragraph" }] }} onChange={onChange} />);
  const open = async () => {
    await user.click(await screen.findByRole("button", { name: "영상 넣기" }));
    return screen.findByRole("dialog", { name: "영상 넣기" });
  };
  await open();
  await user.click(screen.getByRole("button", { name: "닫기" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  await open();
  await user.type(screen.getByLabelText("YouTube 영상 주소"), "https://example.com");
  await user.keyboard("{Escape}");
  expect(asked()).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "계속 고치기" })).toHaveFocus();
  // 주소가 틀리면 창에 남고 이유가 보인다
  await user.click(screen.getByRole("button", { name: "적용" }));
  expect(asked()).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent("YouTube 영상 주소를 확인해 주세요.");

  await user.click(document.querySelector('[data-slot="dialog-backdrop"]') as HTMLElement);
  await user.click(screen.getByRole("button", { name: "저장하지 않기" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(onChange).not.toHaveBeenCalled();
  await open();
  expect(screen.getByLabelText("YouTube 영상 주소")).toHaveValue("");
  expect(asked()).toBeNull();
});

it("이미지 설명은 본문의 값과 달라졌을 때만 묻고, 띠의 [적용]이 본문을 고친다", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<SummaryEditor content={{ type: "doc", content: [image] }} onChange={onChange} />);
  // jsdom 은 좌표를 몰라 그림을 눌러 고를 수 없다. 편집기가 본문 요소에 달아 두는 인스턴스로 고른다
  const body = (await screen.findByRole("textbox", { name: "상세 해설" })) as HTMLElement & { editor: Editor };
  act(() => {
    body.editor.commands.setNodeSelection(0);
  });
  await user.click(await screen.findByRole("button", { name: "이미지 설명·크기" }));
  const caption = await screen.findByLabelText("이미지 설명");
  expect(caption).toHaveValue("함께 보기");
  await user.type(caption, "!");
  await user.keyboard("{Escape}");
  expect(asked()).toBeInTheDocument();
  await user.type(caption, "{Backspace}");
  expect(asked()).toBeNull();
  await user.type(caption, "!");
  await user.keyboard("{Escape}");
  await user.click(screen.getByRole("button", { name: "적용" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(onChange).toHaveBeenLastCalledWith(
    expect.objectContaining({
      content: expect.arrayContaining([
        expect.objectContaining({ attrs: expect.objectContaining({ caption: "함께 보기!", width_percent: 75 }) }),
      ]),
    }),
  );
});
