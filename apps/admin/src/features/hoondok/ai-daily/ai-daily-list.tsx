"use client";

import { Tabs } from "@base-ui/react/tabs";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { kstTodayIso } from "@/features/hoondok/dates";
import { AiDailyCalendar } from "./ai-daily-calendar";
import { AiDailyLibrary } from "./ai-daily-library";

const TABS = [
  { value: "calendar", label: "편성 달력" },
  { value: "library", label: "보관함" },
] as const;

export function AiDailyList() {
  const today = kstTodayIso();
  return (
    <div className="page-wide space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">AI 훈독</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            천성경 말씀으로 만든 글을 날짜별로 편성합니다. 같은 글을 여러 날에 사용할 수 있어요.
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/hoondok/ai-daily/batch" className={buttonVariants({ variant: "ghost" })}>
            여러 개 만들기
          </Link>
          <Link href="/hoondok/ai-daily/new" className={buttonVariants({ variant: "outline" })}>
            새 콘텐츠 만들기
          </Link>
        </div>
      </header>
      <Tabs.Root defaultValue="calendar" className="space-y-4">
        <Tabs.List aria-label="AI 훈독 보기" className="flex gap-4 border-b">
          {TABS.map(({ value, label }) => (
            <Tabs.Tab
              key={value}
              value={value}
              className="-mb-px min-h-11 border-b-2 border-transparent px-1 text-sm font-medium text-muted-foreground data-active:border-primary data-active:text-primary focus-visible:outline-2 focus-visible:outline-ring"
            >
              {label}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        <Tabs.Panel value="calendar">
          <AiDailyCalendar today={today} />
        </Tabs.Panel>
        <Tabs.Panel value="library">
          <AiDailyLibrary today={today} />
        </Tabs.Panel>
      </Tabs.Root>
    </div>
  );
}
