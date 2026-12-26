import { Button } from "@/components/ui/button";

/** 저장하지 않고 닫거나 다른 권으로 갈 때 창 아래 버튼 자리에서 한 번 더 묻는다. */
export function UnsavedFooter({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-end gap-2">
      <p className="text-sm font-medium max-sm:basis-full sm:mr-auto">저장하지 않은 내용이 있습니다.</p>
      <Button type="button" variant="outline" onClick={onDiscard}>
        저장하지 않기
      </Button>
      <Button type="button" autoFocus onClick={onKeep}>
        계속 고치기
      </Button>
    </div>
  );
}
