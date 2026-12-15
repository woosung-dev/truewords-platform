// 나만의 모음 (API-HD-100~106) 화면 규칙. 고르기·처음 체크·이름 확인은 순수 함수로 두어 화면과 테스트가 같이 쓴다.
import type {
  CollectionCardItem,
  CollectionDetail,
  CollectionMeditationItem,
  CollectionSummary,
  MeditationCard,
  MyCardItem,
} from "./api";

/** 받은 책갈피 고르기: 전체 / 건넨 것 / 모음에 담은 것 */
export type ReceivedPick = "all" | "shared" | "collected";

export function pickReceived(items: MyCardItem[], pick: ReceivedPick): MyCardItem[] {
  if (pick === "shared") return items.filter((item) => item.shared_at);
  if (pick === "collected") return items.filter((item) => item.collection_ids.length > 0);
  return items;
}

/**
 * 담기 시트를 열 때 체크해 둘 모음. 이미 담긴 책갈피는 지금 상태 그대로(목록에 없는 id 는 버린다),
 * 아직 어느 모음에도 없으면 기본 모음 하나를 체크해 둔다.
 */
export function initialChecked(collections: CollectionSummary[], cardCollectionIds: string[]): string[] {
  const known = new Set(collections.map((collection) => collection.id));
  const current = cardCollectionIds.filter((id) => known.has(id));
  if (current.length > 0) return current;
  return collections.filter((collection) => collection.is_default).map((collection) => collection.id);
}

export const COLLECTION_NAME_MAX = 20;

/** 모음 이름: 앞뒤 공백을 지운 뒤 1~20자(서버 API-HD-101 과 같은 규칙). 맞지 않으면 null */
export function collectionName(raw: string): string | null {
  const name = raw.trim();
  const length = [...name].length;
  return length >= 1 && length <= COLLECTION_NAME_MAX ? name : null;
}

/** 처음 모음 화면에서 눌러 바로 만들 수 있는 이름 예시 */
export const COLLECTION_NAME_IDEAS = ["힘들 때 읽는 말씀", "가족에게 들려주고 싶은 말씀"] as const;

/** 담은 모음 이름 한 줄: "‘가’에 담았어요" / "‘가’ 외 1곳에 담았어요" */
export function savedLabel(names: string[]): string | null {
  if (names.length === 0) return null;
  const rest = names.length - 1;
  return `‘${names[0]}’${rest > 0 ? ` 외 ${rest}곳` : ""}에 담았어요`;
}

/** 내 카드 한 칸: 건넨 책갈피 또는 훈독을 마치고 남긴 카드. at 은 줄 세우는 날짜(건넨 때, 없으면 받은·남긴 때) */
export type GalleryEntry =
  | { kind: "bookmark"; key: string; at: string; sharedAt: string | null; item: MyCardItem }
  | { kind: "meditation"; key: string; at: string; sharedAt: string | null; card: MeditationCard };

function time(iso: string): number {
  const value = Date.parse(iso);
  return Number.isNaN(value) ? 0 : value;
}

/** 건넨 책갈피와 훈독 카드를 날짜 최근 순으로 합친다. 같은 시각이면 들어온 순서를 지킨다 [가정] */
export function mergeGallery(bookmarks: MyCardItem[], meditations: MeditationCard[]): GalleryEntry[] {
  const entries: GalleryEntry[] = [
    ...bookmarks.map((item) => ({
      kind: "bookmark" as const,
      key: `bookmark-${item.card.id}`,
      at: item.shared_at ?? item.received_on,
      sharedAt: item.shared_at,
      item,
    })),
    ...meditations.map((card) => ({
      kind: "meditation" as const,
      key: `meditation-${card.record_id}`,
      at: card.shared_at ?? card.kept_at,
      sharedAt: card.shared_at,
      card,
    })),
  ];
  return entries.sort((a, b) => time(b.at) - time(a.at));
}

/** 내 카드 고르기: 전체 / 건넨 카드 / 아직 안 건넨 카드 */
export type GalleryPick = "all" | "shared" | "unshared";

export function pickGallery(entries: GalleryEntry[], pick: GalleryPick): GalleryEntry[] {
  if (pick === "shared") return entries.filter((entry) => entry.sharedAt);
  if (pick === "unshared") return entries.filter((entry) => !entry.sharedAt);
  return entries;
}

/** 모음 상세의 한 줄: 책갈피와 훈독 카드를 담은 때 최근 순으로 섞는다 */
export type CollectionEntry = CollectionCardItem | CollectionMeditationItem;

export function mergeCollectionItems(detail: Pick<CollectionDetail, "items" | "meditation_items">): CollectionEntry[] {
  return [...detail.items, ...(detail.meditation_items ?? [])].sort((a, b) => time(b.added_at) - time(a.added_at));
}
