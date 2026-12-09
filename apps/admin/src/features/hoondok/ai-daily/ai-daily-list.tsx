"use client";

import Link from "next/link";
import { useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import { kstTodayIso } from "@/features/hoondok/dates";
import { cn } from "@/lib/utils";
import { AiDailyCalendar } from "./ai-daily-calendar";
import { AiDailyLibrary } from "./ai-daily-library";

const TABS = [
  { value: "calendar", label: "편성 달력" },
  { value: "library", label: "보관함" },
] as const;

export function AiDailyList() {
  const today = kstTodayIso();
  const [tab, setTab] = useState<(typeof TABS)[number]["value"]>("calendar");
  return (
    <div className="page-wide space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">AI 훈독</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            천성경 말씀 범위로 만든 글을 보관함에 모아 두고, 달력에서 날마다 나갈 글을 정합니다. 한 글을 여러 날에 다시
            편성할 수 있어요.
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/hoondok/ai-daily/batch" className={buttonVariants({ variant: "outline" })}>
            여러 개 만들기
          </Link>
          <Link href="/hoondok/ai-daily/new" className={buttonVariants()}>
            새 콘텐츠 만들기
          </Link>
        </div>
      </header>
      <div role="tablist" aria-label="AI 훈독 보기" className="flex gap-1 border-b">
        {TABS.map((t) => (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={tab === t.value}
            onClick={() => setTab(t.value)}
            className={cn(
              "-mb-px border-b-2 px-4 py-2 text-sm font-medium",
              tab === t.value ? "border-primary text-foreground" : "border-transparent text-muted-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === "calendar" ? <AiDailyCalendar today={today} /> : <AiDailyLibrary today={today} />}
      </div>
    </div>
  );
}
