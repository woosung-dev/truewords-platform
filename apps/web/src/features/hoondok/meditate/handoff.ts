"use client";

// "가입은 늦게" — 비로그인 진행을 로그인 뒤 계정으로 넘기는 일을 이 모듈에 모은다.
// "시작할 때 로그인"으로 바꾸면 이 모듈과 guest-draft.ts 를 떼고 /meditate 는 서버 기록만 읽으면 된다.
//
// 첫 진행을 정한다(useMeditateStart):
// - 비로그인: 탭 임시본(같은 글·같은 날) → 예전 기기 진행(localStorage, 읽고 임시본으로 옮긴 뒤 지운다) → 새 진행.
// - 로그인 + 간직 표시(간직하기 버튼으로 시작한 로그인) + 넘길 임시본(같은 글·같은 날): PUT source=guest 한 번. 보통은 레이아웃(prefs-sync.tsx)이 로그인 직후 먼저 넘기고, 이 화면은 같은 요청을 함께 쓰거나 남은 임시본을 넘긴다. 성공·409 면 임시본을 지우고, 네트워크 실패면 남겨 두고 다시 저장을 둔다.
//   서버에 오늘 마친 기록이 있으면 서버가 덮어쓰지 않는다(kept_existing) — 그 기록을 보여 준다.
//   간직 표시 없이(다른 길로) 로그인했으면 넘기지 않고 임시본도 그대로 둔다. 넘길 수 없는 임시본(다른 날·다른 글·시작 전)만 지운다.
// - 로그인 + 예전 기기 진행 + 서버 기록 없음: PUT source=guest 한 번. 끝나면 결과와 상관없이 예전 키를 모두 지운다(실패하면 보낼 대기열에 둔다).
// - 그 밖: 보낼 대기열(같은 계정·같은 글)이 있으면 그 진행, 없으면 서버 기록.
// 같은 임시본은 한 번만 보낸다 — StrictMode 의 이중 effect·다시 그리기에도 보내는 중인 약속을 함께 쓴다.
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@truewords/api-client-ts";
import { useCallback, useEffect, useRef, useState } from "react";
import type { HoondokUser } from "@/features/identity/types";
import type { AiDailyToday, MeditationRecordInput, MeditationRecordSaved } from "./api";
import { recordAPI } from "./api";
import {
  canHandOff,
  clearGuestDraft,
  clearKeepIntent,
  clearLegacyProgress,
  type GuestDraft,
  hasKeepIntent,
  isDraftFor,
  readGuestDraft,
  readLegacyProgress,
  writeGuestDraft,
} from "./guest-draft";
import { cleanProgress, freshProgress, type Progress } from "./progress";
import { applySaved, progressOf, readOutbox, useMeditateRecordQuery, writeOutbox } from "./use-meditate-record";

/** kept 오늘 이미 마친 기록이 있어 그것을 보임 · stale 날짜가 바뀌어 못 옮김 · failed 아직 저장 못 함(다시 저장) */
export type HandoffNotice = "kept" | "stale" | "failed" | null;

export type MeditateStart =
  | { kind: "loading" }
  | { kind: "error"; retry: () => void }
  | { kind: "ready"; key: string; progress: Progress; notice: HandoffNotice; retry?: () => void; recover?: () => void };

type Transfer = { kind: "saved"; saved: MeditationRecordSaved } | { kind: "stale" } | { kind: "failed" };
type TransferState = { kind: "idle" } | { kind: "running" } | Transfer;

const running = new Map<string, Promise<Transfer>>();

/** 같은 id 는 끝날 때까지 한 요청만 보낸다. after 는 결과마다 한 번만 돈다 */
function sendOnce(id: string, input: MeditationRecordInput, after: (result: Transfer) => void): Promise<Transfer> {
  const current = running.get(id);
  if (current) return current;
  const job = recordAPI
    .put(input)
    .then(
      (saved): Transfer => ({ kind: "saved", saved }),
      (error: unknown): Transfer =>
        error instanceof ApiError && error.status === 409 ? { kind: "stale" } : { kind: "failed" },
    )
    .then((result) => {
      after(result);
      return result;
    })
    .finally(() => running.delete(id));
  running.set(id, job);
  return job;
}

/** 비로그인 임시본을 계정으로 한 번 넘긴다. 레이아웃(로그인 직후)과 /meditate 가 같은 요청을 함께 쓴다 */
export function handOffDraft(queryClient: QueryClient, userId: string, draft: GuestDraft): Promise<Transfer> {
  const input = { content_id: draft.content_id, progress: cleanProgress(draft.progress), source: "guest" as const };
  return sendOnce(`draft:${userId}:${draft.content_id}:${draft.saved_at}`, input, (result) => {
    if (result.kind === "saved") applySaved(queryClient, userId, result.saved);
    // 네트워크 실패면 임시본(과 간직 표시)을 남겨 다시 저장할 수 있게 한다
    if (result.kind !== "failed") clearGuestDraft();
  });
}

function migrateLegacy(
  queryClient: QueryClient,
  userId: string,
  contentId: string,
  progress: Progress,
): Promise<Transfer> {
  const input = { content_id: contentId, progress: cleanProgress(progress), source: "guest" as const };
  return sendOnce(`legacy:${userId}:${contentId}`, input, (result) => {
    if (result.kind === "saved") applySaved(queryClient, userId, result.saved);
    if (result.kind === "failed") writeOutbox({ user_id: userId, content_id: contentId, progress, source: "guest" });
    clearLegacyProgress();
  });
}

export function useMeditateStart(
  content: AiDailyToday,
  user: HoondokUser | null,
  isUserLoading: boolean,
  isUserError: boolean,
): MeditateStart {
  const queryClient = useQueryClient();
  const userId = user?.id ?? null;
  const record = useMeditateRecordQuery(user);
  // 이 화면이 처음 그려질 때 한 번 읽는다(오늘 글을 받은 뒤 브라우저에서만 그려진다)
  const [draft] = useState(readGuestDraft);
  const [isKeeping, setIsKeeping] = useState(hasKeepIntent);
  const [legacy] = useState(() => readLegacyProgress(content));
  const [outbox] = useState(readOutbox);
  const [transfer, setTransfer] = useState<TransferState>({ kind: "idle" });
  const isMounted = useRef(true);
  // 자동으로 보내는 일(넘기기·예전 진행 올리기)은 이 화면에서 한 번만 시작한다. 다시 저장은 버튼으로만
  const hasStarted = useRef(false);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  const hasServerRecord = record.data ? record.data.record !== null : null;
  const shouldHandOff = userId !== null && isKeeping && canHandOff(draft, content);
  const shouldMigrate = userId !== null && !shouldHandOff && legacy !== null && hasServerRecord === false;

  // 처음 보낼 때는 idle 이 곧 불러오는 중이다(effect 안에서 상태를 바꾸지 않는다). 다시 저장은 running 으로 표시한다
  const runHandOff = useCallback(() => {
    if (!userId || !draft) return;
    void handOffDraft(queryClient, userId, draft).then((result) => {
      if (isMounted.current) setTransfer(result);
    });
  }, [draft, queryClient, userId]);
  const retryHandOff = useCallback(() => {
    setTransfer({ kind: "running" });
    runHandOff();
  }, [runHandOff]);

  useEffect(() => {
    if (isUserLoading || transfer.kind !== "idle") return;
    if (!userId) {
      // 간직하기로 로그인하러 갔다가 그냥 돌아왔다 — 다음에 이 탭에서 로그인하는 사람에게 넘기지 않게 표시를 지운다.
      // 로그인 여부를 못 읽은 것(연결 끊김·서버 오류)은 비로그인이 아니다 — 로그인하고 막 돌아온 사람일 수 있어 표시를 남긴다
      if (isKeeping && !isUserError) clearKeepIntent();
      // 비로그인: 다른 글·다른 날 임시본은 버리고, 예전 기기 진행은 임시본으로 옮긴다
      if (draft && !isDraftFor(draft, content)) clearGuestDraft();
      if (legacy) {
        if (!isDraftFor(draft, content)) writeGuestDraft(content, legacy);
        clearLegacyProgress();
      }
      return;
    }
    if (shouldHandOff) {
      if (!hasStarted.current) runHandOff();
      hasStarted.current = true;
      return;
    }
    // 넘길 수 없는 임시본(오래됐거나 다른 글·시작 전)은 지운다. 간직 표시 없이 로그인한 오늘 임시본은 그대로 둔다
    if (draft && !canHandOff(draft, content)) clearGuestDraft();
    if (shouldMigrate && legacy) {
      if (!hasStarted.current)
        void migrateLegacy(queryClient, userId, content.id, legacy).then((result) => {
          if (isMounted.current) setTransfer(result);
        });
      hasStarted.current = true;
      return;
    }
    if (legacy && hasServerRecord === true) clearLegacyProgress();
  }, [
    content,
    draft,
    hasServerRecord,
    isKeeping,
    isUserError,
    isUserLoading,
    legacy,
    queryClient,
    runHandOff,
    shouldHandOff,
    shouldMigrate,
    transfer.kind,
    userId,
  ]);

  if (isUserLoading) return { kind: "loading" };
  if (!userId) {
    const progress = isDraftFor(draft, content) ? draft.progress : (legacy ?? freshProgress());
    return { kind: "ready", key: "guest", progress, notice: null };
  }
  if (transfer.kind === "running" || (transfer.kind === "idle" && (shouldHandOff || shouldMigrate))) {
    return { kind: "loading" };
  }
  if (transfer.kind === "saved") {
    return {
      kind: "ready",
      key: "transferred",
      progress: progressOf(transfer.saved.record, content.id),
      notice: transfer.saved.kept_existing ? "kept" : null,
    };
  }
  if (transfer.kind === "failed") {
    if (shouldHandOff && draft)
      return { kind: "ready", key: "failed", progress: draft.progress, notice: "failed", retry: retryHandOff };
    // 예전 기기 진행은 보낼 대기열에 두었다 — 화면은 그 진행으로 이어 간다
    return { kind: "ready", key: "legacy", progress: legacy ?? freshProgress(), notice: null };
  }
  const notice: HandoffNotice = transfer.kind === "stale" ? "stale" : null;
  if (outbox && outbox.user_id === userId && outbox.content_id === content.id) {
    return { kind: "ready", key: "outbox", progress: outbox.progress, notice };
  }
  if (record.data) {
    // 일반 로그인으로 돌아왔을 때도 빈 계정에 한해 본인이 직접 오늘 임시본을 간직할 수 있다.
    const canRecover =
      transfer.kind === "idle" && !record.data.record && canHandOff(draft, content) && draft.progress.finished;
    return {
      kind: "ready",
      key: "record",
      progress: progressOf(record.data.record, content.id),
      notice,
      recover: canRecover ? () => setIsKeeping(true) : undefined,
    };
  }
  if (record.isError) return { kind: "error", retry: () => void record.refetch() };
  return { kind: "loading" };
}
