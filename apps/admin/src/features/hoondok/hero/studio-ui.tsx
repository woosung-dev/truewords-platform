import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { DialogContent } from "@/components/ui/dialog";
import { UnsavedFooter, useUnsavedClose } from "@/components/unsaved-footer";

export function StudioDialog({
  title,
  description,
  children,
  status,
  save,
  busy,
  dirty,
  onClose,
}: {
  title: string;
  description: string;
  children: ReactNode;
  /** 저장이 꺼진 이유나 실패 문구. 닫기 전에 묻는 동안에도 남는다. */
  status?: ReactNode;
  /** 보기 전용이면 없다. */
  save?: { label: string; ready: boolean; pending: boolean; run: () => void };
  busy: boolean;
  dirty: boolean;
  onClose: () => void;
}) {
  const { asking, requestClose, keep } = useUnsavedClose({ dirty, busy, onClose });
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <DialogContent className="max-h-[94dvh] max-w-4xl overflow-hidden max-sm:w-[calc(100%-1rem)]">
        <div className="border-b px-4 py-3 sm:px-6">
          <div className="flex items-center justify-between gap-2">
            <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
            <Button variant="ghost" size="icon" aria-label="닫기" disabled={busy} onClick={requestClose}>
              <X />
            </Button>
          </div>
          <Dialog.Description className="text-sm text-muted-foreground">{description}</Dialog.Description>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">{children}</div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t px-4 py-3 sm:px-6">
          {status}
          {asking && save ? (
            <UnsavedFooter
              onKeep={keep}
              onDiscard={onClose}
              onSave={save.run}
              canSave={save.ready}
              saveLabel={save.label}
            />
          ) : (
            <>
              <Button variant="outline" disabled={busy} onClick={requestClose}>
                닫기
              </Button>
              {save && (
                <Button disabled={busy || !save.ready} onClick={save.run}>
                  {save.pending ? "저장 중…" : save.label}
                </Button>
              )}
            </>
          )}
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
