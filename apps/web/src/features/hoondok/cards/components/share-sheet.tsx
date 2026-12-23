"use client";

// SCR-PWA-024 사진 카드로 보내기 (시안 p4 스튜디오 · s09). 미리보기는 저장·공유할 이미지 그대로다(보내는 것 = 보이는 것).
// 고르기: 크기(4:5 카톡·피드 / 9:16 스토리) · 바탕(기본 사진·책 색·내 사진) · 출처 표시(자세히 / 책 이름만). 출처와 훈독 표시는 늘 인쇄한다.
// 갈래: 카카오톡(SDK 피드, 키가 있는 빌드에서만) · 다른 앱(Web Share, 파일 → 링크 → 클립보드 → 직접 표시) · 사진 저장 · 글로 복사.
// 인사 한 줄은 없다(결정 1).
// 고른 모양은 건넬 때 카드별로 남겨(로그인이면 계정, 아니면 이 기기) 내 카드 갤러리의 "그대로 다시 건네기" 가 같은 모양으로 연다.

import { FolderPlus, ImagePlus, Lock } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { ReaderSheet } from "@/features/hoondok/library/components/reader-sheet";
import type { CardPublic } from "../api";
import {
  BACKGROUND_LABEL,
  bookColorIndex,
  CARD_BACKGROUNDS,
  type CardLook,
  defaultLook,
  FORMAT_OPTIONS,
  type PhotoFormat,
  photoSrc,
  type SourceMode,
} from "../look";
import { composePhoto, PHOTO_LIMIT, usePersonalPhotos } from "../personal-photos";
import {
  type CardShareResult,
  cardLink,
  copyCardText,
  photoCardImagePath,
  photoFileName,
  shareCard,
  shareImageFile,
} from "../share";
import { readCardLook, writeCardLook } from "../storage";
import { useMarkShared } from "../use-cards";
import { ChoiceGroup } from "./choice-group";
import { ShareActions } from "./share-actions";

export type PreparedImage = {
  preview?: string;
  /** 받아 둔 이미지 파일. 준비 중이거나 실패면 null */
  file: File | null;
  status: "loading" | "ready" | "error";
  /** 다시 받은 횟수. 미리보기도 같은 횟수로 다시 불러온다 */
  attempt: number;
  retry: () => void;
};

/**
 * 공유 시트가 파일을 바로 받을 수 있도록 지금 고른 이미지를 미리 받아 둔다. 누른 뒤에 받으면
 * iOS 의 사용자 동작 유효 시간이 지나 공유 시트가 열리지 않으므로, 준비가 끝날 때까지 보내기 버튼을 막는다.
 * 고르기를 바꾸면 새로 받는다.
 */
export function usePreparedImage(url: string, name: string, photo?: string): PreparedImage {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; file: File | null; photo?: string; preview?: string } | null>(
    null,
  );
  const key = `${url}#${name}#${attempt}`;
  useEffect(() => {
    const controller = new AbortController();
    let preview: string | undefined;
    fetch(photo ? `${url}&overlay=1` : url, { signal: controller.signal })
      .then((response) => (response.ok ? response.blob() : Promise.reject(new Error(`image ${response.status}`))))
      .then((blob) => (photo ? composePhoto(photo, blob) : blob))
      .then((blob) => {
        if (controller.signal.aborted) return;
        const file = new File([blob], name, { type: blob.type || "image/png" });
        if (photo) preview = URL.createObjectURL(file);
        setResult({ key, photo, file, preview });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ key, photo, file: null });
      });
    return () => {
      controller.abort();
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [key, url, name, photo]);
  const current = result?.key === key && result.photo === photo ? result : null;
  return {
    preview: photo ? current?.preview : url,
    file: current?.file ?? null,
    status: current === null ? "loading" : current.file ? "ready" : "error",
    attempt,
    retry: () => setAttempt((value) => value + 1),
  };
}

/**
 * 서버 이미지 미리보기. 불러오는 동안은 같은 비율의 자리, 실패하면 다시 시도.
 * `attempt` 가 바뀌면(보내기 파일 "다시 준비하기") 미리보기도 처음부터 다시 불러온다.
 */
export function ImagePreview({
  src,
  alt,
  format,
  attempt = 0,
}: {
  src?: string;
  alt: string;
  format: PhotoFormat;
  attempt?: number;
}) {
  const base = `${src}#${attempt}`;
  const [state, setState] = useState<{ base: string; status: "loading" | "ready" | "error"; attempt: number }>({
    base,
    status: "loading",
    attempt: 0,
  });
  const current = state.base === base ? state : { base, status: "loading" as const, attempt: 0 };
  return (
    <div className={`pcs-pv pcs-pv--${format}`} data-status={current.status} aria-busy={current.status === "loading"}>
      {!src ? (
        <span className="pcs-placeholder" role="status">
          사진 미리보기
        </span>
      ) : current.status === "error" ? (
        <div className="pcs-pv__err" role="status">
          <p>미리보기를 불러오지 못했어요</p>
          <button
            className="btn btn-line btn--sm"
            type="button"
            onClick={() => setState({ base, status: "loading", attempt: current.attempt + 1 })}
          >
            다시 시도
          </button>
        </div>
      ) : (
        // biome-ignore lint/performance/noImgElement: 서버가 만든 /c/{id}/image PNG 를 그대로 미리 보여 준다(최적화기가 다시 인코딩하면 안 된다)
        <img
          key={`${base}#${current.attempt}`}
          src={src}
          alt={alt}
          width={1080}
          height={format === "story" ? 1920 : 1350}
          onLoad={() => setState({ base, status: "ready", attempt: current.attempt })}
          onError={() => setState({ base, status: "error", attempt: current.attempt })}
        />
      )}
    </div>
  );
}

/** kakao: 카카오톡 공유 창을 열었다(보냈는지는 SDK 가 알려 주지 않는다) */
export type ShareOutcome = CardShareResult | "kakao" | "copied" | "copy-failed";

const TOAST: Partial<Record<ShareOutcome, string>> = {
  file: "보냈어요",
  link: "보냈어요",
  kakao: "카카오톡 공유 창을 열었어요",
  clipboard: "말씀과 출처·링크를 복사했어요. 대화방에 붙여 넣어 주세요",
  copied: "말씀과 출처·링크를 글로 복사했어요",
};

/** 건넨 셈인 결과(건넴 표시 050 대상) */
export function isGivenOutcome(outcome: ShareOutcome): boolean {
  return (
    outcome === "file" || outcome === "link" || outcome === "kakao" || outcome === "clipboard" || outcome === "copied"
  );
}

/** 결과 토스트 문구. 로그인 사용자가 보내면(복사 제외) 나의 책갈피에 남았다고 덧붙인다 */
export function shareToastMessage(outcome: ShareOutcome, isRecorded: boolean): string | null {
  const message = TOAST[outcome];
  if (!message) return null;
  return isRecorded && isGivenOutcome(outcome) && outcome !== "copied"
    ? `${message} · 나의 말씀 카드에 남았어요`
    : message;
}

/** 토스트 한 줄. 시트(모달)가 열려 있으면 시트 안에 그려야 보인다 — ShareSheet 의 toast 로 넘긴다 */
/** icon 을 주면 앞에 아이콘을 둔 굵은 진한 알약이다(주일 꽂기). 없으면 기존 모양 그대로 */
export function ShareToast({ message, icon }: { message: string | null; icon?: ReactNode }) {
  return (
    <p
      className={icon ? "bmk-toast bmk-toast--icon" : "bmk-toast"}
      role="status"
      aria-live="polite"
      data-on={message ? "1" : undefined}
    >
      {icon && message ? icon : null}
      {message}
    </p>
  );
}

/** 건네기 시트 + 토스트 + 건넴 표시(050). 오늘의 판·책갈피 화면·나의 책갈피가 같이 쓴다 */
export function useShareFlow(userId: string | null, onCollect?: (card: CardPublic) => void) {
  const markShared = useMarkShared();
  const [card, setCard] = useState<CardPublic | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(timer);
  }, [toast]);

  function handleDone(target: CardPublic, outcome: ShareOutcome) {
    if (isGivenOutcome(outcome) && userId) markShared.mutate(target.id);
    const message = shareToastMessage(outcome, Boolean(userId));
    if (message) setToast(message);
    if (outcome === "file" || outcome === "link") setCard(null);
  }
  const view = card ? (
    <ShareSheet
      card={card}
      onClose={() => setCard(null)}
      onDone={(outcome) => handleDone(card, outcome)}
      toast={<ShareToast message={toast} />}
      onCollect={
        onCollect
          ? () => {
              // 시트를 겹치지 않게 건네기 시트를 닫고 담기 시트를 연다
              setCard(null);
              onCollect(card);
            }
          : undefined
      }
    />
  ) : (
    <ShareToast message={toast} />
  );
  return { open: setCard, setToast, view };
}

const SOURCE_OPTIONS: readonly { value: SourceMode; label: string }[] = [
  { value: "full", label: "자세히" },
  { value: "book", label: "책 이름만" },
];

export function ShareSheet({
  card,
  onClose,
  onDone,
  toast,
  onCollect,
}: {
  card: CardPublic;
  onClose: () => void;
  /** 있으면 "모음에 담기" 한 줄을 더한다(나의 책갈피 · 내 카드) */
  onCollect?: () => void;
  /** 결과마다 한 번. 건넴 표시(050)·토스트는 부르는 쪽이 정한다 */
  onDone: (outcome: ShareOutcome) => void;
  /** 시트 안에 그릴 토스트(ShareToast) */
  toast?: ReactNode;
}) {
  // 처음 열 때 이 카드에 마지막으로 고른 모양(없으면 카드별 기본 사진·4:5·자세히)
  const [look, setLook] = useState<CardLook>(() => readCardLook(card.id) ?? defaultLook(card.id));
  const photos = usePersonalPhotos();
  const imageUrl = photoCardImagePath(card.id, photos.selected ? { ...look, bg: "field" } : look);
  const fileName = photoFileName(look.format);
  const prepared = usePreparedImage(imageUrl, fileName, photos.selected);
  const [fallbackLink, setFallbackLink] = useState<string | null>(null);
  const book = bookColorIndex(card.work_title);
  const [notice, setNotice] = useState("");
  function remember() {
    if (!photos.selected) writeCardLook(card.id, look);
  }

  function change(next: Partial<CardLook>) {
    setLook((previous) => ({ ...previous, ...next }));
  }
  async function handleShare() {
    const link = cardLink(card.id);
    if (photos.selected) {
      const outcome = await shareImageFile({ file: prepared.file, title: card.work_title });
      if (outcome === "none") setNotice("사진을 저장한 뒤 다른 앱에 첨부해 주세요.");
      onDone(outcome);
      return;
    }
    const result = await shareCard({ card, link, file: prepared.file });
    if (result === "none") setFallbackLink(link);
    if (result !== "cancelled" && result !== "none") remember();
    onDone(result);
  }
  async function handleCopy() {
    const link = cardLink(card.id);
    const isCopied = await copyCardText(card, link);
    if (isCopied) remember();
    else setFallbackLink(link);
    onDone(isCopied ? "copied" : "copy-failed");
  }

  return (
    <ReaderSheet title="사진 카드로 보내기" onClose={onClose} toast={toast}>
      <div className="pcs pcs--send">
        <ImagePreview
          src={prepared.preview}
          format={look.format}
          attempt={prepared.attempt}
          alt={`보낼 사진 카드: ${card.text} (${look.src === "book" ? "책 이름" : card.source_label})`}
        />
        <PhotoOptions look={look} change={change} book={book} photos={photos} />
        {notice && <p role="status">{notice}</p>}
        {fallbackLink && (
          <div className="bmk-share__link" role="status">
            <p>이 브라우저에서는 바로 보낼 수 없어요. 아래 주소를 길게 눌러 복사해 주세요.</p>
            <input
              readOnly
              value={fallbackLink}
              aria-label="말씀 카드 링크"
              onFocus={(event) => event.target.select()}
            />
          </div>
        )}
        <ShareActions
          prepared={prepared}
          format={look.format}
          title={card.work_title}
          href={prepared.preview}
          fileName={fileName}
          bookmark={{ card, look }}
          onShare={handleShare}
          onKakao={() => {
            remember();
            onDone("kakao");
          }}
          onCopy={handleCopy}
          onSave={remember}
        >
          {onCollect && (
            <button className="btn btn-line pcs-collect" type="button" onClick={onCollect}>
              <FolderPlus size={20} aria-hidden="true" />
              모음에 담기
            </button>
          )}
        </ShareActions>
      </div>
    </ReaderSheet>
  );
}

export function PhotoOptions({
  photos,
  look,
  change,
  book,
}: {
  photos: ReturnType<typeof usePersonalPhotos>;
  look: CardLook;
  change: (next: Partial<CardLook>) => void;
  book: number;
}) {
  return (
    <>
      {" "}
      <ChoiceGroup
        label="크기"
        value={look.format}
        options={FORMAT_OPTIONS}
        onChange={(format) => change({ format })}
      />
      <ChoiceGroup
        label="바탕"
        variant="swatch"
        value={photos.selected ? "custom" : look.bg}
        onChange={(bg) => {
          if (bg !== "custom") {
            photos.select(undefined);
            change({ bg });
          }
        }}
        options={CARD_BACKGROUNDS.map((bg) => ({
          value: bg,
          label: BACKGROUND_LABEL[bg],
          visual:
            bg === "book" ? (
              <i className={`pcs-swatch__i pc--book-${book}`} aria-hidden="true" />
            ) : (
              <i className="pcs-swatch__i" aria-hidden="true" style={{ backgroundImage: `url(${photoSrc(bg)})` }} />
            ),
        }))}
      />
      {photos.owner && <PersonalPhotos key={photos.owner} photos={photos} />}
      <ChoiceGroup label="출처" value={look.src} options={SOURCE_OPTIONS} onChange={(src) => change({ src })} />
      <p className="pcs-lock">
        <Lock size={18} aria-hidden="true" />
        출처와 훈독 표시는 카드에 늘 함께 가요
      </p>
    </>
  );
}

function PersonalPhotos({ photos }: { photos: ReturnType<typeof usePersonalPhotos> }) {
  const input = useRef<HTMLInputElement>(null);
  const [manage, setManage] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const editing = manage && photos.items.length > 0;
  return (
    <div className="pcs-personal">
      <div className="pcs-ctl">
        <span className="pcs-ctl__lbl">내 사진</span>
        <div className="pcs-custom">
          {photos.items.map((item, index) => (
            <button
              type="button"
              key={item.id}
              aria-label={`내 사진 ${index + 1}`}
              aria-pressed={photos.id === item.id}
              onClick={() => {
                photos.select(item.id);
                setConfirm(false);
              }}
            >
              <i style={{ backgroundImage: `url(data:image/jpeg;base64,${item.jpeg})` }} />
            </button>
          ))}
          {photos.query.isError ? (
            <button type="button" onClick={() => void photos.query.refetch()}>
              사진 다시 불러오기
            </button>
          ) : photos.query.isPending ? (
            <span>불러오는 중…</span>
          ) : (
            !editing &&
            photos.items.length < PHOTO_LIMIT && (
              <button className="pcs-add" type="button" disabled={photos.busy} onClick={() => input.current?.click()}>
                <ImagePlus size={18} aria-hidden="true" />
                {photos.busy ? "처리 중…" : "사진 추가"} ({photos.items.length}/{PHOTO_LIMIT})
              </button>
            )
          )}
          <input
            hidden
            type="file"
            aria-label="바탕 사진 선택"
            accept="image/jpeg,image/png,image/webp"
            ref={input}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void photos.add(file);
            }}
          />
          {photos.items.length > 0 && (
            <button
              type="button"
              className="pcs-manage"
              disabled={photos.busy}
              onClick={() => {
                setManage(!editing);
                setConfirm(false);
              }}
            >
              {editing ? "완료" : photos.items.length === 2 ? "2 / 2 · 관리" : "관리"}
            </button>
          )}
        </div>
      </div>
      {editing && photos.id && (
        <div className="pcs-custom pcs-photo-hint">
          {confirm && <span>계정에서 이 사진을 지울까요?</span>}
          <button
            type="button"
            className="pcs-delete"
            disabled={photos.busy}
            onClick={() => {
              if (!confirm) {
                setConfirm(true);
                return;
              }
              void photos.remove();
              setConfirm(false);
              setManage(false);
            }}
          >
            {confirm ? "삭제" : "선택한 사진 삭제"}
          </button>
          {confirm && (
            <button type="button" onClick={() => setConfirm(false)}>
              취소
            </button>
          )}
        </div>
      )}
      <p className="pcs-photo-hint" role="status">
        {photos.notice ||
          (editing
            ? !photos.id && "삭제할 사진을 선택해 주세요."
            : photos.items.length < PHOTO_LIMIT && "사진은 내 계정에 최대 2장까지 저장돼요.")}
      </p>
    </div>
  );
}
