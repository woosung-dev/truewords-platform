"use client";

// 모음에 담기 시트 (D-2). 체크 목록(기본 모음 맨 위) + 시트 안에서 새 모음 만들기 + "담기" 한 번(API-HD-105 PUT).
// 처음 체크: 아직 어느 모음에도 없으면 기본 모음, 이미 담겼으면 지금 상태(collections.ts initialChecked).
// 받은 책갈피(서버 목록에 있는 카드)만 담을 수 있다 — 그 전에는 버튼을 잠근다(PUT 422 방지).
// 훈독을 마치고 남긴 카드도 같은 시트로 담는다(target.kind="meditation" → API-HD-111).
import { Check, Plus } from "lucide-react";
import { useState } from "react";
import { DialogSheet, HoondokButton, useLeaveGuard } from "@/components/hoondok";
import { initialChecked, savedLabel } from "../collections";
import { useMyCards } from "../use-cards";
import {
  useCollections,
  useCreateCollection,
  useSetCardCollections,
  useSetMeditationCollections,
} from "../use-collections";
import { CollectionNameForm } from "./collection-name-form";

/** 담을 대상: 받은 책갈피(card id) 또는 훈독 카드(record id) */
export type CollectionTarget = { kind: "bookmark" | "meditation"; id: string };

export function CollectionSheet({
  target,
  userId,
  currentIds,
  onClose,
}: {
  target: CollectionTarget;
  userId: string;
  currentIds: string[];
  onClose: () => void;
}) {
  const list = useCollections(userId);
  const create = useCreateCollection();
  const saveCard = useSetCardCollections();
  const saveMeditation = useSetMeditationCollections();
  const save = target.kind === "meditation" ? saveMeditation : saveCard;
  // 사용자가 건드리기 전에는 null — 목록이 온 뒤 initialChecked 로 정한다(새로 읽어도 손댄 체크를 덮지 않는다)
  const [touched, setTouched] = useState<string[] | null>(null);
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
    onBack: onClose,
  });
  const items = list.data?.items ?? [];
  const checked = touched ?? initialChecked(items, currentIds);

  function toggle(id: string) {
    setTouched(checked.includes(id) ? checked.filter((one) => one !== id) : [...checked, id]);
  }

  function handleCreate(name: string) {
    create.mutate(name, {
      onSuccess: (created) => {
        setTouched([...checked, created.id]);
        closeCreate();
      },
    });
  }

  return (
    <>
      <DialogSheet title="모음에 담기" onClose={() => guard.requestLeave(onClose)} showCloseButton>
        {list.isPending ? (
          <span className="skeleton bkc-sheet__skel" role="status" aria-busy="true" aria-label="모음을 불러오는 중" />
        ) : list.isError ? (
          <div className="bkc-sheet__err" role="status">
            <p>모음을 불러오지 못했어요</p>
            <HoondokButton variant="line" isSmall onClick={() => void list.refetch()}>
              다시 시도
            </HoondokButton>
          </div>
        ) : (
          <ul className="bkc-checks">
            {items.map((collection) => {
              const isOn = checked.includes(collection.id);
              return (
                <li key={collection.id}>
                  <label className="bkc-check">
                    <input type="checkbox" checked={isOn} onChange={() => toggle(collection.id)} />
                    <span className="bkc-check__box" aria-hidden="true">
                      {isOn && <Check size={16} strokeWidth={3} />}
                    </span>
                    <span className="bkc-check__name">{collection.name}</span>
                    <span className="bkc-check__n">{collection.card_count}장</span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        {isCreating ? (
          <CollectionNameForm
            submitLabel="만들기"
            isPending={create.isPending}
            error={create.isError ? "모음을 만들지 못했어요. 다시 눌러 주세요." : null}
            onSubmit={handleCreate}
            onCancel={() => guard.requestLeave(closeCreate)}
            onDirtyChange={setIsNameDirty}
          />
        ) : (
          list.isSuccess && (
            <button className="bkc-new" type="button" onClick={() => setIsCreating(true)}>
              <Plus size={18} aria-hidden="true" />새 모음 만들기
            </button>
          )
        )}
        <p className="bkc-sheet__note">여러 모음에 함께 담을 수 있어요.</p>
        {save.isError && (
          <p className="hint hint--alert" role="alert">
            담지 못했어요. 다시 눌러 주세요.
          </p>
        )}
        <div className="js-close__cta">
          <HoondokButton
            disabled={!list.isSuccess || isCreating}
            isLoading={save.isPending}
            onClick={() =>
              target.kind === "meditation"
                ? saveMeditation.mutate({ recordId: target.id, collectionIds: checked }, { onSuccess: onClose })
                : saveCard.mutate({ cardId: target.id, collectionIds: checked }, { onSuccess: onClose })
            }
          >
            담기
          </HoondokButton>
        </div>
      </DialogSheet>
      {guard.confirm}
    </>
  );
}

/**
 * 한 책갈피의 "모음에 담기" 상태와 시트. 로그인한 사람만 쓴다(userId 가 없으면 isShown=false).
 * 담은 모음 이름은 그 책갈피가 어딘가에 담겼거나 시트를 열 때만 목록을 읽어 만든다.
 */
export function useCollectionAdd(cardId: string, userId: string | null) {
  const [isOpen, setIsOpen] = useState(false);
  const mine = useMyCards("received", userId);
  const item = mine.data?.items.find((one) => one.card.id === cardId);
  const currentIds = item?.collection_ids ?? [];
  const list = useCollections(userId, isOpen || currentIds.length > 0);
  const names = currentIds.flatMap((id) => list.data?.items.find((collection) => collection.id === id)?.name ?? []);

  return {
    isShown: Boolean(userId),
    /** 서버가 받은 책갈피로 알고 있을 때만 담을 수 있다 */
    isReady: Boolean(item),
    isSaved: currentIds.length > 0,
    label: savedLabel(names),
    open: () => setIsOpen(true),
    view:
      isOpen && userId && item ? (
        <CollectionSheet
          target={{ kind: "bookmark", id: cardId }}
          userId={userId}
          currentIds={currentIds}
          onClose={() => setIsOpen(false)}
        />
      ) : null,
  };
}
