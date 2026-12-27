"use client";

// 구절 노트 시트 (API-HD-053). 노트는 형광펜에 붙고 형광펜과 함께 로그인 계정에 저장된다 —
// 새 구절이면 저장할 때 형광펜을 함께 만들고, 이미 칠한 구절이면 노트만 고친다(비워서 저장하면 노트만 지워지고 형광펜은 남는다).
// 노트가 있는 구절은 먼저 읽기 화면(노트 삭제·고치기)으로 열고, 고치기를 눌러야 입력 칸이 뜬다.
// 저장이 끝날 때까지 시트를 닫지 않는다 — 실패해도 적은 글이 남아 있어야 한다(DES-PWA-003 §1.5 error).
import Link from "next/link";
import { type ReactNode, useId, useState } from "react";
import { useLeaveGuard } from "@/components/hoondok";
import { onboardingHref } from "@/features/identity/gate";
import { verseNumber } from "../api";
import { COLOR_NAME, type HighlightColor, MAX_NOTE } from "../highlight-range";
import { ReaderSheet } from "./reader-sheet";

/** 이 글자 수부터 남은 양을 보인다 */
const COUNT_FROM = MAX_NOTE - 200;
/** 형광펜·노트가 남는 곳 (API-HD-053 — 로그인 계정) */
const SAVED_WHERE = "내 계정에 저장돼요";

export function MemoSheet({
  quote,
  color,
  chunkIndex,
  initialNote,
  isNew,
  toast,
  onSave,
  onDelete,
  onClose,
}: {
  quote: string;
  color: HighlightColor;
  chunkIndex: number;
  initialNote: string;
  /** 아직 칠하지 않은 구절 — 빈 노트로는 저장하지 않는다 */
  isNew: boolean;
  toast?: ReactNode;
  /** 저장 성공이면 true. 원문 뷰가 성공하면 시트를 닫는다. */
  onSave: (note: string) => Promise<boolean>;
  /** 읽기 화면의 노트 삭제 — 형광펜은 남기고 노트만 지운다 */
  onDelete: () => void;
  onClose: () => void;
}) {
  const [isEditing, setIsEditing] = useState(initialNote === "");
  const [note, setNote] = useState(initialNote);
  const [isSaving, setIsSaving] = useState(false);
  const fieldId = useId();
  const value = note.trim();
  const isClearing = !isNew && initialNote !== "" && value === "";
  const guard = useLeaveGuard({
    isDirty: value !== "" && value !== initialNote.trim(),
    isBusy: isSaving,
    title: "쓰던 노트를 지우고 나갈까요?",
    body: "아직 저장하지 않은 노트가 사라져요. 되돌릴 수 없어요.",
    onBack: onClose,
  });
  const close = () => guard.requestLeave(onClose);

  async function save() {
    setIsSaving(true);
    const isSaved = await onSave(value);
    if (!isSaved) setIsSaving(false);
  }

  const figure = (
    <figure className={`rd-memo__quote rd-memo__quote--${color}`}>
      <blockquote>{quote}</blockquote>
      <figcaption>
        {COLOR_NAME[color]} 형광펜 · 단락 {verseNumber(chunkIndex)}
      </figcaption>
    </figure>
  );

  if (!isEditing)
    return (
      <ReaderSheet title="노트" onClose={onClose} toast={toast} initialFocus="close">
        {figure}
        <p className="rd-memo__note">{initialNote}</p>
        <p className="rd-memo__foot">{SAVED_WHERE}</p>
        <div className="rd-sheet__acts">
          <button className="btn btn-line" type="button" onClick={onDelete}>
            노트 삭제
          </button>
          <button className="btn btn-primary" type="button" onClick={() => setIsEditing(true)}>
            고치기
          </button>
        </div>
      </ReaderSheet>
    );

  return (
    <>
      <ReaderSheet title={initialNote ? "노트 고치기" : "노트 남기기"} onClose={close} toast={toast}>
        {figure}
        <label className="rd-memo__field" htmlFor={fieldId}>
          <span className="rd-sheet__lab">노트</span>
          <textarea
            id={fieldId}
            value={note}
            maxLength={MAX_NOTE}
            onChange={(event) => setNote(event.target.value)}
            placeholder="이 구절에 남길 생각을 적어 보세요"
          />
        </label>
        <p className="rd-memo__foot">
          <span>{SAVED_WHERE}</span>
          {note.length >= COUNT_FROM && (
            <span className="rd-memo__count">
              {note.length.toLocaleString("ko-KR")} / {MAX_NOTE.toLocaleString("ko-KR")}
            </span>
          )}
        </p>
        {isClearing && <p className="notice">비워서 저장하면 노트만 지워지고 형광펜은 남아요.</p>}
        <button
          className="btn btn-primary rd-memo__save"
          type="button"
          onClick={() => void save()}
          disabled={isSaving || (isNew && value === "")}
          aria-busy={isSaving || undefined}
        >
          저장
        </button>
      </ReaderSheet>
      {guard.confirm}
    </>
  );
}

/** 비로그인에게 형광펜·노트를 누르면 보이는 안내 (단락 시트의 로그인 안내와 같은 문구). */
/** 비로그인이 형광펜·노트나 북마크를 남기려 할 때의 로그인 안내 */
export function RecordGateSheet({
  kind,
  returnTo,
  toast,
  onClose,
}: {
  kind: "highlight" | "bookmark";
  returnTo: string;
  toast?: ReactNode;
  onClose: () => void;
}) {
  const isBookmark = kind === "bookmark";
  return (
    <ReaderSheet title={isBookmark ? "북마크" : "형광펜·노트"} onClose={onClose} toast={toast}>
      <p className="js-lede">
        {isBookmark
          ? "북마크는 계정에 남는 기록이에요. 다시 볼 곳을 모아 두고 바로 갈 수 있어요."
          : "형광펜·노트는 계정에 남는 기록이에요. 복사는 로그인 없이 할 수 있어요."}
      </p>
      <p className="rd-sheet__gate">로그인하면 기록이 남아요</p>
      <Link className="btn btn-primary" href={onboardingHref(returnTo)}>
        {isBookmark ? "로그인하고 북마크하기" : "로그인하고 표시하기"}
      </Link>
    </ReaderSheet>
  );
}
