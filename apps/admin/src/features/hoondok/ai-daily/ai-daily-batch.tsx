"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { AdminPageHeader } from "@/components/admin-page-header";
import { useLeaveGuard } from "@/components/leave-guard";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { NumberInput } from "@/components/ui/number-input";
import { loadErrorMessage } from "@/features/hoondok/api-errors";
import { kstTodayIso } from "@/features/hoondok/dates";
import { AiDailyBatchExternal } from "./ai-daily-batch-external";
import { type AiDailyCreate, type AiDailyTocItem, aiDailyAPI, serverErrorText, statusBadge } from "./api";
import { serverGenerationEnabled } from "./flags";
import { listQuery, tocQuery } from "./queries";

const MAX_API = 7; // 서버 한도와 같다
const MAX_EXTERNAL = 5;
const MAX_PARAGRAPHS = 10;

const keyOf = (r: { slug: string; from: number; to: number }) => `${r.slug}:${r.from}-${r.to}`;

/** 절 하나를 `size` 단락씩 나눈 범위. */
function chunks(entry: AiDailyTocItem, size: number): AiDailyCreate[] {
  const out: AiDailyCreate[] = [];
  for (let from = 1; from <= entry.paragraph_count; from += size)
    out.push({ slug: entry.slug, from, to: Math.min(from + size - 1, entry.paragraph_count) });
  return out;
}

/** 여러 범위를 한꺼번에 만든다 — Gemini(최대 7건) 또는 내 AI(최대 5건). */
export function AiDailyBatch() {
  const queryClient = useQueryClient();
  // 붙여넣은 글은 AiDailyBatchExternal 이 알린다. 고른 범위나 만드는 방법이 바뀌면 그 글이 사라지므로 먼저 묻는다
  const { requestLeave } = useLeaveGuard();
  const today = kstTodayIso();
  const [pyeon, setPyeon] = useState<number | null>(null);
  const [size, setSize] = useState(3);
  const [picked, setPicked] = useState<Map<string, AiDailyCreate>>(new Map());
  // 서버 생성(Gemini)은 플래그로 켤 때만 고를 수 있다. 꺼져 있으면 내 AI로만 만든다
  const serverGeneration = serverGenerationEnabled();
  const [mode, setMode] = useState<"api" | "external">(serverGeneration ? "api" : "external");
  const [createdIds, setCreatedIds] = useState<string[]>([]);

  const toc = useQuery(tocQuery);
  const list = useQuery({
    ...listQuery,
    // 만든 글의 진행 상황은 목록을 5초마다 다시 읽어 보여 준다
    refetchInterval: (q) => (q.state.data?.some((row) => row.status === "generating") ? 5000 : false),
  });
  const made = new Set(
    (list.data ?? []).map((row) => keyOf({ slug: row.toc_slug, from: row.paragraph_from, to: row.paragraph_to })),
  );
  const rows = toc.data ?? [];
  const pyeons = new Map(rows.map((row) => [row.pyeon_no, row.pyeon_title]));
  const jangs = new Map<number, AiDailyTocItem[]>();
  for (const row of rows.filter((r) => r.pyeon_no === pyeon))
    jangs.set(row.jang_no, [...(jangs.get(row.jang_no) ?? []), row]);

  const items = Array.from(picked.values());
  const limit = mode === "api" ? MAX_API : MAX_EXTERNAL;
  const create = useMutation({
    mutationFn: () => aiDailyAPI.createBatch(items),
    onSuccess: (created) => {
      setCreatedIds(created.map((item) => item.id));
      setPicked(new Map());
      void queryClient.invalidateQueries({ queryKey: listQuery.queryKey });
    },
  });

  function toggle(ranges: AiDailyCreate[], on: boolean) {
    requestLeave(() =>
      setPicked((prev) => {
        const next = new Map(prev);
        for (const r of ranges) {
          if (made.has(keyOf(r))) continue;
          if (on) next.set(keyOf(r), r);
          else next.delete(keyOf(r));
        }
        return next;
      }),
    );
  }

  const progress = createdIds.map((id) => list.data?.find((row) => row.id === id)).filter((row) => row !== undefined);

  return (
    <div className="page-form space-y-5">
      <AdminPageHeader
        title="AI 훈독 여러 개 만들기"
        description="한 글에 담을 말씀 수를 정하고, 편별로 만들 범위를 고르세요."
      />
      <section aria-labelledby="batch-range-heading" className="space-y-4 rounded-lg border bg-card p-4 sm:p-5">
        <h2 id="batch-range-heading" className="text-lg font-semibold">
          제작 범위
        </h2>
        {toc.isPending && <p role="status">목차를 불러오고 있어요.</p>}
        {toc.isError && (
          <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
            <p>{loadErrorMessage(toc.error, "목차를 불러오지 못했어요")}</p>
            <Button variant="outline" size="sm" onClick={() => void toc.refetch()}>
              다시 시도
            </Button>
          </div>
        )}
        {toc.isSuccess && !pyeons.size && (
          <p className="text-sm text-muted-foreground">선택할 수 있는 천성경 목차가 없습니다.</p>
        )}

        <div className="flex flex-wrap items-end gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="batch-pyeon">편</Label>
            <NativeSelect
              id="batch-pyeon"
              className="w-56 max-w-full"
              value={pyeon ?? ""}
              onChange={(e) => setPyeon(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">편 고르기</option>
              {Array.from(pyeons, ([no, title]) => (
                <option key={no} value={no}>
                  제{no}편 {title}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="batch-size">한 글당 말씀 수</Label>
            <NumberInput
              id="batch-size"
              min={1}
              max={MAX_PARAGRAPHS}
              className="w-24"
              value={size}
              onCommit={(n) =>
                requestLeave(() => {
                  setSize(n);
                  setPicked(new Map());
                })
              }
            />
          </div>
        </div>

        {Array.from(jangs, ([jangNo, jeols]) => {
          const ranges = jeols.flatMap((jeol) => chunks(jeol, size));
          const open = ranges.filter((r) => !made.has(keyOf(r)));
          const all = open.length > 0 && open.every((r) => picked.has(keyOf(r)));
          return (
            <fieldset key={jangNo} className="min-w-0 space-y-2 border-t py-3">
              <legend className="pr-2 text-sm font-semibold">
                제{jangNo}장 {jeols[0].jang_title}
              </legend>
              <label className="inline-flex min-h-11 items-center gap-2 text-sm md:min-h-8">
                <input
                  type="checkbox"
                  checked={all}
                  disabled={open.length === 0}
                  onChange={(e) => toggle(open, e.target.checked)}
                />
                장 전체
              </label>
              {jeols.map((jeol) => (
                <div key={jeol.slug} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t py-2 text-sm">
                  <span className="w-full font-medium sm:w-48">
                    제{jeol.jeol_no}절 {jeol.jeol_title}
                  </span>
                  {chunks(jeol, size).map((r) => {
                    const done = made.has(keyOf(r));
                    return (
                      <label
                        key={keyOf(r)}
                        className="inline-flex min-h-11 items-center gap-2 rounded-md px-1 tabular-nums md:min-h-8"
                      >
                        <input
                          type="checkbox"
                          aria-label={`${jeol.jeol_title} ${r.from}–${r.to}`}
                          checked={picked.has(keyOf(r))}
                          disabled={done}
                          onChange={(e) => toggle([r], e.target.checked)}
                        />
                        {r.from}–{r.to}
                        {done && <StatusBadge tone="neutral">만듦</StatusBadge>}
                      </label>
                    );
                  })}
                </div>
              ))}
            </fieldset>
          );
        })}
      </section>
      <section aria-label="만들기" className="space-y-3 rounded-lg border bg-card p-4 sm:p-5">
        <h2 className="text-lg font-semibold">원고 만들기</h2>
        <p className="text-sm text-muted-foreground">
          {serverGeneration
            ? `Gemini는 최대 ${MAX_API}건, 내 AI는 최대 ${MAX_EXTERNAL}건까지 한 번에 만들 수 있습니다.`
            : `내 AI로 최대 ${MAX_EXTERNAL}건까지 한 번에 만들 수 있습니다.`}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-medium">{items.length}건 골랐어요</span>
          {serverGeneration && (
            <NativeSelect
              aria-label="만드는 방법"
              className="w-48"
              value={mode}
              onChange={(e) => {
                const next = e.target.value as "api" | "external";
                requestLeave(() => setMode(next));
              }}
            >
              <option value="api">Gemini로 만들기</option>
              <option value="external">내 AI로 만들기</option>
            </NativeSelect>
          )}
          {mode === "api" && (
            <Button
              disabled={items.length === 0 || items.length > limit || create.isPending}
              onClick={() => create.mutate()}
            >
              {create.isPending ? "요청하는 중…" : `${items.length}건 만들기`}
            </Button>
          )}
        </div>
        {items.length > limit && (
          <p role="alert" className="text-sm text-destructive">
            한 번에 {limit}건까지 만들 수 있어요. {items.length - limit}건을 빼 주세요.
          </p>
        )}
        {create.isError && (
          <p role="alert" className="text-sm text-destructive">
            {serverErrorText(create.error, "만들기를 시작하지 못했어요")}
          </p>
        )}
        {mode === "external" && items.length > 0 && items.length <= limit && (
          <AiDailyBatchExternal key={items.map(keyOf).join()} items={items} />
        )}
      </section>

      {progress.length > 0 && (
        <section aria-label="만드는 중인 글" className="space-y-2">
          <h2 className="text-sm font-semibold">만드는 중인 글</h2>
          <ul className="divide-y rounded-xl border bg-card">
            {progress.map((row) => {
              const badge = statusBadge(row, today);
              return (
                <li key={row.id} className="flex items-center gap-3 px-4 py-2 text-sm">
                  <Link href={`/hoondok/ai-daily/${row.id}`} className="flex-1 hover:underline">
                    {row.title ?? row.location_label}
                  </Link>
                  <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
