"use client";

import { Copy, Download, MessageCircle, Share2 } from "lucide-react";
import { type MouseEvent, type ReactNode, useEffect, useState } from "react";
import { isIos, isStandalone } from "../../install/platform";
import type { CardPublic } from "../api";
import { type KakaoSdk, loadKakaoSdk, sendKakaoFeed, sendKakaoImage, uploadKakaoCard } from "../kakao";
import type { CardLook, PhotoFormat } from "../look";
import { shareImageFile } from "../share";
import type { PreparedImage } from "./share-sheet";

type Props = {
  prepared: PreparedImage;
  format: PhotoFormat;
  title: string;
  href?: string;
  fileName: string;
  bookmark?: { card: CardPublic; look: CardLook };
  onShare: () => void;
  onKakao: () => void;
  onSave?: () => void;
  onCopy?: () => void;
  children?: ReactNode;
};

const SAVE_NOTICE = {
  loading: "사진을 준비하고 있어요. 잠시 뒤 다시 눌러 주세요.",
  failed: "사진을 바로 저장하지 못했어요. 위 카드를 길게 눌러 저장해 주세요.",
};

export function ShareActions(props: Props) {
  const { prepared, title, href, fileName, onSave, onCopy, children } = props;
  const [saveNotice, setSaveNotice] = useState("");
  const [sdk, setSdk] = useState<KakaoSdk | null>(null);
  useEffect(() => {
    let active = true;
    void loadKakaoSdk().then((value) => {
      if (active) setSdk(value);
    });
    return () => {
      active = false;
    };
  }, []);
  /**
   * iPhone 홈 화면 앱은 내려받기 링크를 누르면 사진만 뜬 화면으로 바뀌고 돌아올 버튼이 없다.
   * 거기서만 iOS 공유 창("이미지 저장"이 있다)을 연다. 공유 창은 누른 순간에 열려야 해서 미리 받아 둔 파일만 쓴다.
   */
  async function save(event: MouseEvent) {
    if (!isIos() || !isStandalone()) {
      onSave?.();
      return;
    }
    event.preventDefault();
    if (!prepared.file) {
      if (prepared.status === "error") prepared.retry();
      setSaveNotice(SAVE_NOTICE.loading);
      return;
    }
    setSaveNotice("");
    const outcome = await shareImageFile({ file: prepared.file, title });
    if (outcome === "none") setSaveNotice(SAVE_NOTICE.failed);
    if (outcome === "file") onSave?.();
  }

  return (
    <>
      <div className="pcs-tools">
        {href ? (
          <a className="btn btn-line" href={href} download={fileName} onClick={(event) => void save(event)}>
            <Download size={18} aria-hidden="true" />
            사진 저장
          </a>
        ) : (
          <button type="button" className="btn btn-line" disabled>
            사진 저장
          </button>
        )}
        {onCopy && (
          <button type="button" className="btn btn-line" onClick={onCopy}>
            <Copy size={18} aria-hidden="true" />
            글로 복사
          </button>
        )}
      </div>
      {saveNotice && (
        <p className="pcs-notice" role="status">
          {saveNotice}
        </p>
      )}
      {children}
      <div className="pcs-dock">
        {prepared.status === "error" && (
          <div className="pcs-prep-err" role="status">
            사진을 준비하지 못했어요{" "}
            <button className="btn btn-line btn--sm" type="button" onClick={prepared.retry}>
              다시 준비하기
            </button>
          </div>
        )}
        <Destinations key={href ?? "pending"} {...props} sdk={sdk} />
      </div>
    </>
  );
}

function Destinations({
  prepared,
  sdk,
  title,
  format,
  onShare,
  onKakao,
  bookmark,
  href,
}: Props & { sdk: KakaoSdk | null }) {
  const [uploaded, setUploaded] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const direct = bookmark && href && !href.startsWith("blob:");
  async function kakao() {
    if (!sdk) {
      setMessage(
        "카카오톡을 바로 열 수 없어요. 다른 앱에서 카카오톡을 선택하거나 저장한 사진을 대화방에 첨부해 주세요.",
      );
      return;
    }
    try {
      if (direct) {
        if (!sendKakaoFeed(sdk, bookmark.card, bookmark.look, window.location.origin)) throw new Error("sdk");
      } else if (uploaded) {
        sendKakaoImage(sdk, uploaded, title, format, bookmark);
      } else if (prepared.file) {
        setBusy(true);
        setMessage("");
        // 업로드 뒤에는 브라우저의 사용자 동작이 끝날 수 있어 다음 탭에서 공유 창을 연다.
        setUploaded(await uploadKakaoCard(sdk, prepared.file));
        return;
      } else return;
      onKakao();
    } catch {
      setMessage("카카오톡 공유를 준비하지 못했어요. 다시 시도하거나 다른 앱을 선택해 주세요.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <p className="pcs-share-hint" role="status">
        {message ||
          (uploaded
            ? "카드가 준비됐어요. 카카오톡을 열어 받을 사람을 골라 주세요."
            : !direct && sdk
              ? "카카오톡을 선택하면 완성된 카드가 카카오에 업로드돼요."
              : "")}
      </p>
      <div className="pcs-destinations">
        <button
          type="button"
          className="btn pcs-kakao"
          aria-label={busy ? "준비 중…" : uploaded ? "카카오톡 열기" : "카카오톡으로 보내기"}
          disabled={busy || (!direct && !prepared.file)}
          onClick={kakao}
          aria-busy={busy}
        >
          <MessageCircle size={19} fill="currentColor" aria-hidden="true" />
          {busy ? (
            "준비 중…"
          ) : uploaded ? (
            "카카오톡 열기"
          ) : (
            <span>
              카카오톡<span className="pcs-verb">으로 보내기</span>
            </span>
          )}
        </button>
        <button
          type="button"
          className="btn btn-line"
          aria-label={prepared.status === "loading" ? "사진 준비 중" : "다른 앱으로 보내기"}
          disabled={!prepared.file || busy}
          onClick={onShare}
          aria-busy={prepared.status === "loading"}
        >
          <Share2 size={18} aria-hidden="true" />
          {prepared.status === "loading" ? (
            "사진 준비 중"
          ) : (
            <span>
              다른 앱<span className="pcs-verb">으로 보내기</span>
            </span>
          )}
        </button>
      </div>
    </>
  );
}
