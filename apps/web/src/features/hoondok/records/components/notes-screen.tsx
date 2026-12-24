"use client";

// SCR-PWA-035 나의 한 줄 (`/records/notes`). 계정에 남은 오늘의 한 줄·마음 한 장 한 줄·묵상 답을 날짜 최신순으로 다시 읽는다(API-HD-114·116·147).
// 수는 세지 않는다(DEC-PWA-019). 들어올 때 이 기기에 남은 글을 먼저 계정으로 보낸다(note-sync). 줄마다 확인 한 번 뒤 지운다(API-HD-117).
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { DialogSheet, HoondokButton } from "@/components/hoondok";
import { onboardingHref } from "@/features/identity/gate";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { cardDayLabel } from "../../cards/format";
import { PAST_PATH } from "../../meditate/past";
import type { NoteKind } from "../../note/notes-api";
import { type MeditateNote, useMeditateNotesList, useRemoveMeditateNote } from "../../note/use-meditate-notes";
import { type Note, useNoteSync, useNotesList, useRemoveNote } from "../../note/use-notes";
import { aiSummaryListKey } from "../../query-keys";
import { summariesAPI } from "../../summaries/api";

export const NOTES_RECORDS_PATH = "/records/notes";

const SECTIONS: readonly { kind: NoteKind; title: string; empty: string }[] = [
  { kind: "daily", title: "오늘의 한 줄", empty: "오늘 훈독에서 적은 한 줄이 여기에 모여요." },
  { kind: "pray", title: "마음 한 장에 적은 한 줄", empty: "마음 한 장에서 적은 한 줄이 여기에 모여요." },
];

function NotesSection({
  userId,
  kind,
  title,
  empty,
}: {
  userId: string;
  kind: NoteKind;
  title: string;
  empty: string;
}) {
  const list = useNotesList(userId, kind);
  const remove = useRemoveNote(userId, kind);
  const [confirming, setConfirming] = useState<Note | null>(null);
  const notes = list.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <div className="sect">
      <div className="sect__head">
        <h2 className="sect__title">{title}</h2>
      </div>
      {list.isError ? (
        <div className="card rc-empty">
          <div className="empty gd-empty" role="status">
            <p className="empty__body">한 줄을 불러오지 못했어요.</p>
            <HoondokButton variant="line" isSmall onClick={() => void list.refetch()}>
              다시 시도
            </HoondokButton>
          </div>
        </div>
      ) : list.isPending ? (
        <div className="card rc-listcard" aria-busy="true" />
      ) : notes.length === 0 ? (
        <div className="card rc-empty">
          <div className="empty gd-empty">
            <p className="empty__body">{empty}</p>
          </div>
        </div>
      ) : (
        <>
          <div className="card rc-listcard">
            <ul className="rc-lines">
              {notes.map((note) => (
                <li key={note.id}>
                  <time dateTime={note.note_date}>{cardDayLabel(note.note_date)}</time>
                  <p>{note.text}</p>
                  <button
                    className="rc-lines__rm"
                    type="button"
                    aria-label={`${cardDayLabel(note.note_date)} 한 줄 지우기`}
                    onClick={() => {
                      remove.reset();
                      setConfirming(note);
                    }}
                  >
                    지우기
                  </button>
                </li>
              ))}
            </ul>
          </div>
          {list.hasNextPage && (
            <p className="gd-cta">
              <HoondokButton
                variant="line"
                isSmall
                disabled={list.isFetchingNextPage}
                onClick={() => void list.fetchNextPage()}
              >
                더 보기
              </HoondokButton>
            </p>
          )}
        </>
      )}
      {remove.isError && !confirming && (
        <p className="hint hint--alert" role="alert">
          지우지 못했어요. 다시 눌러 주세요.
        </p>
      )}
      {confirming && (
        <DialogSheet title="이 한 줄을 지울까요?" onClose={() => setConfirming(null)}>
          <p className="bkc-sheet__note">{cardDayLabel(confirming.note_date)}에 적은 한 줄이 계정에서 지워져요.</p>
          <div className="js-close__cta">
            <HoondokButton
              onClick={() => {
                remove.mutate(confirming);
                setConfirming(null);
              }}
            >
              지우기
            </HoondokButton>
            <HoondokButton variant="line" onClick={() => setConfirming(null)}>
              그만두기
            </HoondokButton>
          </div>
        </DialogSheet>
      )}
    </div>
  );
}

/** 묵상 답(API-HD-147) — 질문과 답, 날짜·요약 제목. 요약 제목은 공개 요약 목록 한 번으로 찾는다(내려간 요약이면 제목 없이) */
function MeditateSection({ userId }: { userId: string }) {
  const list = useMeditateNotesList(userId);
  const remove = useRemoveMeditateNote(userId);
  const summaries = useQuery({
    queryKey: aiSummaryListKey(),
    queryFn: ({ signal }) => summariesAPI.list(signal),
    retry: false,
    staleTime: 5 * 60_000,
  });
  const titles = new Map((summaries.data ?? []).map((item) => [item.id, item.title]));
  const [confirming, setConfirming] = useState<MeditateNote | null>(null);
  const notes = list.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <div className="sect">
      <div className="sect__head">
        <h2 className="sect__title">AI 요약 묵상</h2>
      </div>
      {list.isError ? (
        <div className="card rc-empty">
          <div className="empty gd-empty" role="status">
            <p className="empty__body">묵상을 불러오지 못했어요.</p>
            <HoondokButton variant="line" isSmall onClick={() => void list.refetch()}>
              다시 시도
            </HoondokButton>
          </div>
        </div>
      ) : list.isPending ? (
        <div className="card rc-listcard" aria-busy="true" />
      ) : notes.length === 0 ? (
        <div className="card rc-empty">
          <div className="empty gd-empty">
            <p className="empty__body">AI 요약 묵상 카드에 적은 답이 여기에 모여요.</p>
          </div>
        </div>
      ) : (
        <>
          <div className="card rc-listcard">
            <ul className="rc-lines">
              {notes.map((note) => (
                <li key={note.id}>
                  <span className="rc-lines__meta">
                    <time dateTime={note.note_date}>{cardDayLabel(note.note_date)}</time>
                    {` · ${titles.has(note.summary_id) ? `${titles.get(note.summary_id)} 묵상` : "묵상"}`}
                  </span>
                  <p className="rc-lines__q">{note.question}</p>
                  <p>{note.text}</p>
                  <button
                    className="rc-lines__rm"
                    type="button"
                    aria-label={`${cardDayLabel(note.note_date)} 묵상 지우기`}
                    onClick={() => {
                      remove.reset();
                      setConfirming(note);
                    }}
                  >
                    지우기
                  </button>
                </li>
              ))}
            </ul>
          </div>
          {list.hasNextPage && (
            <p className="gd-cta">
              <HoondokButton
                variant="line"
                isSmall
                disabled={list.isFetchingNextPage}
                onClick={() => void list.fetchNextPage()}
              >
                더 보기
              </HoondokButton>
            </p>
          )}
        </>
      )}
      {remove.isError && !confirming && (
        <p className="hint hint--alert" role="alert">
          지우지 못했어요. 다시 눌러 주세요.
        </p>
      )}
      {confirming && (
        <DialogSheet title="이 묵상을 지울까요?" onClose={() => setConfirming(null)}>
          <p className="bkc-sheet__note">{cardDayLabel(confirming.note_date)}에 적은 묵상이 계정에서 지워져요.</p>
          <div className="js-close__cta">
            <HoondokButton
              onClick={() => {
                remove.mutate(confirming);
                setConfirming(null);
              }}
            >
              지우기
            </HoondokButton>
            <HoondokButton variant="line" onClick={() => setConfirming(null)}>
              그만두기
            </HoondokButton>
          </div>
        </DialogSheet>
      )}
    </div>
  );
}

export function NotesRecordsScreen() {
  const { user, isLoading } = useCurrentUser();
  const userId = user?.id ?? null;
  useNoteSync(userId);

  if (isLoading) return <section className="col" />;
  if (!userId)
    return (
      <section className="col">
        <div className="card">
          <div className="empty">
            <h2 className="empty__title">로그인하면 적은 한 줄이 계정에 남아요</h2>
            <p className="empty__body">오늘의 한 줄, 마음 한 장, AI 요약 묵상에 적은 글을 여기서 다시 읽어요.</p>
            <p className="gd-cta">
              <Link className="btn btn-primary" href={onboardingHref(NOTES_RECORDS_PATH)}>
                시작하기
              </Link>
            </p>
          </div>
        </div>
      </section>
    );

  return (
    <section className="col">
      <p className="rc-lines__past">
        발견과 적용에서 적은 글은 <Link href={PAST_PATH}>지난 훈독</Link>에 있어요.
      </p>
      {SECTIONS.map((section) => (
        <NotesSection key={section.kind} userId={userId} {...section} />
      ))}
      <MeditateSection userId={userId} />
    </section>
  );
}
