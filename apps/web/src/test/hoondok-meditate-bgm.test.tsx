import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { AiDailyToday } from "@truewords/api-client-ts/types";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/meditate",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/features/hoondok/api-client", () => ({ hoondokRequest: vi.fn() }));

import { hoondokRequest } from "@/features/hoondok/api-client";
import { parseBgmPrefs } from "@/features/hoondok/meditate/bgm/prefs";
import { MeditateFlow } from "@/features/hoondok/meditate/components/meditate-flow";
import { formatKstDate } from "@/features/hoondok/today";

// 네 단계 훈독 배경음 (API-HD-083). 표지의 배경음 줄 · 설정 시트 · 단계에서만 재생 · 이 기기 설정.
const CONTENT: AiDailyToday = {
  id: "c1",
  open_date: "2026-12-02",
  location_label: "천성경 1권 1장 1절",
  paragraph_from: 1,
  paragraph_to: 2,
  source_paragraphs: ["1 하나님은 사랑이시다. 사랑은 주는 것이다. (1-1, 59.01.01)", "2 참사랑은 위하여 사는 것이다."],
  images: [
    {
      id: "i2",
      placement: "s2",
      sort_order: 0,
      url: "/api/backend/img/2",
      width: 10,
      height: 10,
      kind: "scene",
      caption: "발견 그림",
    },
    {
      id: "i3",
      placement: "s3",
      sort_order: 0,
      url: "/api/backend/img/3",
      width: 10,
      height: 10,
      kind: "scene",
      caption: "적용 그림",
    },
  ],
  content: {
    title: "사랑은 주는 것",
    opening: "오늘은 주는 사랑을 생각해요.",
    key_paragraph: 1,
    key_sentence: "사랑은 주는 것이다.",
    discover_explanation: "해설 본문",
    discover_question: "하나님이 바라시는 것은?",
    discover_options: ["주는 사랑", "받는 사랑", "모르겠다"],
    apply_explanation: "적용 본문",
    apply_missions: ["전화하기", "편지 쓰기", "안아 주기"],
    prayer: "하늘부모님, 감사합니다.",
  },
} as AiDailyToday;

const TRACKS = {
  items: [
    {
      id: "t1",
      title: "고요한 강가",
      description: "물소리",
      image_url: "/api/backend/i1",
      audio_url: "/api/backend/a1",
    },
    { id: "t2", title: "평화의 들판", description: "화음", image_url: "/api/backend/i2", audio_url: "/api/backend/a2" },
  ],
};

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function respond(tracks: unknown) {
  vi.mocked(hoondokRequest).mockImplementation(async (path: string) => {
    if (path.startsWith("/hoondok/bgm/tracks")) return tracks;
    if (path.startsWith("/hoondok/ai-daily/today")) return CONTENT;
    throw new Error(`unexpected ${path}`);
  });
}

const play = vi.fn(() => Promise.resolve());
const pause = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(window.HTMLMediaElement.prototype, "play").mockImplementation(play);
  vi.spyOn(window.HTMLMediaElement.prototype, "pause").mockImplementation(pause);
  vi.spyOn(window.HTMLMediaElement.prototype, "load").mockImplementation(() => {});
});

const lastSrc = () => (play.mock.contexts.at(-1) as HTMLAudioElement | undefined)?.src ?? null;

describe("배경음", () => {
  it("곡이 없으면 배경음 자리를 그리지 않는다", async () => {
    respond({ items: [] });
    render(wrap(<MeditateFlow serverSlot="day" />));
    expect(await screen.findByRole("button", { name: /네 단계로 시작/ })).toBeInTheDocument();
    expect(screen.queryByText("배경음")).toBeNull();
  });

  it("표지에서는 조용하고, 시작하면 첫 곡을 반복으로 튼다", async () => {
    respond(TRACKS);
    render(wrap(<MeditateFlow serverSlot="day" />));
    expect(await screen.findByRole("button", { name: /고요한 강가/ })).toBeInTheDocument();
    expect(play).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /네 단계로 시작/ }));
    await waitFor(() => expect(play).toHaveBeenCalled());
    expect(lastSrc()).toContain("/api/backend/a1");
    expect((play.mock.contexts.at(-1) as HTMLAudioElement).loop).toBe(true);
  });

  it("시트에서 곡을 고르면 바로 들려주고 이 기기에 저장한다 · 끄면 멈춘다", async () => {
    respond(TRACKS);
    render(wrap(<MeditateFlow serverSlot="day" />));
    fireEvent.click(await screen.findByRole("button", { name: /고요한 강가/ }));
    expect(screen.getByRole("switch", { name: "훈독하는 동안 음악 틀기" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("radio", { name: /평화의 들판/ }));
    await waitFor(() => expect(lastSrc()).toContain("/api/backend/a2"));
    expect(parseBgmPrefs(localStorage.getItem("hoondok:bgm"))).toEqual({ isOn: true, trackId: "t2" });
    expect(screen.getByRole("radio", { name: /평화의 들판/ })).toHaveAttribute("aria-checked", "true");

    fireEvent.click(screen.getByRole("switch", { name: "훈독하는 동안 음악 틀기" }));
    expect(parseBgmPrefs(localStorage.getItem("hoondok:bgm")).isOn).toBe(false);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 700));
    });
    expect(pause).toHaveBeenCalled();
  });

  it("꺼 둔 기기에서는 시작해도 틀지 않는다", async () => {
    localStorage.setItem("hoondok:bgm", JSON.stringify({ isOn: false, trackId: null }));
    respond(TRACKS);
    render(wrap(<MeditateFlow serverSlot="day" />));
    expect(await screen.findByRole("button", { name: /꺼짐/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /네 단계로 시작/ }));
    expect(await screen.findByRole("button", { name: /배경음 꺼짐/ })).toBeInTheDocument();
    expect(play).not.toHaveBeenCalled();
  });
});
