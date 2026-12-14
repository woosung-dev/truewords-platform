"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Sparkles } from "lucide-react";
import Link from "next/link";
import { aiSummaryListKey } from "../query-keys";
import { summariesAPI } from "./api";

/** 원문 뷰 머리 표지 — 지금 칸에 공개된 요약이 있으면 보인다.
 *  장은 요약 상세 링크 목록, 절은 한 줄 카드로 누르면 AI 설명 탭에서 그 요약을 연다(onOpen). */
export function SummaryMarks({
  items,
  scope = "장",
  onOpen,
}: {
  items: { id: string; title: string }[];
  scope?: "장" | "절";
  onOpen?: () => void;
}) {
  if (!items.length) return null;
  if (scope === "절" && onOpen)
    return (
      <nav className="sum-marks" aria-label="이 절의 AI 요약">
        <p className="sum-marks__lab">
          <Sparkles size={15} aria-hidden="true" />이 절의 AI 요약
        </p>
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              <button className="sum-mark" type="button" onClick={onOpen}>
                <span className="sum-sr">AI 설명 탭에서 요약 보기 </span>
                <span className="sum-mark__t">{item.title}</span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </nav>
    );
  return (
    <nav className="sum-marks" aria-label={`이 ${scope}의 AI 요약`}>
      <p className="sum-marks__lab">
        <Sparkles size={15} aria-hidden="true" />이 {scope}의 AI 요약 {items.length}개
      </p>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <Link className="sum-mark" href={`/summaries/${item.id}`}>
              <span className="sum-sr">AI 요약 </span>
              <span className="sum-mark__t">{item.title}</span>
              <ChevronRight size={16} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** 이 권의 공개 요약 목록. 원문 뷰가 장별 표지를 붙이는 데 쓴다. */
export function usePublishedSummaries(volume: string) {
  return useQuery({
    queryKey: aiSummaryListKey(volume),
    queryFn: ({ signal }) => summariesAPI.list(signal, volume),
    retry: false,
    staleTime: 5 * 60_000,
  });
}
