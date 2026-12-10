import type { ReactNode } from "react";
import { AdminWordmark } from "@/components/admin-wordmark";

export function AdminEntry({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main className="grid min-h-svh place-items-center px-5 py-10">
      <div className="w-full max-w-sm">
        <AdminWordmark />
        <div className="mt-7 space-y-7 border-t pt-7">
          <header className="space-y-2">
            <h1 className="page-title">{title}</h1>
            <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
          </header>
          {children}
        </div>
      </div>
    </main>
  );
}
