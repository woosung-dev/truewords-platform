import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { HeroImage, HeroPeriod } from "@truewords/api-client-ts/types";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { heroAPI } from "@/features/hoondok/hero/api";
import { FocusEditor } from "@/features/hoondok/hero/focus-editor";
import { HeroPicker } from "@/features/hoondok/hero/picker";
import { PromptEditor } from "@/features/hoondok/hero/prompt-panel";
import { blankPrompt } from "@/features/hoondok/hero/prompts";
import { slots } from "@/features/hoondok/hero/schedule";
import { blankSet, SetEditor } from "@/features/hoondok/hero/set-panel";

vi.mock("@/features/hoondok/hero/api", async (original) => ({
  ...(await original<typeof import("@/features/hoondok/hero/api")>()),
  heroAPI: {
    sets: { list: vi.fn(), save: vi.fn() },
    prompts: { list: vi.fn(), save: vi.fn() },
    assign: vi.fn(),
    focus: vi.fn(),
  },
}));

const images: HeroImage[] = [...slots, "new"].map((key) => ({
  key,
  title: `그림 ${key}`,
  category: "봄",
  focus: 78,
}));
const fullSet = { ...blankSet, title: "숲길", category: "봄", dawn: "dawn", day: "day", dusk: "dusk", night: "night" };
const periods: HeroPeriod[] = slots.map((slot) => ({
  slot,
  starts_at: "2026-12-19T18:15:00+09:00",
  image: slot,
  source: "default",
  default_image: slot,
  weekly_image: slot,
  weekly_override: false,
  focus: 78,
}));

const QUESTION = "저장하지 않은 내용이 있습니다.";
const user = userEvent.setup();
const button = (name: string) => screen.getByRole("button", { name });
const close = vi.fn();
const nativeConfirm = vi.spyOn(window, "confirm");

function show(dialog: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}>{dialog}</QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  nativeConfirm.mockReturnValue(false);
  vi.mocked(heroAPI.sets.list).mockResolvedValue([]);
  vi.mocked(heroAPI.prompts.list).mockResolvedValue([]);
});

describe("홈 배경 창을 저장하지 않고 닫기", () => {
  it("바꾼 것이 없으면 묻지 않고 닫는다", async () => {
    show(<SetEditor initial={{ data: blankSet }} images={images} close={close} />);
    await user.keyboard("{Escape}");
    expect(close).toHaveBeenCalledExactlyOnceWith();
  });

  it("이미지 세트: 띠가 떠도 꺼진 [세트 저장]의 이유가 보이고, 버튼으로만 버린다", async () => {
    show(<SetEditor initial={{ data: { ...blankSet, dawn: "dawn" } }} images={images} close={close} />);
    await user.type(screen.getByLabelText("세트 이름"), "숲길");
    await user.keyboard("{Escape}");
    expect(screen.getByText(QUESTION)).toBeInTheDocument();
    expect(button("계속 고치기")).toHaveFocus();
    expect(screen.getByText("1 / 4장 · 분류를 적어 주세요.")).toBeInTheDocument();
    expect(button("세트 저장")).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(close).not.toHaveBeenCalled();
    await user.click(button("저장하지 않기"));
    expect(close).toHaveBeenCalledExactlyOnceWith();
    expect(nativeConfirm).not.toHaveBeenCalled();
  });

  it("이미지 세트: 띠에서 저장하다 실패하면 띠를 걷고 원래 오류 문구를 보여 준다", async () => {
    vi.mocked(heroAPI.sets.save).mockRejectedValue(new Error("실패"));
    show(<SetEditor initial={{ id: "s1", data: fullSet }} images={images} close={close} />);
    await user.type(screen.getByLabelText("세트 이름"), "!");
    await user.click(screen.getByText("닫기"));
    expect(screen.getByText(QUESTION)).toBeInTheDocument();
    await user.click(button("세트 저장"));
    expect(await screen.findByRole("alert")).toHaveTextContent("세트를 저장하지 못했습니다.");
    expect(screen.queryByText(QUESTION)).toBeNull();
    expect(vi.mocked(heroAPI.sets.save).mock.calls[0][0]).toEqual({ id: "s1", data: { ...fullSet, title: "숲길!" } });
    expect(close).not.toHaveBeenCalled();
  });

  it("프롬프트: 띠의 [프롬프트 저장]은 저장하고 닫는다", async () => {
    show(<PromptEditor initial={{ data: { ...blankPrompt, title: "호숫가" } }} viewer={false} close={close} />);
    expect(screen.getByText("빈칸을 모두 적어 주세요.")).toBeInTheDocument();
    await user.type(screen.getByLabelText("장면"), "선착장");
    expect(screen.queryByText("빈칸을 모두 적어 주세요.")).toBeNull();
    await user.keyboard("{Escape}");
    expect(screen.getByText(QUESTION)).toBeInTheDocument();
    await user.click(button("프롬프트 저장"));
    await waitFor(() => expect(close).toHaveBeenCalledExactlyOnceWith(true));
    expect(vi.mocked(heroAPI.prompts.save).mock.calls[0][0].data).toMatchObject({ title: "호숫가", scene: "선착장" });
    expect(nativeConfirm).not.toHaveBeenCalled();
  });

  it("시간대 배경 편성: 띠의 [편성 저장]은 바꾼 시간대만 보낸다", async () => {
    show(
      <HeroPicker
        day="2026-12-27"
        label="4분기 13주차"
        periods={periods}
        initial="dawn"
        scope="week"
        images={images}
        onClose={close}
      />,
    );
    await user.click(button("그림 new"));
    await user.click(button("취소"));
    expect(screen.getByText(QUESTION)).toBeInTheDocument();
    await user.click(button("편성 저장"));
    await waitFor(() => expect(close).toHaveBeenCalledExactlyOnceWith(1));
    expect(vi.mocked(heroAPI.assign).mock.calls[0][0]).toEqual({
      day: "2026-12-27",
      scope: "week",
      changes: [{ slot: "dawn", image: "new" }],
    });
    expect(nativeConfirm).not.toHaveBeenCalled();
  });
});

describe("PC에서 보일 위치", () => {
  const editor = (list = images) => (
    <FocusEditor periods={periods} scope="week" images={list} initial="day" close={close} />
  );
  const slide = (name: string, value: number) =>
    fireEvent.change(screen.getByRole("slider", { name: `${name} 그림에서 보일 위치` }), { target: { value } });

  it("네 시간대에 같은 위치를 쓰면 네 장을 함께 저장한다", async () => {
    vi.mocked(heroAPI.focus).mockResolvedValue();
    show(editor());
    expect(button("위치 저장")).toBeDisabled();
    slide("낮", 10);
    await user.click(button("위치 저장"));
    await waitFor(() => expect(close).toHaveBeenCalledExactlyOnceWith(true));
    expect(vi.mocked(heroAPI.focus).mock.calls[0][0]).toEqual(slots.map((image) => ({ image, y: 10 })));
  });

  it("따로 정하면 바꾼 그림만 저장하고, 이미 값이 다르면 따로 정하기로 연다", async () => {
    vi.mocked(heroAPI.focus).mockResolvedValue();
    show(editor(images.map((image) => (image.key === "night" ? { ...image, focus: 20 } : image))));
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    slide("낮", 30);
    await user.click(button("위치 저장"));
    await waitFor(() => expect(close).toHaveBeenCalledWith(true));
    expect(vi.mocked(heroAPI.focus).mock.calls[0][0]).toEqual([{ image: "day", y: 30 }]);
  });
});
