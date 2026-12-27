// 원문 읽기 설정: 저장 값 검증(깨진 값은 기본값), 저장 안 됨 표시·저장, 로그아웃 정리에서 남는 키.
import { fireEvent, render, renderHook, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ReaderSettingsActions,
  ReaderSettingsBody,
  ReaderUnsavedMark,
} from "@/features/hoondok/library/components/reader-settings-panel";
import {
  DEFAULT_READER_PREFS,
  READER_PREFS_KEY,
  readerStyle,
  toReaderPrefs,
} from "@/features/hoondok/library/reader-prefs";
import { useReaderSettings } from "@/features/hoondok/library/use-reader-settings";
import { clearHoondokStorage } from "@/features/identity/clear-hoondok-storage";

beforeEach(() => {
  window.localStorage.clear();
});

describe("toReaderPrefs", () => {
  it("모르는 모양이면 전부 기본값이다", () => {
    expect(toReaderPrefs(null)).toEqual(DEFAULT_READER_PREFS);
    expect(toReaderPrefs("serif")).toEqual(DEFAULT_READER_PREFS);
    expect(toReaderPrefs([1, 2])).toEqual(DEFAULT_READER_PREFS);
  });

  it("깨진 칸만 기본값으로 돌리고 맞는 칸은 남긴다", () => {
    expect(toReaderPrefs({ font: "serif", align: "comic", size: 99, lh: 1.5, pg: "2" })).toEqual({
      ...DEFAULT_READER_PREFS,
      font: "serif",
    });
    expect(toReaderPrefs({ font: "sans", align: "justify", size: 6, lh: -3, pg: 3 })).toEqual({
      font: "sans",
      align: "justify",
      size: 6,
      lh: -3,
      pg: 3,
    });
  });

  it("정렬 기본값은 왼쪽이다(결정 12)", () => {
    expect(toReaderPrefs(null).align).toBe("left");
  });

  it("기본은 명조 18px 이고, 예전 기본(고딕·0 단계)으로 저장한 값은 그대로 읽는다", () => {
    expect(DEFAULT_READER_PREFS).toMatchObject({ font: "serif", size: 1 });
    const saved = { font: "sans", align: "left", size: 0, lh: 0, pg: 0 };
    window.localStorage.setItem(READER_PREFS_KEY, JSON.stringify(saved));
    expect(renderHook(() => useReaderSettings()).result.current.prefs).toEqual(saved);
  });

  it("JSON 이 깨진 저장 값은 기본값으로 읽는다", () => {
    window.localStorage.setItem(READER_PREFS_KEY, "{not json");
    expect(renderHook(() => useReaderSettings()).result.current.prefs).toEqual(DEFAULT_READER_PREFS);
  });
});

describe("readerStyle", () => {
  it("기본값은 글자 18px · 줄 간격 1.75 · 단락 그대로다", () => {
    expect(readerStyle(DEFAULT_READER_PREFS)).toEqual({
      "--rd-size": "1.125rem",
      "--rd-lh": "1.75",
      "--rd-pg": "0px",
    });
  });

  it("가장 작은 단계는 글자 12px 이고 문단 간격 값은 음수다(CSS 가 16px 에 더해 4px 이 남는다)", () => {
    expect(readerStyle({ ...DEFAULT_READER_PREFS, size: -3, lh: -3, pg: -3 })).toEqual({
      "--rd-size": "0.75rem",
      "--rd-lh": "1.45",
      "--rd-pg": "-12px",
    });
  });
});

function Harness({ onToast }: { onToast: (message: string) => void }) {
  const settings = useReaderSettings();
  return (
    <div data-testid="root" data-font={settings.prefs.font} data-size={settings.prefs.size}>
      <ReaderSettingsBody settings={settings} />
      <ReaderUnsavedMark settings={settings} />
      <ReaderSettingsActions settings={settings} onToast={onToast} />
    </div>
  );
}

describe("읽기 설정 패널", () => {
  it("고르면 바로 미리 보이고 저장 안 됨이 뜨며, 설정 저장으로 이 기기에 남는다", () => {
    const onToast = vi.fn();
    render(<Harness onToast={onToast} />);
    const root = screen.getByTestId("root");
    expect(screen.queryByText("저장 안 됨")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /글꼴/ }));
    fireEvent.click(screen.getByRole("radio", { name: /고딕/ }));
    fireEvent.change(screen.getByRole("slider", { name: "글자 크기" }), { target: { value: "2" } });
    expect(root.dataset.font).toBe("sans");
    expect(root.dataset.size).toBe("2");
    expect(screen.getByText("저장 안 됨")).toBeTruthy();
    expect(window.localStorage.getItem(READER_PREFS_KEY)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "설정 저장" }));
    expect(screen.queryByText("저장 안 됨")).toBeNull();
    expect(JSON.parse(window.localStorage.getItem(READER_PREFS_KEY) ?? "null")).toMatchObject({
      font: "sans",
      size: 2,
    });
    expect(onToast).toHaveBeenCalledWith("이 기기에 저장했어요. 모든 책에 함께 적용돼요");
  });

  it("초기화는 기본값 미리 보기이고 저장 전까지 저장 값은 그대로다", () => {
    window.localStorage.setItem(READER_PREFS_KEY, JSON.stringify({ ...DEFAULT_READER_PREFS, size: 4 }));
    render(<Harness onToast={vi.fn()} />);
    const root = screen.getByTestId("root");
    expect(root.dataset.size).toBe("4");

    fireEvent.click(screen.getByRole("button", { name: /초기화/ }));
    expect(root.dataset.size).toBe("1");
    expect(screen.getByText("저장 안 됨")).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem(READER_PREFS_KEY) ?? "null")).toMatchObject({ size: 4 });
  });

  it("버튼으로 조절하기를 켜면 −, + 버튼이 범위 끝에서 막힌다", () => {
    window.localStorage.setItem(READER_PREFS_KEY, JSON.stringify({ ...DEFAULT_READER_PREFS, lh: 3 }));
    render(<Harness onToast={vi.fn()} />);
    fireEvent.click(screen.getByRole("switch", { name: /버튼으로 조절하기/ }));
    expect(screen.queryByRole("slider")).toBeNull();
    expect((screen.getByRole("button", { name: "줄 간격 늘리기" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "줄 간격 줄이기" }));
    expect((screen.getByRole("button", { name: "줄 간격 늘리기" }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("clearHoondokStorage", () => {
  it("읽기 설정은 남기고 다른 hoondok: 키만 지운다", () => {
    window.localStorage.setItem(READER_PREFS_KEY, JSON.stringify(DEFAULT_READER_PREFS));
    window.localStorage.setItem("hoondok:pending", "x");
    window.localStorage.setItem("hoondok:note", "y");
    window.localStorage.setItem("other", "z");
    clearHoondokStorage();
    expect(window.localStorage.getItem(READER_PREFS_KEY)).not.toBeNull();
    expect(window.localStorage.getItem("hoondok:pending")).toBeNull();
    expect(window.localStorage.getItem("hoondok:note")).toBeNull();
    expect(window.localStorage.getItem("other")).toBe("z");
  });
});
