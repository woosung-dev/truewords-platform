"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { StatusBadge } from "@/components/status-badge";
import { AdminPageHeader } from "@/components/admin-page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { summariesAPI, type SummaryTocItem, type SummaryWork } from "./api";
import { Field, message, normalizeStatus, STATUS, STATUS_TONE, STRONG_BADGE, type Status, statusClass } from "./shared";
import { MAX_EXTERNAL_UNITS, SummaryExternal } from "./summary-external";
import "./summaries.css";

const STATUS_ORDER: (Status | "none")[] = ["published", "review", "draft", "withdrawn", "none"];

// 경전별 목차 모양. 천성경·참부모경은 편 › 장 › 절, 평화경은 편 › 연설문(제4편 14 만 장까지), 창조원리는 장 › 절.
// top 은 1단계 이름(창조원리는 장 하나뿐이다).
const WORKS: Record<SummaryWork, { title: string; unit: string; count: string; here: string; top: string }> = {
  cheonseong: { title: "천성경", unit: "말씀", count: "절", here: "이 절", top: "편" },
  pyeonghwa: { title: "평화경", unit: "문단", count: "개", here: "이 연설문", top: "편" },
  chambumo: { title: "참부모경", unit: "말씀", count: "절", here: "이 절", top: "편" },
  changjo: { title: "창조원리", unit: "문단", count: "절", here: "이 절", top: "장" },
};
type TocGroup = { title: string; noun: string; rows: SummaryTocItem[] };

function groupToc(rows: SummaryTocItem[], work: SummaryWork) {
  const pyeons = new Map<number, { title: string; groups: Map<string, TocGroup> }>();
  for (const row of rows) {
    const pyeon = pyeons.get(row.pyeon_no) ?? { title: row.pyeon_title, groups: new Map() };
    // 천성경 절은 장으로, 평화경 장은 연설문으로 묶는다. 장이 없는 평화경 연설문은 한 묶음이다.
    const [key, title, noun] =
      row.jang_no != null
        ? [`jang-${row.jang_no}`, `제${row.jang_no}장 ${row.jang_title ?? ""}`, "절"]
        : row.chapter_no != null
          ? [`item-${row.item_no}`, `${row.item_no}. ${row.item_title ?? ""}`, "장"]
          : work === "changjo"
            ? ["sections", "절", "절"]
            : ["speeches", "연설문", "편"];
    const group = pyeon.groups.get(key) ?? { title, noun, rows: [] };
    group.rows.push(row);
    pyeon.groups.set(key, group);
    pyeons.set(row.pyeon_no, pyeon);
  }
  return pyeons;
}

function rowTitle(row: SummaryTocItem, work: SummaryWork): ReactNode {
  if (work === "changjo") return `제${row.item_no}절 ${row.item_title ?? ""}`;
  if (row.jeol_no != null) return `${row.jeol_no}절 ${row.jeol_title ?? ""}`;
  if (row.chapter_no != null) return `${row.chapter_no}장 ${row.chapter_title ?? ""}`;
  return (
    <>
      {row.item_no}. {row.item_title}
      {row.toc_date && <span className="ml-1 font-normal text-muted-foreground">({row.toc_date})</span>}
    </>
  );
}

// 체크박스 읽기 이름 — slug 대신 화면에 보이는 제목(예: "1절 하나님의 실존")
function rowLabel(row: SummaryTocItem, work: SummaryWork): string {
  if (work === "changjo") return `제${row.item_no}절 ${row.item_title ?? ""}`.trim();
  if (row.jeol_no != null) return `${row.jeol_no}절 ${row.jeol_title ?? ""}`.trim();
  if (row.chapter_no != null) return `${row.chapter_no}장 ${row.chapter_title ?? ""}`.trim();
  return `${row.item_no}. ${row.item_title ?? ""}`.trim();
}

export function SummaryList() {
  const [work, setWork] = useState<SummaryWork>("cheonseong");
  const meta = WORKS[work];
  const query = useQuery({ queryKey: ["summary-admin", "toc", work], queryFn: () => summariesAPI.toc(work) });
  const [status, setStatus] = useState("");
  const [pyeon, setPyeon] = useState("");
  const [missing, setMissing] = useState("");
  // 외부 AI 프롬프트로 내보낼 단위(경전이 달라도 된다)
  const [picked, setPicked] = useState<SummaryTocItem[]>([]);
  function togglePick(row: SummaryTocItem) {
    setPicked((current) =>
      current.some((item) => item.slug === row.slug)
        ? current.filter((item) => item.slug !== row.slug)
        : current.length >= MAX_EXTERNAL_UNITS
          ? current
          : [...current, row],
    );
  }
  const all = query.data ?? [];
  const pyeonOptions = Array.from(groupToc(all, work), ([no, item]) => ({ no, title: item.title }));
  const rows = all.filter(
    (row) => (!status || normalizeStatus(row.status) === status) && (!pyeon || row.pyeon_no === Number(pyeon)),
  );
  const counts = all.reduce<Record<string, number>>((acc, row) => {
    const key = normalizeStatus(row.status);
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});
  function changeWork(next: SummaryWork) {
    // 편 번호는 경전마다 다르다 — 거르기를 비운다
    setWork(next);
    setPyeon("");
    setMissing("");
  }
  return (
    <div className="page-wide space-y-6">
      <AdminPageHeader
        title="말씀 AI 요약"
        description="절마다 붙는 요약이에요. 공개하면 말씀 읽기 화면과 AI 요약 목록에 보여요."
        actions={
          <Link href="/hoondok/summaries/new" className={buttonVariants({ variant: "outline" })}>
            직접 쓰기
          </Link>
        }
      />
      <div className="min-w-0 rounded-lg border bg-card">
        <div className="flex flex-wrap items-end justify-between gap-3 px-4 py-3">
          <fieldset aria-label="경전" className="flex flex-wrap gap-1 self-center rounded-md bg-muted p-1">
            {(Object.keys(WORKS) as SummaryWork[]).map((key) => (
              <Button
                key={key}
                size="sm"
                className={work === key ? "bg-card shadow-xs" : undefined}
                variant="ghost"
                aria-pressed={work === key}
                onClick={() => changeWork(key)}
              >
                {WORKS[key].title}
              </Button>
            ))}
          </fieldset>
          <div className="flex max-w-full flex-wrap items-end gap-3">
            <Field label="상태">
              <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">전체 상태</option>
                {(Object.keys(STATUS) as (keyof typeof STATUS)[]).map((key) => (
                  <option key={key} value={key}>
                    {STATUS[key]} ({counts[key] ?? 0})
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label={meta.top}>
              <NativeSelect value={pyeon} onChange={(e) => setPyeon(e.target.value)}>
                <option value="">전체 {meta.top}</option>
                {pyeonOptions.map((item) => (
                  <option key={item.no} value={item.no}>
                    제{item.no}
                    {meta.top} {item.title}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <p className="pb-2 text-sm text-muted-foreground" aria-live="polite">
              {query.isSuccess ? `${rows.length}${meta.count} 표시` : "—"}
            </p>
          </div>
        </div>
        {all.length > 0 && (
          <dl className="flex flex-wrap gap-x-5 gap-y-2 border-t px-4 py-3 text-sm" aria-label="상태별 개수">
            {STATUS_ORDER.map((key) => (
              <div key={key} className="flex items-center gap-2">
                <dt>
                  <StatusBadge tone={STATUS_TONE[key]} className={statusClass(key)}>
                    {STATUS[key]}
                  </StatusBadge>
                </dt>
                <dd className="font-medium tabular-nums">{counts[key] ?? 0}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <SummaryExternal selected={picked} onClear={() => setPicked([])} />
      {query.isSuccess && rows.length === 0 && (
        <div className="space-y-3 rounded-lg border bg-card p-6 text-sm">
          <p>{all.length ? "조건에 맞는 요약이 없습니다." : "이 경전에 등록된 목차가 없습니다."}</p>
          {(status || pyeon) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setStatus("");
                setPyeon("");
              }}
            >
              필터 초기화
            </Button>
          )}
        </div>
      )}
      {query.isPending && <p role="status">발행 목록을 불러오고 있어요.</p>}
      {query.isError && (
        <div role="alert" className="space-y-3">
          <p>{message(query.error)}</p>
          <Button variant="outline" onClick={() => void query.refetch()}>
            다시 불러오기
          </Button>
        </div>
      )}
      {Array.from(groupToc(rows, work), ([pyeonNo, pyeonItem]) => (
        <section key={pyeonNo} className="space-y-3" aria-label={`제${pyeonNo}${meta.top} ${pyeonItem.title}`}>
          <h2 className="text-lg font-semibold">
            제{pyeonNo}
            {meta.top} {pyeonItem.title}
          </h2>
          {Array.from(pyeonItem.groups, ([groupKey, group]) => (
            <div key={groupKey} className="overflow-hidden rounded-xl border bg-card">
              <div className="flex items-center justify-between gap-3 border-b bg-muted/40 px-4 py-2">
                <h3 className="text-sm font-medium">{group.title}</h3>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  공개 {group.rows.filter((row) => normalizeStatus(row.status) === "published").length} /{" "}
                  {group.rows.length}
                  {group.noun}
                </span>
              </div>
              <ul className="divide-y">
                {group.rows.map((row) => {
                  const rowStatus = normalizeStatus(row.status);
                  const inner = (
                    <>
                      <span className="min-w-0 basis-full sm:basis-auto sm:flex-1">
                        <span className="font-medium">{rowTitle(row, work)}</span>
                        <span className="ml-2 whitespace-nowrap text-xs text-muted-foreground">
                          {meta.unit} {row.paragraph_count}개
                        </span>
                      </span>
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
                        <StatusBadge tone={STATUS_TONE[rowStatus]} className={statusClass(rowStatus)}>
                          {STATUS[rowStatus]}
                        </StatusBadge>
                        {row.published && rowStatus !== "published" && (
                          <StatusBadge tone="neutral" className={STRONG_BADGE}>
                            공개 중
                          </StatusBadge>
                        )}
                        {row.unit_id && <span>그림 {row.image_count}장</span>}
                        {row.text_score != null && <span>점수 {row.text_score}</span>}
                        {row.updated_at && <span>{new Date(row.updated_at).toLocaleDateString("ko-KR")}</span>}
                      </span>
                    </>
                  );
                  return (
                    <li key={row.slug} className="flex items-start">
                      <label className="flex min-h-11 shrink-0 items-center pl-4">
                        <input
                          type="checkbox"
                          className="size-4"
                          aria-label={`${rowLabel(row, work)} 프롬프트에 넣기`}
                          checked={picked.some((item) => item.slug === row.slug)}
                          disabled={
                            !picked.some((item) => item.slug === row.slug) && picked.length >= MAX_EXTERNAL_UNITS
                          }
                          onChange={() => togglePick(row)}
                        />
                      </label>
                      <div className="min-w-0 flex-1">
                        {row.unit_id ? (
                          <Link
                            href={`/hoondok/summaries/${row.unit_id}/edit`}
                            className="flex min-h-11 flex-wrap items-center gap-3 px-4 py-3 hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-ring"
                          >
                            {inner}
                          </Link>
                        ) : (
                          <button
                            type="button"
                            className="flex min-h-11 w-full flex-wrap items-center gap-3 px-4 py-3 text-left hover:bg-muted/40"
                            aria-describedby={missing === row.slug ? `missing-${row.slug}` : undefined}
                            onClick={() => setMissing(row.slug)}
                          >
                            {inner}
                          </button>
                        )}
                        {missing === row.slug && (
                          <p
                            id={`missing-${row.slug}`}
                            role="status"
                            className="px-4 pb-3 text-sm text-muted-foreground"
                          >
                            콘텐츠 없음: {meta.here}의 AI 요약을 아직 가져오지 않았어요. 왼쪽 칸을 골라 내 AI로 만들어
                            보세요.
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
