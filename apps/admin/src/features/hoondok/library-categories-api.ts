import type {
  LibraryCategoryAdminItem,
  LibraryCategoryAdminListResponse,
  LibraryCategoryCreate,
  LibraryCategoryUpdate,
  LibrarySeriesOption,
} from "@truewords/api-client-ts/types";
import { ApiError, fetchAPI } from "@/lib/api";
import { mutationErrorMessage } from "./api-errors";

export type {
  LibraryCategoryAdminItem,
  LibraryCategoryAdminListResponse,
  LibraryCategoryCreate,
  LibraryCategoryUpdate,
  LibrarySeriesOption,
};

export const LIBRARY_CATEGORY_NAME_MAX = 20;

const BASE = "/admin/hoondok/library-categories";

// 서고 분류 admin API (API-HD-148~151). CSRF 헤더는 fetchAPI 가 붙인다.
export const libraryCategoriesAPI = {
  list: () => fetchAPI<LibraryCategoryAdminListResponse>(BASE),
  create: (data: LibraryCategoryCreate) =>
    fetchAPI<LibraryCategoryAdminItem>(BASE, { method: "POST", body: JSON.stringify(data) }),
  /** 보낸 필드만 바꾼다. `series_keys` 를 보내면 그 목록(순서 포함)으로 통째로 바꾼다. */
  update: (id: string, data: LibraryCategoryUpdate) =>
    fetchAPI<LibraryCategoryAdminItem>(`${BASE}/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  /** 넣어 둔 책은 분류 없음('기타')으로 돌아간다. */
  remove: (id: string) => fetchAPI<void>(`${BASE}/${id}`, { method: "DELETE" }),
};

/** 변경 실패 문구. 409 는 이름 중복과 동시 편집 두 가지라 서버 문구를 그대로 보여 준다. */
export function libraryCategoryErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.status === 409) return err.message;
  return mutationErrorMessage(err, fallback);
}

export function isConflict(err: unknown): boolean {
  return err instanceof ApiError && err.status === 409;
}

/**
 * 한 칸 위/아래로 옮긴 뒤 목록 순서대로 0부터 다시 매긴다. 값이 바뀐 분류만 돌려준다.
 * 같은 숫자가 겹치거나 사이가 벌어져 있어도 화면 순서가 그대로 저장된다.
 */
export function reorderedSortOrders(
  items: LibraryCategoryAdminItem[],
  index: number,
  delta: -1 | 1,
): { id: string; sort_order: number }[] {
  const order = [...items];
  const [item] = order.splice(index, 1);
  order.splice(index + delta, 0, item);
  return order.flatMap((c, i) => (c.sort_order === i ? [] : [{ id: c.id, sort_order: i }]));
}

/** 체크 목록을 바꿀 때 이미 넣어 둔 순서는 그대로 두고 새로 고른 책은 뒤에 붙인다. */
export function toggleSeriesKey(keys: string[], key: string, checked: boolean): string[] {
  if (!checked) return keys.filter((k) => k !== key);
  return keys.includes(key) ? keys : [...keys, key];
}
