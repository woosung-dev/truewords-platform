// 원문 구절 사진 (SCR-PWA-009 구절 메뉴 "보내기" → SCR-PWA-024 모양 시트):
// /words-image?v=권&p=구간&s=청크:글자&e=청크:글자&f=feed|story&bg=…&src=full|book → 1080×1350 · 1080×1920 PNG.
// 주소에는 글이 없다. 원문 API(API-HD-016)를 서버에서 다시 불러 그 구간 글을 잘라 그린다 — 원문 공개가 허용된 권만 200 이고
// 허용 밖 권은 API 가 404 라서 여기서도 404 다. 그림은 말씀 카드 사진(og/card-image)과 같은 틀이고 저장하는 것은 없다.
// 라우트 핸들러는 hoondok layout 을 거치지 않으므로 플래그를 여기서 다시 본다.
import { ApiError, createApiClient } from "@truewords/api-client-ts";
import type { WordsResponse } from "@truewords/api-client-ts/types";
import { IMAGE_FONTS, loadImageAssets } from "@/features/hoondok/cards/og/assets";
import { IMAGE_SIZE, photoImageElement } from "@/features/hoondok/cards/og/card-image";
import { renderImage } from "@/features/hoondok/cards/og/render-image";
import { isHoondokCardsEnabled, isHoondokEnabled } from "@/features/hoondok/flag";
import {
  cutPhrase,
  type PhraseQuery,
  parsePhraseQuery,
  phraseSourceLabel,
} from "@/features/hoondok/library/phrase-image";
import { API_ORIGIN } from "@/lib/origins";

/** 원문 한 구간. 허용 밖 권·없는 구간이면 null, 요청 제한이면 "limited", 그 밖의 실패는 throw */
async function loadWords(request: Request, query: PhraseQuery): Promise<WordsResponse | null | "limited"> {
  const { request: api } = createApiClient({ baseUrl: API_ORIGIN, fetch: globalThis.fetch });
  // 원문 API 의 IP 요청 제한(words_limiter)이 보내는 사람 기준으로 걸리게 Cloudflare 우선 IP 를 넘긴다(검색 프록시와 같다)
  const headers = new Headers();
  for (const name of ["cf-connecting-ip", "x-forwarded-for"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  try {
    return await api<WordsResponse>(`/hoondok/words/${encodeURIComponent(query.volume)}?page=${query.page}`, {
      headers,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]),
    });
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 422)) return null;
    if (error instanceof ApiError && error.status === 429) return "limited";
    throw error;
  }
}

export async function GET(request: Request) {
  // [가정] 외부 공유 이미지라 말씀 카드 이미지와 같은 카드 플래그로 함께 끈다(협회가 외부 공유를 막으면 구절 사진도 막힌다)
  if (!isHoondokEnabled() || !isHoondokCardsEnabled()) return new Response("Not Found", { status: 404 });
  const query = parsePhraseQuery(new URL(request.url).searchParams);
  if (!query) return new Response("Bad Request", { status: 400 });
  // 자산 읽기를 원문 조회와 함께 시작한다. 원문 때문에 먼저 끝나는 경로(4xx·502)에서 거부가 처리되지 않은 채 남지 않게 catch 를 단다
  const assets = loadImageAssets();
  assets.catch(() => undefined);
  const doc = await loadWords(request, query).catch(() => undefined);
  if (doc === undefined) return new Response("Upstream Error", { status: 502 });
  if (doc === null) return new Response("Not Found", { status: 404 });
  if (doc === "limited") return new Response("Too Many Requests", { status: 429 });
  const cut = cutPhrase(doc.chunks, query);
  if (!cut.ok) {
    return cut.reason === "too-long"
      ? new Response("Phrase Too Long", { status: 422 })
      : new Response("Bad Request", { status: 400 });
  }
  const phrase = {
    text: cut.text,
    source_label: phraseSourceLabel(doc, query),
    work_title: doc.work_title,
    volume: doc.volume,
  };
  const { font, images } = await assets;
  return renderImage(
    photoImageElement(phrase, { ...query, overlay: new URL(request.url).searchParams.get("overlay") === "1" }, images),
    {
      ...IMAGE_SIZE[query.format],
      fonts: IMAGE_FONTS(font),
      // [가정] 원문 공개 권리가 바뀌면 오래 남지 않게 짧게, 공용 캐시에 두지 않는다
      headers: { "Cache-Control": "private, max-age=300" },
    },
  );
}
