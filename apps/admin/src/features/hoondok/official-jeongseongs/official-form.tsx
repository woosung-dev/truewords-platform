"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, CalendarDays, Lock, UsersRound, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AdminPageHeader } from "@/components/admin-page-header";
import { useLeaveGuard } from "@/components/leave-guard";
import { StatusBadge } from "@/components/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { UnsavedFooter } from "@/components/unsaved-footer";
import { useIsViewer } from "@/features/auth/hooks";
import { loadErrorMessage } from "@/features/hoondok/api-errors";
import { kstTodayIso } from "@/features/hoondok/dates";
import {
  OFFICIAL_DURATION_MAX,
  OFFICIAL_INTRO_MAX,
  OFFICIAL_NAME_MAX,
  OFFICIALS_KEY,
  type OfficialJeongseongAdminItem,
  officialJeongseongsAPI,
  officialMonthDay,
  officialMutationErrorMessage,
  officialStateBadge,
} from "@/features/hoondok/official-jeongseongs-api";

type Values = { name: string; intro: string; started_on: string; duration_days: string; notice_url: string };

const EMPTY: Values = { name: "", intro: "", started_on: "", duration_days: "40", notice_url: "" };

function valuesOf(item: OfficialJeongseongAdminItem): Values {
  return {
    name: item.name,
    intro: item.intro,
    started_on: item.started_on,
    duration_days: String(item.duration_days),
    notice_url: item.notice_url ?? "",
  };
}

/** /hoondok/official-jeongseongs/[id] — 단건 조회 API 가 없어 목록에서 찾는다(많아야 수십 건). */
export function OfficialEditPage({ id }: { id: string }) {
  const query = useQuery({ queryKey: OFFICIALS_KEY, queryFn: () => officialJeongseongsAPI.list() });
  if (query.isLoading) {
    return (
      <div className="space-y-4 page-wide">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  const item = query.data?.items.find((row) => row.id === id);
  if (query.isError || !item) {
    return (
      <div role="alert" className="space-y-3 p-8 text-center">
        <p className="text-sm text-muted-foreground">
          {query.isError ? loadErrorMessage(query.error, "공식 정성을 불러올 수 없습니다.") : "없는 공식 정성이에요."}
        </p>
        <Link href="/hoondok/official-jeongseongs" className="text-sm underline">
          공식 정성 목록으로
        </Link>
      </div>
    );
  }
  return <OfficialForm key={`${item.id}:${item.updated_at}`} item={item} />;
}

/** 글자 수는 입력칸 아래 오른쪽에 둔다. */
function CharCount({ value, max }: { value: string; max: number }) {
  return (
    <p className="text-right text-xs text-muted-foreground tabular-nums">
      {value.length}/{max}
    </p>
  );
}

function LockedLabel({ htmlFor, locked, children }: { htmlFor: string; locked: boolean; children: string }) {
  return (
    <Label htmlFor={htmlFor} className={locked ? "gap-1 text-muted-foreground" : undefined}>
      {children}
      {locked && <Lock className="size-3.5" aria-hidden />}
    </Label>
  );
}

/** 묻고 나서 할 일. go 가 없으면(취소) 고친 값만 되돌린다. */
export type PanelLeaving = { go?: () => void };

/** 목록 옆 편집 패널로 그릴 때 받는 것. 다른 줄을 누르는 곳이 목록이라 묻는 상태도 목록이 갖는다. */
type Panel = {
  onClose: () => void;
  onDirtyChange: (draft: { dirty: boolean; busy: boolean }) => void;
  leaving: PanelLeaving | null;
  onLeavingChange: (leaving: PanelLeaving | null) => void;
};

/**
 * 공식 정성 등록·고치기 (API-HD-130·131). 시작한 뒤에는 이름·소개만 바꿀 수 있다.
 * panel 이 있으면 목록 옆 편집 패널로, 없으면 /new·/[id] 한 페이지로 그린다.
 * viewer 는 같은 폼을 읽기 전용으로 보고 저장·취소 버튼이 없다(쓰기 권한은 서버가 최종 검사).
 */
export function OfficialForm({ item, panel }: { item?: OfficialJeongseongAdminItem; panel?: Panel }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const viewer = useIsViewer();
  const form = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState<Values>(item ? valuesOf(item) : EMPTY);
  const locked = item !== undefined && item.state !== "upcoming";
  const set = (key: keyof Values) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [key]: e.target.value }));

  const save = useMutation({
    mutationFn: () => {
      const text = { name: values.name.trim(), intro: values.intro.trim() };
      if (locked && item) return officialJeongseongsAPI.update(item.id, text);
      const dates = {
        ...text,
        started_on: values.started_on,
        duration_days: Number(values.duration_days),
        notice_url: values.notice_url.trim() || null,
      };
      return item ? officialJeongseongsAPI.update(item.id, dates) : officialJeongseongsAPI.create(dates);
    },
    onSuccess: (result) => {
      toast.success(item ? "저장되었습니다" : "등록했습니다");
      void queryClient.invalidateQueries({ queryKey: OFFICIALS_KEY });
      if (!item) leave(() => router.replace(`/hoondok/official-jeongseongs/${result.id}`));
    },
  });

  // 저장한 뒤 목록을 다시 받기 전까지는 저장 결과가 처음 값이다.
  const saved = save.data ?? item;
  const initial = saved ? valuesOf(saved) : EMPTY;
  // 앞뒤 공백은 저장할 때 잘려 나가므로 바꾼 것으로 세지 않는다.
  const dirty = (Object.keys(initial) as (keyof Values)[]).some((key) => values[key].trim() !== initial[key]);
  const { leave } = useLeaveGuard({ dirty, onDiscard: revert });
  const onDirtyChange = panel?.onDirtyChange;
  useEffect(() => {
    onDirtyChange?.({ dirty, busy: save.isPending });
    return () => onDirtyChange?.({ dirty: false, busy: false });
  }, [dirty, save.isPending, onDirtyChange]);
  function revert() {
    setValues(initial);
    if (save.isError) save.reset();
  }

  const duration = Number(values.duration_days);
  const canSave =
    values.name.trim().length > 0 &&
    values.intro.trim().length > 0 &&
    (locked ||
      (values.started_on.length > 0 &&
        Number.isInteger(duration) &&
        duration >= 1 &&
        duration <= OFFICIAL_DURATION_MAX));
  const badge = item && officialStateBadge(item);

  const fields = (
    <form
      ref={form}
      className={panel ? "space-y-4" : "max-w-2xl space-y-4 rounded-lg border bg-card p-4"}
      onSubmit={(e) => {
        e.preventDefault();
        if (canSave && !viewer) save.mutate();
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor="official-name">이름</Label>
        <Input
          id="official-name"
          value={values.name}
          maxLength={OFFICIAL_NAME_MAX}
          readOnly={viewer}
          onChange={set("name")}
          placeholder="예: 협회 40일 특별정성"
        />
        <CharCount value={values.name} max={OFFICIAL_NAME_MAX} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="official-intro">소개 한 줄</Label>
        <Input
          id="official-intro"
          value={values.intro}
          maxLength={OFFICIAL_INTRO_MAX}
          readOnly={viewer}
          onChange={set("intro")}
        />
        <CharCount value={values.intro} max={OFFICIAL_INTRO_MAX} />
      </div>
      <div className={panel ? "grid grid-cols-2 gap-3" : "grid gap-4 sm:grid-cols-2"}>
        <div className="space-y-1.5">
          <LockedLabel htmlFor="official-start" locked={locked}>
            시작일
          </LockedLabel>
          <div className="relative">
            {locked && (
              <CalendarDays
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
            )}
            <Input
              id="official-start"
              type="date"
              value={values.started_on}
              min={item ? undefined : kstTodayIso()}
              disabled={locked}
              readOnly={viewer}
              onChange={set("started_on")}
              className={locked ? "pl-9 [&::-webkit-calendar-picker-indicator]:hidden" : undefined}
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <LockedLabel htmlFor="official-duration" locked={locked}>
            기간(일)
          </LockedLabel>
          <Input
            id="official-duration"
            type="number"
            inputMode="numeric"
            min={1}
            max={OFFICIAL_DURATION_MAX}
            value={values.duration_days}
            disabled={locked}
            readOnly={viewer}
            onChange={set("duration_days")}
          />
        </div>
      </div>
      {locked && item && (
        <p className="flex items-start gap-2 rounded-md border border-warning-border bg-warning-soft px-3 py-2.5 text-sm text-warning">
          <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {item.state === "ongoing"
            ? `진행이 시작돼 시작일·기간은 바꿀 수 없어요. ${officialMonthDay(item.end_on)}에 자동으로 마침이 돼요.`
            : "마친 정성이라 시작일·기간은 바꿀 수 없어요."}
        </p>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="official-notice">협회 공지 링크 (선택)</Label>
        <Input
          id="official-notice"
          type="url"
          value={values.notice_url}
          disabled={locked}
          readOnly={viewer}
          onChange={set("notice_url")}
          placeholder="https://"
        />
      </div>
      {item?.state === "ongoing" && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <UsersRound className="size-4 shrink-0" aria-hidden />
          <span>
            <b className="font-semibold text-foreground">{item.participants.toLocaleString("ko-KR")}명</b> 함께하는 중
          </span>
        </p>
      )}
      {save.isError && (
        <p role="alert" className="text-sm text-destructive">
          {officialMutationErrorMessage(save.error, "저장에 실패했습니다")}
        </p>
      )}
      {!viewer && (
        <div className="flex justify-end gap-2 border-t pt-4">
          {panel?.leaving ? (
            <UnsavedFooter
              onKeep={() => panel.onLeavingChange(null)}
              onDiscard={() => {
                revert();
                panel.leaving?.go?.();
              }}
              onSave={() => {
                // 저장 뒤 갈 곳을 넘기려고 제출 대신 바로 저장하므로, 링크 형식 검사를 여기서 거친다.
                if (form.current?.reportValidity()) save.mutate(undefined, { onSuccess: panel.leaving?.go });
              }}
              canSave={canSave}
            />
          ) : (
            <>
              {panel ? (
                // 패널에서 취소는 고친 내용을 되돌린다. 패널 닫기는 머리의 X 가 맡는다.
                <Button
                  type="button"
                  variant="outline"
                  disabled={save.isPending}
                  onClick={() => (dirty ? panel.onLeavingChange({}) : revert())}
                >
                  취소
                </Button>
              ) : (
                <Link href="/hoondok/official-jeongseongs" className={buttonVariants({ variant: "outline" })}>
                  취소
                </Link>
              )}
              <Button type="submit" disabled={!canSave || save.isPending}>
                {item ? "저장" : "등록"}
              </Button>
            </>
          )}
        </div>
      )}
    </form>
  );

  if (panel) {
    return (
      <section aria-labelledby="official-edit-heading" className="space-y-4 rounded-lg border bg-card p-4">
        <div className="flex items-start gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h2 id="official-edit-heading" className="text-base font-semibold">
              {item ? item.name : "새 공식 정성"}
            </h2>
            {/* 패널 머리는 상태 낱말만 보인다(N일째는 목록 배지에 있다) */}
            {badge && (
              <StatusBadge tone={badge.tone} className={badge.className}>
                {badge.label.split(" · ")[0]}
              </StatusBadge>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="ml-auto shrink-0 text-muted-foreground"
            aria-label="선택 닫기"
            onClick={panel.onClose}
          >
            <X aria-hidden />
          </Button>
        </div>
        {fields}
      </section>
    );
  }

  return (
    <div className="space-y-5 page-wide">
      <Link
        href="/hoondok/official-jeongseongs"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground max-md:min-h-11"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden />
        공식 정성 목록
      </Link>
      <AdminPageHeader
        title={item ? item.name : "새 공식 정성"}
        description={
          badge ? (
            <StatusBadge tone={badge.tone} className={badge.className}>
              {badge.label}
            </StatusBadge>
          ) : (
            "이름·소개·시작일·기간·공지 링크만 받아요. 상태는 날짜로 저절로 바뀌어요."
          )
        }
      />
      {fields}
    </div>
  );
}
