"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Pin, Search } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AdminPageHeader } from "@/components/admin-page-header";
import { QueryErrorNotice } from "@/components/query-error-notice";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isNotFound, loadErrorMessage, mutationErrorMessage } from "@/features/hoondok/api-errors";
import {
  PINS_KEY,
  PinnedQuestionsCard,
  pinLabel,
  QUESTIONS_KEY,
} from "@/features/hoondok/components/pinned-questions-card";
import {
  QuestionReviewDetail,
  QuestionStatusBadge,
  requestDate,
} from "@/features/hoondok/components/question-review-detail";
import { TodayFeedCard } from "@/features/hoondok/components/today-feed-card";
import {
  ANSWER_MODE_LABEL,
  MAX_PINNED,
  QUESTION_SEARCH_MAX,
  QUESTION_SORT_LABEL,
  QUESTION_STATUS_LABEL,
  type QuestionPatch,
  type QuestionSort,
  type QuestionStatus,
  questionsAPI,
} from "@/features/hoondok/questions-api";
import { todayStatsKey } from "@/features/hoondok/stats-api";
import { useIsMobile } from "@/hooks/use-mobile";
import { ApiError } from "@/lib/api";

const FILTERS: QuestionStatus[] = ["pending", "published", "hidden"];
const SORTS = Object.keys(QUESTION_SORT_LABEL) as QuestionSort[];
const LIMIT_MESSAGE = "상단 고정은 10개까지예요. 하나를 해제하고 다시 시도해 주세요.";
const nf = (n: number) => n.toLocaleString("ko-KR");
const LIST_KEY = [...QUESTIONS_KEY, "list"];
const UNDO_MS = 6000;

type BulkAction = "published" | "hidden";
const BULK_DONE: Record<BulkAction, (n: number) => string> = {
  published: (n) => `${nf(n)}건 추천했어요`,
  hidden: (n) => `${nf(n)}건 추천 안 함으로 옮겼어요`,
};

export default function HoondokQuestionsPage() {
  return (
    <div className="page-wide space-y-5">
      <AdminPageHeader
        title="추천 질문 검수"
        description="공개에 동의한 질문과 답변을 검수합니다. 추천한 질문은 훈독에 익명으로 표시됩니다."
      />
      <Suspense fallback={<QuestionListLoading />}>
        <QuestionReview />
      </Suspense>
    </div>
  );
}

function QuestionListLoading() {
  return (
    <div role="status" aria-label="질문 목록 불러오는 중" aria-busy="true" className="space-y-4 p-5">
      {["a", "b", "c", "d"].map((key) => (
        <Skeleton key={key} className="h-5 w-full" />
      ))}
    </div>
  );
}

type ViewChange = { status?: QuestionStatus; sort?: QuestionSort; page?: number };

function navigate(change: ViewChange, replace = false) {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(change)) url.searchParams.set(key, String(value));
  if (url.href === window.location.href) return;
  if (replace) window.history.replaceState(null, "", url);
  else window.history.pushState(null, "", url);
}

function QuestionReview() {
  const queryClient = useQueryClient();
  const params = useSearchParams();
  const status = FILTERS.find((value) => value === params.get("status")) ?? "pending";
  const sort = SORTS.find((value) => value === params.get("sort")) ?? "oldest";
  const pageValue = Number(params.get("page"));
  const page = Number.isSafeInteger(pageValue) && pageValue > 0 ? pageValue : 1;
  const mobile = useIsMobile(1024);
  const [searchInput, setSearchInput] = useState("");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<{ id: string; scope: string } | null>(null);
  const scope = JSON.stringify([status, sort, page, q]);
  // 일괄 처리용 체크 — 다른 탭·쪽·검색으로 바뀌면 자동으로 비워진다(scope 가 다르면 무시).
  const [checked, setChecked] = useState<{ scope: string; ids: Set<string> }>({ scope: "", ids: new Set() });
  const list = useRef<HTMLDivElement>(null);
  const listHeading = useRef<HTMLHeadingElement>(null);
  const restoreIndex = useRef<{ id: string; index: number } | null>(null);

  // 검색 원문은 페이지 주소·브라우저 기록에 남기지 않는다.
  useEffect(() => {
    const term = searchInput.trim();
    if (term === q) return;
    const timer = setTimeout(() => {
      restoreIndex.current = null;
      setSelected(null);
      setQ(term);
      if (page !== 1) navigate({ page: 1 }, true);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput, q, page]);

  const { data, isLoading, isError, error, refetch, isFetching, isPlaceholderData } = useQuery({
    queryKey: [...LIST_KEY, status, sort, q, page],
    queryFn: () => questionsAPI.list({ status, sort, q, page }),
    placeholderData: keepPreviousData,
  });
  const pins = useQuery({ queryKey: PINS_KEY, queryFn: () => questionsAPI.pins() });
  const pinCount = pins.data?.items.length ?? 0;
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: QUESTIONS_KEY }),
      queryClient.invalidateQueries({ queryKey: todayStatsKey }),
    ]);

  const patchMutation = useMutation({
    mutationFn: ({
      id,
      patch,
    }: {
      id: string;
      patch: QuestionPatch;
      previousStatus: QuestionStatus;
      wasPinned: boolean;
      pinCount: number;
    }) => questionsAPI.update(id, patch),
    onSuccess: (_, { patch, previousStatus, wasPinned, pinCount: count }) => {
      if (patch.pinned === true) toast.success(`상단에 고정했습니다 (${count + 1}/${MAX_PINNED})`);
      else if (patch.pinned === false) toast.success("고정을 풀었습니다");
      else if (patch.status === "published") toast.success("추천했습니다");
      else if (previousStatus === "pending") toast.success("추천 안 함으로 처리했습니다");
      else toast.success(wasPinned ? "추천에서 뺐습니다. 상단 고정도 풀렸습니다" : "추천에서 뺐습니다");
      refresh();
    },
    onError: (err: Error, { patch }) => {
      if (patch.pinned === true) {
        toast.error(err instanceof ApiError && err.status === 409 ? LIMIT_MESSAGE : "고정하지 못했습니다");
      } else if (patch.pinned === false) {
        toast.error("고정을 풀지 못했습니다");
      } else {
        toast.error(mutationErrorMessage(err, "저장에 실패했습니다"));
      }
      // 404 는 이미 없어진 질문, 409 는 고정 목록이 어긋난 경우라 둘 다 새로 고친다
      if (isNotFound(err) || (err instanceof ApiError && err.status === 409)) refresh();
    },
  });

  const bulkMutation = useMutation({
    mutationFn: ({ ids, status: next }: { ids: string[]; status: BulkAction | "pending" }) =>
      questionsAPI.bulkReview(ids, next),
    onSuccess: (_, { ids, status: next }) => {
      setChecked({ scope: "", ids: new Set() });
      refresh();
      if (next === "pending") {
        toast.success(`${nf(ids.length)}건을 다시 후보로 돌렸어요`);
        return;
      }
      toast.success(BULK_DONE[next](ids.length), {
        duration: UNDO_MS,
        action: { label: "되돌리기", onClick: () => bulkMutation.mutate({ ids, status: "pending" }) },
      });
    },
    onError: (err: Error, { status: next }) => {
      toast.error(mutationErrorMessage(err, next === "pending" ? "되돌리지 못했습니다" : "일괄 처리에 실패했습니다"));
      // 404 는 그사이 사라진 질문이 있다는 뜻 — 아무것도 바뀌지 않았으니 목록만 새로 고친다
      if (isNotFound(err)) refresh();
    },
  });

  const items = data?.items ?? [];
  const bulkMode = status === "pending";
  const checkedIds =
    bulkMode && checked.scope === scope && !isPlaceholderData
      ? items.filter((item) => checked.ids.has(item.id)).map((item) => item.id)
      : [];
  const allChecked = items.length > 0 && checkedIds.length === items.length;
  const busy = patchMutation.isPending || bulkMutation.isPending;
  function toggleChecked(id: string, on: boolean) {
    const ids = new Set(checked.scope === scope ? checked.ids : []);
    if (on) ids.add(id);
    else ids.delete(id);
    setChecked({ scope, ids });
  }
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;
  const selectedItem =
    selected?.scope === scope && !isPlaceholderData ? items.find((item) => item.id === selected.id) : undefined;

  useEffect(() => {
    if (data && !isError && !isPlaceholderData && data.items.length === 0 && page > totalPages)
      navigate({ page: totalPages }, true);
  }, [data, isError, page, totalPages, isPlaceholderData]);

  // 상태 처리나 목록 교체로 선택한 행이 사라지면 상세도 닫는다.
  if (selected && !selectedItem) setSelected(null);

  useEffect(() => {
    const target = restoreIndex.current;
    if (selected || !target || isFetching || isPlaceholderData || page > totalPages) return;
    restoreIndex.current = null;
    const rows = list.current?.querySelectorAll<HTMLButtonElement>("button[data-question]");
    const neighbor = rows?.[target.index] ?? rows?.[target.index - 1];
    const el = document.getElementById(`question-row-${target.id}`) ?? neighbor ?? listHeading.current;
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "nearest" });
  }, [selected, isFetching, isPlaceholderData, page, totalPages]);

  function closeDetail() {
    setSelected(null);
  }

  function changeView(change: ViewChange) {
    restoreIndex.current = null;
    setSelected(null);
    navigate(change);
  }

  function clearSearch() {
    setSearchInput("");
    setQ("");
    changeView({ page: 1 });
  }

  return (
    <>
      <section
        aria-labelledby="review-title"
        className="min-w-0 space-y-3"
        onKeyDown={(event) => {
          if (
            event.key !== "Escape" ||
            event.defaultPrevented ||
            event.nativeEvent.isComposing ||
            mobile ||
            !selectedItem
          )
            return;
          const target = event.target;
          if (
            target instanceof HTMLElement &&
            target.closest("#question-detail,button[data-question]") &&
            !target.closest("input, select, textarea, [contenteditable=true], [aria-haspopup]")
          ) {
            event.stopPropagation();
            closeDetail();
          }
        }}
      >
        <div className="flex flex-wrap items-baseline gap-2">
          <h2
            ref={listHeading}
            tabIndex={-1}
            id="review-title"
            className="text-lg font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            검수 목록
          </h2>
          <span role="status" className="text-sm tabular-nums text-muted-foreground">
            {isError
              ? ""
              : isFetching || isPlaceholderData
                ? "조회 중…"
                : data
                  ? `${QUESTION_STATUS_LABEL[status]} ${nf(data.total)}건`
                  : ""}
          </span>
        </div>
        <div
          className={
            selectedItem && !mobile
              ? "grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(18rem,2fr)]"
              : "min-w-0"
          }
        >
          <div className="@container min-w-0 overflow-hidden rounded-lg border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b px-3 py-3 sm:px-4">
              <fieldset
                aria-label="상태 필터"
                className="flex max-w-full flex-wrap items-center gap-0.5 rounded-md bg-muted p-0.5"
              >
                {FILTERS.map((value) => (
                  <Button
                    key={value}
                    size="sm"
                    variant="ghost"
                    aria-pressed={status === value}
                    className="min-h-8 max-md:min-h-11 rounded px-2.5 text-muted-foreground aria-pressed:bg-card aria-pressed:font-semibold aria-pressed:text-primary aria-pressed:shadow-xs"
                    onClick={() => changeView({ status: value, page: 1 })}
                  >
                    {QUESTION_STATUS_LABEL[value]}
                  </Button>
                ))}
              </fieldset>
              <div className="grid min-w-0 flex-1 basis-full grid-cols-[minmax(0,1fr)_minmax(7rem,auto)] items-center gap-2 @min-[42rem]:max-w-sm @min-[42rem]:basis-auto">
                <div className="relative min-w-0">
                  <Label htmlFor="question-search" className="sr-only">
                    질문 검색
                  </Label>
                  <Search
                    aria-hidden
                    className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    id="question-search"
                    type="search"
                    placeholder="질문 검색"
                    className="pl-8"
                    maxLength={QUESTION_SEARCH_MAX}
                    value={searchInput}
                    onChange={(event) => setSearchInput(event.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="question-sort" className="sr-only">
                    정렬
                  </Label>
                  <NativeSelect
                    id="question-sort"
                    value={sort}
                    onChange={(event) => changeView({ sort: event.target.value as QuestionSort, page: 1 })}
                  >
                    {SORTS.map((value) => (
                      <option key={value} value={value}>
                        {QUESTION_SORT_LABEL[value]}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              </div>
            </div>
            {isError && (
              <QueryErrorNotice
                message={loadErrorMessage(error, "질문 목록을 불러올 수 없습니다.")}
                hasPreviousData={!!data}
                isRetrying={isFetching}
                onRetry={() => refetch()}
              />
            )}
            {isLoading ? (
              <QuestionListLoading />
            ) : isError && !data ? null : items.length === 0 ? (
              <div className="space-y-3 px-4 py-12 text-center text-sm">
                <p>
                  {q
                    ? "검색어와 일치하는 질문이 없습니다."
                    : `${QUESTION_STATUS_LABEL[status]} 상태의 질문이 없습니다.`}
                </p>
                {q && (
                  <Button size="sm" variant="outline" onClick={clearSearch}>
                    검색 지우기
                  </Button>
                )}
              </div>
            ) : (
              <>
                <div
                  ref={list}
                  aria-busy={isFetching}
                  className="lg:[&>[data-slot=table-container]]:max-h-[min(55dvh,34rem)] lg:[&>[data-slot=table-container]]:overflow-auto"
                >
                  <Table aria-label="검수 질문" className="text-sm">
                    <TableHeader className="sticky top-0 z-10 bg-muted">
                      <TableRow className="text-xs hover:bg-transparent">
                        {bulkMode && (
                          <TableHead scope="col" className="w-10 pr-0 pl-4">
                            <Checkbox
                              aria-label="이 쪽 후보 모두 선택"
                              checked={allChecked}
                              indeterminate={checkedIds.length > 0 && !allChecked}
                              disabled={isPlaceholderData || busy}
                              onCheckedChange={(on) =>
                                setChecked({ scope, ids: new Set(on ? items.map((item) => item.id) : []) })
                              }
                            />
                          </TableHead>
                        )}
                        <TableHead scope="col" className={bulkMode ? "" : "pl-4"}>
                          질문
                        </TableHead>
                        <TableHead scope="col" className="hidden @min-[40rem]:table-cell">
                          답한 모델
                        </TableHead>
                        <TableHead scope="col">상태</TableHead>
                        <TableHead scope="col" className="hidden text-right @min-[52rem]:table-cell">
                          조회
                        </TableHead>
                        <TableHead scope="col" className="hidden text-right @min-[52rem]:table-cell">
                          나도 물어보기
                        </TableHead>
                        <TableHead
                          scope="col"
                          aria-sort={sort === "popular" ? "descending" : undefined}
                          className={sort === "popular" ? "text-right" : "hidden text-right @min-[40rem]:table-cell"}
                        >
                          점수
                        </TableHead>
                        <TableHead
                          scope="col"
                          aria-sort={sort === "newest" ? "descending" : sort === "oldest" ? "ascending" : undefined}
                          className="hidden pr-4 text-right @min-[32rem]:table-cell"
                        >
                          신청일
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {items.map((item, index) => {
                        const open = selectedItem?.id === item.id;
                        return (
                          <TableRow
                            key={item.id}
                            data-state={open ? "selected" : undefined}
                            className="data-[state=selected]:bg-primary/8"
                          >
                            {bulkMode && (
                              <TableCell className="w-10 pr-0 pl-4">
                                <Checkbox
                                  aria-label={`선택: ${item.question}`}
                                  checked={checkedIds.includes(item.id)}
                                  disabled={isPlaceholderData || busy}
                                  onCheckedChange={(on) => toggleChecked(item.id, on)}
                                />
                              </TableCell>
                            )}
                            <TableCell
                              className={`w-full max-w-0 whitespace-normal py-1.5 pr-2 ${bulkMode ? "" : "pl-4"}`}
                            >
                              <button
                                id={`question-row-${item.id}`}
                                data-question
                                type="button"
                                aria-expanded={open}
                                aria-controls={open ? "question-detail" : undefined}
                                disabled={isPlaceholderData}
                                className="flex min-h-11 w-full items-center gap-2 rounded text-left font-medium hover:text-primary focus-visible:outline-2 focus-visible:outline-ring"
                                onClick={() => {
                                  if (open) return closeDetail();
                                  restoreIndex.current = { id: item.id, index };
                                  setSelected({ id: item.id, scope });
                                }}
                              >
                                <span className="min-w-0">
                                  <span className="line-clamp-2 break-words">{item.question}</span>
                                  {item.pin_order !== null && (
                                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                                      <Pin aria-hidden className="size-3" />
                                      {pinLabel(item.pin_order)}
                                    </span>
                                  )}
                                </span>
                                <ChevronRight aria-hidden className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
                              </button>
                            </TableCell>
                            <TableCell className="hidden @min-[40rem]:table-cell">
                              {ANSWER_MODE_LABEL[item.answer_mode]}
                            </TableCell>
                            <TableCell>
                              <QuestionStatusBadge status={item.status} />
                            </TableCell>
                            <TableCell className="hidden text-right tabular-nums @min-[52rem]:table-cell">
                              {nf(item.view_count)}
                            </TableCell>
                            <TableCell className="hidden text-right tabular-nums @min-[52rem]:table-cell">
                              {nf(item.ask_count)}
                            </TableCell>
                            <TableCell
                              className={`text-right font-medium tabular-nums ${sort === "popular" ? "" : "hidden @min-[40rem]:table-cell"}`}
                            >
                              {nf(item.score)}
                            </TableCell>
                            <TableCell className="hidden pr-4 text-right tabular-nums text-muted-foreground @min-[32rem]:table-cell">
                              {requestDate(item.created_at)}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
                {checkedIds.length > 0 && (
                  <div
                    role="toolbar"
                    aria-label="선택한 후보 일괄 처리"
                    className="z-20 flex flex-wrap items-center gap-2 border-t bg-card px-3 py-2 sm:px-4 max-lg:fixed max-lg:inset-x-3 max-lg:bottom-3 max-lg:rounded-lg max-lg:border max-lg:shadow-lg"
                  >
                    <span role="status" className="mr-auto text-sm font-medium tabular-nums">
                      {nf(checkedIds.length)}건 선택
                    </span>
                    <Button
                      size="sm"
                      className="max-md:min-h-11"
                      disabled={busy}
                      onClick={() => bulkMutation.mutate({ ids: checkedIds, status: "published" })}
                    >
                      {bulkMutation.isPending ? "처리 중…" : "추천하기"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="max-md:min-h-11"
                      disabled={busy}
                      onClick={() => bulkMutation.mutate({ ids: checkedIds, status: "hidden" })}
                    >
                      추천 안 함
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="max-md:min-h-11"
                      disabled={busy}
                      onClick={() => setChecked({ scope: "", ids: new Set() })}
                    >
                      선택 해제
                    </Button>
                  </div>
                )}
                <nav
                  aria-label="페이지"
                  className={`${checkedIds.length > 0 ? "max-lg:mb-20 " : ""}flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-sm sm:px-4`}
                >
                  <span className="text-muted-foreground tabular-nums">
                    {page} / {totalPages}쪽
                  </span>
                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isPlaceholderData || page <= 1}
                      onClick={() => changeView({ page: page - 1 })}
                    >
                      이전
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isPlaceholderData || page >= totalPages}
                      onClick={() => changeView({ page: page + 1 })}
                    >
                      다음
                    </Button>
                  </div>
                </nav>
              </>
            )}
          </div>
          {selectedItem && (
            <QuestionReviewDetail
              key={selectedItem.id}
              item={selectedItem}
              mobile={mobile}
              onClose={closeDetail}
              busy={busy}
              pinLimitReached={pinCount >= MAX_PINNED}
              onPatch={(patch) =>
                patchMutation.mutate({
                  id: selectedItem.id,
                  patch,
                  previousStatus: selectedItem.status,
                  wasPinned: selectedItem.pin_order !== null,
                  pinCount,
                })
              }
            />
          )}
        </div>
        {sort === "popular" && (
          <p className="text-xs text-muted-foreground">점수 = 지금까지 조회 + 나도 물어보기 × 3</p>
        )}
      </section>
      <details className="group rounded-lg border bg-card">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-4 py-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
          노출 순서와 상단 고정 관리
          <ChevronDown aria-hidden className="size-4 text-muted-foreground group-open:rotate-180" />
        </summary>
        <div className="space-y-4 border-t p-3 sm:p-4">
          <TodayFeedCard />
          <PinnedQuestionsCard externalBusy={busy} />
        </div>
      </details>
    </>
  );
}
