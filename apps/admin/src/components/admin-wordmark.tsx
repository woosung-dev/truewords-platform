import { BookOpenText } from "lucide-react";

export function AdminWordmark() {
  return (
    <span className="inline-flex min-w-0 items-center gap-2.5 text-foreground">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
        <BookOpenText className="size-[19px]" strokeWidth={1.9} aria-hidden="true" />
      </span>
      <span className="flex items-baseline gap-1.5 whitespace-nowrap">
        <strong className="text-[18px] font-bold tracking-tight">TrueWords</strong>
        <span className="text-xs font-semibold text-muted-foreground">관리자</span>
      </span>
    </span>
  );
}
