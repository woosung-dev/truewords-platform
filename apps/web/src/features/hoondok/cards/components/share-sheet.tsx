"use client";

// SCR-PWA-024 사진 카드로 건네기 (시안 p4 스튜디오). 미리보기는 서버가 그린 이미지 그대로다(보내는 것 = 보이는 것).
// 고르기: 크기(4:5 카톡·피드 / 9:16 스토리) · 바탕(사진 4장 + 책 색) · 출처 표시(자세히 / 책 이름만). 출처와 훈독 표시는 늘 인쇄한다.
// 갈래: 카카오톡(SDK 피드, 키가 있는 빌드에서만) · 다른 앱(Web Share, 파일 → 링크 → 클립보드 → 직접 표시) · 사진 저장 · 글로 복사.
// 인사 한 줄은 없다(결정 1).
// 고른 모양은 건넬 때 카드별로 남겨(로그인이면 계정, 아니면 이 기기) 내 카드 갤러리의 "그대로 다시 건네기" 가 같은 모양으로 연다.
import { Copy, Download, FolderPlus, Loader2, Lock, MessageCircle, Share2 } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { ReaderSheet } from "@/features/hoondok/library/components/reader-sheet";
import type { CardPublic } from "../api";
import { isKakaoShareConfigured, loadKakaoSdk, sendKakaoFeed } from "../kakao";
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
import { type CardShareResult, cardLink, copyCardText, photoCardImagePath, photoFileName, shareCard } from "../share";
import { readCardLook, writeCardLook } from "../storage";
import { useMarkShared } from "../use-cards";
import { ChoiceGroup } from "./choice-group";

export type PreparedImage = {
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
export function usePreparedImage(url: string, name: string): PreparedImage {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; file: File | null } | null>(null);
  const key = `${url}#${name}#${attempt}`;
  useEffect(() => {
    const controller = new AbortController();
    fetch(url, { signal: controller.signal })
      .then((response) => (response.ok ? response.blob() : Promise.reject(new Error(`image ${response.status}`))))
      .then((blob) => setResult({ key, file: new File([blob], name, { type: blob.type || "image/png" }) }))
      .catch(() => {
        if (!controller.signal.aborted) setResult({ key, file: null });
      });
    return () => controller.abort();
  }, [key, url, name]);
  const current = result?.key === key ? result : null;
  return {
    file: current?.file ?? null,
    status: current === null ? "loading" : current.file ? "ready" : "error",
    attempt,
    retry: () => setAttempt((value) => value + 1),
  };
}

/**
 * 보내기 버튼. 이미지가 준비될 때까지 "사진 준비 중" 으로 막고, 실패하면 다시 받기를 보인다.
 * variant: cta = 짙은 알약(모은 말씀 시트) · primary = 주 버튼 56 · line = 보조 버튼 48(카카오가 주 버튼일 때)
 */
export function PreparedShareButton({
  prepared,
  onShare,
  label = "카카오톡·다른 앱으로 건네기",
  variant = "cta",
}: {
  prepared: PreparedImage;
  onShare: () => void;
  label?: string;
  variant?: "cta" | "primary" | "line";
}) {
  const isLoading = prepared.status === "loading";
  const error = prepared.status === "error" && (
    <div className="pcs-prep-err" role="status">
      <p>사진을 준비하지 못했어요</p>
      <button className="btn btn-line btn--sm" type="button" onClick={prepared.retry}>
        다시 준비하기
      </button>
    </div>
  );
  if (variant !== "cta")
    return (
      <>
        {error}
        <button
          className={variant === "primary" ? "btn btn-primary btn--lg" : "btn btn-line"}
          type="button"
          disabled={prepared.status !== "ready"}
          aria-busy={isLoading}
          onClick={onShare}
        >
          {isLoading ? (
            <Loader2 size={20} className="pc-cta__spin" aria-hidden="true" />
          ) : (
            <Share2 size={20} aria-hidden="true" />
          )}
          {isLoading ? "사진 준비 중" : label}
        </button>
      </>
    );
  return (
    <>
      {error}
      <button
        className="pc-cta"
        type="button"
        disabled={prepared.status !== "ready"}
        aria-busy={prepared.status === "loading"}
        onClick={onShare}
      >
        {prepared.status === "loading" ? "사진 준비 중" : label}
        <span className="pc-cta__ic" aria-hidden="true">
          {prepared.status === "loading" ? <Loader2 size={22} className="pc-cta__spin" /> : <MessageCircle size={22} />}
        </span>
      </button>
    </>
  );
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
  src: string;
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
      {current.status === "error" ? (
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
  file: "책갈피를 건넸어요",
  link: "책갈피를 건넸어요",
  kakao: "책갈피를 건넸어요",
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
    ? `${message} · 나의 책갈피에 남았어요`
    : message;
}

/** 토스트 한 줄. 시트(모달)가 열려 있으면 시트 안에 그려야 보인다 — ShareSheet 의 toast 로 넘긴다 */
export function ShareToast({ message }: { message: string | null }) {
  return (
    <p className="bmk-toast" role="status" aria-live="polite" data-on={message ? "1" : undefined}>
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

/**
 * 카카오 SDK 를 시트가 열릴 때 미리 불러온다. 키가 없는 빌드(localhost 기본·키 빠진 운영)나
 * SDK 를 못 불러온 기기에서는 끝까지 null 이라 카카오 버튼이 보이지 않는다.
 */
function useKakaoSdk() {
  const [sdk, setSdk] = useState<Awaited<ReturnType<typeof loadKakaoSdk>>>(null);
  useEffect(() => {
    if (!isKakaoShareConfigured()) return;
    let isActive = true;
    void loadKakaoSdk().then((loaded) => {
      if (isActive) setSdk(loaded);
    });
    return () => {
      isActive = false;
    };
  }, []);
  return sdk;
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
  const imageUrl = photoCardImagePath(card.id, look);
  const fileName = photoFileName(look.format);
  const prepared = usePreparedImage(imageUrl, fileName);
  const [fallbackLink, setFallbackLink] = useState<string | null>(null);
  const book = bookColorIndex(card.work_title);
  const kakao = useKakaoSdk();

  function change(next: Partial<CardLook>) {
    setLook((previous) => ({ ...previous, ...next }));
  }
  async function handleShare() {
    const link = cardLink(card.id);
    const result = await shareCard({ card, link, file: prepared.file });
    if (result === "none") setFallbackLink(link);
    if (result !== "cancelled" && result !== "none") writeCardLook(card.id, look);
    onDone(result);
  }
  // 버튼을 누른 동작 안에서 바로 연다(모바일은 동작이 끊기면 카톡 앱을 열지 않는다)
  function handleKakao() {
    if (!kakao) return;
    const isOpened = sendKakaoFeed(kakao, card, look, window.location.origin);
    if (!isOpened) return void handleShare();
    writeCardLook(card.id, look);
    onDone("kakao");
  }
  async function handleCopy() {
    const link = cardLink(card.id);
    const isCopied = await copyCardText(card, link);
    if (isCopied) writeCardLook(card.id, look);
    else setFallbackLink(link);
    onDone(isCopied ? "copied" : "copy-failed");
  }

  return (
    <ReaderSheet title="사진 카드로 보내기" onClose={onClose} toast={toast} closeVariant="text">
      <div className="pcs">
        <ImagePreview
          src={imageUrl}
          format={look.format}
          attempt={prepared.attempt}
          alt={`보낼 사진 카드: ${card.text} (${look.src === "book" ? "책 이름" : card.source_label})`}
        />
        <ChoiceGroup
          label="크기"
          value={look.format}
          options={FORMAT_OPTIONS}
          onChange={(format) => change({ format })}
        />
        <ChoiceGroup
          label="바탕"
          variant="swatch"
          value={look.bg}
          onChange={(bg) => change({ bg })}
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
        <ChoiceGroup label="출처 표시" value={look.src} options={SOURCE_OPTIONS} onChange={(src) => change({ src })} />
        <p className="pcs-lock">
          <Lock size={18} aria-hidden="true" />
          출처와 훈독 표시는 카드에 늘 함께 가요
        </p>
        {fallbackLink && (
          <div className="bmk-share__link" role="status">
            <p>이 브라우저에서는 바로 보낼 수 없어요. 아래 주소를 길게 눌러 복사해 주세요.</p>
            <input readOnly value={fallbackLink} aria-label="책갈피 링크" onFocus={(event) => event.target.select()} />
          </div>
        )}
        {/* 보조 행동 묶음(버튼 사이 8). 주 행동은 아래 고정 영역 하나다 — 카카오가 있으면 카카오, 없으면 OS 공유 */}
        <div className="pcs-acts">
          <div className="bmk-row2">
            <a
              className="btn btn-line"
              href={imageUrl}
              download={fileName}
              onClick={() => writeCardLook(card.id, look)}
            >
              <Download size={20} aria-hidden="true" />
              사진 저장
            </a>
            <button className="btn btn-line" type="button" onClick={() => void handleCopy()}>
              <Copy size={20} aria-hidden="true" />
              글로 복사
            </button>
          </div>
          {kakao && (
            <PreparedShareButton
              prepared={prepared}
              onShare={() => void handleShare()}
              label="다른 앱으로 보내기"
              variant="line"
            />
          )}
          {onCollect && (
            <button className="btn btn-line" type="button" onClick={onCollect}>
              <FolderPlus size={20} aria-hidden="true" />
              모음에 담기
            </button>
          )}
        </div>
        {/* 아래 고정 영역은 주 버튼 하나만 둔다. 보조 버튼까지 고정하면 작은 화면에서 선택지를 가린다 */}
        <div className="pcs-dock">
          {kakao ? (
            <button className="btn btn-primary btn--lg" type="button" onClick={handleKakao}>
              <MessageCircle size={20} aria-hidden="true" />
              카카오톡으로 보내기
            </button>
          ) : (
            <PreparedShareButton
              prepared={prepared}
              onShare={() => void handleShare()}
              label="카카오톡·다른 앱으로 보내기"
              variant="primary"
            />
          )}
        </div>
      </div>
    </ReaderSheet>
  );
}
