import { cva, type VariantProps } from "class-variance-authority";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const statusBadgeVariants = cva("border", {
  variants: {
    tone: {
      success: "bg-success-soft text-success border-success-border [a]:hover:bg-success-soft",
      warning: "bg-warning-soft text-warning border-warning-border [a]:hover:bg-warning-soft",
      danger: "bg-danger-soft text-destructive border-danger-border [a]:hover:bg-danger-soft",
      info: "bg-info-soft text-info border-info-border [a]:hover:bg-info-soft",
      neutral: "bg-secondary text-muted-foreground border-border [a]:hover:bg-secondary",
      brass: "bg-accent text-accent-foreground border-border [a]:hover:bg-muted",
    },
  },
  defaultVariants: {
    tone: "neutral",
  },
});

export type StatusTone = NonNullable<VariantProps<typeof statusBadgeVariants>["tone"]>;

interface StatusBadgeProps extends React.ComponentProps<typeof Badge> {
  tone?: StatusTone;
}

export function StatusBadge({ tone = "neutral", className, ...props }: StatusBadgeProps) {
  return <Badge variant="secondary" className={cn(statusBadgeVariants({ tone }), className)} {...props} />;
}
