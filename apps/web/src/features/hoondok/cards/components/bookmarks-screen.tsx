"use client";

// SCR-PWA-026 나의 책갈피 (PLAN-HD-012, 시안 p4 책장·갤러리). 탭은 책장(받은) / 모음(?filter=collections) / 내 카드(보낸, ?filter=shared).
// 책장: 책등 두께가 장수에 비례하고, 책등을 누르면 그 책의 카드가 부채꼴로 펼쳐진다(FanDialog). 책장 → 받은 책갈피 → "이번 달 모은 말씀" 순서(D-7).
// 갤러리(내 카드): 보낸 책갈피와 훈독을 마치고 남긴 카드를 날짜 최근 순으로 합쳐 사진 카드 썸네일로 보인다. 책갈피를 누르면 이 기기에 남은
// 마지막 모양 그대로 보내기 시트(+ 모음에 담기)가, 훈독 카드를 누르면 다시 보내기·모음에 담기 시트가 열린다.
// 날짜 빈칸·연속일·열람 수는 없다(비처벌 원칙). 숫자는 서버 값만 쓴다.
import {
  Bookmark,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FolderCheck,
  FolderPlus,
  LayoutGrid,
  List,
  RotateCcw,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type CSSProperties, useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { HoondokButton } from "@/components/hoondok";
import { handleSegmentKeyDown } from "@/features/hoondok/segmented-keyboard";
import { formatKstMonthDay } from "@/features/hoondok/today";
import { useKstDate } from "@/features/hoondok/use-kst-date";
import { AccountLoadError } from "@/features/identity/account-load-error";
import { onboardingHref } from "@/features/identity/gate";
import { useCurrentUser } from "@/features/identity/use-current-user";
import type { CardShelf, MeditationCard, MyCardItem, MyCardsFilter } from "../api";
import { type GalleryPick, mergeGallery, pickGallery, pickReceived, type ReceivedPick } from "../collections";
import { bookColorIndex, COLLAGE_MAX, COLLAGE_PHOTOS, defaultLook, photoSrc, sourceText } from "../look";
import { prefersReducedMotion } from "../motion";
import { cardPath } from "../share";
import { readCardLook } from "../storage";
import { useMyCards, useSyncAnonReceipt } from "../use-cards";
import { useMeditationCards } from "../use-meditation-cards";
import { quoteSize } from "./bookmark-card";
import { BookmarkSearch, matchesCard } from "./bookmark-search";
import { type CollageOutcome, CollageSheet } from "./collage-sheet";
import { CollectionDetailScreen } from "./collection-detail-screen";
import { CollectionSheet, type CollectionTarget } from "./collection-sheet";
import { CollectionsPanel, useWideCollections } from "./collections-panel";
import { FanDialog } from "./fan-dialog";
import { MeditationCardSheet } from "./meditation-card-sheet";
import { HoondokMark, PhotoCard } from "./photo-card";
import { useShareFlow } from "./share-sheet";

export type BookmarksTab = MyCardsFilter | "collections";

const TABS: { id: BookmarksTab; label: string }[] = [
  { id: "received", label: "책장" },
  { id: "collections", label: "모음" },
  { id: "shared", label: "내 카드" },
];
const PICKS: { id: ReceivedPick; label: string; empty: string }[] = [
  { id: "all", label: "전체", empty: "" },
  { id: "shared", label: "보낸 것", empty: "아직 보낸 말씀 카드가 없어요." },
  { id: "collected", label: "모음에 담은 것", empty: "아직 모음에 담은 말씀 카드가 없어요." },
];
// 책등 높이는 책마다 조금씩 다르게 돌려 쓴다(시안 p4)
const SPINE_HEIGHTS = [212, 186, 200, 176, 206, 192];

function receivedLabel(iso: string): string {
  const [, month, day] = iso.split("-").map(Number);
  return `${month}월 ${day}일`;
}

/** 책등 두께: 가장 많이 모은 책 대비 장수에 비례(44~84px). 44px 은 누르는 자리 최소값이다 */
export function spineWidth(count: number, most: number): number {
  return 44 + Math.round((40 * count) / Math.max(1, most));
}

/** 보낸 시각(UTC) → KST "11월 3일" */
function sharedLabel(sharedAt: string | null): string | null {
  if (!sharedAt) return null;
  const date = new Date(sharedAt);
  return Number.isNaN(date.getTime()) ? null : formatKstMonthDay(date);
}

function Shelf({ shelves, count, onOpen }: { shelves: CardShelf[]; count: number; onOpen: (title: string) => void }) {
  const most = Math.max(...shelves.map((shelf) => shelf.count));
  const books = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ prev: false, next: false });

  useEffect(() => {
    const row = books.current;
    if (!row) return;
    function update() {
      if (!row) return;
      const prev = row.scrollLeft > 1;
      const next = row.scrollWidth - row.clientWidth - row.scrollLeft > 1;
      setEdges((old) => (old.prev === prev && old.next === next ? old : { prev, next }));
    }
    update();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(update) : null;
    observer?.observe(row);
    if (row.firstElementChild) observer?.observe(row.firstElementChild);
    row.addEventListener("scroll", update);
    return () => {
      observer?.disconnect();
      row.removeEventListener("scroll", update);
    };
  }, []);

  function turn(direction: number) {
    const row = books.current;
    if (!row) return;
    row.scrollBy({ left: direction * (row.clientWidth - 84), behavior: prefersReducedMotion() ? "instant" : "smooth" });
  }

  return (
    <div className="bks-library">
      <div className="bks-library__head">
        <h2 className="bks-list__h">내 책장</h2>
        <p className="bks-sum">
          {shelves.length}권 · 말씀 카드 {count}장
        </p>
        {(edges.prev || edges.next) && (
          <div className="bks-turn">
            <button type="button" aria-label="이전 책 보기" disabled={!edges.prev} onClick={() => turn(-1)}>
              <ChevronLeft size={20} aria-hidden="true" />
            </button>
            <button type="button" aria-label="다음 책 보기" disabled={!edges.next} onClick={() => turn(1)}>
              <ChevronRight size={20} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      <div className="bks-shelf">
        <div className="bks-books" ref={books}>
          <div className="bks-books__rack">
            {shelves.map((shelf, index) => {
              const style = {
                width: spineWidth(shelf.count, most),
                height: SPINE_HEIGHTS[index % SPINE_HEIGHTS.length],
              } as CSSProperties;
              return (
                <button
                  key={shelf.work_title}
                  type="button"
                  className={`bks-spine pc--book-${bookColorIndex(shelf.work_title)}`}
                  style={style}
                  title={shelf.work_title}
                  aria-haspopup="dialog"
                  aria-label={`${shelf.work_title}, 말씀 카드 ${shelf.count}장 펼치기`}
                  onClick={() => onOpen(shelf.work_title)}
                >
                  <span className="bks-spine__t">{shelf.work_title}</span>
                  <span className="bks-spine__n">{shelf.count}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="bks-shelf__board" aria-hidden="true" />
      </div>
      <p className="bks-hint">책을 누르면 받은 말씀 카드가 펼쳐져요</p>
    </div>
  );
}

function CardItem({ item, onCollect }: { item: MyCardItem; onCollect: () => void }) {
  const isSaved = item.collection_ids.length > 0;
  const action = isSaved ? "모음 변경" : "모음에 담기";
  return (
    <li className="bks-row">
      <Link className="bks-item" href={cardPath(item.card.id)}>
        <span className={`bks-item__rib pc--book-${bookColorIndex(item.card.work_title)}`} aria-hidden="true" />
        <span className="bks-item__bd">
          <span className="bks-item__q">{item.card.text}</span>
          <span className="bks-item__m">
            <span>{item.card.source_label}</span>
            <span>{receivedLabel(item.received_on)}</span>
            {item.shared_at && <span className="badge badge--accent">보냄</span>}
            {isSaved && <span className="badge bks-saved">모음에 담음</span>}
          </span>
        </span>
      </Link>
      <button
        type="button"
        className="bks-collect"
        aria-label={`${action} · ${item.card.text}`}
        aria-haspopup="dialog"
        title={action}
        data-saved={isSaved || undefined}
        onClick={onCollect}
      >
        {isSaved ? <FolderCheck size={19} aria-hidden="true" /> : <FolderPlus size={19} aria-hidden="true" />}
        <span>{action}</span>
      </button>
    </li>
  );
}

function CollageEntry({ month, count, onOpen }: { month: number; count: number; onOpen: () => void }) {
  return (
    <div className="bks-collage">
      <div className="bks-collage__top">
        <div className="bks-collage__bd">
          <span className="bks-collage__k">{month}월</span>
          <b>이번 달 모은 말씀</b>
          <p>
            {count > COLLAGE_MAX
              ? `이번 달 ${count}장 가운데 ${COLLAGE_MAX}장까지 골라 한 장에 담아요`
              : `${count}장을 한 장에 담아 보내요`}
          </p>
        </div>
        <span className="bks-collage__mosaic" aria-hidden="true">
          {COLLAGE_PHOTOS.map((photo) => (
            // biome-ignore lint/performance/noImgElement: 크기를 맞춘 public 정적 자산. /_next/image 는 SW 오프라인 대체·CSS 크기를 바꾼다
            <img key={photo} src={photoSrc(photo)} alt="" />
          ))}
        </span>
      </div>
      <button className="pc-cta" type="button" onClick={onOpen}>
        한 장으로 만들기
        <span className="pc-cta__ic" aria-hidden="true">
          <LayoutGrid size={22} />
        </span>
      </button>
    </div>
  );
}

function PanelStatus({ query }: { query: { isPending: boolean; refetch: () => unknown } }) {
  if (query.isPending)
    return (
      <span className="skeleton bks-skeleton" role="status" aria-busy="true" aria-label="말씀 카드를 불러오는 중" />
    );
  return (
    <div className="empty" role="status">
      <p className="empty__title">말씀 카드를 불러오지 못했어요</p>
      <p className="gd-cta">
        <HoondokButton variant="line" isSmall onClick={() => void query.refetch()}>
          다시 시도
        </HoondokButton>
      </p>
    </div>
  );
}

function ShelfPanel({ userId }: { userId: string }) {
  const query = useMyCards("received", userId);
  const today = useKstDate();
  const share = useShareFlow(userId);
  const [fanTitle, setFanTitle] = useState<string | null>(null);
  const [isCollageOpen, setIsCollageOpen] = useState(false);
  const [pick, setPick] = useState<ReceivedPick>("all");
  const [term, setTerm] = useState("");
  const [collect, setCollect] = useState<MyCardItem | null>(null);

  if (!query.data) return <PanelStatus query={query} />;
  const { items, shelves } = query.data;
  if (items.length === 0)
    return (
      <div className="empty">
        <span className="empty__ic" aria-hidden="true">
          <Bookmark size={26} />
        </span>
        <p className="empty__title">아직 받은 말씀 카드가 없어요</p>
        <p className="empty__body">오늘 훈독 화면에서 말씀 카드를 꺼내 보세요.</p>
        <p className="gd-cta">
          <Link className="btn btn-line btn--sm" href="/bookmark">
            이번 주 말씀 카드
          </Link>
        </p>
      </div>
    );

  const month = Number(today.slice(5, 7));
  const monthItems = items.filter((item) => item.received_on.startsWith(today.slice(0, 7)));
  const fanItems = fanTitle ? items.filter((item) => item.card.work_title === fanTitle) : [];

  function handleCollageDone(outcome: CollageOutcome) {
    if (outcome === "file") {
      share.setToast("이번 달 모은 말씀을 보냈어요");
      setIsCollageOpen(false);
    }
  }

  const matches = items.filter(({ card }) => matchesCard(term, card.text, card.source_label, card.work_title));
  const picked = pickReceived(matches, pick);
  const pickEmpty = PICKS.find((one) => one.id === pick)?.empty ?? "";

  return (
    <>
      <div className="bks-desk">
        <Shelf shelves={shelves} count={items.length} onOpen={setFanTitle} />
        <div className="bks-list">
          <div className="bks-list__head">
            <h2 className="bks-list__h">받은 말씀 카드</h2>
            <BookmarkSearch label="책 이름이나 구절 찾기" value={term} onChange={setTerm} />
          </div>
          <fieldset className="bks-picks" aria-label="받은 말씀 카드 고르기">
            {PICKS.map((one) => (
              <button
                key={one.id}
                type="button"
                className="bks-pick"
                aria-pressed={pick === one.id}
                onClick={() => setPick(one.id)}
              >
                {one.label} <span className="bks-pick__n">{pickReceived(matches, one.id).length}</span>
              </button>
            ))}
          </fieldset>
          {picked.length > 0 ? (
            <ul>
              {picked.map((item) => (
                <CardItem key={item.card.id} item={item} onCollect={() => setCollect(item)} />
              ))}
            </ul>
          ) : (
            <p className="bks-pick__empty" role="status">
              {term.trim() ? "일치하는 말씀 카드가 없어요. 검색어나 필터를 바꿔 보세요." : pickEmpty}
            </p>
          )}
        </div>
        {monthItems.length > 0 && (
          <CollageEntry month={month} count={monthItems.length} onOpen={() => setIsCollageOpen(true)} />
        )}
      </div>
      {collect && (
        <CollectionSheet
          target={{ kind: "bookmark", id: collect.card.id }}
          userId={userId}
          currentIds={collect.collection_ids}
          onClose={() => setCollect(null)}
        />
      )}
      {fanTitle && fanItems.length > 0 && (
        <FanDialog
          title={fanTitle}
          items={fanItems}
          onClose={() => setFanTitle(null)}
          onShare={(card) => {
            setFanTitle(null);
            share.open(card);
          }}
        />
      )}
      {isCollageOpen && (
        <CollageSheet
          items={monthItems}
          month={month}
          onClose={() => setIsCollageOpen(false)}
          onDone={handleCollageDone}
        />
      )}
      {share.view}
    </>
  );
}

/** 갤러리 고르기 — 받은 책갈피 고르기(bks-picks)와 같은 모양 */
const GALLERY_PICKS: { id: GalleryPick; label: string; empty: string }[] = [
  { id: "all", label: "전체", empty: "" },
  { id: "shared", label: "보낸 카드", empty: "아직 보낸 카드가 없어요." },
  { id: "unshared", label: "아직 안 보낸 카드", empty: "모두 보낸 카드예요." },
];

type CollectTarget = CollectionTarget & { currentIds: string[] };

function GalleryPanel({ userId }: { userId: string }) {
  const query = useMyCards("shared", userId);
  const meditations = useMeditationCards(userId);
  const [collect, setCollect] = useState<CollectTarget | null>(null);
  const [openCard, setOpenCard] = useState<MeditationCard | null>(null);
  const [pick, setPick] = useState<GalleryPick>("all");
  const [term, setTerm] = useState("");
  const [isList, setIsList] = useState(false);
  const share = useShareFlow(userId, (card) => {
    const item = query.data?.items.find((one) => one.card.id === card.id);
    setCollect({ kind: "bookmark", id: card.id, currentIds: item?.collection_ids ?? [] });
  });

  if (!query.data) return <PanelStatus query={query} />;
  if (meditations.isPending) return <PanelStatus query={meditations} />;
  // 훈독 카드를 못 읽으면 보낸 책갈피만 보이고 다시 시도 줄을 둔다(빈 갤러리로 속이지 않는다)
  const entries = mergeGallery(query.data.items, meditations.data?.items ?? []);
  const meditationError = meditations.isError ? (
    <div className="bks-gal__err" role="status">
      <p>훈독 카드를 불러오지 못했어요</p>
      <HoondokButton variant="line" isSmall onClick={() => void meditations.refetch()}>
        다시 시도
      </HoondokButton>
    </div>
  ) : null;
  if (entries.length === 0 && meditationError) return meditationError;
  if (entries.length === 0)
    return (
      <div className="empty">
        <span className="empty__ic" aria-hidden="true">
          <Bookmark size={26} />
        </span>
        <p className="empty__title">아직 남은 카드가 없어요</p>
        <p className="empty__body">훈독을 마치거나 말씀 카드를 사진 카드로 보내면 여기에 남아요.</p>
        <p className="gd-cta">
          <Link className="btn btn-line btn--sm" href="/bookmark">
            이번 주 말씀 카드
          </Link>
        </p>
      </div>
    );

  const matches = entries.filter((entry) =>
    entry.kind === "bookmark"
      ? matchesCard(term, entry.item.card.text, entry.item.card.source_label, entry.item.card.work_title)
      : matchesCard(term, entry.card.sentence, entry.card.source_label, entry.card.work_title),
  );
  const picked = pickGallery(matches, pick);
  const pickEmpty = GALLERY_PICKS.find((one) => one.id === pick)?.empty ?? "";

  return (
    <>
      <p className="bks-gal__intro">사진 카드로 만든 말씀이 남아요. 보낸 카드는 언제든 다시 보낼 수 있어요.</p>
      {meditationError}
      <div className="bks-gallery-tools">
        <fieldset className="bks-picks" aria-label="내 카드 고르기">
          {GALLERY_PICKS.map((one) => (
            <button
              key={one.id}
              type="button"
              className="bks-pick"
              aria-pressed={pick === one.id}
              onClick={() => setPick(one.id)}
            >
              {one.label} <span className="bks-pick__n">{pickGallery(matches, one.id).length}</span>
            </button>
          ))}
        </fieldset>
        <BookmarkSearch label="내 카드에서 찾기" value={term} onChange={setTerm} />
        <fieldset className="bks-mode" aria-label="내 카드 보기 방식">
          <button
            type="button"
            aria-label="사진으로 보기"
            title="사진으로 보기"
            aria-pressed={!isList}
            onClick={() => setIsList(false)}
          >
            <LayoutGrid size={19} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="목록으로 보기"
            title="목록으로 보기"
            aria-pressed={isList}
            onClick={() => setIsList(true)}
          >
            <List size={21} aria-hidden="true" />
          </button>
        </fieldset>
      </div>
      {picked.length > 0 ? (
        <ul className="bks-gal" data-list={isList || undefined}>
          {picked.map((entry) => {
            const when = sharedLabel(entry.sharedAt);
            const status = when ? `${when}에 보냄` : "아직 보내지 않음";
            const card =
              entry.kind === "bookmark"
                ? entry.item.card
                : {
                    text: entry.card.sentence,
                    source_label: entry.card.source_label,
                    work_title: entry.card.work_title,
                    volume: "",
                  };
            const look =
              entry.kind === "bookmark"
                ? (readCardLook(entry.item.card.id) ?? defaultLook(entry.item.card.id))
                : defaultLook(entry.card.record_id);
            // 긴 단락은 사진 위에 빽빽하게 넣지 않는다. 목록의 읽기 영역과 상세에는 원문을 그대로 둔다.
            const long = quoteSize(card.text) === "xs";
            const label =
              entry.kind === "bookmark"
                ? `${when ? `${when}에 보낸 카드` : "보낸 카드"}, 그대로 다시 보내기: ${card.text}`
                : `훈독 카드, ${status}: ${card.text}`;
            return (
              <li key={entry.key}>
                <button
                  type="button"
                  className="bks-gal__item"
                  aria-label={label}
                  aria-haspopup="dialog"
                  onClick={() => (entry.kind === "bookmark" ? share.open(entry.item.card) : setOpenCard(entry.card))}
                >
                  {long ? (
                    <span
                      className={`pc bks-cover pc--book-${bookColorIndex(card.work_title)}`}
                      style={look.bg === "book" ? undefined : { backgroundImage: `url("${photoSrc(look.bg)}")` }}
                      aria-hidden="true"
                    >
                      <span className="bks-cover__body">
                        <BookOpen aria-hidden="true" size={22} />
                        <span>{sourceText(card, look.src)}</span>
                        <HoondokMark />
                      </span>
                    </span>
                  ) : (
                    <PhotoCard card={card} {...look} isDecorative />
                  )}
                  <span className="bks-gal__copy" aria-hidden="true">
                    <span className="bks-gal__q">{card.text}</span>
                    {isList && <span className="bks-gal__source">{card.source_label}</span>}
                  </span>
                  <span className="bks-gal__when" aria-hidden="true">
                    {entry.kind === "meditation" && !when && (
                      <span className="bks-gal__date">{receivedLabel(entry.card.open_date)} 훈독</span>
                    )}
                    {status}
                    {entry.kind === "bookmark" && (
                      <span className="bks-gal__again">
                        <RotateCcw size={16} />
                        다시 보내기
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="bks-pick__empty" role="status">
          {term.trim() ? "일치하는 카드가 없어요. 검색어나 필터를 바꿔 보세요." : pickEmpty}
        </p>
      )}
      {openCard && (
        <MeditationCardSheet
          card={openCard}
          onClose={() => setOpenCard(null)}
          onToast={share.setToast}
          onCollect={() => {
            setOpenCard(null);
            setCollect({ kind: "meditation", id: openCard.record_id, currentIds: openCard.collection_ids });
          }}
        />
      )}
      {collect && (
        <CollectionSheet
          target={collect}
          userId={userId}
          currentIds={collect.currentIds}
          onClose={() => setCollect(null)}
        />
      )}
      {share.view}
    </>
  );
}

function bookmarksHref(filter: BookmarksTab) {
  return filter === "received" ? "/bookmarks" : `/bookmarks?filter=${filter}`;
}

export function BookmarksScreen({
  initialFilter,
  collectionId,
}: {
  initialFilter: BookmarksTab;
  collectionId?: string;
}) {
  const router = useRouter();
  const wide = useWideCollections();
  const { user, isLoading, isError, refetch } = useCurrentUser();
  // 비로그인으로 오늘 받은 책갈피가 있으면 로그인 뒤 여기서도 소급한다
  useSyncAnonReceipt();
  const [filter, setFilter] = useOptimistic(initialFilter);
  const [, startTransition] = useTransition();
  const standalone = collectionId && !wide;
  const tabUser = standalone ? null : (user?.id ?? null);
  const shared = useMyCards("shared", tabUser);
  const meditations = useMeditationCards(tabUser);

  function selectTab(tab: BookmarksTab) {
    if (tab === filter) return;
    // 탭·주소가 같은 상태로 복원되어야 모음에서 뒤로 갔을 때도 보던 탭이 열린다.
    startTransition(() => {
      setFilter(tab);
      router.replace(bookmarksHref(tab), { scroll: false });
    });
  }

  if (isLoading)
    return (
      <section className="col">
        <span className="skeleton bks-skeleton" role="status" aria-busy="true" aria-label="불러오는 중" />
      </section>
    );

  if (!user && isError)
    return (
      <section className="col">
        <AccountLoadError onRetry={() => void refetch()} />
      </section>
    );

  if (!user)
    return (
      <section className="col">
        <div className="card">
          <div className="empty">
            <span className="empty__ic" aria-hidden="true">
              <Bookmark size={28} />
            </span>
            <h2 className="empty__title">
              {collectionId ? "로그인하면 내 모음을 볼 수 있어요" : "로그인하면 받은 말씀 카드가 모여요"}
            </h2>
            <p className="empty__body">책별로 꽂힌 책장과 나만의 모음, 보낸 카드를 여기에서 볼 수 있어요.</p>
            <p className="gd-cta">
              <Link className="btn btn-primary" href={onboardingHref(bookmarksHref(initialFilter))}>
                로그인하고 말씀 카드 보기
              </Link>
            </p>
          </div>
        </div>
      </section>
    );

  if (standalone) return <CollectionDetailScreen key={collectionId} userId={user.id} collectionId={collectionId} />;

  // 내 카드 숫자는 보낸 책갈피와 훈독 카드를 합친 수다 [가정]
  const sharedCount = shared.data ? shared.data.items.length + (meditations.data?.items.length ?? 0) : undefined;
  return (
    <section className="col bks">
      <div className="bks-seg" role="tablist" onKeyDown={handleSegmentKeyDown} aria-label="말씀 카드 보기">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`bks-tab-${tab.id}`}
            aria-selected={filter === tab.id}
            tabIndex={filter === tab.id ? 0 : -1}
            aria-controls="bks-panel"
            onClick={() => selectTab(tab.id)}
          >
            {tab.label}
            {tab.id === "shared" && sharedCount !== undefined && sharedCount > 0 && (
              <span className="bks-seg__n">{sharedCount}</span>
            )}
          </button>
        ))}
      </div>
      <div id="bks-panel" key={user.id} role="tabpanel" aria-labelledby={`bks-tab-${filter}`}>
        {filter === "received" && <ShelfPanel key="received" userId={user.id} />}
        {filter === "collections" && <CollectionsPanel userId={user.id} collectionId={collectionId} wide={wide} />}
        {filter === "shared" && <GalleryPanel key="shared" userId={user.id} />}
      </div>
    </section>
  );
}
