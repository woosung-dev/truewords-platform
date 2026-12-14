"use client";

// 나의 책갈피 · 모음 탭 (D-1·D-3). 기본 모음이 맨 위, 그 뒤 새로 만든 순서(서버 순서 그대로). 모음은 나만 본다.
// 처음(기본 모음만 있고 비어 있음)에는 이름 예시를 보이고, 누르면 그 이름으로 바로 만든다.
import { ChevronRight, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { DialogSheet, HoondokButton } from "@/components/hoondok";
import type { CollectionSummary } from "../api";
import { COLLECTION_NAME_IDEAS } from "../collections";
import { bookColorIndex } from "../look";
import { useCollections, useCreateCollection } from "../use-collections";
import { CollectionNameForm } from "./collection-name-form";

export function collectionPath(id: string): string {
  return `/bookmarks/collections/${encodeURIComponent(id)}`;
}

function Covers({ collection }: { collection: CollectionSummary }) {
  if (collection.covers.length === 0) return <span className="bkc-covers bkc-covers--empty" aria-hidden="true" />;
  return (
    <span className="bkc-covers" aria-hidden="true">
      {collection.covers.map((cover) => (
        <span
          key={`${cover.kind}-${cover.card_id}`}
          className={`bkc-covers__b pc--book-${bookColorIndex(cover.work_title)}`}
        />
      ))}
    </span>
  );
}

export function CollectionsPanel({ userId }: { userId: string }) {
  const list = useCollections(userId);
  const create = useCreateCollection();
  const [isCreating, setIsCreating] = useState(false);

  if (list.isPending)
    return <span className="skeleton bks-skeleton" role="status" aria-busy="true" aria-label="모음을 불러오는 중" />;
  if (list.isError)
    return (
      <div className="empty" role="status">
        <p className="empty__title">모음을 불러오지 못했어요</p>
        <p className="gd-cta">
          <HoondokButton variant="line" isSmall onClick={() => void list.refetch()}>
            다시 시도
          </HoondokButton>
        </p>
      </div>
    );

  const items = list.data.items;
  // 처음 상태: 기본 모음 하나만 있고 아직 비어 있다
  const isFirst = items.length === 1 && items[0]?.is_default === true && items[0].card_count === 0;

  function handleCreate(name: string) {
    create.mutate(name, { onSuccess: () => setIsCreating(false) });
  }

  return (
    <>
      <p className="bks-lede">내가 지은 이름으로 모아요. 나만 볼 수 있어요.</p>
      <ul className="bkc-list">
        {items.map((collection) => (
          <li key={collection.id}>
            <Link className="bkc-item" href={collectionPath(collection.id)}>
              <Covers collection={collection} />
              <span className="bkc-item__bd">
                <span className="bkc-item__name">{collection.name}</span>
                <span className="bkc-item__n">
                  {collection.card_count > 0 ? `${collection.card_count}장` : "아직 담은 책갈피가 없어요"}
                </span>
              </span>
              <ChevronRight className="bkc-item__go" size={20} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
      {isFirst && (
        <div className="bkc-first">
          <p className="bkc-first__note">
            책갈피에서 ‘모음에 담기’를 누르면 이 모음에 먼저 담겨요. 이름은 바꿀 수 있어요.
          </p>
          <p className="bkc-first__h">모음을 더 만든다면 이런 이름은 어때요</p>
          <div className="bkc-ideas">
            {COLLECTION_NAME_IDEAS.map((idea) => (
              <button
                key={idea}
                type="button"
                className="bkc-idea"
                disabled={create.isPending}
                onClick={() => create.mutate(idea)}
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
      {isCreating && (
        <DialogSheet title="새 모음 만들기" onClose={() => setIsCreating(false)}>
          <CollectionNameForm
            submitLabel="만들기"
            isPending={create.isPending}
            error={create.isError ? "모음을 만들지 못했어요. 다시 눌러 주세요." : null}
            onSubmit={handleCreate}
            onCancel={() => setIsCreating(false)}
          />
        </DialogSheet>
      )}
    </>
  );
}
