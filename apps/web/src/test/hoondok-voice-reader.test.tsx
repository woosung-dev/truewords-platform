// PLAN-HD-011 AI 낭독 목소리 — 시트 열기/닫기·포커스 복귀, 선택 즉시 반영·기억·견본, 재생 중 목소리 변경 시
// 현재 단락부터 다시, 꺼짐·상한·받기 실패 시 브라우저 음성으로 대체.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@truewords/api-client-ts";
import type { TtsVoicesResponse } from "@truewords/api-client-ts/types";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/identity/api", () => ({ identityAPI: { me: vi.fn() } }));
vi.mock("@/features/hoondok/library/tts/voice-api", async (original) => ({
  ...(await original<object>()),
  voiceAPI: { voices: vi.fn() },
  fetchVoiceAudio: vi.fn(),
}));

import { TtsBar } from "@/features/hoondok/library/tts/tts-bar";
import type { ListenSection } from "@/features/hoondok/library/tts/use-listen-queue";
import { SAMPLE_MS, useReadAloud } from "@/features/hoondok/library/tts/use-read-aloud";
import { fetchVoiceAudio, type VoiceAudio, VoiceAudioError, voiceAPI } from "@/features/hoondok/library/tts/voice-api";
import { resetVoicePrefsMemory, VOICE_PREFS_KEY } from "@/features/hoondok/library/tts/voice-prefs";
import { identityAPI } from "@/features/identity/api";

const VOICES: TtsVoicesResponse = {
  enabled: true,
  limit_reached: false,
  default_voice: "sulafat",
  voices: [
    { id: "sulafat", label: "차분한 여성", description: "따뜻하고 낮은 톤" },
    { id: "aoede", label: "맑은 여성", description: "밝고 가벼운 톤" },
    { id: "algieba", label: "부드러운 남성", description: "매끄럽고 편안한 톤" },
    { id: "iapetus", label: "또렷한 남성", description: "단정하고 분명한 톤" },
  ],
};
const PARAGRAPHS = [
  { id: "c0", text: "첫째 단락" },
  { id: "c1", text: "둘째 단락" },
  { id: "c2", text: "셋째 단락" },
];

const FIRST: ListenSection = { page: 1, paragraphs: PARAGRAPHS, hasNext: false };
const loadSection = vi.fn<(page: number) => Promise<ListenSection>>();

function Harness({ shown = FIRST, screenKey = "p1" }: { shown?: ListenSection | null; screenKey?: string }) {
  const reader = useReadAloud(shown, screenKey, loadSection);
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  return (
    <>
      <TtsBar
        reader={reader}
        title="듣기 · 1구간"
        nextHref={null}
        isSheetOpen={isSheetOpen}
        onSheetOpenChange={setIsSheetOpen}
      />
      <output data-testid="state">{`${reader.mode}:${reader.status}:${reader.currentIndex}`}</output>
      <output data-testid="page">{`${reader.page}:${reader.currentIndex}/${reader.total}`}</output>
      <button type="button" onClick={() => reader.follow("p2")}>
        화면 따라가기
      </button>
    </>
  );
}

function show(shown?: ListenSection) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui = (props: { shown?: ListenSection | null; screenKey?: string }) => (
    <QueryClientProvider client={client}>
      <Harness {...props} />
    </QueryClientProvider>
  );
  const view = render(ui({ shown }));
  return {
    ...view,
    move: (screenKey: string, next: ListenSection | null) => view.rerender(ui({ shown: next, screenKey })),
  };
}

// --- 오디오·음성 합성 대역 ---------------------------------------------------------
type Played = { src: string; rate: number; element: HTMLMediaElement };
let played: Played[] = [];
let spoken: { text: string; onend: (() => void) | null }[] = [];

function installSpeech() {
  Object.defineProperty(window, "speechSynthesis", {
    configurable: true,
    value: {
      speak: (utterance: { text: string; onend: (() => void) | null }) => spoken.push(utterance),
      cancel: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      getVoices: () => [{ lang: "ko-KR", name: "유나" }],
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    },
  });
  Object.defineProperty(window, "SpeechSynthesisUtterance", {
    configurable: true,
    value: class {
      onend: (() => void) | null = null;
      constructor(readonly text: string) {}
    },
  });
}

/** 받은 문장 mp3 대역. 단락마다 문장 1개다(문장 여러 개는 해당 테스트가 따로 정한다). */
const audioOf = (url: string, sentenceCount = 1) => ({ blob: new Blob([url], { type: "audio/mpeg" }), sentenceCount });

/** 실제 mp3 재생만 모은다(iOS 잠금 해제용 무음 data: 는 뺀다). */
const mp3Plays = () => played.filter((item) => !item.src.startsWith("data:"));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  resetVoicePrefsMemory();
  played = [];
  spoken = [];
  vi.mocked(identityAPI.me).mockResolvedValue({ user: { id: "u1", email: "a@b.c", display_name: "효진" } });
  vi.mocked(voiceAPI.voices).mockResolvedValue(VOICES);
  vi.mocked(fetchVoiceAudio).mockImplementation(async (url: string) => audioOf(url));
  let objectUrls = 0;
  URL.createObjectURL = vi.fn(() => {
    objectUrls += 1;
    return `blob:mp3-${objectUrls}`;
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
    played.push({ src: this.src, rate: this.playbackRate, element: this });
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  Reflect.deleteProperty(window, "speechSynthesis");
  Reflect.deleteProperty(window, "SpeechSynthesisUtterance");
});

async function clickPlay() {
  const button = await screen.findByRole("button", { name: "듣기 시작" });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
}

async function openSheet() {
  const chip = await screen.findByRole("button", { name: /낭독 목소리 차분한 여성|낭독 목소리 .*바꾸기/ });
  fireEvent.click(chip);
  return { chip, dialog: await screen.findByRole("dialog", { name: "듣기 설정" }) };
}

describe("낭독 목소리 시트", () => {
  it("칩에서 열고 Esc·바깥 누르기·닫기로 닫으며 포커스는 칩으로 돌아간다", async () => {
    show();
    const chip = await screen.findByRole("button", { name: "낭독 목소리 차분한 여성, 듣는 시간 10분, 바꾸기" });
    expect(chip).toHaveAttribute("aria-haspopup", "dialog");
    expect(chip).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(chip);
    const dialog = await screen.findByRole("dialog", { name: "듣기 설정" });
    expect(chip).toHaveAttribute("aria-expanded", "true");
    const radios = within(dialog).getAllByRole("radio");
    expect(radios.map((radio) => radio.textContent)).toEqual([
      "차분한 여성따뜻하고 낮은 톤",
      "맑은 여성밝고 가벼운 톤",
      "부드러운 남성매끄럽고 편안한 톤",
      "또렷한 남성단정하고 분명한 톤",
    ]);
    expect(radios[0]).toHaveAttribute("aria-checked", "true");
    expect(document.activeElement).toBe(radios[0]); // 열리면 고른 줄로 포커스
    // 속도 세그먼트가 시트로 옮겨 왔다 — 바에는 속도 버튼이 없다
    expect(within(dialog).getByRole("button", { name: "1.0배" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(chip);
    expect(chip).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(chip);
    fireEvent.click(await screen.findByRole("dialog")); // 배경막(dialog 자신) 누르기
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(chip);

    fireEvent.click(chip);
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(chip);
  });

  it("줄을 누르면 즉시 선택·기억하고 그 목소리 견본을 4초 들려준다", async () => {
    show();
    const { dialog, chip } = await openSheet();
    vi.useFakeTimers();
    fireEvent.click(within(dialog).getByRole("radio", { name: /맑은 여성/ }));

    expect(within(dialog).getByRole("radio", { name: /맑은 여성/ })).toHaveAttribute("aria-checked", "true");
    expect(within(dialog).getByRole("radio", { name: /차분한 여성/ })).toHaveAttribute("aria-checked", "false");
    expect(chip).toHaveAccessibleName("낭독 목소리 맑은 여성, 듣는 시간 10분, 바꾸기");
    expect(JSON.parse(localStorage.getItem(VOICE_PREFS_KEY) ?? "{}")).toEqual({ voice: "aoede", rate: 1, minutes: 10 });
    expect(played.at(-1)?.src).toMatch(/\/hoondok\/voices\/aoede\.mp3$/);
    // 재생 중인 줄 오른쪽에 스피커
    expect(dialog.querySelector(".lucide-volume-2")).not.toBeNull();
    act(() => vi.advanceTimersByTime(SAMPLE_MS));
    expect(dialog.querySelector(".lucide-volume-2")).toBeNull();
    expect(dialog.querySelector(".lucide-check")).not.toBeNull();
    // 본문은 재생하지 않았다(견본만)
    expect(fetchVoiceAudio).not.toHaveBeenCalled();
  });

  // 듣는 시간을 고르기 전에 저장된 값에는 minutes 가 없다
  it("기억한 목소리·속도로 다시 열린다", async () => {
    localStorage.setItem(VOICE_PREFS_KEY, JSON.stringify({ voice: "iapetus", rate: 1.2 }));
    show();
    const chip = await screen.findByRole("button", { name: "낭독 목소리 또렷한 남성, 듣는 시간 10분, 1.2배, 바꾸기" });
    fireEvent.click(chip);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("radio", { name: /또렷한 남성/ })).toHaveAttribute("aria-checked", "true");
    expect(within(dialog).getByRole("button", { name: "1.2배" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(dialog).getByRole("button", { name: "0.8배" }));
    expect(JSON.parse(localStorage.getItem(VOICE_PREFS_KEY) ?? "{}")).toEqual({
      voice: "iapetus",
      rate: 0.8,
      minutes: 10,
    });
  });

  it("듣는 시간은 처음에 10분이고, 고르면 기억한다", async () => {
    show();
    const { dialog, chip } = await openSheet();
    const times = within(dialog).getByRole("group", { name: "듣는 시간" });
    expect(
      within(times)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["10분", "20분", "30분", "60분"]);
    expect(within(times).getByRole("button", { name: "10분" })).toHaveAttribute("aria-pressed", "true");
    expect(within(dialog).getByText("지나면 멈춰요")).toBeInTheDocument();
    fireEvent.click(within(times).getByRole("button", { name: "30분" }));
    expect(within(times).getByRole("button", { name: "30분" })).toHaveAttribute("aria-pressed", "true");
    expect(chip).toHaveAccessibleName("낭독 목소리 차분한 여성, 듣는 시간 30분, 바꾸기");
    expect(JSON.parse(localStorage.getItem(VOICE_PREFS_KEY) ?? "{}")).toMatchObject({ minutes: 30 });
  });

  it("라디오 그룹은 Tab 을 한 줄에만 두고 방향키로 이웃 줄을 고른다(끝에서 돈다)", async () => {
    show();
    const { dialog } = await openSheet();
    vi.useFakeTimers();
    const radio = (name: RegExp) => within(dialog).getByRole("radio", { name });
    expect(document.activeElement).toBe(radio(/차분한 여성/));
    expect(
      within(dialog)
        .getAllByRole("radio")
        .map((el) => el.tabIndex),
    ).toEqual([0, -1, -1, -1]);

    fireEvent.keyDown(radio(/차분한 여성/), { key: "ArrowDown" });
    expect(document.activeElement).toBe(radio(/맑은 여성/));
    expect(radio(/맑은 여성/)).toHaveAttribute("aria-checked", "true");
    expect(
      within(dialog)
        .getAllByRole("radio")
        .map((el) => el.tabIndex),
    ).toEqual([-1, 0, -1, -1]);
    expect(played.at(-1)?.src).toMatch(/aoede\.mp3$/); // 고르면 견본

    fireEvent.keyDown(radio(/맑은 여성/), { key: "ArrowUp" });
    fireEvent.keyDown(radio(/차분한 여성/), { key: "ArrowUp" });
    expect(document.activeElement).toBe(radio(/또렷한 남성/));
    expect(radio(/또렷한 남성/)).toHaveAttribute("aria-checked", "true");
  });

  it("localStorage 가 막혀도 선택은 이번 방문 동안 유지된다", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    show();
    const { dialog, chip } = await openSheet();
    fireEvent.click(within(dialog).getByRole("radio", { name: /부드러운 남성/ }));
    expect(chip).toHaveAccessibleName("낭독 목소리 부드러운 남성, 듣는 시간 10분, 바꾸기");
  });
});

describe("AI 목소리 재생", () => {
  it("단락 mp3 를 순서대로 재생하고 다음 단락을 미리 받는다", async () => {
    show();
    await clickPlay();
    await waitFor(() => expect(mp3Plays()).toHaveLength(1));
    expect(fetchVoiceAudio).toHaveBeenCalledWith("/api/backend/hoondok/tts/chunks/c0/sentences/0?voice=sulafat");
    // 다음 단락 미리 받기
    await waitFor(() =>
      expect(fetchVoiceAudio).toHaveBeenCalledWith("/api/backend/hoondok/tts/chunks/c1/sentences/0?voice=sulafat"),
    );
    expect(screen.getByTestId("state")).toHaveTextContent("ai:playing:0");
    expect(screen.getByText("단락 1 / 3")).toBeInTheDocument();

    act(() => {
      mp3Plays()[0].element.dispatchEvent(new Event("ended"));
    });
    await waitFor(() => expect(screen.getByTestId("state")).toHaveTextContent("ai:playing:1"));
    await waitFor(() => expect(mp3Plays()).toHaveLength(2));
    // 이미 받아 둔 c1 은 다시 받지 않는다
    expect(vi.mocked(fetchVoiceAudio).mock.calls.filter(([url]) => url.includes("/c1/")).length).toBe(1);
  });

  it("단락 안의 문장을 차례로 재생하고, 바로 다음 문장 하나만 미리 받는다", async () => {
    // c0 은 문장 3개, 나머지는 1개
    vi.mocked(fetchVoiceAudio).mockImplementation(async (url: string) => audioOf(url, url.includes("/c0/") ? 3 : 1));
    const sentenceUrl = (id: string, sentence: number) =>
      `/api/backend/hoondok/tts/chunks/${id}/sentences/${sentence}?voice=sulafat`;
    const requested = () => vi.mocked(fetchVoiceAudio).mock.calls.map(([url]) => url);
    const finishCurrent = () =>
      act(() => {
        mp3Plays().at(-1)?.element.dispatchEvent(new Event("ended"));
      });
    show();
    await clickPlay();
    await waitFor(() => expect(mp3Plays()).toHaveLength(1));
    await waitFor(() => expect(requested()).toEqual([sentenceUrl("c0", 0), sentenceUrl("c0", 1)]));

    finishCurrent();
    await waitFor(() => expect(mp3Plays()).toHaveLength(2));
    await waitFor(() => expect(requested()).toContain(sentenceUrl("c0", 2)));
    // 화면은 단락 단위 — 문장이 바뀌어도 단락 0 그대로
    expect(screen.getByTestId("state")).toHaveTextContent("ai:playing:0");
    expect(requested()).not.toContain(sentenceUrl("c1", 0));

    finishCurrent();
    await waitFor(() => expect(mp3Plays()).toHaveLength(3));
    // 단락의 마지막 문장을 듣는 동안 다음 단락 첫 문장을 미리 받는다
    await waitFor(() => expect(requested()).toContain(sentenceUrl("c1", 0)));
    expect(screen.getByTestId("state")).toHaveTextContent("ai:playing:0");

    finishCurrent();
    await waitFor(() => expect(screen.getByTestId("state")).toHaveTextContent("ai:playing:1"));
    // 이미 받은 문장은 다시 받지 않는다
    expect(new Set(requested()).size).toBe(requested().length);
  });

  it("문장 사이(다음 문장을 받는 중)에 멈추면 받은 뒤에도 재생하지 않고, 이어 듣기에 그 문장을 재생한다", async () => {
    let finish: (audio: VoiceAudio) => void = () => {};
    vi.mocked(fetchVoiceAudio).mockImplementation(async (url: string) => {
      if (url.includes("/c0/sentences/1"))
        return new Promise<VoiceAudio>((resolve) => {
          finish = resolve;
        });
      return audioOf(url, url.includes("/c0/") ? 2 : 1);
    });
    show();
    await clickPlay();
    await waitFor(() => expect(mp3Plays()).toHaveLength(1));
    act(() => {
      mp3Plays()[0].element.dispatchEvent(new Event("ended"));
    });
    fireEvent.click(screen.getByRole("button", { name: "일시정지" }));
    expect(screen.getByTestId("state")).toHaveTextContent("ai:paused:0");
    await act(async () => finish(audioOf("s1", 2)));
    expect(mp3Plays()).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "이어 듣기" }));
    await waitFor(() => expect(mp3Plays()).toHaveLength(2));
    expect(screen.getByTestId("state")).toHaveTextContent("ai:playing:0");
  });

  it("문장 사이에 멈췄다가 다음 문장을 받기 전에 이어 들으면 끝난 문장을 다시 재생하지 않는다", async () => {
    let finish: (audio: VoiceAudio) => void = () => {};
    vi.mocked(fetchVoiceAudio).mockImplementation(async (url: string) => {
      if (url.includes("/c0/sentences/1"))
        return new Promise<VoiceAudio>((resolve) => {
          finish = resolve;
        });
      return audioOf(url, url.includes("/c0/") ? 2 : 1);
    });
    show();
    await clickPlay();
    await waitFor(() => expect(mp3Plays()).toHaveLength(1));
    const firstSrc = mp3Plays()[0].src;
    act(() => {
      mp3Plays()[0].element.dispatchEvent(new Event("ended"));
    });
    fireEvent.click(screen.getByRole("button", { name: "일시정지" }));
    fireEvent.click(screen.getByRole("button", { name: "이어 듣기" }));
    // 아직 1번 문장을 받는 중 — 끝난 0번 문장을 다시 틀면 안 된다
    expect(mp3Plays().filter((item) => item.src === firstSrc)).toHaveLength(1);

    await act(async () => finish(audioOf("s1", 2)));
    await waitFor(() => expect(mp3Plays()).toHaveLength(2));
    expect(mp3Plays()[1].src).not.toBe(firstSrc);
    expect(screen.getByTestId("state")).toHaveTextContent("ai:playing:0");
  });

  it("첫 합성을 기다리는 동안 재생 버튼이 로딩 상태다", async () => {
    let finish: (audio: VoiceAudio) => void = () => {};
    vi.mocked(fetchVoiceAudio).mockImplementationOnce(
      () =>
        new Promise<VoiceAudio>((resolve) => {
          finish = resolve;
        }),
    );
    show();
    await clickPlay();
    const busy = await screen.findByRole("button", { name: "목소리를 준비하고 있어요" });
    expect(busy).toHaveAttribute("aria-busy", "true");
    await act(async () => finish(audioOf("x")));
    expect(await screen.findByRole("button", { name: "일시정지" })).not.toHaveAttribute("aria-busy");
  });

  it("재생 중 목소리를 바꾸면 현재 단락부터 새 목소리로 이어 읽는다(견본 없음)", async () => {
    show();
    await clickPlay();
    await waitFor(() => expect(mp3Plays()).toHaveLength(1));
    act(() => {
      mp3Plays()[0].element.dispatchEvent(new Event("ended"));
    });
    await waitFor(() => expect(screen.getByTestId("state")).toHaveTextContent("ai:playing:1"));

    const { dialog } = await openSheet();
    fireEvent.click(within(dialog).getByRole("radio", { name: /또렷한 남성/ }));
    await waitFor(() =>
      expect(fetchVoiceAudio).toHaveBeenCalledWith("/api/backend/hoondok/tts/chunks/c1/sentences/0?voice=iapetus"),
    );
    expect(fetchVoiceAudio).not.toHaveBeenCalledWith("/api/backend/hoondok/tts/chunks/c0/sentences/0?voice=iapetus");
    expect(screen.getByTestId("state")).toHaveTextContent("ai:playing:1");
    expect(played.some((item) => item.src.includes("/hoondok/voices/"))).toBe(false);
  });

  it("속도는 재생 속도(playbackRate)로 바로 바뀐다", async () => {
    show();
    await clickPlay();
    await waitFor(() => expect(mp3Plays()).toHaveLength(1));
    const { dialog } = await openSheet();
    fireEvent.click(within(dialog).getByRole("button", { name: "1.2배" }));
    await waitFor(() => expect(mp3Plays()[0].element.playbackRate).toBe(1.2));
  });
});

describe("듣는 시간", () => {
  const MINUTE = 60_000;
  const finishCurrent = () =>
    act(() => {
      mp3Plays().at(-1)?.element.dispatchEvent(new Event("ended"));
    });
  /** 시계만 옮긴다 — 가짜 타이머는 조회·재생 약속까지 멈춰 쓰지 않는다. */
  let now = 0;
  beforeEach(() => {
    now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
  });
  const pass = (minutes: number) => {
    now += minutes * MINUTE;
  };

  it("10분이 지나면 읽던 문장까지 읽고 멈춘다. 이어 듣기를 누르면 다음 문장부터 새로 10분을 센다", async () => {
    show();
    await clickPlay();
    await waitFor(() => expect(mp3Plays()).toHaveLength(1));
    pass(10);
    expect(screen.getByTestId("state")).toHaveTextContent("ai:playing:0"); // 문장 중간에 끊지 않는다
    finishCurrent();
    await waitFor(() => expect(screen.getByTestId("state")).toHaveTextContent("ai:paused:1"));
    expect(screen.getByText("10분 동안 듣고 멈췄어요.")).toHaveAttribute("role", "status");
    expect(mp3Plays()).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "이어 듣기" }));
    await waitFor(() => expect(mp3Plays()).toHaveLength(2));
    expect(screen.getByTestId("state")).toHaveTextContent("ai:playing:1");
    expect(screen.queryByText("10분 동안 듣고 멈췄어요.")).toBeNull();
    pass(9);
    finishCurrent();
    await waitFor(() => expect(screen.getByTestId("state")).toHaveTextContent("ai:playing:2"));
  });

  it("멈춰 둔 동안은 시간을 세지 않는다", async () => {
    show();
    await clickPlay();
    await waitFor(() => expect(mp3Plays()).toHaveLength(1));
    pass(4);
    fireEvent.click(screen.getByRole("button", { name: "일시정지" }));
    pass(30);
    fireEvent.click(screen.getByRole("button", { name: "이어 듣기" }));
    const { dialog } = await openSheet();
    expect(within(dialog).getByText("6분 남았어요")).toBeInTheDocument();
    finishCurrent();
    await waitFor(() => expect(screen.getByTestId("state")).toHaveTextContent("ai:playing:1"));
  });

  it("듣는 중에 시간을 바꾸면 그때부터 새로 센다", async () => {
    show();
    await clickPlay();
    await waitFor(() => expect(mp3Plays()).toHaveLength(1));
    pass(9);
    const { dialog } = await openSheet();
    fireEvent.click(within(dialog).getByRole("button", { name: "20분" }));
    expect(await within(dialog).findByText("20분 남았어요")).toBeInTheDocument();
    pass(19);
    finishCurrent();
    await waitFor(() => expect(screen.getByTestId("state")).toHaveTextContent("ai:playing:1"));
  });
});

describe("구간 이어 듣기", () => {
  const ONE: ListenSection = { page: 1, paragraphs: [{ id: "a0", text: "앞 구간" }], hasNext: true };
  const TWO: ListenSection = {
    page: 2,
    paragraphs: [
      { id: "b0", text: "다음 구간 첫 단락" },
      { id: "b1", text: "다음 구간 둘째 단락" },
    ],
    hasNext: false,
  };
  const finishCurrent = () =>
    act(() => {
      mp3Plays().at(-1)?.element.dispatchEvent(new Event("ended"));
    });
  beforeEach(() => {
    loadSection.mockReset();
    loadSection.mockResolvedValue(TWO);
  });

  it("구간 끝에서 미리 받아 둔 다음 구간을 같은 오디오로 바로 잇고, 화면이 따라와도 멈추지 않는다", async () => {
    const view = show(ONE);
    await clickPlay();
    await waitFor(() => expect(mp3Plays()).toHaveLength(1));
    // 앞 구간의 마지막 문장을 듣는 동안 다음 구간 첫 문장까지 받아 둔다
    await waitFor(() =>
      expect(fetchVoiceAudio).toHaveBeenCalledWith("/api/backend/hoondok/tts/chunks/b0/sentences/0?voice=sulafat"),
    );
    expect(loadSection).toHaveBeenCalledWith(2);
    finishCurrent();
    await waitFor(() => expect(screen.getByTestId("page")).toHaveTextContent("2:0/2"));
    await waitFor(() => expect(mp3Plays()).toHaveLength(2));
    expect(mp3Plays()[1].element).toBe(mp3Plays()[0].element);

    vi.mocked(HTMLMediaElement.prototype.pause).mockClear();
    fireEvent.click(screen.getByRole("button", { name: "화면 따라가기" }));
    view.move("p2", null); // 다음 구간 원문을 받는 동안
    view.move("p2", TWO);
    expect(screen.getByTestId("state")).toHaveTextContent("ai:playing:0");
    expect(HTMLMediaElement.prototype.pause).not.toHaveBeenCalled();
    finishCurrent();
    await waitFor(() => expect(screen.getByTestId("page")).toHaveTextContent("2:1/2"));
    finishCurrent();
    await waitFor(() => expect(screen.getByTestId("state")).toHaveTextContent("ai:ended"));
  });

  it("사용자가 다른 구간을 열면 멈추고, 다시 누르면 보이는 구간부터 읽는다", async () => {
    const view = show(ONE);
    await clickPlay();
    await waitFor(() => expect(mp3Plays()).toHaveLength(1));
    const five: ListenSection = { page: 5, paragraphs: [{ id: "e0", text: "다섯째" }], hasNext: false };
    view.move("p5", five);
    expect(screen.getByTestId("state")).toHaveTextContent("ai:idle:0");
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
    await clickPlay();
    await waitFor(() => expect(mp3Plays()).toHaveLength(2));
    expect(screen.getByTestId("page")).toHaveTextContent("5:0/1");
  });

  it("다음 구간을 받지 못하면 그 구간 끝에서 끝난다", async () => {
    loadSection.mockRejectedValue(new TypeError("Failed to fetch"));
    show(ONE);
    await clickPlay();
    await waitFor(() => expect(mp3Plays()).toHaveLength(1));
    finishCurrent();
    await waitFor(() => expect(screen.getByTestId("state")).toHaveTextContent("ai:ended"));
  });
});

describe("브라우저 음성 대체", () => {
  it("키가 없으면(enabled=false) 기기 음성만 보이고 안내 한 줄을 둔다", async () => {
    installSpeech();
    vi.mocked(voiceAPI.voices).mockResolvedValue({ ...VOICES, enabled: false });
    show();
    const chip = await screen.findByRole("button", { name: "낭독 목소리 기기 음성, 듣는 시간 10분, 바꾸기" });
    fireEvent.click(chip);
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog)
        .getAllByRole("radio")
        .map((radio) => radio.textContent),
    ).toEqual(["기기 음성이 기기에 들어 있는 목소리"]);
    expect(within(dialog).getByText("AI 목소리가 아직 준비되지 않아 기기 음성으로 읽어요.")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "닫기" }));

    fireEvent.click(screen.getByRole("button", { name: "듣기 시작" }));
    expect(spoken.map((item) => item.text)).toEqual(["첫째 단락"]);
    expect(fetchVoiceAudio).not.toHaveBeenCalled();
    expect(screen.getByTestId("state")).toHaveTextContent("device:playing:0");
  });

  it("이번 달 상한에 도달했으면 기기 음성으로 읽는다", async () => {
    installSpeech();
    vi.mocked(voiceAPI.voices).mockResolvedValue({ ...VOICES, limit_reached: true });
    show();
    fireEvent.click(await screen.findByRole("button", { name: "낭독 목소리 기기 음성, 듣는 시간 10분, 바꾸기" }));
    expect(
      within(await screen.findByRole("dialog")).getByText("이번 달 AI 낭독 한도에 도달해 기기 음성으로 읽어요."),
    ).toBeInTheDocument();
  });

  it("비로그인은 AI 를 부르지 않고 로그인 안내를 둔다", async () => {
    installSpeech();
    vi.mocked(identityAPI.me).mockRejectedValue(new ApiError(401, { message: "unauthorized" }));
    show();
    fireEvent.click(await screen.findByRole("button", { name: "낭독 목소리 기기 음성, 듣는 시간 10분, 바꾸기" }));
    expect(
      within(await screen.findByRole("dialog")).getByText("로그인하면 AI 목소리로 들을 수 있어요."),
    ).toBeInTheDocument();
  });

  it("재생 중 상한(429)에 걸리면 그 단락에 기기 음성을 멈춰 두고, 이어 듣기를 누르면 거기서 읽는다", async () => {
    installSpeech();
    vi.mocked(fetchVoiceAudio).mockImplementation(async (url: string) => {
      if (url.includes("/c1/")) throw new VoiceAudioError("quota");
      return audioOf(url);
    });
    show();
    await clickPlay();
    await waitFor(() => expect(mp3Plays()).toHaveLength(1));
    act(() => {
      mp3Plays()[0].element.dispatchEvent(new Event("ended"));
    });
    // 받기가 끝난 뒤(제스처 밖)라 바로 말하지 않는다 — iOS 가 막을 수 있다.
    await waitFor(() => expect(screen.getByTestId("state")).toHaveTextContent("device:paused:1"));
    expect(spoken).toEqual([]);
    expect(screen.getByText(/이어 듣기를 눌러 주세요/)).toHaveTextContent(
      "이번 달 AI 낭독 한도에 도달해 기기 음성으로 읽어요. 이어 듣기를 눌러 주세요.",
    );
    expect(screen.getByRole("button", { name: "낭독 목소리 기기 음성, 듣는 시간 10분, 바꾸기" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "이어 듣기" }));
    expect(screen.getByTestId("state")).toHaveTextContent("device:playing:1");
    expect(spoken.map((item) => item.text)).toEqual(["둘째 단락"]);
    expect(screen.queryByText(/이어 듣기를 눌러 주세요/)).toBeNull();
  });

  it("일시적 실패(요청 빈도)는 기기 음성으로 읽는 동안만이고, 다 읽고 나면 다음 재생은 AI 로 다시 시도한다", async () => {
    installSpeech();
    let failOnce = true;
    vi.mocked(fetchVoiceAudio).mockImplementation(async (url: string) => {
      if (failOnce) {
        failOnce = false;
        throw new VoiceAudioError("busy");
      }
      return audioOf(url);
    });
    show();
    await clickPlay();
    await waitFor(() => expect(screen.getByTestId("state")).toHaveTextContent("device:paused:0"));
    expect(screen.getByText(/이어 듣기를 눌러 주세요/)).toHaveTextContent("요청이 많아 잠시 기기 음성으로 읽어요.");
    fireEvent.click(screen.getByRole("button", { name: "이어 듣기" }));
    // 세 단락을 기기 음성으로 끝까지 읽는다.
    for (let i = 0; i < 3; i += 1) act(() => spoken[i].onend?.());
    await waitFor(() => expect(screen.getByTestId("state")).toHaveTextContent(/^ai:/));

    await clickPlay();
    await waitFor(() => expect(mp3Plays()).toHaveLength(1));
    expect(screen.getByTestId("state")).toHaveTextContent("ai:playing:0");
  });

  it("목록 API 가 실패하고 기기 음성도 없으면 지원하지 않음 안내만 보인다", async () => {
    vi.mocked(voiceAPI.voices).mockRejectedValue(new TypeError("Failed to fetch"));
    show();
    expect(await screen.findByText("이 브라우저는 소리 내어 읽기를 지원하지 않아요.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "듣기 시작" })).toBeNull();
  });
});
