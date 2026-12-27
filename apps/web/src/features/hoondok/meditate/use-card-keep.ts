"use client";

// 마침 화면의 "내 카드에 남기기" (API-HD-107·109·110). 로그인해서 마친 진행이 저장된 뒤(094) 오늘 카드가 없으면 저절로 남기고,
// 문장·다짐을 바꾸면 같은 카드를 고친다. 남기기·빼기·건넴은 한 줄로 차례대로 보낸다(늦게 보낸 값이 먼저 도착해 덮어쓰지 않게).
// 409(오늘 글이 아니거나 아직 안 마침)·422(그날 문장이 아님)는 상태 줄을 조용히 숨긴다. 문장·다짐은 오류 수집에 싣지 않는다.
import { useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@truewords/api-client-ts";
import { useRef, useState } from "react";
import { type MeditationCard, meditationCardsAPI } from "../cards/api";
import { useMeditationCards } from "../cards/use-meditation-cards";
import { COLLECTIONS_KEY, MEDITATION_CARDS_KEY, WEEKLY_BOOKMARK_KEY } from "../query-keys";
import { readCardOff, shouldAutoKeep, writeCardOff } from "./card-keep";

/** kept 남김 · off 남기지 않음 · failed 남기지 못함(다시 남기기) · hidden 이 글은 남길 수 없음 · idle 아직 */
export type CardKeepStatus = "idle" | "kept" | "off" | "failed" | "hidden";

const cardKey = (sentence: string, includeVow: boolean) => `${includeVow ? 1 : 0}|${sentence}`;

export function useCardKeep({
  userId,
  contentId,
  openDate,
  isSaved,
}: {
  userId: string | null;
  contentId: string;
  openDate: string;
  /** 로그인해서 마친 진행이 서버에 저장됨 */
  isSaved: boolean;
}) {
  const queryClient = useQueryClient();
  const list = useMeditationCards(userId);
  const listCard = list.data?.items.find((one) => one.open_date === openDate) ?? null;
  // undefined: 아직 이 화면에서 바꾼 적 없음(목록 값을 따른다)
  const [ownCard, setOwnCard] = useState<MeditationCard | null | undefined>(undefined);
  const [error, setError] = useState<"failed" | "hidden" | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [isRemoveFailed, setIsRemoveFailed] = useState(false);
  // 마침 화면은 진행을 읽은 뒤 브라우저에서만 그려지고, 화면은 사용자마다 새로 만든다(meditate-flow key)
  const [offDate, setOffDate] = useState<string | null>(() => (userId ? readCardOff(userId) : null));
  const queue = useRef<Promise<void>>(Promise.resolve());
  const wanted = useRef<string | null>(null);
  const started = useRef(false);

  const card = ownCard === undefined ? listCard : ownCard;
  // 모음에 담은 결과는 목록이 다시 읽혀 온다
  const collectionIds =
    (listCard && card && listCard.record_id === card.record_id ? listCard : card)?.collection_ids ?? [];
  const isSkipped = offDate === openDate;

  function enqueue(task: () => Promise<void>) {
    setIsBusy(true);
    const next = queue.current.then(task).catch(() => undefined);
    queue.current = next;
    void next.then(() => {
      if (queue.current === next) setIsBusy(false);
    });
  }

  function invalidate() {
    void queryClient.invalidateQueries({ queryKey: MEDITATION_CARDS_KEY });
    void queryClient.invalidateQueries({ queryKey: WEEKLY_BOOKMARK_KEY });
    void queryClient.invalidateQueries({ queryKey: COLLECTIONS_KEY });
  }

  function keep(sentence: string, includeVow: boolean) {
    wanted.current = cardKey(sentence, includeVow);
    enqueue(async () => {
      try {
        const saved = await meditationCardsAPI.keep({ content_id: contentId, sentence, include_vow: includeVow });
        setOwnCard(saved);
        setError(null);
        invalidate();
      } catch (caught) {
        wanted.current = null;
        const isRefused = caught instanceof ApiError && (caught.status === 409 || caught.status === 422);
        setError(isRefused ? "hidden" : "failed");
      }
    });
  }

  /** 문장·다짐이 정해질 때마다 부른다: 아직 없으면 저절로 남기고, 남긴 카드와 다르면 고친다 */
  function sync(sentence: string, includeVow: boolean) {
    if (!userId || !isSaved || error === "hidden") return;
    if (
      shouldAutoKeep({
        isSignedIn: true,
        isSaved,
        // 첫 조회가 실패해도 isPending 은 false 다 — 읽은 값이 있을 때만 "오늘 카드 없음"으로 본다
        isListReady: list.data !== undefined,
        hasCard: Boolean(card),
        isSkipped,
        isStarted: started.current,
      })
    ) {
      started.current = true;
      keep(sentence, includeVow);
      return;
    }
    if (!card || error) return;
    const next = cardKey(sentence, includeVow);
    if (next === cardKey(card.sentence, card.include_vow) || next === wanted.current) return;
    keep(sentence, includeVow);
  }

  function remove() {
    if (!userId || !card) return;
    const recordId = card.record_id;
    enqueue(async () => {
      try {
        await meditationCardsAPI.remove(recordId);
      } catch (caught) {
        // 이미 없는 카드(404)는 뺀 것과 같다
        if (!(caught instanceof ApiError && caught.status === 404)) {
          setIsRemoveFailed(true);
          return;
        }
      }
      wanted.current = null;
      writeCardOff(userId, openDate);
      setOffDate(openDate);
      setOwnCard(null);
      setError(null);
      setIsRemoveFailed(false);
      invalidate();
    });
  }

  function keepAgain(sentence: string, includeVow: boolean) {
    if (!userId) return;
    writeCardOff(userId, null);
    setOffDate(null);
    started.current = true;
    keep(sentence, includeVow);
  }

  /** 보내기가 끝났을 때(공유 창 완료·복사 성공). 남긴 카드가 있을 때만 건넴을 적는다 */
  function markShared() {
    if (!card) return;
    const recordId = card.record_id;
    enqueue(async () => {
      try {
        setOwnCard(await meditationCardsAPI.shared(recordId));
        invalidate();
      } catch {
        // 건넴 표시는 못 해도 보내기는 이미 끝났다
      }
    });
  }

  const status: CardKeepStatus = !userId
    ? "idle"
    : error === "hidden"
      ? "hidden"
      : card && !error
        ? "kept"
        : error === "failed"
          ? "failed"
          : isSkipped
            ? "off"
            : "idle";

  return { card, collectionIds, status, isBusy, isRemoveFailed, sync, remove, keepAgain, markShared };
}
