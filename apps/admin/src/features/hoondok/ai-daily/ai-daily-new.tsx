"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AdminPageHeader } from "@/components/admin-page-header";
import { useLeaveGuard } from "@/components/leave-guard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { loadErrorMessage } from "@/features/hoondok/api-errors";
import { AiDailyExternal } from "./ai-daily-external";
import { type AiDailyTocItem, aiDailyAPI, isSubtitle, serverErrorText } from "./api";
import { serverGenerationEnabled } from "./flags";
import { tocQuery } from "./queries";

const MAX_PARAGRAPHS = 10; // 서버 한도와 같다
const DEFAULT_TO = 3;

function uniqueBy<T>(rows: AiDailyTocItem[], key: (row: AiDailyTocItem) => number, pick: (row: AiDailyTocItem) => T) {
  const seen = new Map<number, T>();
  for (const row of rows) if (!seen.has(key(row))) seen.set(key(row), pick(row));
  return Array.from(seen);
}

export function AiDailyNew() {
  const router = useRouter();
  // 붙여넣은 글은 AiDailyExternal 이 알린다. 범위를 바꾸거나 닫으면 그 글이 사라지므로 먼저 묻는다
  const { requestLeave, leave } = useLeaveGuard();
  const toc = useQuery(tocQuery);
  const rows = toc.data ?? [];
  const [pyeon, setPyeon] = useState<number | null>(null);
  const [jang, setJang] = useState<number | null>(null);
  const [slug, setSlug] = useState("");
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(DEFAULT_TO);
  const [external, setExternal] = useState(false);
  // 서버 생성(Gemini)은 플래그로 켤 때만 보인다
  const serverGeneration = serverGenerationEnabled();

  const jangs = rows.filter((row) => row.pyeon_no === pyeon);
  const jeols = jangs.filter((row) => row.jang_no === jang);
  const entry = rows.find((row) => row.slug === slug);
  const count = entry?.paragraph_count ?? 0;
  const rangeError = !entry
    ? null
    : from < 1 || to < from || to > count
      ? `말씀 번호는 1–${count} 안에서 시작 ≤ 끝으로 골라 주세요`
      : to - from + 1 > MAX_PARAGRAPHS
        ? `한 번에 말씀 ${MAX_PARAGRAPHS}개까지 만들 수 있어요`
        : null;
  const ready = !!entry && rangeError === null;

  const preview = useQuery({
    queryKey: ["ai-daily", "preview", slug, from, to],
    queryFn: () => aiDailyAPI.preview(slug, from, to),
    enabled: ready,
    retry: false,
  });
  const create = useMutation({
    mutationFn: () => aiDailyAPI.create({ slug, from, to }),
    onSuccess: (item) => leave(() => router.push(`/hoondok/ai-daily/${item.id}`)),
  });

  function chooseJeol(next: string) {
    setSlug(next);
    const size = rows.find((row) => row.slug === next)?.paragraph_count ?? DEFAULT_TO;
    setFrom(1);
    setTo(Math.min(DEFAULT_TO, size));
  }

  return (
    <div className="page-form space-y-5">
      <AdminPageHeader
        title="새 AI 훈독 콘텐츠"
        description="천성경에서 본문으로 쓸 말씀을 고르고 원문을 확인하세요."
      />
      <section aria-labelledby="source-range-title" className="space-y-4 rounded-lg border bg-card p-4 sm:p-5">
        <h2 id="source-range-title" className="text-lg font-semibold">
          말씀 범위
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
        {toc.isSuccess && !rows.length && (
          <p className="text-sm text-muted-foreground">선택할 수 있는 천성경 목차가 없습니다.</p>
        )}
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="ai-daily-pyeon">편</Label>
            <NativeSelect
              id="ai-daily-pyeon"
              value={pyeon ?? ""}
              onChange={(e) => {
                const next = e.target.value ? Number(e.target.value) : null;
                requestLeave(() => {
                  setPyeon(next);
                  setJang(null);
                  setSlug("");
                });
              }}
            >
              <option value="">편 고르기</option>
              {uniqueBy(
                rows,
                (r) => r.pyeon_no,
                (r) => r.pyeon_title,
              ).map(([no, title]) => (
                <option key={no} value={no}>
                  제{no}편 {title}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ai-daily-jang">장</Label>
            <NativeSelect
              id="ai-daily-jang"
              value={jang ?? ""}
              disabled={pyeon === null}
              onChange={(e) => {
                const next = e.target.value ? Number(e.target.value) : null;
                requestLeave(() => {
                  setJang(next);
                  setSlug("");
                });
              }}
            >
              <option value="">장 고르기</option>
              {uniqueBy(
                jangs,
                (r) => r.jang_no,
                (r) => r.jang_title,
              ).map(([no, title]) => (
                <option key={no} value={no}>
                  제{no}장 {title}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ai-daily-jeol">절</Label>
            <NativeSelect
              id="ai-daily-jeol"
              value={slug}
              disabled={jang === null}
              onChange={(e) => {
                const next = e.target.value;
                requestLeave(() => chooseJeol(next));
              }}
            >
              <option value="">절 고르기</option>
              {jeols.map((row) => (
                <option key={row.slug} value={row.slug}>
                  {row.jeol_no}절 {row.jeol_title} (말씀 {row.paragraph_count}개)
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="ai-daily-from">시작 말씀</Label>
            <Input
              id="ai-daily-from"
              type="number"
              min={1}
              max={count || undefined}
              className="w-24"
              value={from}
              disabled={!entry}
              onChange={(e) => {
                const next = Number(e.target.value);
                if (next !== from) requestLeave(() => setFrom(next));
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ai-daily-to">끝 말씀</Label>
            <Input
              id="ai-daily-to"
              type="number"
              min={1}
              max={count || undefined}
              className="w-24"
              value={to}
              disabled={!entry}
              onChange={(e) => {
                const next = Number(e.target.value);
                if (next !== to) requestLeave(() => setTo(next));
              }}
            />
          </div>
        </div>
        {rangeError && (
          <p role="alert" className="text-sm text-destructive">
            {rangeError}
          </p>
        )}
      </section>
      {create.isError && (
        <p role="alert" className="text-sm text-destructive">
          {serverErrorText(create.error, "만들기 요청에 실패했어요. 잠시 뒤 다시 시도해 주세요")}
        </p>
      )}
      {ready && (
        <section aria-label="원문 미리보기" className="space-y-3 rounded-lg border bg-card p-4 sm:p-5">
          <h2 className="text-lg font-semibold">원문 미리보기</h2>
          {preview.isPending && <p role="status">원문을 찾고 있어요.</p>}
          {preview.isError && (
            <div role="alert" className="space-y-2 text-sm">
              <p>{serverErrorText(preview.error, "원문을 불러오지 못했어요")}</p>
              <Button variant="outline" size="sm" onClick={() => void preview.refetch()}>
                원문 다시 불러오기
              </Button>
            </div>
          )}
          {preview.data && (
            <>
              <p className="text-xs text-muted-foreground">{preview.data.location_label}</p>
              <div className="space-y-2 text-sm leading-relaxed">
                {preview.data.paragraphs.map((p) =>
                  isSubtitle(p) ? (
                    <p key={p} className="font-semibold text-muted-foreground">
                      {p}
                    </p>
                  ) : (
                    <p key={p}>{p}</p>
                  ),
                )}
              </div>
            </>
          )}
        </section>
      )}
      <section aria-labelledby="create-source-heading" className="space-y-3 rounded-lg border bg-card p-4 sm:p-5">
        <h2 id="create-source-heading" className="text-lg font-semibold">
          원고 만들기
        </h2>
        {serverGeneration && (
          <p className="text-sm leading-relaxed text-muted-foreground">
            Gemini로 만들면 약 1–2분이 걸립니다. 내 AI를 쓰면 생성한 JSON을 검토한 뒤 등록합니다.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            variant={serverGeneration ? (external ? "secondary" : "outline") : "default"}
            aria-pressed={external}
            disabled={!ready || !preview.isSuccess}
            onClick={() => requestLeave(() => setExternal((open) => !open))}
          >
            내 AI로 만들기
          </Button>
          {serverGeneration && (
            <Button
              variant="outline"
              disabled={!ready || !preview.isSuccess || create.isPending}
              onClick={() => requestLeave(() => create.mutate())}
            >
              {create.isPending ? "요청하는 중…" : "Gemini로 만들기"}
            </Button>
          )}
        </div>
      </section>
      {/* 범위가 바뀌면 새로 그려 옛 범위의 붙여넣은 결과가 새 범위로 들어가지 않게 한다 */}
      {external && ready && preview.isSuccess && (
        <AiDailyExternal
          key={`${slug}:${from}:${to}`}
          slug={slug}
          from={from}
          to={to}
          creating={create.isPending || create.isSuccess}
        />
      )}
    </div>
  );
}
