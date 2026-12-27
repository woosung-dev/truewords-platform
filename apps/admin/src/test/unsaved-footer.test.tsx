import { Dialog } from "@base-ui/react/dialog";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type FormEvent, useRef, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DialogContent } from "@/components/ui/dialog";
import { UnsavedFooter, useUnsavedClose } from "@/components/unsaved-footer";

const saveTitle = vi.fn<(title: string) => Promise<void>>();

// 권리 등록처럼 마운트된 채 open 만 바뀌고, 값은 열 때만 처음 값으로 채우는 창.
function Page() {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("처음");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const close = useUnsavedClose({ dirty: title !== "처음", busy, onClose: () => setOpen(false) });

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await saveTitle(title);
      setOpen(false);
    } catch {
      setError("저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setTitle("처음");
          setOpen(true);
        }}
      >
        열기
      </button>
      <Dialog.Root open={open} onOpenChange={(next) => !next && close.requestClose()}>
        <DialogContent>
          <Dialog.Title>제목 고치기</Dialog.Title>
          <form ref={form} onSubmit={submit}>
            <input aria-label="제목" required value={title} onChange={(event) => setTitle(event.target.value)} />
            {error && <p>{error}</p>}
            {close.asking ? (
              <UnsavedFooter
                onKeep={close.keep}
                onDiscard={() => setOpen(false)}
                onSave={() => form.current?.requestSubmit()}
              />
            ) : (
              <>
                <button type="button" onClick={close.requestClose}>
                  취소
                </button>
                <button type="submit">{busy ? "저장 중…" : "저장"}</button>
              </>
            )}
          </form>
        </DialogContent>
      </Dialog.Root>
    </>
  );
}

const QUESTION = "저장하지 않은 내용이 있습니다.";
const user = userEvent.setup();
const button = (name: string) => screen.getByRole("button", { name });
const exits = {
  Esc: () => user.keyboard("{Escape}"),
  "바깥 누르기": () => user.click(document.querySelector('[data-slot="dialog-backdrop"]') as HTMLElement),
  취소: () => user.click(button("취소")),
};

async function open() {
  render(<Page />);
  await user.click(button("열기"));
  return screen.findByRole("dialog");
}
const type = (text: string) => user.type(screen.getByLabelText("제목"), text);
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

beforeEach(() => {
  saveTitle.mockReset().mockResolvedValue(undefined);
});

describe("저장하지 않고 닫기 전에 묻기", () => {
  it.each(Object.entries(exits))("바꾼 것이 없으면 바로 닫는다: %s", async (_, exit) => {
    await open();
    await exit();
    await closed();
  });

  it.each(Object.entries(exits))(
    "바꾼 것이 있으면 같은 띠를 띄우고 [계속 고치기]에 초점을 둔다: %s",
    async (_, exit) => {
      const dialog = await open();
      await type("!");
      await exit();
      expect(await screen.findByText(QUESTION)).toBeInTheDocument();
      expect(button("계속 고치기")).toHaveFocus();
      // 한 번 더 나가려 해도 창과 띠가 그대로 남는다.
      await exits.Esc();
      await exits["바깥 누르기"]();
      expect(dialog).toHaveAttribute("data-open");
      expect(screen.getByText(QUESTION)).toBeInTheDocument();
      await user.click(button("계속 고치기"));
      expect(screen.queryByText(QUESTION)).toBeNull();
      expect(screen.getByLabelText("제목")).toHaveValue("처음!");
    },
  );

  it.each(Object.entries(exits))(
    "[계속 고치기]를 누르면 고치던 칸으로 초점이 돌아가고, 곧바로 Esc 를 눌러도 띠가 초점을 받는다: %s",
    async (_, exit) => {
      await open();
      await type("!");
      await exit();
      expect(button("계속 고치기")).toHaveFocus();
      await user.keyboard("{Enter}");
      expect(screen.queryByText(QUESTION)).toBeNull();
      expect(screen.getByLabelText("제목")).toHaveFocus();
      await user.keyboard("?{Escape}");
      expect(screen.getByLabelText("제목")).toHaveValue("처음!?");
      expect(button("계속 고치기")).toHaveFocus();
      expect(saveTitle).not.toHaveBeenCalled();
    },
  );

  it("버리고 다시 열면 처음 값이고 띠가 없다", async () => {
    await open();
    await type("!");
    await exits.Esc();
    await user.click(button("저장하지 않기"));
    await closed();
    expect(saveTitle).not.toHaveBeenCalled();
    await user.click(button("열기"));
    expect(await screen.findByLabelText("제목")).toHaveValue("처음");
    expect(screen.queryByText(QUESTION)).toBeNull();
  });

  it("값을 처음대로 되돌리면 띠를 걷는다", async () => {
    await open();
    await type("!");
    await exits.Esc();
    await type("{Backspace}");
    expect(screen.queryByText(QUESTION)).toBeNull();
    await exits.Esc();
    await closed();
  });

  it("띠의 [저장]은 원래 저장을 한 번 부르고, 저장 중에는 닫히지 않는다", async () => {
    let finish = () => {};
    saveTitle.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const dialog = await open();
    await type("!");
    await exits.Esc();
    await user.click(button("저장"));
    expect(button("저장 중…")).toBeInTheDocument();
    await exits.Esc();
    expect(screen.queryByText(QUESTION)).toBeNull();
    expect(dialog).toHaveAttribute("data-open");
    finish();
    await closed();
    expect(saveTitle).toHaveBeenCalledExactlyOnceWith("처음!");
  });

  it("띠가 뜬 채 칸에서 Enter 로 저장을 시작해도 저장 중에는 버리거나 닫을 수 없다", async () => {
    saveTitle.mockReturnValue(new Promise(() => {}));
    const dialog = await open();
    await type("!");
    await exits.Esc();
    await type("{Enter}");
    expect(saveTitle).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "저장하지 않기" })).toBeNull();
    await type("{Backspace}");
    await exits.Esc();
    expect(dialog).toHaveAttribute("data-open");
  });

  it("저장이 실패하거나 빈 필수 칸이 있으면 띠를 걷고 창에 남는다", async () => {
    saveTitle.mockRejectedValue(new Error("실패"));
    const dialog = await open();
    await type("!");
    await exits.Esc();
    await user.click(button("저장"));
    expect(await screen.findByText("저장하지 못했습니다.")).toBeInTheDocument();
    expect(screen.queryByText(QUESTION)).toBeNull();
    await user.clear(screen.getByLabelText("제목"));
    await exits.Esc();
    await user.click(button("저장"));
    expect(screen.queryByText(QUESTION)).toBeNull();
    expect(dialog).toHaveAttribute("data-open");
    expect(saveTitle).toHaveBeenCalledTimes(1);
  });
});
