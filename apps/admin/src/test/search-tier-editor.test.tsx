import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import SearchTierEditor from "@/features/chatbot/components/search-tier-editor";
import WeightedSourceEditor from "@/features/chatbot/components/weighted-source-editor";
import type { SearchTier, WeightedSource } from "@/features/chatbot/types";

// useSearchableCategories 훅 mock
vi.mock("@/features/data-source/hooks", () => ({
  useSearchableCategories: () => ({
    data: [
      { key: "A", name: "말씀선집", color: "indigo", is_searchable: true },
      { key: "B", name: "어머니말씀", color: "violet", is_searchable: true },
      { key: "C", name: "원리강론", color: "blue", is_searchable: true },
    ],
    isLoading: false,
  }),
}));

describe("SearchTierEditor", () => {
  it("티어별 점수 임계값 입력과 슬라이더에 이름을 제공한다", () => {
    render(<SearchTierEditor tiers={[{ sources: ["A"], min_results: 3, score_threshold: 0.1 }]} onChange={vi.fn()} />);
    expect(screen.getByRole("spinbutton", { name: /점수 임계값/ })).toBeInTheDocument();
    expect(screen.getByLabelText("티어 1 점수 임계값", { selector: 'input[type="range"]' })).toBeInTheDocument();
  });

  // --- 빈 상태 ---

  it("빈 티어 배열일 때 빈 상태 메시지를 표시한다", () => {
    const onChange = vi.fn();
    render(<SearchTierEditor tiers={[]} onChange={onChange} />);

    expect(screen.getByText("검색 티어가 없습니다. 티어를 추가해주세요.")).toBeInTheDocument();
    expect(screen.getByText("티어 추가")).toBeInTheDocument();
  });

  it("빈 상태에서 '티어 추가' 클릭 시 기본 티어를 추가한다", () => {
    const onChange = vi.fn();
    render(<SearchTierEditor tiers={[]} onChange={onChange} />);

    fireEvent.click(screen.getByText("티어 추가"));

    expect(onChange).toHaveBeenCalledWith([{ sources: ["A"], min_results: 3, score_threshold: 0.1 }]);
  });

  // --- 티어 렌더링 ---

  it("티어 목록을 렌더링한다", () => {
    const tiers: SearchTier[] = [
      { sources: ["A"], min_results: 3, score_threshold: 0.75 },
      { sources: ["B", "C"], min_results: 2, score_threshold: 0.6 },
    ];
    const onChange = vi.fn();
    render(<SearchTierEditor tiers={tiers} onChange={onChange} />);

    expect(screen.getByText("Tier 1")).toBeInTheDocument();
    expect(screen.getByText("최우선")).toBeInTheDocument();
    expect(screen.getByText("Tier 2")).toBeInTheDocument();
  });

  it("데이터 소스 버튼을 한글 이름으로 표시한다", () => {
    const tiers: SearchTier[] = [{ sources: ["A"], min_results: 3, score_threshold: 0.75 }];
    const onChange = vi.fn();
    render(<SearchTierEditor tiers={tiers} onChange={onChange} />);

    // 한글 레이블로 표시
    expect(screen.getAllByText("말씀선집").length).toBeGreaterThan(0);
    expect(screen.getAllByText("어머니말씀").length).toBeGreaterThan(0);
    expect(screen.getAllByText("원리강론").length).toBeGreaterThan(0);
    expect(screen.getByText(/RRF fusion 점수 기준/)).toBeInTheDocument();
    expect(screen.getByText(/이 티어에서 최소 몇 개가 나와야 통과/)).toBeInTheDocument();
  });

  // --- 티어 추가 ---

  it("기존 티어가 있을 때 '티어 추가'로 티어를 추가한다", () => {
    const existing: SearchTier[] = [{ sources: ["A"], min_results: 3, score_threshold: 0.75 }];
    const onChange = vi.fn();
    render(<SearchTierEditor tiers={existing} onChange={onChange} />);

    const addButtons = screen.getAllByText("티어 추가");
    fireEvent.click(addButtons[addButtons.length - 1]);

    expect(onChange).toHaveBeenCalledWith([
      { sources: ["A"], min_results: 3, score_threshold: 0.75 },
      { sources: ["A"], min_results: 3, score_threshold: 0.1 },
    ]);
  });

  // --- 티어 삭제 ---

  it("삭제 버튼 클릭 시 해당 티어를 제거한다", () => {
    const tiers: SearchTier[] = [
      { sources: ["A"], min_results: 3, score_threshold: 0.75 },
      { sources: ["B"], min_results: 2, score_threshold: 0.6 },
    ];
    const onChange = vi.fn();
    render(<SearchTierEditor tiers={tiers} onChange={onChange} />);

    const deleteButtons = screen.getAllByTitle("삭제");
    fireEvent.click(deleteButtons[0]);

    expect(onChange).toHaveBeenCalledWith([{ sources: ["B"], min_results: 2, score_threshold: 0.6 }]);
  });

  // --- 티어 순서 변경 ---

  it("아래로 이동 버튼 클릭 시 순서를 변경한다", () => {
    const tiers: SearchTier[] = [
      { sources: ["A"], min_results: 3, score_threshold: 0.75 },
      { sources: ["B"], min_results: 2, score_threshold: 0.6 },
    ];
    const onChange = vi.fn();
    render(<SearchTierEditor tiers={tiers} onChange={onChange} />);

    const downButtons = screen.getAllByTitle("아래로 이동");
    fireEvent.click(downButtons[0]);

    expect(onChange).toHaveBeenCalledWith([
      { sources: ["B"], min_results: 2, score_threshold: 0.6 },
      { sources: ["A"], min_results: 3, score_threshold: 0.75 },
    ]);
  });

  it("첫 번째 티어의 위로 이동 버튼은 비활성화이다", () => {
    const tiers: SearchTier[] = [
      { sources: ["A"], min_results: 3, score_threshold: 0.75 },
      { sources: ["B"], min_results: 2, score_threshold: 0.6 },
    ];
    const onChange = vi.fn();
    render(<SearchTierEditor tiers={tiers} onChange={onChange} />);

    const upButtons = screen.getAllByTitle("위로 이동");
    expect(upButtons[0]).toBeDisabled();
  });

  it("마지막 티어의 아래로 이동 버튼은 비활성화이다", () => {
    const tiers: SearchTier[] = [
      { sources: ["A"], min_results: 3, score_threshold: 0.75 },
      { sources: ["B"], min_results: 2, score_threshold: 0.6 },
    ];
    const onChange = vi.fn();
    render(<SearchTierEditor tiers={tiers} onChange={onChange} />);

    const downButtons = screen.getAllByTitle("아래로 이동");
    expect(downButtons[1]).toBeDisabled();
  });

  // --- min_results 입력 ---

  it("min_results 값을 변경한다", () => {
    const tiers: SearchTier[] = [{ sources: ["A"], min_results: 3, score_threshold: 0.75 }];
    const onChange = vi.fn();
    render(<SearchTierEditor tiers={tiers} onChange={onChange} />);

    const input = screen.getByLabelText(/최소 결과 수/);
    fireEvent.change(input, { target: { value: "5" } });

    expect(onChange).toHaveBeenCalledWith([{ sources: ["A"], min_results: 5, score_threshold: 0.75 }]);
  });

  it("min_results가 1 미만이면 1로 클램프한다", () => {
    const tiers: SearchTier[] = [{ sources: ["A"], min_results: 3, score_threshold: 0.75 }];
    const onChange = vi.fn();
    render(<SearchTierEditor tiers={tiers} onChange={onChange} />);

    const input = screen.getByLabelText(/최소 결과 수/);
    fireEvent.change(input, { target: { value: "0" } });
    fireEvent.blur(input);

    expect(onChange).toHaveBeenCalledWith([{ sources: ["A"], min_results: 1, score_threshold: 0.75 }]);
  });

  it("min_results 는 빈칸을 거쳐 5 를 치면 5 가 된다", async () => {
    const onChange = vi.fn();
    function Harness() {
      const [tiers, setTiers] = useState<SearchTier[]>([{ sources: ["A"], min_results: 3, score_threshold: 0.75 }]);
      return (
        <SearchTierEditor
          tiers={tiers}
          onChange={(next) => {
            onChange(next);
            setTiers(next);
          }}
        />
      );
    }
    render(<Harness />);

    const input = screen.getByLabelText(/최소 결과 수/);
    await userEvent.type(input, "{Backspace}");
    expect(input).toHaveValue(null);
    expect(input).toBeInvalid(); // 빈칸인 채 Enter 로 옛 값을 저장하지 못한다
    expect(onChange).not.toHaveBeenCalled();

    await userEvent.type(input, "5");
    await userEvent.tab();
    expect(input).toHaveValue(5);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith([{ sources: ["A"], min_results: 5, score_threshold: 0.75 }]);
  });

  it("min_results 는 칸을 벗어날 때 범위를 맞추고, 그 뒤에는 바깥 값을 그대로 보여 준다", () => {
    const tier: SearchTier = { sources: ["A"], min_results: 3, score_threshold: 0.75 };
    const onChange = vi.fn();
    const { rerender } = render(<SearchTierEditor tiers={[tier]} onChange={onChange} />);
    const input = screen.getByLabelText(/최소 결과 수/);

    fireEvent.change(input, { target: { value: "50" } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledWith([{ ...tier, min_results: 20 }]);

    // 빈칸으로 벗어나면 원래 값으로 돌아간다
    onChange.mockClear();
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
    expect(input).toHaveValue(3);

    // 티어 이동·삭제로 같은 자리에 다른 티어가 와도 친 글자가 남지 않는다
    rerender(<SearchTierEditor tiers={[{ ...tier, min_results: 7 }]} onChange={onChange} />);
    expect(input).toHaveValue(7);
  });
});

describe("WeightedSourceEditor 접근성", () => {
  it("이름으로 소스를 선택하고 비중을 조정할 수 있다", () => {
    const onChange = vi.fn();
    render(<WeightedSourceEditor sources={[{ source: "A", weight: 1, score_threshold: 0.1 }]} onChange={onChange} />);
    expect(screen.getByRole("combobox", { name: "1번째 검색 소스" })).toHaveAttribute("data-value", "A");
    fireEvent.change(screen.getByRole("spinbutton", { name: "말씀선집 비중" }), { target: { value: "2" } });
    expect(onChange).toHaveBeenCalledWith([{ source: "A", weight: 2, score_threshold: 0.1 }]);
    expect(screen.getByRole("spinbutton", { name: "말씀선집 점수 임계값" })).toHaveValue(0.1);
    expect(screen.getByRole("button", { name: "말씀선집 소스 삭제" })).toBeDisabled();
  });

  it("비중은 빈칸을 거쳐 0.5 를 치면 0.5 가 된다", async () => {
    const onChange = vi.fn();
    function Harness() {
      const [sources, setSources] = useState<WeightedSource[]>([{ source: "A", weight: 1, score_threshold: 0.1 }]);
      return (
        <WeightedSourceEditor
          sources={sources}
          onChange={(next) => {
            onChange(next);
            setSources(next);
          }}
        />
      );
    }
    render(<Harness />);

    const input = screen.getByRole("spinbutton", { name: "말씀선집 비중" });
    await userEvent.type(input, "{Backspace}0.5");
    await userEvent.tab();
    expect(input).toHaveValue(0.5);
    expect(input).toBeRequired();
    expect(onChange).toHaveBeenLastCalledWith([{ source: "A", weight: 0.5, score_threshold: 0.1 }]);
  });
});
