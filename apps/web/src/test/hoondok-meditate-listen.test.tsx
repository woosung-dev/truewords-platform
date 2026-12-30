// 새김의 떠 있는 알약 — 말씀 듣기(오늘 훈독 음성 자리·배경음 멈춤·비로그인 기기 음성)와 글자 크기(바로 적용·저장).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { AiDailyToday, TtsVoicesResponse } from "@truewords/api-client-ts/types";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/meditate",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/features/identity/api", () => ({ identityAPI: { me: vi.fn() } }));
vi.mock("@/features/hoondok/api-client", async (original) => ({
  ...(await original<object>()),
  hoondokRequest: vi.fn(),
}));
vi.mock("@/features/hoondok/library/tts/voice-api", async (original) => ({
  ...(await original<object>()),
  voiceAPI: { voices: vi.fn() },
  fetchVoiceAudio: vi.fn(),
}));

import { hoondokRequest } from "@/features/hoondok/api-client";
import { fetchVoiceAudio, voiceAPI } from "@/features/hoondok/library/tts/voice-api";
import { resetVoicePrefsMemory } from "@/features/hoondok/library/tts/voice-prefs";
import { MeditateFlow } from "@/features/hoondok/meditate/components/meditate-flow";
import { identityAPI } from "@/features/identity/api";

const CONTENT = {
  id: "c1",
  open_date: "2026-12-02",
  location_label: "천성경 1권 1장 1절",
  paragraph_from: 1,
  paragraph_to: 2,
  source_paragraphs: ["1 하나님은 사랑이시다. (1-1, 59.01.01)", "2 참사랑은 위하여 사는 것이다."],
  images: [],
  content: {
    title: "사랑은 주는 것",
    opening: "오늘은 주는 사랑을 생각해요.",
    key_paragraph: 1,
    key_sentence: "하나님은 사랑이시다.",
    discover_explanation: "해설 본문",
    discover_question: "하나님이 바라시는 것은?",
    discover_options: ["주는 사랑", "받는 사랑", "모르겠다"],
    apply_explanation: "적용 본문",
    apply_missions: ["전화하기", "편지 쓰기", "안아 주기"],
    prayer: "하늘부모님, 감사합니다.",
  },
} as unknown as AiDailyToday;
const VOICES: TtsVoicesResponse = {
  enabled: true,
  limit_reached: false,
  default_voice: "sulafat",
  voices: [{ id: "sulafat", label: "차분한 여성", description: "따뜻하고 낮은 톤" }],
};
const BGM = { id: "t1", title: "고요한 강가", description: "", image_url: "/i1", audio_url: "/bgm.mp3" };

let playing: Set<HTMLMediaElement>;
const isBgmOn = () => [...playing].some((el) => el.src.endsWith("/bgm.mp3"));
const voiceOf = () => [...playing].find((el) => el.src.startsWith("blob:"));

async function openWord() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MeditateFlow serverSlot="day" />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: /네 단계로 시작/ }));
  return screen.findByRole("button", { name: "말씀 듣기" });
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  resetVoicePrefsMemory();
  playing = new Set();
  vi.mocked(identityAPI.me).mockResolvedValue({ user: { id: "u1", email: "a@b.c", display_name: "효진" } });
  vi.mocked(voiceAPI.voices).mockResolvedValue(VOICES);
  vi.mocked(fetchVoiceAudio).mockImplementation(async (url) => ({ blob: new Blob([url]), sentenceCount: 1 }));
  vi.mocked(hoondokRequest).mockImplementation(async (path: string) => {
    if (path.startsWith("/hoondok/bgm/tracks")) return { items: [BGM] };
    if (path.startsWith("/hoondok/ai-daily/today")) return CONTENT;
    if (path.startsWith("/hoondok/me/meditate/record")) return { record: null };
    throw new Error(`unexpected ${path}`);
  });
  let blobs = 0;
  URL.createObjectURL = vi.fn(() => `blob:${++blobs}`);
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
    playing.add(this);
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
    playing.delete(this);
  });
  Reflect.deleteProperty(window, "speechSynthesis");
});

describe("새김 말씀 듣기", () => {
  it("오늘 훈독 단락을 차례로 읽고, 읽는 동안만 배경음을 멈춘다", async () => {
    const listen = await openWord();
    await waitFor(() => expect(listen).toBeEnabled());
    expect(isBgmOn()).toBe(true);
    fireEvent.click(listen);
    await waitFor(() => expect(voiceOf()).toBeDefined());
    expect(vi.mocked(fetchVoiceAudio).mock.calls[0][0]).toMatch(
      /\/hoondok\/tts\/ai-daily\/c1\/paragraphs\/0\/sentences\/0\?voice=sulafat$/,
    );
    expect(screen.getByText("말씀 1")).toBeInTheDocument();
    await waitFor(() => expect(isBgmOn()).toBe(false));

    fireEvent.ended(voiceOf() as HTMLMediaElement);
    expect(await screen.findByText("말씀 2")).toBeInTheDocument();
    expect(document.querySelector("[data-listening]")).toHaveTextContent("참사랑은 위하여 사는 것이다.");

    await waitFor(() => expect(screen.getByRole("button", { name: "일시정지" })).toBeInTheDocument());
    fireEvent.ended(voiceOf() as HTMLMediaElement);
    expect(await screen.findByRole("button", { name: "말씀 듣기" })).toBeInTheDocument();
    await waitFor(() => expect(isBgmOn()).toBe(true));
  });

  it("다음 단계로 가면 소리를 멈추고 배경음을 잇는다", async () => {
    const listen = await openWord();
    await waitFor(() => expect(listen).toBeEnabled());
    fireEvent.click(listen);
    await waitFor(() => expect(voiceOf()).toBeDefined());
    fireEvent.click(screen.getByRole("button", { name: "다음 · 발견" }));
    expect(voiceOf()).toBeUndefined();
    await waitFor(() => expect(isBgmOn()).toBe(true));
    expect(screen.queryByRole("button", { name: "말씀 듣기" })).not.toBeInTheDocument();
  });

  it("비로그인은 기기 음성으로 번호까지 읽는다", async () => {
    vi.mocked(identityAPI.me).mockResolvedValue({ user: null } as never);
    const speak = vi.fn();
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speak,
        cancel: vi.fn(),
        pause: vi.fn(),
        resume: vi.fn(),
        getVoices: () => [{ lang: "ko-KR", name: "유나" }],
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        constructor(readonly text: string) {}
      },
    );
    const listen = await openWord();
    await waitFor(() => expect(listen).toBeEnabled());
    fireEvent.click(listen);
    await waitFor(() => expect(speak).toHaveBeenCalled());
    expect(speak.mock.calls[0][0].text).toBe("1 하나님은 사랑이시다.");
    expect(fetchVoiceAudio).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("새김 글자 크기", () => {
  it("막대에서 바로 바뀌고 저장되며, 글꼴·줄 간격은 시트에서 바꾼다", async () => {
    await openWord();
    fireEvent.click(screen.getByRole("button", { name: "글자 크기" }));
    fireEvent.click(screen.getByRole("button", { name: "글자 크게" }));
    expect(screen.getByRole("slider", { name: "글자 크기" })).toHaveValue("2");
    expect(document.querySelector<HTMLElement>(".md-screen")?.style.getPropertyValue("--rd-size")).toBe("1.21875rem");
    expect(JSON.parse(localStorage.getItem("hoondok:meditate-reader") ?? "{}").size).toBe(2);
    fireEvent.click(screen.getByRole("button", { name: "글꼴·줄 간격" }));
    expect(screen.getByRole("radio", { name: "양쪽 맞춤" })).toBeInTheDocument();
  });
});
