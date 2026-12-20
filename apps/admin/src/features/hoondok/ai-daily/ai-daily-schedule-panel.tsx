"use client";

import { Dialog } from "@base-ui/react/dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { todayStatsKey } from "@/features/hoondok/stats-api";
import {
  type AiDailyScheduleDay,
  aiDailyAPI,
  SCHEDULE_TOPICS,
  type ScheduleTopic,
  schedulable,
  serverErrorText,
} from "./api";
import { listQuery } from "./queries";

type Action = { kind: "set"; days: string[]; contentId: string } | { kind: "clear"; days: string[] };

const shortDay = (iso: string) => `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일`;

/** 편성 달력 오른쪽 패널. 지난 날은 읽기만, 오늘 칸을 바꾸거나 비울 때는 한 번 더 묻는다. */
export function AiDailySchedulePanel({
  today,
  days,
  multi,
  scheduled,
  topics,
}: {
  today: string;
  /** 고른 날(KST). 여러 날 모드가 아니면 하나다. */
  days: string[];
  multi: boolean;
  scheduled: Map<string, AiDailyScheduleDay["content"]>;
  /** 날짜별 편성 주제. 없으면 null. */
  topics: Map<string, string | null>;
}) {
  const queryClient = useQueryClient();
  const [picking, setPicking] = useState(false);
  const [pending, setPending] = useState<Action | null>(null);
  const run = useMutation({
    mutationFn: async (action: Action) => {
      if (action.kind === "set") await aiDailyAPI.setSchedule(action.days, action.contentId);
      else await aiDailyAPI.clearSchedule(action.days);
    },
    onSuccess: (_, action) => {
      toast.success(action.kind === "set" ? "편성했어요" : "비웠어요");
      setPicking(false);
      setPending(null);
      void queryClient.invalidateQueries({ queryKey: ["ai-daily", "schedule"] });
      void queryClient.invalidateQueries({ queryKey: listQuery.queryKey });
      void queryClient.invalidateQueries({ queryKey: todayStatsKey });
    },
    onError: () => setPending(null),
  });

  // 오늘 나가는 중인 글을 바꾸거나 비우면 이미 읽은 사람과 다른 글이 된다
  function request(action: Action) {
    run.reset();
    if (action.days.includes(today) && scheduled.has(today)) setPending(action);
    else run.mutate(action);
  }

  if (days.length === 0)
    return (
      <p className="text-sm text-muted-foreground">
        {multi ? "같은 글을 넣을 날을 달력에서 골라 주세요." : "날짜를 누르면 여기서 편성해요."}
      </p>
    );

  const error = run.isError && (
    <p role="alert" className="text-sm text-destructive">
      {serverErrorText(run.error, "편성하지 못했어요")}
    </p>
  );
  const confirm = (
    <Dialog.Root open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
      <DialogContent className="max-w-sm space-y-4 p-6">
        <Dialog.Title className="text-base font-semibold">
          오늘 글을 {pending?.kind === "clear" ? "비울까요" : "바꿀까요"}?
        </Dialog.Title>
        <p className="text-sm text-muted-foreground">오늘 이미 이 글을 읽은 사람이 있을 수 있어요.</p>
        <div className="flex justify-end gap-2">
          <Dialog.Close className={buttonVariants({ variant: "outline" })}>취소</Dialog.Close>
          <Button disabled={run.isPending} onClick={() => pending && run.mutate(pending)}>
            {pending?.kind === "clear" ? "비우기" : "바꾸기"}
          </Button>
        </div>
      </DialogContent>
    </Dialog.Root>
  );

  if (multi) {
    const filled = days.filter((day) => scheduled.has(day));
    return (
      <div className="space-y-4">
        <h2 className="text-sm font-semibold">{days.length}일 골랐어요</h2>
        <p className="text-xs text-muted-foreground">{days.map(shortDay).join(", ")}</p>
        {filled.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            disabled={run.isPending}
            onClick={() => request({ kind: "clear", days: filled })}
          >
            고른 날 비우기
          </Button>
        )}
        {error}
        <Picker disabled={run.isPending} onPick={(id) => request({ kind: "set", days, contentId: id })} />
        {confirm}
      </div>
    );
  }

  const day = days[0];
  const content = scheduled.get(day);
  const editLink = content && (
    <Link href={`/hoondok/ai-daily/${content.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
      편집 화면으로
    </Link>
  );
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold">
          {shortDay(day)}
          {day === today && " (오늘)"}
        </h2>
        {content ? (
          <p className="mt-1 text-sm">
            {content.title ?? "(제목 없음)"}
            <span className="block text-xs text-muted-foreground">{content.location_label}</span>
          </p>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">빈 날</p>
        )}
      </div>
      {day < today ? (
        // 지난 날은 바꿀 수 없다(서버도 409)
        editLink
      ) : content && !picking ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setPicking(true)}>
            다른 글로 바꾸기
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={run.isPending}
            onClick={() => request({ kind: "clear", days: [day] })}
          >
            비우기
          </Button>
          {editLink}
        </div>
      ) : (
        <Picker disabled={run.isPending} onPick={(id) => request({ kind: "set", days: [day], contentId: id })} />
      )}
      {content && <TopicChips day={day} current={topics.get(day) ?? null} readOnly={day < today} />}
      {error}
      {confirm}
    </div>
  );
}

/** 그날의 주제 한 개(API-HD-139). 지난 주 돌아보기의 "이번 주 주제"가 이 값을 먼저 쓴다. */
function TopicChips({ day, current, readOnly }: { day: string; current: string | null; readOnly: boolean }) {
  const queryClient = useQueryClient();
  const run = useMutation({
    mutationFn: (topic: ScheduleTopic | null) => aiDailyAPI.setScheduleTopic([day], topic),
    onSuccess: () => {
      toast.success("주제를 정했어요");
      void queryClient.invalidateQueries({ queryKey: ["ai-daily", "schedule"] });
    },
  });
  if (readOnly) return current ? <p className="text-sm text-muted-foreground">주제 · {current}</p> : null;
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold">주제</legend>
      <div className="flex flex-wrap gap-1.5">
        {SCHEDULE_TOPICS.map((topic) => (
          <Button
            key={topic}
            type="button"
            size="sm"
            variant={current === topic ? "secondary" : "outline"}
            aria-pressed={current === topic}
            disabled={run.isPending}
            onClick={() => run.mutate(current === topic ? null : topic)}
          >
            {topic}
          </Button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">고른 주제를 다시 누르면 비워요.</p>
      {run.isError && (
        <p role="alert" className="text-sm text-destructive">
          {serverErrorText(run.error, "주제를 정하지 못했어요")}
        </p>
      )}
    </fieldset>
  );
}

/** 편성할 글 고르기 — 준비됐고 문장이 원문과 맞는 글만, 한 번도 안 나간 글이 위. */
function Picker({ disabled, onPick }: { disabled: boolean; onPick: (contentId: string) => void }) {
  const [search, setSearch] = useState("");
  const list = useQuery(listQuery);
  const term = search.trim();
  const rows = schedulable(list.data ?? []).filter((row) => !term || (row.title ?? "").includes(term));
  return (
    <div className="space-y-2">
      <Input
        aria-label="제목으로 찾기"
        placeholder="제목으로 찾기"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {list.isPending && <p role="status">글 목록을 불러오고 있어요.</p>}
      {list.isError && <p role="alert">{serverErrorText(list.error, "글 목록을 불러오지 못했어요")}</p>}
      {list.isSuccess && rows.length === 0 && (
        <p className="text-sm text-muted-foreground">편성할 수 있는 글이 없어요.</p>
      )}
      <ul className="max-h-64 xl:max-h-96 divide-y overflow-y-auto rounded-lg border">
        {rows.map((row) => (
          <li key={row.id}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onPick(row.id)}
              className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:opacity-50"
            >
              <span className="min-w-0 flex-1">
                {row.title ?? "(제목 없음)"}
                <span className="block text-xs text-muted-foreground">{row.location_label}</span>
              </span>
              {(row.air_count ?? 0) === 0 ? (
                <StatusBadge tone="warning">안 나감</StatusBadge>
              ) : (
                <span className="text-xs text-muted-foreground tabular-nums">{row.air_count}회</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
