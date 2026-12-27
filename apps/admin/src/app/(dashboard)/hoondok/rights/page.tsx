"use client";

import { Dialog } from "@base-ui/react/dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ContentRightInput, ContentRightResponse, VoiceSkipItemResponse } from "@truewords/api-client-ts/types";
import { Plus } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { AdminPageHeader } from "@/components/admin-page-header";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { UnsavedFooter, useUnsavedClose } from "@/components/unsaved-footer";
import { saveErrorMessage } from "@/features/hoondok/api";
import BulkRightsDialog from "@/features/hoondok/components/bulk-rights-dialog";
import SeriesSummary from "@/features/hoondok/components/series-summary";
import { GRADE_LABEL, GRADES, SCOPES, SERIES_TITLE, STATUS_LABEL } from "@/features/hoondok/labels";
import { rightsAPI } from "@/features/hoondok/rights-api";
import { contentRightsKey, contentRightsSeriesKey } from "@/features/hoondok/rights-keys";
import type { SeriesSummaryItem } from "@/features/hoondok/types";
import ItemDialog from "@/features/hoondok/voice-skip/item-dialog";
import ItemList from "@/features/hoondok/voice-skip/item-list";
import { cn } from "@/lib/utils";

const EMPTY: ContentRightInput = {
  volume: "",
  work_title: "",
  source_keys: [],
  book_series: null,
  authority_grade: "R",
  status: "pending",
  scope_search: false,
  scope_full_text: false,
  scope_jeongseong: false,
  note: "",
};
const TABS = { rights: "저작물별 현황", skip: "낭독 제외 항목" } as const;

// 등급 선택지는 "코드 + 한국어 라벨"로 보인다. R 의 라벨("권리 확인 중")에는 코드가 없어 앞에 붙인다.
function gradeOptionLabel(grade: (typeof GRADES)[number]): string {
  const label = GRADE_LABEL[grade];
  return label.startsWith(grade) ? label : `${grade} ${label}`;
}

// 쉼표로 나눈 출처 키의 빈칸을 뗀다. 칸을 지우면 [""] 가 되어 바꾼 것을 가릴 때도 쓴다.
function trimKeys(form: ContentRightInput): ContentRightInput {
  return { ...form, source_keys: (form.source_keys ?? []).map((value) => value.trim()).filter(Boolean) };
}

// 총서 칸을 지우면 null 이 되지만 저장된 값은 "" 일 수도 있어 같은 값으로 본다.
function snapshot(form: ContentRightInput): string {
  return JSON.stringify({ ...trimKeys(form), book_series: form.book_series || null });
}

export default function ContentRightsPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<keyof typeof TABS>("rights");
  // 고치는 중인 낭독 제외 항목. "new" 는 새 항목이다.
  const [editingItem, setEditingItem] = useState<VoiceSkipItemResponse | "new" | null>(null);
  const query = useQuery({ queryKey: contentRightsKey, queryFn: rightsAPI.list });
  const summaryQuery = useQuery({
    queryKey: contentRightsSeriesKey,
    queryFn: rightsAPI.seriesSummary,
  });
  const [bulkTarget, setBulkTarget] = useState<SeriesSummaryItem | null>(null);
  const [seriesFilter, setSeriesFilter] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const formTrigger = useRef<HTMLButtonElement>(null);
  const volumeInput = useRef<HTMLInputElement>(null);
  const formElement = useRef<HTMLFormElement>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [initial, setInitial] = useState<ContentRightInput>(EMPTY);
  const [form, setForm] = useState<ContentRightInput>(EMPTY);
  const [message, setMessage] = useState("");
  const mutation = useMutation({
    mutationFn: (data: ContentRightInput) => (editingId ? rightsAPI.update(editingId, data) : rightsAPI.create(data)),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: contentRightsKey });
      setMessage("권리 기록을 저장했습니다.");
      setFormOpen(false);
    },
  });
  const close = useUnsavedClose({
    dirty: snapshot(form) !== snapshot(initial),
    busy: mutation.isPending,
    onClose: () => setFormOpen(false),
  });
  function openForm(trigger: HTMLButtonElement, right?: ContentRightResponse) {
    formTrigger.current = trigger;
    setFormOpen(true);
    setEditingId(right?.id ?? null);
    const next = right
      ? {
          volume: right.volume,
          work_title: right.work_title,
          source_keys: right.source_keys,
          book_series: right.book_series,
          authority_grade: right.authority_grade,
          status: right.status,
          scope_search: right.scope_search,
          scope_full_text: right.scope_full_text,
          scope_jeongseong: right.scope_jeongseong,
          note: right.note,
        }
      : EMPTY;
    setInitial(next);
    setForm(next);
    setMessage("");
    mutation.reset();
  }
  // 총서 필터는 목록에 실제로 있는 값만 고른다 — 원장에 없는 총서를 선택지로 만들지 않는다.
  const seriesOptions = [
    ...new Set((query.data ?? []).flatMap((right) => (right.book_series ? [right.book_series] : []))),
  ].sort();
  const visibleRights = (query.data ?? []).filter((right) => !seriesFilter || right.book_series === seriesFilter);

  return (
    <div className="page-wide space-y-6">
      <AdminPageHeader
        title="훈독 권리 원장"
        actions={
          tab === "rights" ? (
            <Button type="button" onClick={(event) => openForm(event.currentTarget)}>
              <Plus aria-hidden="true" /> 권리 등록
            </Button>
          ) : (
            <Button type="button" onClick={() => setEditingItem("new")}>
              <Plus aria-hidden="true" /> 항목 추가
            </Button>
          )
        }
      />
      <nav aria-label="훈독 권리 관리" className="flex gap-6 border-b">
        {(Object.keys(TABS) as (keyof typeof TABS)[]).map((key) => (
          <button
            type="button"
            key={key}
            aria-current={tab === key ? "page" : undefined}
            onClick={() => {
              setTab(key);
              setMessage("");
            }}
            className={cn(
              "min-h-11 whitespace-nowrap border-b-2 border-transparent px-1 text-sm font-medium text-muted-foreground hover:text-foreground",
              tab === key && "border-primary font-semibold text-foreground",
            )}
          >
            {TABS[key]}
          </button>
        ))}
      </nav>
      {tab === "skip" ? (
        <section className="space-y-3">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold">낭독 제외 항목</h2>
            <p className="text-sm text-muted-foreground">
              이름과 정규식은 모든 책이 함께 씁니다. 읽을지 말지는 ‘저작물별 현황’의 ‘설정’에서 책마다 정합니다.
            </p>
          </div>
          <ItemList onEdit={setEditingItem} />
        </section>
      ) : (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">저작물별 현황</h2>
          <SeriesSummary query={summaryQuery} onBulk={setBulkTarget} />
        </section>
      )}
      {editingItem ? (
        <ItemDialog item={editingItem === "new" ? null : editingItem} onClose={() => setEditingItem(null)} />
      ) : null}
      {bulkTarget ? (
        <BulkRightsDialog
          key={bulkTarget.series}
          target={bulkTarget}
          onOpenChange={(open) => {
            if (!open) setBulkTarget(null);
          }}
          onDone={async (updated) => {
            toast.success(`${updated}권 갱신`);
            await queryClient.invalidateQueries({ queryKey: contentRightsKey });
          }}
        />
      ) : null}
      <Dialog.Root open={formOpen} onOpenChange={(open) => !open && close.requestClose()}>
        <DialogContent
          className="max-h-[90dvh] max-w-2xl overflow-y-auto p-5 sm:p-6"
          initialFocus={volumeInput}
          finalFocus={formTrigger}
        >
          <Dialog.Title className="text-lg font-semibold">{editingId ? "권리 수정" : "권리 등록"}</Dialog.Title>
          {!editingId && (
            <Dialog.Description className="mt-1 text-sm text-muted-foreground">
              새 기록은 확인 대기로 시작합니다.
            </Dialog.Description>
          )}
          <form
            ref={formElement}
            className="mt-5 space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              setMessage("");
              mutation.mutate(trimKeys(form));
            }}
          >
            {mutation.isError ? (
              <p role="alert" className="text-destructive">
                {saveErrorMessage(mutation.error, "저장하지 못했습니다. 입력 내용을 유지했으니 다시 시도해 주세요.")}
              </p>
            ) : null}
            <fieldset disabled={mutation.isPending} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="volume">코퍼스 저작물 ID (volume)</Label>
                  <Input
                    id="volume"
                    ref={volumeInput}
                    required
                    maxLength={512}
                    value={form.volume}
                    onChange={(e) => setForm({ ...form, volume: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="work-title">표시 제목</Label>
                  <Input
                    id="work-title"
                    required
                    maxLength={200}
                    value={form.work_title}
                    onChange={(e) => setForm({ ...form, work_title: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="sources">출처 키 (쉼표로 구분)</Label>
                  <Input
                    id="sources"
                    value={(form.source_keys ?? []).join(",")}
                    onChange={(e) => setForm({ ...form, source_keys: e.target.value.split(",") })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="series">총서</Label>
                  <Input
                    id="series"
                    maxLength={200}
                    value={form.book_series ?? ""}
                    onChange={(e) => setForm({ ...form, book_series: e.target.value || null })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="status">승인 상태</Label>
                  <NativeSelect
                    id="status"
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as ContentRightInput["status"] })}
                  >
                    {Object.entries(STATUS_LABEL).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="grade">공식성 등급</Label>
                  <NativeSelect
                    id="grade"
                    value={form.authority_grade}
                    onChange={(e) =>
                      setForm({ ...form, authority_grade: e.target.value as ContentRightInput["authority_grade"] })
                    }
                  >
                    {GRADES.map((value) => (
                      <option key={value} value={value}>
                        {gradeOptionLabel(value)}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              </div>
              <fieldset className="flex flex-wrap gap-x-6 gap-y-1">
                <legend className="mb-2 text-sm font-medium">기능별 허용 범위</legend>
                {SCOPES.map(([key, label]) => (
                  <div key={key} className="flex min-h-11 items-center gap-2.5">
                    <Checkbox
                      id={`right-${key}`}
                      // base-ui Checkbox 는 네이티브 input 이 아니라 fieldset disabled 가 닿지 않는다.
                      disabled={mutation.isPending}
                      checked={form[key] ?? false}
                      onCheckedChange={(checked) => setForm({ ...form, [key]: checked === true })}
                    />
                    <Label htmlFor={`right-${key}`} className="cursor-pointer font-normal">
                      {label}
                    </Label>
                  </div>
                ))}
              </fieldset>
              <div className="space-y-2">
                <Label htmlFor="note">승인 근거 · 메모</Label>
                <textarea
                  className="min-h-24 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                  id="note"
                  maxLength={2000}
                  value={form.note ?? ""}
                  onChange={(e) => setForm({ ...form, note: e.target.value })}
                />
              </div>
              <div className="flex justify-end gap-2 border-t pt-4">
                {close.asking ? (
                  <UnsavedFooter
                    onKeep={close.keep}
                    onDiscard={() => setFormOpen(false)}
                    onSave={() => formElement.current?.requestSubmit()}
                  />
                ) : (
                  <>
                    <Button type="button" variant="outline" onClick={close.requestClose}>
                      취소
                    </Button>
                    <Button type="submit">{mutation.isPending ? "저장 중…" : "저장"}</Button>
                  </>
                )}
              </div>
            </fieldset>
          </form>
        </DialogContent>
      </Dialog.Root>
      {message ? (
        <p role="status" className="text-sm font-medium text-success">
          {message}
        </p>
      ) : null}
      <section
        aria-labelledby="rights-list-heading"
        hidden={tab !== "rights"}
        className="min-w-0 overflow-hidden rounded-lg border bg-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <h2 id="rights-list-heading" className="font-semibold">
            권리 기록{" "}
            {query.isSuccess && (
              <span className="ml-1.5 text-sm font-normal text-muted-foreground">{visibleRights.length}건</span>
            )}
          </h2>
          {query.data && query.data.length > 0 && (
            <div className="flex min-w-0 items-center gap-2">
              <Label htmlFor="series-filter" className="shrink-0">
                총서 필터
              </Label>
              <NativeSelect
                className="max-w-48"
                id="series-filter"
                value={seriesFilter}
                onChange={(e) => setSeriesFilter(e.target.value)}
              >
                <option value="">전체</option>
                {seriesOptions.map((value) => (
                  <option key={value} value={value}>
                    {SERIES_TITLE[value] ?? value}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
        </div>
        {query.isPending ? (
          <p role="status" className="p-4">
            권리 목록을 불러오는 중입니다.
          </p>
        ) : query.isError ? (
          <div role="alert" className="space-y-3 p-4">
            <p>목록을 불러오지 못했습니다.</p>
            <Button variant="outline" onClick={() => query.refetch()}>
              다시 시도
            </Button>
          </div>
        ) : query.data.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">
            등록된 권리가 없습니다. 승인 근거를 확인한 저작물을 등록해 주세요.
          </p>
        ) : (
          <>
            {visibleRights.length === 0 ? (
              <p className="p-6 text-sm text-muted-foreground">이 총서에 해당하는 기록이 없습니다.</p>
            ) : null}
            <ul className="divide-y">
              {visibleRights.map((right) => (
                <li
                  key={right.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_auto] md:items-center"
                >
                  <div className="min-w-0">
                    <h3 className="font-medium">{right.work_title}</h3>
                    {(right.volume !== right.work_title || right.chunk_count != null) && (
                      <p className="mt-1 break-all text-xs text-muted-foreground">
                        {[
                          right.volume !== right.work_title && right.volume,
                          right.chunk_count != null && `${right.chunk_count}청크`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )}
                  </div>
                  <div className="col-start-1 row-start-2 space-y-1.5 md:col-start-2 md:row-start-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge
                        tone={
                          right.status === "allowed" ? "success" : right.status === "withdrawn" ? "danger" : "warning"
                        }
                      >
                        {STATUS_LABEL[right.status ?? "pending"]}
                      </StatusBadge>
                      <span className="text-xs text-muted-foreground">{GRADE_LABEL[right.authority_grade ?? "R"]}</span>
                    </div>
                    <p className="text-sm">
                      {SCOPES.filter(([key]) => right[key])
                        .map(([, label]) => label)
                        .join(" · ") || "허용 범위 없음"}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={mutation.isPending}
                    onClick={(event) => openForm(event.currentTarget, right)}
                    aria-label={`${right.work_title} 수정`}
                  >
                    수정
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
