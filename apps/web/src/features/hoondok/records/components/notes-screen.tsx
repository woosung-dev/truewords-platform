"use client";

// SCR-PWA-035 나의 한 줄 (`/records/notes`). 계정에 남은 오늘의 한 줄·마음 한 장 한 줄을 날짜 최신순으로 다시 읽는다(API-HD-114·116).
// 수는 세지 않는다(DEC-PWA-019). 들어올 때 이 기기에 남은 글을 먼저 계정으로 보낸다(note-sync).
import Link from "next/link";
import { HoondokButton } from "@/components/hoondok";
import { onboardingHref } from "@/features/identity/gate";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { cardDayLabel } from "../../cards/format";
import type { NoteKind } from "../../note/notes-api";
import { useNoteSync, useNotesList } from "../../note/use-notes";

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
            <p className="empty__body">오늘의 한 줄과 마음 한 장에 적은 글을 여기서 다시 읽어요.</p>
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
      {SECTIONS.map((section) => (
        <NotesSection key={section.kind} userId={userId} {...section} />
      ))}
    </section>
  );
}
