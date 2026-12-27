import { fireEvent, render, screen, within } from "@testing-library/react";
import type { HighlightItem, MeditateNote } from "@truewords/api-client-ts/types";
import { describe, expect, it, vi } from "vitest";
import { chapterMeditateNotes } from "@/features/hoondok/library/chapter-notes";
import { HighlightNotes } from "@/features/hoondok/library/components/highlight-notes";

const VOLUME = "천성경.docx";

function meditate(overrides: Partial<MeditateNote> & Pick<MeditateNote, "id" | "summary_id">): MeditateNote {
  return {
    question_index: 0,
    question: `${overrides.id} 질문`,
    text: `${overrides.id} 답`,
    note_date: "2026-09-28",
    volume: VOLUME,
    section_position: 2,
    created_at: "",
    updated_at: "",
    ...overrides,
  };
}

function highlight(id: string, start: number): HighlightItem {
  return {
    id,
    chunk_id: `c${start}`,
    volume: VOLUME,
    start_chunk_index: start,
    start_offset: 0,
    end_chunk_index: start,
    end_offset: 8,
    quote: `단락 ${start + 1} 고른 구절`,
    color: 1,
    note: null,
    created_at: "2026-09-28T01:00:00Z",
    updated_at: "2026-09-28T01:00:00Z",
    work_title: "천성경",
    label: "천성경",
    readable: true,
  };
}

describe("읽기 노트 탭 묵상 답", () => {
  it("요약이 여럿인 장에서 그 장 요약의 답만, 요약 순서·질문 순서로 고르고 빈 답은 뺀다", () => {
    const notes = [
      meditate({ id: "b-2", summary_id: "b", question_index: 1 }),
      meditate({ id: "other", summary_id: "z" }),
      meditate({ id: "b-1", summary_id: "b", question_index: 0 }),
      meditate({ id: "a-1", summary_id: "a" }),
      meditate({ id: "blank", summary_id: "a", question_index: 1, text: "  " }),
    ];
    const picked = chapterMeditateNotes(notes, [
      { id: "a", title: "첫 요약" },
      { id: "b", title: "둘째 요약" },
    ]);
    expect(picked.map((item) => [item.note.id, item.summaryTitle])).toEqual([
      ["a-1", "첫 요약"],
      ["b-1", "둘째 요약"],
      ["b-2", "둘째 요약"],
    ]);
  });

  it("묵상 답을 맨 위에 두고, 그 아래 형광펜을 본문 순서로 보인다", () => {
    const med = chapterMeditateNotes([meditate({ id: "a-1", summary_id: "a" })], [{ id: "a", title: "첫 요약" }]);
    render(
      <HighlightNotes
        volume={VOLUME}
        bookmarks={[]}
        items={[highlight("late", 11), highlight("early", 2)]}
        meditate={med}
        isLoggedIn
        returnTo="/words"
        onOpen={() => {}}
      />,
    );
    const headings = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(["이 장의 묵상 1개", "형광펜·노트 2개"]);
    const medList = screen.getByRole("region", { name: "이 장의 묵상 1개" });
    expect(within(medList).getByText("a-1 질문")).toBeInTheDocument();
    expect(within(medList).getByText("a-1 답")).toBeInTheDocument();
    expect(within(medList).getByText(/첫 요약 묵상/)).toBeInTheDocument();
    const quotes = within(screen.getByRole("region", { name: "형광펜·노트 2개" }))
      .getAllByRole("link")
      .map((link) => link.querySelector(".rd-notes__quote")?.textContent);
    expect(quotes).toEqual(["단락 3 고른 구절", "단락 12 고른 구절"]);
  });

  it("형광펜이 없어도 묵상 답이 있으면 빈 안내 대신 묵상을 보인다", () => {
    const med = chapterMeditateNotes([meditate({ id: "a-1", summary_id: "a" })], [{ id: "a", title: "첫 요약" }]);
    render(
      <HighlightNotes
        volume={VOLUME}
        bookmarks={[]}
        items={[]}
        meditate={med}
        scope="절"
        isLoggedIn
        returnTo="/words"
        onOpen={() => {}}
      />,
    );
    expect(screen.getByRole("heading", { name: "이 절의 묵상 1개" })).toBeInTheDocument();
    expect(screen.queryByText("이 권에 남긴 형광펜·노트가 아직 없어요")).toBeNull();
  });

  it("묵상을 불러오지 못하면 빈 안내 대신 실패와 다시 시도를 보이고, 형광펜은 그대로 보인다", () => {
    const retry = vi.fn();
    const view = render(
      <HighlightNotes
        volume={VOLUME}
        bookmarks={[]}
        items={[]}
        onRetryMeditate={retry}
        isLoggedIn
        returnTo="/words"
        onOpen={() => {}}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("묵상을 불러오지 못했어요.");
    expect(screen.queryByText("이 권에 남긴 형광펜·노트가 아직 없어요")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(retry).toHaveBeenCalledTimes(1);

    view.rerender(
      <HighlightNotes
        volume={VOLUME}
        bookmarks={[]}
        items={[highlight("early", 2)]}
        onRetryMeditate={retry}
        isLoggedIn
        returnTo="/words"
        onOpen={() => {}}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("묵상을 불러오지 못했어요.");
    expect(screen.getByRole("heading", { name: "형광펜·노트 1개" })).toBeInTheDocument();
  });
});
