import type {
  NoticeAdminCreate,
  NoticeAdminItem,
  NoticeAdminListResponse,
  NoticeAdminUpdate,
  NoticeCategoryAdminItem,
  NoticeCategoryAdminListResponse,
  NoticeCategoryUpdate,
} from "@truewords/api-client-ts/types";
import { ApiError, fetchAPI } from "@/lib/api";
import { WEB_ORIGIN } from "@/lib/origins";
import { mutationErrorMessage } from "./api-errors";

export type {
  NoticeAdminCreate,
  NoticeAdminItem,
  NoticeAdminListResponse,
  NoticeAdminUpdate,
  NoticeCategoryAdminItem,
  NoticeCategoryAdminListResponse,
};
export type NoticeStatus = NoticeAdminItem["status"];

export const NOTICE_STATUS_LABEL: Record<NoticeStatus, string> = {
  draft: "초안",
  published: "게시",
};

export const NOTICE_PAGE_SIZE = 50;
export const NOTICE_TITLE_MAX = 120;
export const CATEGORY_NAME_MAX = 20;

const CATEGORIES = "/admin/hoondok/notice-categories";
const NOTICES = "/admin/hoondok/notices";

// 공지·분류 admin API (API-HD-080~082). CSRF 헤더는 fetchAPI 가 붙인다.
export const noticesAPI = {
  categories: () => fetchAPI<NoticeCategoryAdminListResponse>(CATEGORIES),
  createCategory: (name: string) =>
    fetchAPI<NoticeCategoryAdminItem>(CATEGORIES, { method: "POST", body: JSON.stringify({ name }) }),
  updateCategory: (id: string, data: NoticeCategoryUpdate) =>
    fetchAPI<NoticeCategoryAdminItem>(`${CATEGORIES}/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  /** 그 분류의 글은 지우지 않고 '분류 없음'으로 남긴다. */
  deleteCategory: (id: string) => fetchAPI<void>(`${CATEGORIES}/${id}`, { method: "DELETE" }),

  /** status·category 가 없으면 전체. 최근 수정순으로 온다. */
  list: (status: NoticeStatus | null, category: string | null, page: number, pageSize = NOTICE_PAGE_SIZE) => {
    const params = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
    if (status) params.set("status", status);
    if (category) params.set("category", category);
    return fetchAPI<NoticeAdminListResponse>(`${NOTICES}?${params}`);
  },
  get: (id: string) => fetchAPI<NoticeAdminItem>(`${NOTICES}/${id}`),
  create: (data: NoticeAdminCreate) =>
    fetchAPI<NoticeAdminItem>(NOTICES, { method: "POST", body: JSON.stringify(data) }),
  /** 보낸 필드만 바꾼다. `category_id: null` 은 분류 없음. */
  update: (id: string, data: NoticeAdminUpdate) =>
    fetchAPI<NoticeAdminItem>(`${NOTICES}/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  remove: (id: string) => fetchAPI<void>(`${NOTICES}/${id}`, { method: "DELETE" }),
};

export const CATEGORY_DUPLICATE_MESSAGE = "같은 이름의 분류가 있어요";

/** 분류 변경 실패 문구. 409 는 같은 이름뿐이다. */
export function categoryMutationErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.status === 409) return CATEGORY_DUPLICATE_MESSAGE;
  return mutationErrorMessage(err, fallback);
}

/** 사용자 웹의 공지 상세 주소(알림센터 공지 탭에서 들어가는 화면). */
export function noticeWebUrl(id: string): string {
  return `${WEB_ORIGIN}/notices/${encodeURIComponent(id)}`;
}

const KST_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** 서버 시각(UTC ISO, 시간대 표시가 없으면 UTC 로 본다)을 KST `YYYY-MM-DD` 로. */
export function kstDateOf(iso: string | null | undefined): string {
  if (!iso) return "";
  const hasZone = /[zZ]|[+-]\d{2}:?\d{2}$/.test(iso);
  const date = new Date(hasZone ? iso : `${iso}Z`);
  return Number.isNaN(date.getTime()) ? "" : KST_DATE.format(date);
}
