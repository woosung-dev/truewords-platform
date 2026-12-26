import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 훈독 줄 보내기 시트(LineShare)의 보냄 기록과, 기간 고르기(PeriodPicker)에서 이어 보낼 때의 인사 토스트.
// 사진 만들기·공유 창만 바꿔 끼우고 시트와 버튼은 실제 것을 쓴다.
const mark = vi.hoisted(() => ({ mutate: vi.fn() }));
vi.mock("@/features/hoondok/cards/use-meditation-cards", () => ({
  useMarkMeditationShared: () => mark,
  useMeditationCards: () => ({ data: { items: [] }, refetch: vi.fn() }),
}));
vi.mock("@/features/hoondok/cards/line-image", () => ({
  lineImage: async () => new File(["png"], "hoondok.png", { type: "image/png" }),
}));
vi.mock("@/features/hoondok/cards/share", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/hoondok/cards/share")>()),
  shareImageFile: async () => "file",
}));
vi.mock("@/features/identity/use-current-user", () => ({
  CURRENT_USER_KEY: ["hoondok", "me"],
  useCurrentUser: () => ({ user: null, isLoading: false, isError: false, refetch: vi.fn() }),
}));

import { LineShare } from "@/features/hoondok/cards/components/line-share";
import { PeriodPicker } from "@/features/hoondok/cards/components/period-picker";
import { GREETING_TOAST, SUNDAY_GREETING } from "@/features/hoondok/cards/greeting-share";
import type { PickCard } from "@/features/hoondok/cards/picker";
import type { WeeklyBookmarkWeek } from "@/features/hoondok/weekly/api";

type LineCard = Extract<PickCard, { kind: "line" }>;
const LINE: LineCard = {
  kind: "line",
  id: "line-2026-12-15",
  date: "2026-12-15",
  text: "오늘 고른 말씀 한 문장",
  work_title: "천성경",
  source_label: "천성경 1권",
  volume: "",
};
const KEPT: LineCard = { ...LINE, recordId: "rec-1" };
const LAST_WEEK: WeeklyBookmarkWeek = {
  week_start: "2026-12-13",
  card: null,
  basis: "general",
  opened: true,
  pinned: false,
  pinned_on: null,
  lines: [{ open_date: LINE.date, text: LINE.text, work_title: LINE.work_title }],
  star_dates: [],
};

const writeText = vi.fn();

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = true;
    },
  });
  Object.defineProperty(URL, "createObjectURL", { value: () => "blob:line", configurable: true });
  Object.defineProperty(URL, "revokeObjectURL", { value: () => {}, configurable: true });
});
afterEach(() => {
  Reflect.deleteProperty(navigator, "clipboard");
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  Reflect.deleteProperty(URL, "createObjectURL");
  Reflect.deleteProperty(URL, "revokeObjectURL");
  vi.resetAllMocks();
});

describe("글로 복사와 보냄 기록", () => {
  it("저장된 훈독 카드를 글로 복사하면 보냄으로 적는다", async () => {
    render(wrap(<LineShare card={KEPT} onClose={() => {}} onShared={() => {}} />));
    fireEvent.click(screen.getByRole("button", { name: "글로 복사" }));
    expect(await screen.findByText("말씀과 출처를 복사했어요")).toBeInTheDocument();
    expect(mark.mutate).toHaveBeenCalledExactlyOnceWith("rec-1");
  });

  it("저장된 카드가 아니면 복사해도 적지 않는다", async () => {
    render(wrap(<LineShare card={LINE} onClose={() => {}} onShared={() => {}} />));
    fireEvent.click(screen.getByRole("button", { name: "글로 복사" }));
    expect(await screen.findByText("말씀과 출처를 복사했어요")).toBeInTheDocument();
    expect(mark.mutate).not.toHaveBeenCalled();
  });

  it("복사가 막히면 적지 않는다", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    render(wrap(<LineShare card={KEPT} onClose={() => {}} onShared={() => {}} />));
    fireEvent.click(screen.getByRole("button", { name: "글로 복사" }));
    expect(await screen.findByText("복사하지 못했어요. 다시 시도해 주세요.")).toBeInTheDocument();
    expect(mark.mutate).not.toHaveBeenCalled();
  });
});

describe("기간 고르기에서 이어 보내기", () => {
  async function chooseLine() {
    render(wrap(<PeriodPicker period={{ week: LAST_WEEK }} userId="u1" send={() => {}} />));
    fireEvent.click(screen.getByRole("button", { name: /보낼 말씀 고르기/ }));
    fireEvent.click(screen.getByRole("button", { name: "이 말씀 보내기" }));
    expect(writeText).toHaveBeenCalledExactlyOnceWith(SUNDAY_GREETING);
    await screen.findByRole("dialog", { name: "사진 카드로 보내기" });
  }

  it("사진만 보내면 인사를 복사해 두었다고 알린다", async () => {
    await chooseLine();
    fireEvent.click(await screen.findByRole("button", { name: "다른 앱으로 보내기" }));
    expect(await screen.findByText(GREETING_TOAST)).toBeInTheDocument();
  });

  it("글로 복사해 인사가 덮이면 이어서 사진을 보내도 인사 토스트를 띄우지 않는다", async () => {
    await chooseLine();
    fireEvent.click(screen.getByRole("button", { name: "글로 복사" }));
    await screen.findByText("말씀과 출처를 복사했어요");
    fireEvent.click(await screen.findByRole("button", { name: "다른 앱으로 보내기" }));
    // 시트가 닫힌 뒤 남는 안내는 이 화면의 한 줄뿐이다
    expect(await screen.findByText(/인사를 복사해 두었어요|사진 카드를 공유했어요/)).toHaveTextContent(
      "사진 카드를 공유했어요",
    );
  });
});
