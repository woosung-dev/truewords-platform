// 원문 뷰 읽기 도구. 폰·태블릿은 하단 독(ReaderDock), ≥1024px 은 본문 칸 아래 도구줄(ReaderBar)가 같은 목록을 쓴다.
// "AI 요약"은 지금 장·절에 공개 요약이 있을 때만 끼운다(형광펜·노트·AI 요약·목차 순서).
import { Highlighter, Lightbulb, List, NotebookPen } from "lucide-react";

export type ReaderAction = "highlight" | "note" | "summary" | "toc";

const TOOLS = [
  { action: "highlight" as const, label: "형광펜", Icon: Highlighter },
  { action: "note" as const, label: "노트", Icon: NotebookPen },
  { action: "summary" as const, label: "AI 요약", Icon: Lightbulb },
  { action: "toc" as const, label: "목차", Icon: List },
];

export type ReaderTool = (typeof TOOLS)[number];

/** 보일 도구 목록. 요약이 없거나 아직 모르는(불러오는 중·실패) 칸은 AI 요약을 뺀다. */
export function readerTools(hasSummary: boolean): ReaderTool[] {
  return hasSummary ? TOOLS : TOOLS.filter((tool) => tool.action !== "summary");
}
