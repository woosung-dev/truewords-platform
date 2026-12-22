// 카카오톡으로 보내기 (DEC-PWA-024 2단계). 카카오 JavaScript SDK 의 피드 템플릿으로 4:5 사진 카드 + 버튼 두 개를 보낸다.
// 키(NEXT_PUBLIC_KAKAO_JS_KEY)가 없는 빌드·SDK 를 못 불러온 기기에서는 기기 공유 메뉴를 안내한다.
// 키는 공개 값이지만 카카오 앱의 "JavaScript SDK 도메인"·"웹 도메인"에 등록된 origin 에서만 동작한다(운영·localhost:3000).
import type { CardPublic } from "./api";
import type { CardLook } from "./look";
import { cardPath, cardWordsHref, photoCardImagePath } from "./share";

/** [확인 필요] 카카오 개발자 문서의 최신 SDK 버전·integrity 로 올린다. 주소가 틀리면 로드 실패 → 기기 공유 안내 */
export const KAKAO_SDK_URL = "https://t1.kakaocdn.net/kakao_js_sdk/2.7.4/kakao.min.js";

/** 피드 이미지는 늘 4:5(1080×1350). 9:16 은 카톡 말풍선에서 잘리므로 스토리를 골라도 4:5 로 보낸다 */
const FEED_IMAGE = { width: 1080, height: 1350 } as const;

export function kakaoJsKey(): string {
  return process.env.NEXT_PUBLIC_KAKAO_JS_KEY?.trim() ?? "";
}

export function isKakaoShareConfigured(): boolean {
  return kakaoJsKey().length > 0;
}

/** 설명 두 줄 분량(60자). 줄바꿈은 공백으로 */
function excerpt(text: string, limit = 60): string {
  const chars = Array.from(text.replace(/\s+/g, " ").trim());
  return chars.length > limit ? `${chars.slice(0, limit).join("")}…` : chars.join("");
}

type FeedCard = Pick<
  CardPublic,
  "id" | "text" | "work_title" | "source_label" | "volume" | "chunk_id" | "can_read_full_text"
>;

/** 피드 템플릿. 링크는 모두 같은 origin(카카오 앱 "웹 도메인"에 등록된 곳)이어야 카톡이 연다 */
export function kakaoFeedTemplate(card: FeedCard, look: CardLook, origin: string) {
  const cardUrl = `${origin}${cardPath(card.id)}`;
  const wordsUrl = `${origin}${cardWordsHref(card)}`;
  const homeUrl = `${origin}/`;
  return {
    objectType: "feed" as const,
    content: {
      title: `오늘의 말씀 카드 · ${card.work_title}`,
      description: excerpt(card.text),
      imageUrl: `${origin}${photoCardImagePath(card.id, { ...look, format: "feed" })}`,
      imageWidth: FEED_IMAGE.width,
      imageHeight: FEED_IMAGE.height,
      link: { webUrl: cardUrl, mobileWebUrl: cardUrl },
    },
    // 원문이 닫힌 책이면 받은 사람이 404 를 보게 되므로 원문 버튼을 뺀다.
    // 버튼이 둘이면 카톡이 나란히 놓고 대여섯 자에서 자르므로 짧은 문구를 쓴다
    buttons: card.can_read_full_text
      ? [
          { title: "원문 읽기", link: { webUrl: wordsUrl, mobileWebUrl: wordsUrl } },
          { title: "한 장 받기", link: { webUrl: homeUrl, mobileWebUrl: homeUrl } },
        ]
      : [{ title: "훈독에서 매일 한 장 받기", link: { webUrl: homeUrl, mobileWebUrl: homeUrl } }],
  };
}

type FeedTemplate = ReturnType<typeof kakaoFeedTemplate>;
type KakaoTemplate = Omit<FeedTemplate, "content"> & {
  content: Omit<FeedTemplate["content"], "imageHeight"> & { imageHeight: number };
};

/** SDK 전역에서 쓰는 부분만. 실제 값은 unknown 으로 받아 확인한다 */
export type KakaoSdk = {
  init: (key: string) => void;
  isInitialized: () => boolean;
  Share: {
    uploadImage?: (settings: { file: FileList }) => Promise<unknown>;
    sendDefault: (template: KakaoTemplate) => void;
  };
};

/** init·isInitialized 만 확인한다. 실제 SDK 는 init() 뒤에야 Share 가 생기므로 Share 는 여기서 보지 않는다 */
function asKakaoSdk(value: unknown): KakaoSdk | null {
  if (typeof value !== "object" || value === null) return null;
  const sdk = value as Partial<KakaoSdk>;
  return typeof sdk.init === "function" && typeof sdk.isInitialized === "function" ? (sdk as KakaoSdk) : null;
}

function currentSdk(): KakaoSdk | null {
  return typeof window === "undefined" ? null : asKakaoSdk((window as { Kakao?: unknown }).Kakao);
}

let loading: Promise<KakaoSdk | null> | null = null;

/**
 * SDK 를 한 번만 불러와 초기화한다. 키가 없거나 불러오기·초기화에 실패하면 null(다음 호출에서 다시 시도).
 * 보내기 버튼을 누른 뒤에 불러오면 모바일에서 사용자 동작이 끊겨 카톡이 안 열릴 수 있어 시트를 열 때 미리 부른다.
 */
export function loadKakaoSdk(): Promise<KakaoSdk | null> {
  const key = kakaoJsKey();
  if (!key || typeof document === "undefined") return Promise.resolve(null);
  const ready = currentSdk();
  if (ready) return Promise.resolve(initialized(ready, key));
  loading ??= new Promise<KakaoSdk | null>((resolve) => {
    const script = document.createElement("script");
    script.src = KAKAO_SDK_URL;
    script.async = true;
    script.crossOrigin = "anonymous";
    script.onload = () => {
      const sdk = currentSdk();
      resolve(sdk ? initialized(sdk, key) : null);
    };
    script.onerror = () => resolve(null);
    document.head.appendChild(script);
  }).then((sdk) => {
    if (!sdk) loading = null;
    return sdk;
  });
  return loading;
}

function initialized(sdk: KakaoSdk, key: string): KakaoSdk | null {
  try {
    if (!sdk.isInitialized()) sdk.init(key);
    // Share 는 init 뒤에 생긴다. 그래도 없으면 보낼 수 없으니 null
    return typeof (sdk.Share as Partial<KakaoSdk["Share"]> | undefined)?.sendDefault === "function" ? sdk : null;
  } catch {
    return null;
  }
}

/** 카카오톡 공유 창을 연다. 보냈는지는 SDK 가 알려 주지 않으므로 연 것까지만 성공으로 본다 */
export function sendKakaoFeed(sdk: KakaoSdk, card: FeedCard, look: CardLook, origin: string): boolean {
  try {
    sdk.Share.sendDefault(kakaoFeedTemplate(card, look, origin));
    return true;
  } catch {
    return false;
  }
}

// 고해상도 사진의 PNG가 카카오 제한을 넘으면 전송용 사본만 압축한다.
async function kakaoFile(file: File) {
  if (file.size <= 5_000_000) return file;
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas");
    ctx.drawImage(image, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!blob || blob.size > 5_000_000) throw new Error("size");
    return new File([blob], "hoondok.jpg", { type: blob.type });
  } finally {
    URL.revokeObjectURL(url);
  }
}

// 개인 사진과 다짐은 미리 올리지 않는다. 카카오톡을 선택한 뒤 완성된 카드만 전송한다.
export async function uploadKakaoCard(sdk: KakaoSdk, file: File): Promise<string> {
  if (!sdk.Share.uploadImage) throw new Error("upload");
  const transfer = new DataTransfer();
  transfer.items.add(await kakaoFile(file));
  const result = await sdk.Share.uploadImage({ file: transfer.files });
  if (result && typeof result === "object" && "infos" in result) {
    const infos = result.infos;
    if (infos && typeof infos === "object" && "original" in infos) {
      const image = infos.original;
      if (
        image &&
        typeof image === "object" &&
        "url" in image &&
        typeof image.url === "string" &&
        /^https?:\/\//.test(image.url)
      )
        return image.url;
    }
  }
  throw new Error("image");
}

export function sendKakaoImage(
  sdk: KakaoSdk,
  imageUrl: string,
  title: string,
  format: CardLook["format"],
  bookmark?: { card: FeedCard; look: CardLook },
) {
  const origin = window.location.origin;
  const link = { webUrl: `${origin}/`, mobileWebUrl: `${origin}/` };
  const template: KakaoTemplate = bookmark
    ? kakaoFeedTemplate(bookmark.card, bookmark.look, origin)
    : {
        objectType: "feed",
        content: { title, description: "훈독", imageUrl, imageWidth: 1080, imageHeight: 1350, link },
        buttons: [{ title: "훈독 열기", link }],
      };
  sdk.Share.sendDefault({
    ...template,
    content: { ...template.content, imageUrl, imageHeight: format === "story" ? 1920 : 1350 },
  });
}
