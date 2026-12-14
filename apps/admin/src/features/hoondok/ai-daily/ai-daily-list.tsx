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

export function AiDailyList({ initialDate }: { initialDate?: string }) {
  const today = kstTodayIso();
  return (
    <div className="page-wide space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <h1 className="page-title">AI 훈독 제작·편성</h1>
          <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
            {"매일 앱 '오늘 훈독'에 나가는 글이에요. 만든 뒤 달력에 편성해요."}
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/hoondok/ai-daily/batch" className={buttonVariants({ variant: "ghost" })}>
            여러 개 만들기
          </Link>
          <Link href="/hoondok/ai-daily/new" className={buttonVariants()}>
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
          <AiDailyCalendar today={today} initialDate={initialDate} />
        </Tabs.Panel>
        <Tabs.Panel value="library">
          <AiDailyLibrary today={today} />
        </Tabs.Panel>
      </Tabs.Root>
    </div>
  );
}
