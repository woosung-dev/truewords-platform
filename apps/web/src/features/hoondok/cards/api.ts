import { ApiError, createApiClient } from "@truewords/api-client-ts";
import type {
  CardCollectionsInput,
  CardCollectionsResponse,
  CardListResponse,
  CardPublic,
  CardReceiptItem,
  CardShelf,
  CollectionDetail,
  CollectionListResponse,
  CollectionNameInput,
  CollectionSummary,
  MyCardItem,
  MyCardsResponse,
  TodayCardResponse,
} from "@truewords/api-client-ts/types";
import { API_ORIGIN } from "@/lib/origins";
import { hoondokRequest } from "../api-client";

// 오늘의 책갈피 (PLAN-HD-012, API-HD-047~051·054). 화면 모델은 생성 SDK 타입 그대로다.
export type {
  CardListResponse,
  CardPublic,
  CardReceiptItem,
  CardShelf,
  CollectionDetail,
  CollectionSummary,
  MyCardItem,
  MyCardsResponse,
  TodayCardResponse,
};
export type MyCardsFilter = "received" | "shared";

// 브라우저: 같은 origin 프록시 + 쿠키 (receive·shared 는 CSRF 헤더를 SDK 가 붙인다)
export const cardsAPI = {
  today: () => hoondokRequest<TodayCardResponse>("/hoondok/cards/today"),
  /** active 카드 전부(API-HD-054). 맞춤 카드는 기기에서 고르므로 선택값을 쿼리에 넣지 않는다 */
  list: () => hoondokRequest<CardListResponse>("/hoondok/cards"),
  get: (id: string) => hoondokRequest<CardPublic>(`/hoondok/cards/${encodeURIComponent(id)}`),
  mine: (filter: MyCardsFilter) =>
    hoondokRequest<MyCardsResponse>(`/hoondok/me/cards${filter === "shared" ? "?filter=shared" : ""}`),
  receive: (id: string) =>
    hoondokRequest<CardReceiptItem>(`/hoondok/me/cards/${encodeURIComponent(id)}/receive`, { method: "POST" }),
  shared: (id: string) =>
    hoondokRequest<CardReceiptItem>(`/hoondok/me/cards/${encodeURIComponent(id)}/shared`, { method: "POST" }),
};

// 나만의 모음 (API-HD-100~106). 본인만 보는 모음이라 로그인한 화면에서만 부른다. 204 응답은 값을 쓰지 않는다.
const COLLECTIONS_PATH = "/hoondok/me/collections";
const collectionPath = (id: string) => `${COLLECTIONS_PATH}/${encodeURIComponent(id)}`;
const nameBody = (name: string) => JSON.stringify({ name } satisfies CollectionNameInput);

export const collectionsAPI = {
  list: () => hoondokRequest<CollectionListResponse>(COLLECTIONS_PATH),
  get: (id: string) => hoondokRequest<CollectionDetail>(collectionPath(id)),
  create: (name: string) =>
    hoondokRequest<CollectionSummary>(COLLECTIONS_PATH, { method: "POST", body: nameBody(name) }),
  rename: (id: string, name: string) =>
    hoondokRequest<CollectionSummary>(collectionPath(id), { method: "PATCH", body: nameBody(name) }),
  remove: (id: string) => hoondokRequest<unknown>(collectionPath(id), { method: "DELETE" }),
  /** 이 책갈피가 속할 모음을 한 번에 정한다(빠진 모음에서는 빠진다) */
  setForCard: (cardId: string, collectionIds: string[]) =>
    hoondokRequest<CardCollectionsResponse>(`/hoondok/me/cards/${encodeURIComponent(cardId)}/collections`, {
      method: "PUT",
      body: JSON.stringify({ collection_ids: collectionIds } satisfies CardCollectionsInput),
    }),
  removeItem: (id: string, cardId: string) =>
    hoondokRequest<unknown>(`${collectionPath(id)}/items/${encodeURIComponent(cardId)}`, { method: "DELETE" }),
};

// 서버 컴포넌트·이미지 라우트: 공개 엔드포인트라 API origin 에 직접 간다(features/hoondok/api.ts 와 같은 방식).

/** 오늘 카드. 풀이 비었거나 API 를 못 읽으면 null — 홈은 카드를 숨기고 읽기 화면은 빈 상태를 보인다. */
export async function loadTodayCard(fetchImpl: typeof globalThis.fetch = globalThis.fetch): Promise<CardPublic | null> {
  const { request } = createApiClient({ baseUrl: API_ORIGIN, fetch: fetchImpl });
  try {
    return (await request<TodayCardResponse>("/hoondok/cards/today", { cache: "no-store" })).card;
  } catch {
    return null;
  }
}

/** 카드 1장. 없음·비공개(404)·잘못된 id(422)는 null(→ notFound), 그 밖의 실패는 던진다(→ 오류 화면). */
export async function loadCard(id: string, fetchImpl: typeof globalThis.fetch = globalThis.fetch) {
  const { request } = createApiClient({ baseUrl: API_ORIGIN, fetch: fetchImpl });
  try {
    return await request<CardPublic>(`/hoondok/cards/${encodeURIComponent(id)}`, { cache: "no-store" });
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 422)) return null;
    throw error;
  }
}
