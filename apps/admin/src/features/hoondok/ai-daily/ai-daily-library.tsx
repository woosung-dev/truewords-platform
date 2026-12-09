"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { loadErrorMessage } from "@/features/hoondok/api-errors";
import { type AiDailyListItem, aiDailyAPI, statusBadge } from "./api";

type Scheduled = "" | "yes" | "no";

// [가정] "편성 있음" = 오늘 나가는 중이거나 앞으로 나갈 날이 있다. 지난 송출만 있으면 "없음".
const isScheduled = (row: AiDailyListItem, today: string) => !!row.next_aired || row.last_aired === today;

/** 만든 글 보관함 — 상태·편성 여부·편·장·제목으로 거른다. */
export function AiDailyLibrary({ today }: { today: string }) {
  const [status, setStatus] = useState("");
  const [scheduled, setScheduled] = useState<Scheduled>("");
  const [pyeon, setPyeon] = useState("");
  const [jang, setJang] = useState("");
  const [search, setSearch] = useState("");
  const list = useQuery({
    queryKey: ["ai-daily", "list"],
    queryFn: aiDailyAPI.list,
    // 생성 중인 행이 있으면 5초마다 상태를 다시 읽는다
    refetchInterval: (q) => (q.state.data?.some((row) => row.status === "generating") ? 5000 : false),
  });
  const toc = useQuery({ queryKey: ["ai-daily", "toc"], queryFn: aiDailyAPI.toc, staleTime: Infinity });
  const bySlug = new Map((toc.data ?? []).map((row) => [row.slug, row]));
  const pyeons = new Map((toc.data ?? []).map((row) => [row.pyeon_no, row.pyeon_title]));
  const jangs = new Map(
    (toc.data ?? []).filter((row) => `${row.pyeon_no}` === pyeon).map((row) => [row.jang_no, row.jang_title]),
  );

  const term = search.trim();
  const rows = (list.data ?? []).filter((row) => {
    const place = bySlug.get(row.toc_slug);
    return (
      (!status || row.status === status) &&
      (!scheduled || isScheduled(row, today) === (scheduled === "yes")) &&
      (!pyeon || `${place?.pyeon_no}` === pyeon) &&
      (!jang || `${place?.jang_no}` === jang) &&
      (!term || (row.title ?? "").includes(term))
    );
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <NativeSelect aria-label="상태" className="w-32" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">모든 상태</option>
          <option value="ready">준비됨</option>
          <option value="generating">생성 중</option>
          <option value="failed">실패</option>
        </NativeSelect>
        <NativeSelect
          aria-label="편성"
          className="w-32"
          value={scheduled}
          onChange={(e) => setScheduled(e.target.value as Scheduled)}
        >
          <option value="">편성 전체</option>
          <option value="yes">편성 있음</option>
          <option value="no">편성 없음</option>
        </NativeSelect>
        <NativeSelect
          aria-label="편"
          className="w-48"
          value={pyeon}
          onChange={(e) => {
            setPyeon(e.target.value);
            setJang("");
          }}
        >
          <option value="">모든 편</option>
          {Array.from(pyeons, ([no, title]) => (
            <option key={no} value={no}>
              제{no}편 {title}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label="장"
          className="w-48"
          value={jang}
          disabled={!pyeon}
          onChange={(e) => setJang(e.target.value)}
        >
          <option value="">모든 장</option>
          {Array.from(jangs, ([no, title]) => (
            <option key={no} value={no}>
              제{no}장 {title}
            </option>
          ))}
        </NativeSelect>
        <Input
          aria-label="제목으로 찾기"
          placeholder="제목으로 찾기"
          className="w-56"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {list.isPending && <p role="status">목록을 불러오고 있어요.</p>}
      {list.isError && (
        <div role="alert" className="space-y-3">
          <p>{loadErrorMessage(list.error, "목록을 불러오지 못했어요")}</p>
          <Button variant="outline" onClick={() => void list.refetch()}>
            다시 불러오기
          </Button>
        </div>
      )}
      {list.isSuccess && rows.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {list.data.length === 0 ? "아직 만든 콘텐츠가 없어요." : "조건에 맞는 콘텐츠가 없어요."}
        </p>
      )}
      {rows.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>제목</TableHead>
              <TableHead>위치</TableHead>
              <TableHead>상태</TableHead>
              <TableHead className="text-right">나간 횟수</TableHead>
              <TableHead>마지막</TableHead>
              <TableHead>다음</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const badge = statusBadge(row, today);
              return (
                <TableRow key={row.id}>
                  <TableCell>
                    <Link href={`/hoondok/ai-daily/${row.id}`} className="font-medium hover:underline">
                      {row.title ?? "(제목 없음)"}
                    </Link>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{row.location_label}</TableCell>
                  <TableCell>
                    <span className="flex flex-wrap gap-1">
                      <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
                      {row.status === "ready" && !row.quote_ok && (
                        <StatusBadge tone="danger">오늘의 문장 원문 불일치</StatusBadge>
                      )}
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{row.air_count ?? 0}</TableCell>
                  <TableCell className="tabular-nums">{row.last_aired ?? "—"}</TableCell>
                  <TableCell className="tabular-nums">{row.next_aired ?? "—"}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
