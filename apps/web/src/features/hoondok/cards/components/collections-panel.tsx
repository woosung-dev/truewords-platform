"use client";

// 나의 책갈피 · 모음 탭 (D-1·D-3). 기본 모음이 맨 위, 그 뒤 새로 만든 순서(서버 순서 그대로). 모음은 나만 본다.
// 처음(기본 모음만 있고 비어 있음)에는 이름 예시를 보이고, 누르면 그 이름으로 바로 만든다.
import { Bookmark, ChevronRight, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DialogSheet, HoondokButton, useLeaveGuard } from "@/components/hoondok";
import { useMediaQuery } from "@/lib/use-media-query";
import type { CollectionSummary } from "../api";
import { COLLECTION_NAME_IDEAS } from "../collections";
import { bookColorIndex, defaultBackground, photoSrc } from "../look";
import { useCollections, useCreateCollection } from "../use-collections";
import { CollectionDetailScreen } from "./collection-detail-screen";
import { CollectionNameForm } from "./collection-name-form";

const WIDE = "(min-width: 1024px)";

/** 좁은 화면에서는 목록만 열었을 때 본문을 미리 불러오지 않는다. */
export function useWideCollections() {
  return useMediaQuery(WIDE);
}

export function collectionPath(id: string): string {
  return `/bookmarks/collections/${encodeURIComponent(id)}`;
}

function Covers({ collection }: { collection: CollectionSummary }) {
  if (collection.covers.length === 0)
    return (
      <span className="bkc-covers bkc-covers--empty" aria-hidden="true">
        <Bookmark size={15} />
      </span>
    );
  return (
    <span className="bkc-covers" aria-hidden="true">
      {collection.covers.map((cover) => (
        <span
          key={`${cover.kind}-${cover.card_id}`}
          className={`bkc-covers__b pc--book-${bookColorIndex(cover.work_title)}`}
          style={{ backgroundImage: `url("${photoSrc(defaultBackground(cover.card_id))}")` }}
        />
      ))}
    </span>
  );
}

export function CollectionsPanel({
  userId,
  collectionId,
  wide,
}: {
  userId: string;
  collectionId?: string;
  wide: boolean;
}) {
  const list = useCollections(userId);
  const items = list.data?.items ?? [];
  // 기본 모음은 맨 위에 두고, 따로 고르기 전에는 실제로 읽을 수 있는 첫 모음을 펼친다.
  const selectedId = collectionId ?? (wide ? (items.find((item) => item.card_count > 0) ?? items[0])?.id : undefined);
  return (
    <div className="bkc-browser">
      <CollectionNavigation list={list} selectedId={selectedId} wide={wide} />
      {selectedId && (
        <div className="bkc-reader">
          <CollectionDetailScreen key={selectedId} userId={userId} collectionId={selectedId} />
        </div>
      )}
    </div>
  );
}

function CollectionNavigation({
  list,
  selectedId,
  wide,
}: {
  list: ReturnType<typeof useCollections>;
  selectedId?: string;
  wide: boolean;
}) {
  const router = useRouter();
  const create = useCreateCollection();
  const [isCreating, setIsCreating] = useState(false);
  const [isNameDirty, setIsNameDirty] = useState(false);
  const closeCreate = () => {
    setIsCreating(false);
    setIsNameDirty(false);
  };
  const guard = useLeaveGuard({
    isDirty: isNameDirty,
    isBusy: create.isPending,
    title: "쓰던 모음 이름을 지우고 나갈까요?",
    body: "아직 저장하지 않은 모음 이름이 사라져요. 되돌릴 수 없어요.",
    onBack: closeCreate,
  });
  const requestClose = () => guard.requestLeave(closeCreate);

  function handleCreate(name: string) {
    create.mutate(name, {
      onSuccess: (collection) => {
        closeCreate();
        guard.leave(() => {
          if (wide) router.push(collectionPath(collection.id));
        });
      },
    });
  }

  // 목록을 다시 받지 못해도 적던 이름과 확인 창이 남게, 아래 세 return 이 모두 같은 자리에 그린다
  const createSheet = (
    <>
      {isCreating && (
        <DialogSheet title="새 모음 만들기" onClose={requestClose}>
          <CollectionNameForm
            submitLabel="만들기"
            isPending={create.isPending}
            error={create.isError ? "모음을 만들지 못했어요. 다시 눌러 주세요." : null}
            onSubmit={handleCreate}
            onCancel={requestClose}
            onDirtyChange={setIsNameDirty}
          />
        </DialogSheet>
      )}
      {guard.confirm}
    </>
  );

  if (list.isPending)
    return (
      <>
        <span className="skeleton bks-skeleton" role="status" aria-busy="true" aria-label="모음을 불러오는 중" />
        {createSheet}
      </>
    );
  if (list.isError)
    return (
      <>
        <div className="empty" role="status">
          <p className="empty__title">모음을 불러오지 못했어요</p>
          <p className="gd-cta">
            <HoondokButton variant="line" isSmall onClick={() => void list.refetch()}>
              다시 시도
            </HoondokButton>
          </p>
        </div>
        {createSheet}
      </>
    );

  const items = list.data.items;
  // 처음 상태: 기본 모음 하나만 있고 아직 비어 있다
  const isFirst = items.length === 1 && items[0]?.is_default === true && items[0].card_count === 0;

  return (
    <>
      <div className="bkc-index">
        {wide ? (
          <div className="bks-library__head">
            <h2 className="bks-list__h">내 모음</h2>
            <p className="bks-sum">{items.length}개</p>
          </div>
        ) : (
          <p className="bks-lede">내가 지은 이름으로 모아요.</p>
        )}
        <nav className="bkc-list" aria-label="모음 목록">
          {items.map((collection) => (
            <Link
              key={collection.id}
              className="bkc-item"
              href={collectionPath(collection.id)}
              aria-current={collection.id === selectedId ? "true" : undefined}
            >
              <Covers collection={collection} />
              <span className="bkc-item__bd">
                <span className="bkc-item__name">{collection.name}</span>
                <span className="bkc-item__n">{collection.card_count}장</span>
              </span>
              <ChevronRight className="bkc-item__go" size={20} aria-hidden="true" />
            </Link>
          ))}
        </nav>
        {isFirst && (
          <div className="bkc-first">
            <p className="bkc-first__note">
              말씀 카드에서 ‘모음에 담기’를 누르면 이 모음에 먼저 담겨요. 이름은 바꿀 수 있어요.
            </p>
            <p className="bkc-first__h">모음을 더 만든다면 이런 이름은 어때요</p>
            <div className="bkc-ideas">
              {COLLECTION_NAME_IDEAS.map((idea) => (
                <button
                  key={idea}
                  type="button"
                  className="bkc-idea"
                  disabled={create.isPending}
                  onClick={() => handleCreate(idea)}
                >
                  {idea}
                </button>
              ))}
            </div>
            {create.isError && !isCreating && (
              <p className="hint hint--alert" role="alert">
                모음을 만들지 못했어요. 다시 눌러 주세요.
              </p>
            )}
          </div>
        )}
        <button
          className="bkc-new"
          type="button"
          onClick={() => {
            create.reset();
            setIsCreating(true);
          }}
        >
          <Plus size={18} aria-hidden="true" />새 모음 만들기
        </button>
      </div>
      {createSheet}
    </>
  );
}
