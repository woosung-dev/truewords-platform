import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { DialogContent } from "@/components/ui/dialog";

export function StudioDialog({
  title,
  description,
  children,
  footer,
  busy,
  dirty,
  onClose,
}: {
  title: string;
  description: string;
  children: ReactNode;
  footer: ReactNode;
  busy: boolean;
  dirty: boolean;
  onClose: () => void;
}) {
  function close() {
    if (!busy && (!dirty || window.confirm("저장하지 않은 변경을 취소할까요?"))) onClose();
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="max-h-[94dvh] max-w-4xl overflow-hidden max-sm:w-[calc(100%-1rem)]">
        <div className="border-b px-4 py-3 sm:px-6">
          <div className="flex items-center justify-between gap-2">
            <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
            <Button variant="ghost" size="icon" aria-label="닫기" disabled={busy} onClick={close}>
              <X />
            </Button>
          </div>
          <Dialog.Description className="text-sm text-muted-foreground">{description}</Dialog.Description>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">{children}</div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t px-4 py-3 sm:px-6">
          <Button variant="outline" disabled={busy} onClick={close}>
            닫기
          </Button>
          {footer}
        </div>
      </DialogContent>
    </Dialog.Root>
  );
}

export function LoadError({ retry }: { retry: () => void }) {
  return (
    <p role="alert" className="flex items-center gap-3 text-sm">
      목록을 불러오지 못했습니다.
      <Button variant="outline" onClick={retry}>
        다시 시도
      </Button>
    </p>
  );
}
