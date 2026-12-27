"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { HoondokButton } from "@/components/hoondok";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { dailyNoteKey } from "../../query-keys";
import { readGuestDaily, type SendResult, saveDailyNote, writeGuestDaily } from "../note-sync";
import { NOTE_MAX } from "../storage";
import { useDailyNote, useNoteSync } from "../use-notes";

// 입력이 멈춘 뒤 저장까지 기다리는 시간과, "저장됨" 을 띄워 두는 시간.
const SAVE_DEBOUNCE_MS = 300;
const SAVED_VISIBLE_MS = 1500;

// 프로토타입 app.html `data-screen="read"` 의 .my-note 문구.
const PLACEHOLDER = "오늘 이 말씀을 어디에서 실천해 볼까요? (선택)";

const FAILED_TEXT: Record<Exclude<SendResult, "saved">, string> = {
  retry: "아직 저장하지 못했어요. 연결되면 다시 보내요.",
  failed: "저장하지 못했어요.",
};

function noopSubscribe(): () => void {
  return () => {};
}

/**
 * SCR-PWA-003 "오늘의 한 줄" — 말씀 아래 한 줄 메모 (API-HD-113).
 * 로그인하면 계정에 저장하고 다른 기기에서도 보인다. 비로그인은 이 탭에만 두었다가 훈독의 간직하기로 로그인하면 함께 계정으로 넘긴다
 * (note-sync.ts · 남기는 조건은 meditate/guest-draft.ts).
 */
export function TodayNote({ readingDate }: { readingDate: string }) {
  const queryClient = useQueryClient();
  const { user, isLoading } = useCurrentUser();
  const userId = user?.id ?? null;
  useNoteSync(userId);
  const server = useDailyNote(userId, readingDate);
  // 비로그인 탭 임시본. 서버 스냅샷이 빈 문자열이라 SSR 과 첫 렌더가 같다
  const guestStored = useSyncExternalStore(
    noopSubscribe,
    () => readGuestDaily(readingDate),
    () => "",
  );
  // 입력 중인 값. null 이면 아직 손대지 않아 저장된 값을 그대로 보여준다 — 늦게 온 서버 값이 입력을 덮지 않는다.
  const [draft, setDraft] = useState<string | null>(null);
  // 0 이면 숨김. 저장할 때마다 올라가므로 연속 저장에도 표시 시간이 새로 시작된다.
  const [savedTick, setSavedTick] = useState(0);
  const [failure, setFailure] = useState<Exclude<SendResult, "saved"> | null>(null);
  // 아직 보내지 않은 입력 — 화면을 떠날 때 바로 보낸다
  const pending = useRef<string | null>(null);

  const isReady = !isLoading && (!userId || server.isSuccess);
  const stored = userId ? (server.data ?? "") : guestStored;
  const text = draft ?? stored;

  const send = useCallback(
    (value: string) => {
      pending.current = null;
      if (!userId) {
        writeGuestDaily(readingDate, value);
        setSavedTick((tick) => tick + 1);
        return;
      }
      void saveDailyNote(userId, readingDate, value).then((result) => {
        if (result === "saved") {
          queryClient.setQueryData(dailyNoteKey(userId, readingDate), value);
          setFailure(null);
          setSavedTick((tick) => tick + 1);
        } else {
          setFailure(result);
        }
      });
    },
    [queryClient, readingDate, userId],
  );

  // 입력이 300ms 멈춘 뒤 한 번만 저장한다 — 타자 중에는 타이머가 계속 새로 걸린다.
  useEffect(() => {
    if (draft === null) return;
    pending.current = draft;
    const timer = window.setTimeout(() => send(draft), SAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [draft, send]);

  // 300ms 안에 화면을 떠나도 적은 글을 보낸다
  useEffect(
    () => () => {
      if (pending.current !== null) send(pending.current);
    },
    [send],
  );

  useEffect(() => {
    if (savedTick === 0) return;
    const timer = window.setTimeout(() => setSavedTick(0), SAVED_VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [savedTick]);

  return (
    <div className="sect">
      <div className="sect__head">
        <h2 className="sect__title" id="today-note-label">
          오늘의 한 줄
        </h2>
        <span className="sect__meta">{userId ? "내 계정에 남아요" : "‘간직하기’로 로그인하면 계정에 남아요"}</span>
      </div>
      <textarea
        className="my-note"
        aria-labelledby="today-note-label"
        rows={3}
        maxLength={NOTE_MAX}
        placeholder={PLACEHOLDER}
        value={text}
        disabled={!isReady}
        onChange={(event) => setDraft(event.target.value)}
      />
      {/* 저장 안내와 카운터는 늘 같은 줄에 있다 — "저장됨" 이 나타나고 사라져도 줄이 움직이지 않는다. */}
      <div className="hint">
        <span aria-live="polite" data-testid="note-saved">
          {failure ? FAILED_TEXT[failure] : savedTick > 0 ? "저장됨" : ""}
        </span>
        <span className="my-note__count">{`${text.length} / ${NOTE_MAX}`}</span>
      </div>
      {failure && (
        <HoondokButton variant="line" isSmall onClick={() => send(text)}>
          다시 시도
        </HoondokButton>
      )}
      {server.isError && (
        <p className="hint" role="status">
          <span>한 줄을 불러오지 못했어요.</span>
          <HoondokButton variant="line" isSmall onClick={() => void server.refetch()}>
            다시 시도
          </HoondokButton>
        </p>
      )}
    </div>
  );
}
