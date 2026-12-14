"use client";

// 모음 하나 보기 (D-4). 담은 책갈피 목록 + 줄마다 "모음에서 빼기", 점 세 개 메뉴로 이름 바꾸기·모음 지우기.
// 기본 모음은 지울 수 없다(서버도 409). 모음에서 빼거나 모음을 지워도 받은 책갈피는 책장에 그대로 남는다.
// 훈독을 마치고 남긴 카드도 담은 때 순서로 섞어 보인다(빼기는 API-HD-112). 훈독 카드는 따로 여는 화면이 없어 링크를 걸지 않는다.
import { Bookmark, Ellipsis } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DialogSheet, HoondokButton } from "@/components/hoondok";
import { onboardingHref } from "@/features/identity/gate";
import { useCurrentUser } from "@/features/identity/use-current-user";
import type { CollectionDetail } from "../api";
import { mergeCollectionItems } from "../collections";
import { bookColorIndex } from "../look";
import { cardPath } from "../share";
import {
  useCollection,
  useDeleteCollection,
  useRemoveFromCollection,
  useRemoveMeditationFromCollection,
  useRenameCollection,
} from "../use-collections";
import { CollectionNameForm } from "./collection-name-form";

const LIST_HREF = "/bookmarks?filter=collections";

function receivedLabel(iso: string): string {
  const [, month, day] = iso.split("-").map(Number);
  return `${month}월 ${day}일`;
}

function MenuSheet({ collection, onClose }: { collection: CollectionDetail; onClose: () => void }) {
  const router = useRouter();
  const rename = useRenameCollection();
  const remove = useDeleteCollection();
  const [mode, setMode] = useState<"menu" | "rename" | "delete">("menu");

  if (mode === "rename")
    return (
      <DialogSheet title="모음 이름 바꾸기" onClose={onClose}>
        <CollectionNameForm
          initial={collection.name}
          submitLabel="바꾸기"
          isPending={rename.isPending}
          error={rename.isError ? "이름을 바꾸지 못했어요. 다시 눌러 주세요." : null}
          onSubmit={(name) => rename.mutate({ id: collection.id, name }, { onSuccess: onClose })}
          onCancel={onClose}
        />
      </DialogSheet>
    );

  if (mode === "delete")
    return (
      <DialogSheet title="이 모음을 지울까요?" onClose={onClose}>
        <p className="bkc-sheet__note">‘{collection.name}’ 모음만 지워져요. 담은 책갈피는 책장에 그대로 있어요.</p>
        {remove.isError && (
          <p className="hint hint--alert" role="alert">
            지우지 못했어요. 다시 눌러 주세요.
          </p>
        )}
        <div className="js-close__cta">
          <HoondokButton
            isLoading={remove.isPending}
            onClick={() => remove.mutate(collection.id, { onSuccess: () => router.replace(LIST_HREF) })}
          >
            모음 지우기
          </HoondokButton>
          <HoondokButton variant="line" onClick={onClose}>
            그만두기
          </HoondokButton>
        </div>
      </DialogSheet>
    );

  return (
    <DialogSheet title={collection.name} onClose={onClose}>
      <div className="js-close__cta">
        <HoondokButton variant="line" onClick={() => setMode("rename")}>
          이름 바꾸기
        </HoondokButton>
        {!collection.is_default && (
          <HoondokButton variant="line" onClick={() => setMode("delete")}>
            모음 지우기
          </HoondokButton>
        )}
        <HoondokButton variant="line" onClick={onClose}>
          닫기
        </HoondokButton>
      </div>
      {collection.is_default && (
        <p className="bkc-sheet__note">처음 만들어진 모음은 지울 수 없어요. 이름은 바꿀 수 있어요.</p>
      )}
    </DialogSheet>
  );
}

function Detail({ collection }: { collection: CollectionDetail }) {
  const removeItem = useRemoveFromCollection();
  const removeMeditation = useRemoveMeditationFromCollection();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const entries = mergeCollectionItems(collection);
  const hasMeditation = entries.some((entry) => entry.kind === "meditation");

  return (
    <section className="col bkc-detail">
      <div className="bkc-detail__head">
        <h1 className="bkc-detail__name">{collection.name}</h1>
        <button
          className="bkc-detail__menu"
          type="button"
          aria-label="모음 이름 바꾸기·지우기"
          aria-haspopup="dialog"
          onClick={() => setIsMenuOpen(true)}
        >
          <Ellipsis size={22} aria-hidden="true" />
        </button>
      </div>
      <p className="bkc-detail__meta">{collection.card_count}장 · 나만 볼 수 있어요</p>
      {entries.length === 0 ? (
        <div className="empty">
          <span className="empty__ic" aria-hidden="true">
            <Bookmark size={26} />
          </span>
          <p className="empty__title">아직 담은 책갈피가 없어요</p>
          <p className="empty__body">책갈피에서 ‘모음에 담기’를 누르면 여기에 모여요.</p>
          <p className="gd-cta">
            <Link className="btn btn-line btn--sm" href="/bookmark">
              오늘의 책갈피
            </Link>
          </p>
        </div>
      ) : (
        <ul className="bkc-rows">
          {entries.map((item) =>
            item.kind === "meditation" ? (
              <li key={`meditation-${item.card.record_id}`} className="bkc-row">
                <div className="bkc-row__card">
                  <span
                    className={`bkc-row__rib pc--book-${bookColorIndex(item.card.work_title)}`}
                    aria-hidden="true"
                  />
                  <span className="bkc-row__bd">
                    <span className="bkc-row__q">{item.card.sentence}</span>
                    <span className="bkc-row__m">
                      {item.card.source_label} · {receivedLabel(item.card.open_date)} 훈독
                    </span>
                  </span>
                </div>
                <button
                  className="bkc-row__out"
                  type="button"
                  disabled={removeMeditation.isPending && removeMeditation.variables?.recordId === item.card.record_id}
                  onClick={() => removeMeditation.mutate({ id: collection.id, recordId: item.card.record_id })}
                >
                  모음에서 빼기
                </button>
              </li>
            ) : (
              <li key={`bookmark-${item.card.id}`} className="bkc-row">
                <Link className="bkc-row__card" href={cardPath(item.card.id)}>
                  <span
                    className={`bkc-row__rib pc--book-${bookColorIndex(item.card.work_title)}`}
                    aria-hidden="true"
                  />
                  <span className="bkc-row__bd">
                    <span className="bkc-row__q">{item.card.text}</span>
                    <span className="bkc-row__m">
                      {item.card.source_label} · {receivedLabel(item.received_on)}
                    </span>
                  </span>
                </Link>
                <button
                  className="bkc-row__out"
                  type="button"
                  disabled={removeItem.isPending && removeItem.variables?.cardId === item.card.id}
                  onClick={() => removeItem.mutate({ id: collection.id, cardId: item.card.id })}
                >
                  모음에서 빼기
                </button>
              </li>
            ),
          )}
        </ul>
      )}
      {(removeItem.isError || removeMeditation.isError) && (
        <p className="hint hint--alert" role="alert">
          빼지 못했어요. 다시 눌러 주세요.
        </p>
      )}
      <p className="bkc-detail__note">
        {hasMeditation
          ? "모음에서 빼도 책갈피는 책장에, 훈독 카드는 내 카드에 그대로 있어요."
          : "모음에서 빼도 책갈피는 책장에 그대로 있어요."}
      </p>
      {isMenuOpen && <MenuSheet collection={collection} onClose={() => setIsMenuOpen(false)} />}
    </section>
  );
}

export function CollectionDetailScreen({ collectionId }: { collectionId: string }) {
  const { user, isLoading } = useCurrentUser();
  const query = useCollection(user?.id ?? null, collectionId);

  if (isLoading || (user && query.isPending))
    return (
      <section className="col">
        <span className="skeleton bks-skeleton" role="status" aria-busy="true" aria-label="모음을 불러오는 중" />
      </section>
    );

  if (!user)
    return (
      <section className="col">
        <div className="card">
          <div className="empty">
            <h2 className="empty__title">로그인하면 내 모음을 볼 수 있어요</h2>
            <p className="gd-cta">
              <Link className="btn btn-primary" href={onboardingHref(LIST_HREF)}>
                시작하기
              </Link>
            </p>
          </div>
        </div>
      </section>
    );

  if (query.isError)
    return (
      <section className="col">
        <div className="empty" role="status">
          <p className="empty__title">모음을 불러오지 못했어요</p>
          <p className="gd-cta">
            <HoondokButton variant="line" isSmall onClick={() => void query.refetch()}>
              다시 시도
            </HoondokButton>
          </p>
        </div>
      </section>
    );

  if (!query.data)
    return (
      <section className="col">
        <div className="empty" role="status">
          <p className="empty__title">이 모음을 찾을 수 없어요</p>
          <p className="gd-cta">
            <Link className="btn btn-line btn--sm" href={LIST_HREF}>
              모음 목록으로
            </Link>
          </p>
        </div>
      </section>
    );

  return <Detail collection={query.data} />;
}
