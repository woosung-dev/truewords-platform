"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { loadErrorMessage } from "@/features/hoondok/api-errors";
import { ApiError } from "@/lib/api";
import { AiDailyExternal } from "./ai-daily-external";
import { type AiDailyTocItem, aiDailyAPI, isSubtitle } from "./api";

const MAX_PARAGRAPHS = 10; // 서버 한도와 같다
const DEFAULT_TO = 3;

function uniqueBy<T>(rows: AiDailyTocItem[], key: (row: AiDailyTocItem) => number, pick: (row: AiDailyTocItem) => T) {
  const seen = new Map<number, T>();
  for (const row of rows) if (!seen.has(key(row))) seen.set(key(row), pick(row));
  return Array.from(seen);
}

function errorText(err: unknown, fallback: string): string {
  // 서버 문구(원문 추출 실패·범위 오류)를 그대로 보여 준다
  if (err instanceof ApiError && err.status !== 401 && err.status !== 403) return err.message;
  return loadErrorMessage(err, fallback);
}

export function AiDailyNew() {
  const router = useRouter();
  const toc = useQuery({ queryKey: ["ai-daily", "toc"], queryFn: aiDailyAPI.toc, staleTime: Infinity });
  const rows = toc.data ?? [];
  const [pyeon, setPyeon] = useState<number | null>(null);
  const [jang, setJang] = useState<number | null>(null);
  const [slug, setSlug] = useState("");
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(DEFAULT_TO);
  const [external, setExternal] = useState(false);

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
    onSuccess: (item) => router.push(`/hoondok/ai-daily/${item.id}`),
  });

  function chooseJeol(next: string) {
    setSlug(next);
    const size = rows.find((row) => row.slug === next)?.paragraph_count ?? DEFAULT_TO;
    setFrom(1);
    setTo(Math.min(DEFAULT_TO, size));
  }

  return (
    <div className="page-wide max-w-3xl space-y-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight">새 AI 훈독 콘텐츠</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          천성경의 편·장·절과 말씀 범위를 고르면 AI가 훈독 4단계 글을 만들어요. Gemini로 만들면 1–2분쯤 걸리고, 내 AI로
          만들면 프롬프트를 복사해 쓰는 AI 앱에서 만든 결과를 붙여넣거나 JSON 파일로 올려 검토한 뒤 등록해요.
        </p>
      </header>
      {toc.isPending && <p role="status">목차를 불러오고 있어요.</p>}
      {toc.isError && <p role="alert">{loadErrorMessage(toc.error, "목차를 불러오지 못했어요")}</p>}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="ai-daily-pyeon">편</Label>
          <NativeSelect
            id="ai-daily-pyeon"
            value={pyeon ?? ""}
            onChange={(e) => {
              setPyeon(e.target.value ? Number(e.target.value) : null);
              setJang(null);
              setSlug("");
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
              setJang(e.target.value ? Number(e.target.value) : null);
              setSlug("");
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
            onChange={(e) => chooseJeol(e.target.value)}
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
            onChange={(e) => setFrom(Number(e.target.value))}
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
            onChange={(e) => setTo(Number(e.target.value))}
          />
        </div>
        <Button disabled={!ready || !preview.isSuccess || create.isPending} onClick={() => create.mutate()}>
          {create.isPending ? "요청하는 중…" : "Gemini로 만들기"}
        </Button>
        <Button
          variant={external ? "secondary" : "outline"}
          aria-pressed={external}
          disabled={!ready || !preview.isSuccess}
          onClick={() => setExternal((open) => !open)}
        >
          내 AI로 만들기
        </Button>
      </div>
      {rangeError && (
        <p role="alert" className="text-sm text-destructive">
          {rangeError}
        </p>
      )}
      {create.isError && (
        <p role="alert" className="text-sm text-destructive">
          {errorText(create.error, "만들기 요청에 실패했어요. 잠시 뒤 다시 시도해 주세요")}
        </p>
      )}
      {ready && (
        <section aria-label="원문 미리보기" className="space-y-3 rounded-xl border bg-card p-4">
          <h2 className="text-sm font-semibold">원문 미리보기</h2>
          {preview.isPending && <p role="status">원문을 찾고 있어요.</p>}
          {preview.isError && (
            <p role="alert" className="text-sm text-destructive">
              {errorText(preview.error, "원문을 불러오지 못했어요")}
            </p>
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
      {/* 범위가 바뀌면 새로 그려 옛 범위의 붙여넣은 결과가 새 범위로 들어가지 않게 한다 */}
      {external && ready && preview.isSuccess && (
        <AiDailyExternal key={`${slug}:${from}:${to}`} slug={slug} from={from} to={to} />
      )}
    </div>
  );
}
