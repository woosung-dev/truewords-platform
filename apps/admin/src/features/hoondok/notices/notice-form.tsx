"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AdminPageHeader } from "@/components/admin-page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { isNotFound, loadErrorMessage, mutationErrorMessage } from "@/features/hoondok/api-errors";
import { kstTodayIso } from "@/features/hoondok/dates";
import {
  kstDateOf,
  NOTICE_STATUS_LABEL,
  NOTICE_TITLE_MAX,
  type NoticeAdminItem,
  type NoticeStatus,
  noticesAPI,
  noticeWebUrl,
} from "@/features/hoondok/notices-api";
import { CATEGORIES_KEY, NOTICES_KEY } from "./category-panel";

// 상태 배지 — 책갈피 카드 목록의 배지 토큰을 그대로 쓴다(새 디자인 없음).
export const NOTICE_STATUS_BADGE: Record<NoticeStatus, string> = {
  published: "bg-success-soft text-success hover:bg-success-soft border border-success-border",
  draft: "bg-transparent text-muted-foreground hover:bg-transparent border border-dashed border-border",
};

type Values = { title: string; body: string; category_id: string; pinned: boolean };

const EMPTY: Values = { title: "", body: "", category_id: "", pinned: false };

function valuesOf(notice: NoticeAdminItem): Values {
  return {
    title: notice.title,
    body: notice.body,
    category_id: notice.category?.id ?? "",
    pinned: notice.pinned,
  };
}

function same(a: Values, b: Values): boolean {
  return a.title === b.title && a.body === b.body && a.category_id === b.category_id && a.pinned === b.pinned;
}

/** /hoondok/notices/[id] — 글을 불러와 폼을 연다. */
export function NoticeEditPage({ id }: { id: string }) {
  const query = useQuery({ queryKey: [...NOTICES_KEY, "detail", id], queryFn: () => noticesAPI.get(id) });
  if (query.isLoading) {
    return (
      <div className="space-y-4 page-wide">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (query.isError || !query.data) {
    return (
      <div role="alert" className="space-y-3 p-8 text-center">
        <p className="text-sm text-muted-foreground">
          {isNotFound(query.error)
            ? "이미 삭제된 공지예요."
            : loadErrorMessage(query.error, "공지를 불러올 수 없습니다.")}
        </p>
        <Link href="/hoondok/notices" className="text-sm underline">
          공지 목록으로
        </Link>
      </div>
    );
  }
  return <NoticeForm key={query.data.updated_at} notice={query.data} />;
}

/** 공지 쓰기·고치기 (API-HD-081·082). notice 가 없으면 새 글이다. */
export function NoticeForm({ notice }: { notice?: NoticeAdminItem }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const saved = notice ? valuesOf(notice) : EMPTY;
  const [values, setValues] = useState<Values>(saved);
  const dirty = !same(values, saved);
  const categories = useQuery({ queryKey: CATEGORIES_KEY, queryFn: () => noticesAPI.categories() });

  // 저장하지 않은 변경이 있으면 떠나기 전에 묻는다 (말씀 AI 요약 편집과 같은 방식)
  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    const navigate = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!target || target.getAttribute("target") === "_blank" || target.getAttribute("href")?.startsWith("#")) return;
      if (!window.confirm("저장하지 않은 변경 내용이 있어요. 이 페이지에서 나갈까요?")) event.preventDefault();
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", navigate, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", navigate, true);
    };
  }, [dirty]);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: NOTICES_KEY });
    queryClient.invalidateQueries({ queryKey: CATEGORIES_KEY });
  };

  const payload = () => ({
    title: values.title.trim(),
    body: values.body.trim(),
    category_id: values.category_id || null,
    pinned: values.pinned,
  });

  const save = useMutation({
    mutationFn: (status: NoticeStatus | undefined) =>
      notice
        ? noticesAPI.update(notice.id, status ? { ...payload(), status } : payload())
        : noticesAPI.create({ ...payload(), status: status ?? "draft" }),
    onSuccess: (result, status) => {
      toast.success(
        status === "published"
          ? "게시했습니다"
          : status === "draft" && notice?.status === "published"
            ? "게시를 내렸습니다"
            : "저장되었습니다",
      );
      refresh();
      if (!notice) {
        setValues(valuesOf(result)); // 이동 전 확인 창이 뜨지 않게 저장값으로 맞춘다
        router.replace(`/hoondok/notices/${result.id}`);
      }
    },
    onError: (err: Error) => toast.error(mutationErrorMessage(err, "저장에 실패했습니다")),
  });

  const remove = useMutation({
    mutationFn: () => noticesAPI.remove(notice?.id ?? ""),
    onSuccess: () => {
      toast.success("공지를 지웠습니다");
      setValues(saved);
      refresh();
      router.replace("/hoondok/notices");
    },
    onError: (err: Error) => toast.error(mutationErrorMessage(err, "삭제에 실패했습니다")),
  });

  const canSave = values.title.trim().length > 0 && values.body.trim().length > 0;
  const busy = save.isPending || remove.isPending;
  const isPublished = notice?.status === "published";
  // 카테고리 목록이 아직 안 왔거나 지워졌어도 현재 분류는 선택지에 남긴다
  const options = categories.data?.items ?? [];
  const currentMissing =
    notice?.category && !options.some((c) => c.id === notice.category?.id) ? [notice.category] : [];
  const categoryName = [...options, ...currentMissing].find((c) => c.id === values.category_id)?.name ?? null;

  return (
    <div className="space-y-5 page-wide">
      <Link
        href="/hoondok/notices"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground max-md:min-h-11"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden />
        공지 목록
      </Link>
      <AdminPageHeader
        title={notice ? "공지 고치기" : "새 공지"}
        description={
          notice ? (
            <span className="inline-flex flex-wrap items-center gap-2">
              <Badge className={NOTICE_STATUS_BADGE[notice.status]}>{NOTICE_STATUS_LABEL[notice.status]}</Badge>
              {notice.published_at && <span>처음 게시 {kstDateOf(notice.published_at)}</span>}
              {isPublished && (
                <a
                  href={noticeWebUrl(notice.id)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 hover:text-foreground"
                >
                  사용자 화면에서 보기
                  <ExternalLink className="w-3 h-3" aria-hidden />
                </a>
              )}
            </span>
          ) : (
            "초안으로 저장하면 사용자에게 보이지 않아요. 게시하면 알림센터 공지 탭에 바로 나와요."
          )
        }
        actions={
          notice ? (
            <>
              <Button
                variant="ghost"
                className="text-destructive hover:text-destructive"
                disabled={busy}
                onClick={() => {
                  if (window.confirm("이 공지를 지울까요? 되돌릴 수 없어요.")) remove.mutate();
                }}
              >
                삭제
              </Button>
              <Button
                variant="outline"
                disabled={busy || !canSave}
                onClick={() => save.mutate(isPublished ? "draft" : "published")}
              >
                {isPublished ? "게시 내리기" : "게시하기"}
              </Button>
              <Button disabled={busy || !canSave || !dirty} onClick={() => save.mutate(undefined)}>
                저장
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" disabled={busy || !canSave} onClick={() => save.mutate("draft")}>
                초안 저장
              </Button>
              <Button disabled={busy || !canSave} onClick={() => save.mutate("published")}>
                게시하기
              </Button>
            </>
          )
        }
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section className="space-y-4 rounded-lg border bg-card p-4">
          <div className="space-y-1.5">
            <Label htmlFor="notice-title">제목</Label>
            <Input
              id="notice-title"
              value={values.title}
              maxLength={NOTICE_TITLE_MAX}
              onChange={(e) => setValues((v) => ({ ...v, title: e.target.value }))}
              placeholder="예: 12월 30일 새벽 점검 안내"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="notice-category">분류</Label>
              <NativeSelect
                id="notice-category"
                value={values.category_id}
                onChange={(e) => setValues((v) => ({ ...v, category_id: e.target.value }))}
              >
                <option value="">분류 없음</option>
                {[...options, ...currentMissing].map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="flex items-end">
              <Label className="flex min-h-8 items-center gap-2 font-normal max-md:min-h-11">
                <Checkbox
                  checked={values.pinned}
                  onCheckedChange={(checked) => setValues((v) => ({ ...v, pinned: checked === true }))}
                />
                목록 맨 위에 고정
              </Label>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="notice-body">본문</Label>
            <textarea
              id="notice-body"
              aria-describedby="notice-body-hint"
              className="w-full rounded-lg border bg-background px-3 py-2.5 text-sm leading-relaxed min-h-[320px] resize-y transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent"
              value={values.body}
              onChange={(e) => setValues((v) => ({ ...v, body: e.target.value }))}
            />
            <p id="notice-body-hint" className="text-xs text-muted-foreground">
              빈 줄로 문단을 나눠요. 글자 꾸미기는 없어요.
            </p>
          </div>
        </section>

        <NoticePreview
          title={values.title}
          body={values.body}
          category={categoryName}
          date={kstDateOf(notice?.published_at) || kstTodayIso()}
        />
      </div>
    </div>
  );
}

/** 사용자 화면 공지 상세를 대략 보여 주는 미리보기. 실제 글꼴·간격은 사용자 앱이 정한다. */
function NoticePreview({
  title,
  body,
  category,
  date,
}: {
  title: string;
  body: string;
  category: string | null;
  date: string;
}) {
  const paragraphs = body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  return (
    <aside aria-label="미리보기" className="h-fit space-y-2 rounded-lg border bg-card p-4">
      <p className="text-xs text-muted-foreground">미리보기</p>
      <div className="space-y-3 rounded-lg border bg-background p-4">
        <p className="text-xs text-muted-foreground">
          {category && <span className="mr-2 font-semibold text-foreground">{category}</span>}
          {date.replaceAll("-", ".")}
        </p>
        <h3 className="text-base font-bold leading-snug break-keep">{title.trim() || "제목"}</h3>
        <div className="space-y-2 border-t pt-3 text-sm leading-relaxed">
          {paragraphs.length === 0 ? (
            <p className="text-muted-foreground">본문</p>
          ) : (
            paragraphs.map((p, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 문단은 순서 말고 식별자가 없다
              <p key={i} className="whitespace-pre-line">
                {p}
              </p>
            ))
          )}
        </div>
      </div>
    </aside>
  );
}
