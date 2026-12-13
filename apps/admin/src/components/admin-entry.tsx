import type { ReactNode } from "react";
import { AdminDocumentTitle } from "@/components/admin-document-title";
import { AdminWordmark } from "@/components/admin-wordmark";

export function AdminEntry({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-svh flex-col bg-admin-bg">
      <AdminDocumentTitle title={title} />
      <header className="flex min-h-14 items-center border-b bg-card px-4 sm:min-h-[60px] sm:px-8">
        <AdminWordmark />
      </header>
      <main className="grid flex-1 items-start justify-items-center px-4 py-10 sm:items-center sm:py-16">
        <section
          aria-labelledby="entry-heading"
          className="w-full max-w-md space-y-6 rounded-lg border bg-card p-5 sm:p-8"
        >
          <div className="space-y-2">
            <h1 id="entry-heading" className="page-title">
              {title}
            </h1>
            {description && <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>}
          </div>
          {children}
        </section>
      </main>
    </div>
  );
}
