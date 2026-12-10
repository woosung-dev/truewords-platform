import { BookOpenText } from "lucide-react";

export function AdminWordmark() {
  return (
    <span className="inline-flex items-center gap-2.5 text-foreground">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
        <BookOpenText className="size-[19px]" strokeWidth={1.8} aria-hidden="true" />
      </span>
      <span className="text-lg font-bold tracking-tight">TrueWords Admin</span>
    </span>
  );
}
