"use client";

// 로그인한 사람의 네 단계 훈독 저장(API-HD-094). 진행의 원본은 서버이고 기기에는 남기지 않는다.
// - 읽기: 오늘 편성 글의 내 기록을 GET 한다(홈 항목과 /meditate 가 같은 캐시를 본다).
// - 쓰기: 단계 이동·밑줄·선택·기도·마침은 바로, 글 입력은 1.5초 멈추면 마지막 값만 PUT 한다. 한 번에 한 요청만 보내고
//   보내는 동안 바뀐 값은 마지막 것만 이어서 보낸다(늦게 보낸 값이 먼저 도착해 덮어쓰지 않게).
// - 실패: 다시 보내 볼 만한 실패(네트워크·5xx·401)면 마지막 진행 한 건을 localStorage "hoondok:outbox:meditate" 에 둔다.
//   원본이 아니라 보낼 대기열이다 — online 이벤트·다음 진입 때 다시 보내고 성공하면 지운다. 키가 "hoondok:" 접두라 로그아웃·기기 정리가 함께 지운다.
// - 마친 진행이 저장되면 서버가 오늘 meditate 마침도 남기므로 진행 상태 캐시(PROGRESS_KEYS)를 다시 읽는다.
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { readDeviceOwner } from "@/features/identity/device-owner";
import type { HoondokUser } from "@/features/identity/types";
import { safeLocalStorage } from "@/lib/safe-storage";
import { isRetryable } from "../api-errors";
import { MEDITATE_PAST_KEY, meditateRecordKey, PROGRESS_KEYS, WEEKLY_BOOKMARK_KEY } from "../query-keys";
import { type MeditationRecord, type MeditationRecordSaved, type MyMeditationRecord, recordAPI } from "./api";
import { clearGuestDraft } from "./guest-draft";
import { cleanProgress, freshProgress, type Progress, readProgress } from "./progress";

/** 글 입력은 이만큼 멈추면 보낸다 */
export const TYPING_DELAY_MS = 1500;
const OUTBOX_KEY = "hoondok:outbox:meditate";

export type RecordSource = "user" | "guest";
export type SaveMode = "now" | "typing";
/** saved 서버와 같음 · pending 보낼 값이 남음 · failed 마지막 저장 실패 */
export type SaveStatus = "saved" | "pending" | "failed";

type Outbox = { user_id: string; content_id: string; progress: Progress; source: RecordSource; saved_at: number };

export function readOutbox(): Outbox | null {
  try {
    const raw = safeLocalStorage()?.getItem(OUTBOX_KEY);
    if (!raw) return null;
    const data: unknown = JSON.parse(raw);
    if (typeof data !== "object" || data === null) return null;
    const box = data as Record<string, unknown>;
    if (typeof box.user_id !== "string" || typeof box.content_id !== "string") return null;
    return {
      user_id: box.user_id,
      content_id: box.content_id,
      progress: readProgress(box.progress),
      source: box.source === "guest" ? "guest" : "user",
      saved_at: typeof box.saved_at === "number" ? box.saved_at : 0,
    };
  } catch {
    return null;
  }
}

export function writeOutbox(box: Omit<Outbox, "saved_at">): void {
  try {
    safeLocalStorage()?.setItem(OUTBOX_KEY, JSON.stringify({ ...box, saved_at: Date.now() }));
  } catch {
    // 용량·차단 — 화면 상태는 남아 있고 다음 변경 때 다시 보낸다
  }
}

export function clearOutbox(): void {
  try {
    safeLocalStorage()?.removeItem(OUTBOX_KEY);
  } catch {
    // 차단
  }
}

/** 오늘 글의 기록이면 그 진행, 아니면 새 진행 */
export function progressOf(record: MeditationRecord | null | undefined, contentId: string): Progress {
  return record && record.content_id === contentId ? readProgress(record.progress) : freshProgress();
}

export function useMeditateRecordQuery(user: HoondokUser | null) {
  return useQuery({
    queryKey: meditateRecordKey(user?.id ?? null),
    queryFn: recordAPI.mine,
    enabled: Boolean(user),
    staleTime: 30_000,
    retry: 1,
  });
}

/** 저장 성공 뒤 캐시 — 홈 항목이 같은 기록을 보고, 마쳤으면 요약·정성·기록·함께 읽기를 다시 읽는다 */
export function applySaved(queryClient: QueryClient, userId: string, saved: MeditationRecordSaved): void {
  queryClient.setQueryData<MyMeditationRecord>(meditateRecordKey(userId), { record: saved.record });
  if (saved.record.progress.finished === true || saved.completion_recorded) {
    for (const queryKey of PROGRESS_KEYS) void queryClient.invalidateQueries({ queryKey });
    // 마친 날은 지난 훈독에 새로 남는다
    void queryClient.invalidateQueries({ queryKey: MEDITATE_PAST_KEY });
    // 마친 날의 줄이 이번 주 말씀 카드에 엮인다
    void queryClient.invalidateQueries({ queryKey: WEEKLY_BOOKMARK_KEY });
  }
}

export function useMeditateRecord(contentId: string, user: HoondokUser | null) {
  const queryClient = useQueryClient();
  const userId = user?.id ?? null;
  const [status, setStatus] = useState<SaveStatus>("saved");
  // 이 화면에서 한 번이라도 저장에 성공했는지 — 넘기기 실패 안내를 거둔다
  const [hasSaved, setHasSaved] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typed = useRef<Progress | null>(null);
  const isSending = useRef(false);
  const queued = useRef<{ progress: Progress; source: RecordSource } | null>(null);
  const isMounted = useRef(true);
  const [startOwner] = useState(readDeviceOwner);

  const send = useCallback(
    function send(progress: Progress, source: RecordSource = "user") {
      if (!userId) return;
      if (isSending.current) {
        queued.current = { progress, source };
        return;
      }
      isSending.current = true;
      if (isMounted.current) setStatus("pending");
      recordAPI
        .put({ content_id: contentId, progress: cleanProgress(progress), source })
        .then((saved) => {
          clearOutbox();
          // 서버가 원본이 됐으니 남은 탭 임시본은 다시 넘기지 않는다
          clearGuestDraft();
          applySaved(queryClient, userId, saved);
          if (!isMounted.current) return;
          setHasSaved(true);
          if (!queued.current && !typed.current) setStatus("saved");
        })
        .catch((error: unknown) => {
          if (isRetryable(error)) writeOutbox({ user_id: userId, content_id: contentId, progress, source });
          else clearOutbox();
          if (isMounted.current && !queued.current) setStatus("failed");
        })
        .finally(() => {
          isSending.current = false;
          const next = queued.current;
          queued.current = null;
          if (next) send(next.progress, next.source);
        });
    },
    [contentId, queryClient, userId],
  );

  /** 기다리는 글 입력이 있으면 지금 보낸다(화면을 떠나거나 다른 동작을 할 때) */
  const flushTyped = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const progress = typed.current;
    typed.current = null;
    // 이 화면을 연 뒤 다른 계정이 로그인했으면 쿠키는 이미 그 계정 것이라 보내지 않는다.
    // 주인 표시가 없거나(저장소 차단 등) 열 때부터 다른 계정이었으면(앞 사람 표시가 남은 것) 보낸다
    const owner = readDeviceOwner();
    if (progress && (!owner || owner === userId || owner === startOwner)) send(progress);
  }, [send, startOwner, userId]);

  const save = useCallback(
    (progress: Progress, mode: SaveMode = "now") => {
      if (!userId) return;
      if (mode === "typing") {
        typed.current = progress;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(flushTyped, TYPING_DELAY_MS);
        setStatus("pending");
        return;
      }
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      typed.current = null;
      send(progress);
    },
    [flushTyped, send, userId],
  );

  useEffect(() => {
    isMounted.current = true;
    const onHide = () => {
      if (document.visibilityState === "hidden") flushTyped();
    };
    window.addEventListener("pagehide", flushTyped);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      isMounted.current = false;
      window.removeEventListener("pagehide", flushTyped);
      document.removeEventListener("visibilitychange", onHide);
      flushTyped();
    };
  }, [flushTyped]);

  // 대기열: 들어올 때와 다시 연결될 때 보낸다. 다른 날 글이면 버린다. 다른 계정 것은 건드리지 않는다(기기 주인 정리가 지운다).
  useEffect(() => {
    if (!userId) return;
    const flushOutbox = () => {
      const box = readOutbox();
      if (!box || box.user_id !== userId || isSending.current) return;
      if (box.content_id !== contentId) {
        clearOutbox();
        return;
      }
      send(box.progress, box.source);
    };
    flushOutbox();
    window.addEventListener("online", flushOutbox);
    return () => window.removeEventListener("online", flushOutbox);
  }, [contentId, send, userId]);

  return { status, hasSaved, save };
}
