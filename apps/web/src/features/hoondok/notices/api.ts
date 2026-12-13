import { ApiError, createApiClient } from "@truewords/api-client-ts";
import type {
  NoticeCategoryPublic,
  NoticeDetail,
  NoticeListResponse,
  NoticeNeighbor,
  NoticeSummary,
} from "@truewords/api-client-ts/types";
import { API_ORIGIN } from "@/lib/origins";
import { hoondokRequest } from "../api-client";

// 공지 게시판 (API-HD-078·079). 공개 읽기라 인증이 없다. 화면 모델은 생성 SDK 타입 그대로다.
export type { NoticeCategoryPublic, NoticeDetail, NoticeListResponse, NoticeNeighbor, NoticeSummary };

export const NOTICE_PAGE_SIZE = 20;

// 브라우저: 같은 origin 프록시
export const noticesAPI = {
  /** category 가 없으면 전체. 고정 글 먼저, 그다음 게시 최신순으로 온다. */
  list: (category: string | null, page: number, pageSize = NOTICE_PAGE_SIZE) => {
    const params = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
    if (category) params.set("category", category);
    return hoondokRequest<NoticeListResponse>(`/hoondok/notices?${params}`);
  },
};

/** 서버 컴포넌트: 공지 1건. 없음·초안(404)·잘못된 id(422)는 null(→ notFound), 그 밖의 실패는 던진다(→ 오류 화면). */
export async function loadNotice(id: string, fetchImpl: typeof globalThis.fetch = globalThis.fetch) {
  const { request } = createApiClient({ baseUrl: API_ORIGIN, fetch: fetchImpl });
  try {
    return await request<NoticeDetail>(`/hoondok/notices/${encodeURIComponent(id)}`, { cache: "no-store" });
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 422)) return null;
    throw error;
  }
}
