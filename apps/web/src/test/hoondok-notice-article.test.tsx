import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { NoticeDetail } from "@/features/hoondok/notices/api";
import { NoticeArticle } from "@/features/hoondok/notices/components/notice-article";
import { formatNoticeDate, noticeParagraphs } from "@/features/hoondok/notices/format";

// 공지 상세 (API-HD-079) — 블로그 글 모양: 분류·제목·날짜, 문단 본문, 목록 보기·이전글·다음글.

const BASE: NoticeDetail = {
  id: "n2",
  title: "새해 첫 주 점검 안내",
  category: { id: "c1", name: "점검" },
  pinned: false,
  published_at: "2026-12-27T16:30:00Z", // KST 12월 28일 01:30
  body: "첫 문단 첫 줄\n첫 문단 둘째 줄\n\n\n둘째 문단",
  prev: { id: "n1", title: "지난 공지" },
  next: { id: "n3", title: "다음 공지" },
};

describe("공지 상세", () => {
  it("날짜는 KST YYYY.MM.DD, 본문은 빈 줄로 문단을 나누고 한 줄바꿈은 남긴다", () => {
    expect(formatNoticeDate(BASE.published_at)).toBe("2026.12.28");
    expect(formatNoticeDate("2026-12-27T16:30:00")).toBe("2026.12.28"); // 오프셋 없는 서버 시각은 UTC
    expect(noticeParagraphs(BASE.body)).toEqual(["첫 문단 첫 줄\n첫 문단 둘째 줄", "둘째 문단"]);
    expect(noticeParagraphs("  \n\n ")).toEqual([]);
  });

  it("분류·제목·날짜·본문과 목록 보기·이전글·다음글 링크를 그린다", () => {
    render(<NoticeArticle notice={BASE} />);
    expect(screen.getByRole("heading", { name: "새해 첫 주 점검 안내" })).toBeInTheDocument();
    expect(screen.getByText("점검")).toBeInTheDocument();
    expect(screen.getByText("2026.12.28")).toBeInTheDocument();
    expect(screen.getByText("둘째 문단").tagName).toBe("P");
    expect(screen.getByRole("link", { name: "목록 보기" })).toHaveAttribute("href", "/notifications?tab=notices");
    expect(screen.getByRole("link", { name: /이전글/ })).toHaveAttribute("href", "/notices/n1");
    expect(screen.getByRole("link", { name: /이전글/ })).toHaveTextContent("지난 공지");
    expect(screen.getByRole("link", { name: /다음글/ })).toHaveAttribute("href", "/notices/n3");
    // 행사 글이라도 따로 버튼을 두지 않는다
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("이전글·다음글이 없으면 그 줄을 숨기고, 분류가 없으면 분류 줄도 없다", () => {
    render(<NoticeArticle notice={{ ...BASE, category: null, prev: null, next: null }} />);
    expect(screen.queryByRole("link", { name: /이전글|다음글/ })).toBeNull();
    expect(screen.queryByText("점검")).toBeNull();
    expect(screen.getByRole("link", { name: "목록 보기" })).toBeInTheDocument();
  });
});
