import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardPublic } from "@/features/hoondok/cards/api";

// 카카오톡으로 건네기 (DEC-PWA-024 2단계) — 키 없는 빌드에서는 대안을 안내하고, 키·SDK 가 있으면 4:5 피드로 보낸다.
const CARD: CardPublic = {
  id: "11111111-1111-4111-8111-111111111111",
  text: "우리가 원수를 대하여 분하고 절통한 마음이 우러날 때마다 하나님은 용서의 눈물을 흘리신다는 것을 알아야 합니다.",
  volume: "천성경 제1편",
  chunk_id: "chunk-42",
  chunk_index: 41,
  work_title: "천성경",
  source_label: "천성경 제1편 하나님 p.42",
  topic: "용서",
  can_read_full_text: true,
};

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function stubSdk() {
  let isReady = false;
  const sdk = {
    init: vi.fn(() => {
      isReady = true;
    }),
    isInitialized: () => isReady,
    Share: { sendDefault: vi.fn() },
  };
  vi.stubGlobal("Kakao", sdk);
  return sdk;
}

/** 실제 카카오 SDK 모양: init() 을 부르기 전에는 Share 가 없고, init 뒤에야 생긴다 */
function realShapedSdk() {
  const sendDefault = vi.fn();
  let isReady = false;
  const sdk: {
    init: (key: string) => void;
    isInitialized: () => boolean;
    Share?: { sendDefault: typeof sendDefault };
  } = {
    init: vi.fn(() => {
      isReady = true;
      sdk.Share = { sendDefault };
    }),
    isInitialized: () => isReady,
  };
  return { sdk, sendDefault };
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ detail: "unauthorized" }), { status: 401 })),
  );
});

afterEach(() => {
  window.localStorage.clear();
  document.head.querySelectorAll("script[src*='kakao']").forEach((node) => {
    node.remove();
  });
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.restoreAllMocks();
});

describe("카카오 피드 템플릿", () => {
  it("스토리를 골라도 4:5 이미지로 보내고, 링크는 모두 같은 origin 이다", async () => {
    const { kakaoFeedTemplate } = await import("@/features/hoondok/cards/kakao");
    const template = kakaoFeedTemplate(
      CARD,
      { format: "story", bg: "orchard", src: "book" },
      "https://hoondok.woosung.dev",
    );
    expect(template.content.imageUrl).toBe(`https://hoondok.woosung.dev/c/${CARD.id}/image?f=feed&bg=orchard&src=book`);
    expect([template.content.imageWidth, template.content.imageHeight]).toEqual([1080, 1350]);
    expect(template.content.title).toBe("오늘의 말씀 카드 · 천성경");
    expect(Array.from(template.content.description)).toHaveLength(61); // 60자 + …
    expect(template.content.link.mobileWebUrl).toBe(`https://hoondok.woosung.dev/c/${CARD.id}`);
    expect(template.buttons.map((button) => button.title)).toEqual(["원문 읽기", "한 장 받기"]);
    expect(template.buttons[0].link.webUrl).toMatch(/^https:\/\/hoondok\.woosung\.dev\/.+card=11111111/);
  });

  it("원문이 닫힌 책이면 원문 버튼을 빼서 받은 사람이 404 를 보지 않는다", async () => {
    const { kakaoFeedTemplate } = await import("@/features/hoondok/cards/kakao");
    const template = kakaoFeedTemplate(
      { ...CARD, can_read_full_text: false },
      { format: "feed", bg: "orchard", src: "book" },
      "https://hoondok.woosung.dev",
    );
    expect(template.buttons.map((button) => button.title)).toEqual(["훈독에서 매일 한 장 받기"]);
  });
});

describe("실제 SDK 모양 (init 뒤에야 Share 가 생김)", () => {
  const LOOK = { format: "feed", bg: "orchard", src: "book" } as const;

  it("전역에 SDK 가 이미 있으면 init 후 Share 를 확인해 돌려주고 보내기가 동작한다", async () => {
    vi.stubEnv("NEXT_PUBLIC_KAKAO_JS_KEY", "testkey");
    const { sdk, sendDefault } = realShapedSdk();
    vi.stubGlobal("Kakao", sdk);
    const { loadKakaoSdk, sendKakaoFeed } = await import("@/features/hoondok/cards/kakao");
    const loaded = await loadKakaoSdk();
    expect(loaded).not.toBeNull();
    expect(sdk.init).toHaveBeenCalledWith("testkey");
    expect(sendKakaoFeed(loaded as NonNullable<typeof loaded>, CARD, LOOK, "https://hoondok.woosung.dev")).toBe(true);
    expect(sendDefault).toHaveBeenCalledTimes(1);
  });

  it("스크립트 onload 로 SDK 가 생기는 경로에서도 init 후 Share 를 확인해 돌려준다", async () => {
    vi.stubEnv("NEXT_PUBLIC_KAKAO_JS_KEY", "testkey");
    const { sdk } = realShapedSdk();
    const { loadKakaoSdk } = await import("@/features/hoondok/cards/kakao");
    const pending = loadKakaoSdk();
    const script = document.head.querySelector<HTMLScriptElement>("script[src*='kakao']");
    expect(script).not.toBeNull();
    vi.stubGlobal("Kakao", sdk);
    fireEvent.load(script as HTMLScriptElement);
    expect(await pending).not.toBeNull();
    expect(sdk.init).toHaveBeenCalledWith("testkey");
  });

  it("init 뒤에도 Share.sendDefault 가 없으면 null 이다", async () => {
    vi.stubEnv("NEXT_PUBLIC_KAKAO_JS_KEY", "testkey");
    vi.stubGlobal("Kakao", { init: vi.fn(), isInitialized: () => false });
    const { loadKakaoSdk } = await import("@/features/hoondok/cards/kakao");
    expect(await loadKakaoSdk()).toBeNull();
  });
});

describe("건네기 시트의 카카오 버튼", () => {
  it("키가 없으면 SDK를 부르지 않고 대안을 안내한다", async () => {
    vi.stubEnv("NEXT_PUBLIC_KAKAO_JS_KEY", "");
    const { ShareSheet } = await import("@/features/hoondok/cards/components/share-sheet");
    render(wrap(<ShareSheet card={CARD} onClose={() => {}} onDone={() => {}} />));
    fireEvent.click(screen.getByRole("button", { name: "카카오톡으로 보내기" }));
    expect(screen.getByText(/카카오톡을 바로 열 수 없어요/)).toBeVisible();
    expect(document.head.querySelector("script[src*='kakao']")).toBeNull();
    expect(screen.getByRole("button", { name: /사진 준비 중|다른 앱으로 보내기/ })).toBeInTheDocument();
  });

  it("SDK 로드 실패 시 다른 앱이나 저장을 안내한다", async () => {
    vi.stubEnv("NEXT_PUBLIC_KAKAO_JS_KEY", "testkey");
    const { ShareSheet } = await import("@/features/hoondok/cards/components/share-sheet");
    render(wrap(<ShareSheet card={CARD} onClose={() => {}} onDone={() => {}} />));
    const script = await waitFor(() => {
      const node = document.head.querySelector<HTMLScriptElement>("script[src*='kakao']");
      expect(node).not.toBeNull();
      return node as HTMLScriptElement;
    });
    fireEvent.error(script);
    await new Promise((resolve) => setTimeout(resolve, 0));
    fireEvent.click(screen.getByRole("button", { name: "카카오톡으로 보내기" }));
    expect(screen.getByText(/카카오톡을 바로 열 수 없어요/)).toBeVisible();
  });

  it("키와 SDK 가 있으면 초기화 후 고른 모양으로 보내고, 기존 버튼은 '다른 앱으로' 가 된다", async () => {
    vi.stubEnv("NEXT_PUBLIC_KAKAO_JS_KEY", "testkey");
    const sdk = stubSdk();
    const { ShareSheet } = await import("@/features/hoondok/cards/components/share-sheet");
    const { readCardLook } = await import("@/features/hoondok/cards/storage");
    const onDone = vi.fn();
    render(wrap(<ShareSheet card={CARD} onClose={() => {}} onDone={onDone} />));
    await screen.findByRole("button", { name: "카카오톡으로 보내기" });
    expect(sdk.init).toHaveBeenCalledWith("testkey");
    fireEvent.click(screen.getByRole("radio", { name: "호수" }));
    fireEvent.click(screen.getByRole("button", { name: "카카오톡으로 보내기" }));
    expect(sdk.Share.sendDefault).toHaveBeenCalledTimes(1);
    const [template] = sdk.Share.sendDefault.mock.calls[0] as unknown as [{ content: { imageUrl: string } }];
    expect(template.content.imageUrl).toBe(`${window.location.origin}/c/${CARD.id}/image?f=feed&bg=lake&src=full`);
    expect(onDone).toHaveBeenCalledWith("kakao");
    expect(readCardLook(CARD.id)).toEqual({ format: "feed", bg: "lake", src: "full" });
  });

  it("카카오 공유는 건넴으로 센다", async () => {
    const { isGivenOutcome, shareToastMessage } = await import("@/features/hoondok/cards/components/share-sheet");
    expect(isGivenOutcome("kakao")).toBe(true);
    expect(shareToastMessage("kakao", true)).toBe("카카오톡 공유 창을 열었어요 · 나의 말씀 카드에 남았어요");
  });
});

it("기기에서 만든 카드는 선택 후에만 업로드하고 사진이 바뀌면 전송 준비를 초기화한다", async () => {
  vi.stubEnv("NEXT_PUBLIC_KAKAO_JS_KEY", "qa-key");
  const sdk = stubSdk();
  const uploadImage = vi.fn().mockResolvedValue({ infos: { original: { url: "https://example.com/card.png" } } });
  Object.assign(sdk.Share, { uploadImage });
  vi.stubGlobal(
    "DataTransfer",
    class {
      files: File[] = [];
      items = { add: (file: File) => this.files.push(file) };
    },
  );
  const { ShareActions } = await import("@/features/hoondok/cards/components/share-actions");
  const file = new File(["card"], "card.png", { type: "image/png" });
  const actions = (href: string) => (
    <ShareActions
      prepared={{ file, status: "ready", attempt: 0, retry: vi.fn() }}
      href={href}
      fileName={file.name}
      format="story"
      title="오늘의 훈독"
      onShare={vi.fn()}
      onKakao={vi.fn()}
    />
  );
  const { rerender } = render(actions("blob:first"));
  await screen.findByText(/카카오에 업로드/);
  expect(uploadImage).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "카카오톡으로 보내기" }));
  const open = await screen.findByRole("button", { name: "카카오톡 열기" });
  expect(uploadImage).toHaveBeenCalledWith({ file: [file] });
  expect(sdk.Share.sendDefault).not.toHaveBeenCalled();
  fireEvent.click(open);
  expect(sdk.Share.sendDefault.mock.calls[0]?.[0].content).toMatchObject({
    imageUrl: "https://example.com/card.png",
    imageHeight: 1920,
  });
  rerender(actions("blob:second"));
  expect(screen.queryByRole("button", { name: "카카오톡 열기" })).toBeNull();
  expect(uploadImage).toHaveBeenCalledTimes(1);
});

describe("사진 저장", () => {
  const file = new File(["card"], "card.png", { type: "image/png" });
  const props = { href: "/image/card", fileName: file.name, format: "story", title: "오늘의 훈독" } as const;
  const ready = { file, status: "ready", attempt: 0, retry: vi.fn() } as const;

  /** iPhone UA 로 바꾸고 공유 창을 넣는다. standalone 이면 홈 화면 앱이다 */
  function stubIphone(standalone: boolean, share = vi.fn(async () => undefined)) {
    vi.stubGlobal("navigator", {
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)",
      maxTouchPoints: 5,
      standalone,
      share,
      canShare: () => true,
    });
    return share;
  }

  it("iPhone 홈 화면 앱에서는 내려받기 화면으로 가지 않고 공유 창을 연다", async () => {
    const share = stubIphone(true);
    const { ShareActions } = await import("@/features/hoondok/cards/components/share-actions");
    const onSave = vi.fn();
    render(<ShareActions {...props} prepared={ready} onSave={onSave} onShare={vi.fn()} onKakao={vi.fn()} />);
    // fireEvent 는 preventDefault 가 불리면 false 를 돌려준다
    expect(fireEvent.click(screen.getByRole("link", { name: "사진 저장" }))).toBe(false);
    expect(share).toHaveBeenCalledWith({ title: "오늘의 훈독", files: [file] });
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
  });

  it("공유 창을 열 수 없으면 길게 눌러 저장하라고, 준비 중이면 기다려 달라고 알린다", async () => {
    stubIphone(
      true,
      vi.fn(async () => Promise.reject(new Error("blocked"))),
    );
    const { ShareActions } = await import("@/features/hoondok/cards/components/share-actions");
    const actions = (prepared: ComponentProps<typeof ShareActions>["prepared"]) => (
      <ShareActions {...props} prepared={prepared} onShare={vi.fn()} onKakao={vi.fn()} />
    );
    const { rerender } = render(actions({ ...ready, file: null, status: "loading" }));
    expect(fireEvent.click(screen.getByRole("link", { name: "사진 저장" }))).toBe(false);
    expect(screen.getByText("사진을 준비하고 있어요. 잠시 뒤 다시 눌러 주세요.")).toBeInTheDocument();
    rerender(actions(ready));
    fireEvent.click(screen.getByRole("link", { name: "사진 저장" }));
    expect(
      await screen.findByText("사진을 바로 저장하지 못했어요. 위 카드를 길게 눌러 저장해 주세요."),
    ).toBeInTheDocument();
  });

  it("브라우저 탭에서는 지금처럼 파일로 내려받는다", async () => {
    const share = stubIphone(false);
    const { ShareActions } = await import("@/features/hoondok/cards/components/share-actions");
    const onSave = vi.fn();
    render(<ShareActions {...props} prepared={ready} onSave={onSave} onShare={vi.fn()} onKakao={vi.fn()} />);
    const link = screen.getByRole("link", { name: "사진 저장" });
    expect(link).toHaveAttribute("download", file.name);
    fireEvent.click(link);
    expect(onSave).toHaveBeenCalledOnce();
    expect(share).not.toHaveBeenCalled();
  });
});
