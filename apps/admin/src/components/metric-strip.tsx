import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";

export function MetricStrip({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-2 gap-x-5 gap-y-4 border-y py-4 sm:grid-cols-4">{children}</dl>;
}

export function Metric({
  label,
  value,
  hint,
  danger = false,
  loading,
}: {
  label: string;
  value?: number | string;
  hint?: string;
  danger?: boolean;
  loading?: boolean;
}) {
  return (
    <div className="min-w-0 space-y-1">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd
        className={`text-2xl font-semibold tracking-tight tabular-nums ${danger ? "text-destructive" : "text-foreground"}`}
      >
        {loading ? <Skeleton className="h-8 w-16" /> : (value?.toLocaleString() ?? "—")}
      </dd>
      {hint && <dd className="text-xs text-muted-foreground">{hint}</dd>}
    </div>
  );
}
