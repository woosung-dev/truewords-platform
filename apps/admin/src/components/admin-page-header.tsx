import type { ReactNode } from "react";

type AdminPageHeaderProps = {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
};

export function AdminPageHeader({ title, description, actions, children }: AdminPageHeaderProps) {
  return (
    <header data-slot="admin-page-header" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 space-y-1.5">
          <h1 className="page-title">{title}</h1>
          {description && (
            <div className="max-w-prose text-sm leading-relaxed text-muted-foreground">{description}</div>
          )}
        </div>
        {actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </header>
  );
}
