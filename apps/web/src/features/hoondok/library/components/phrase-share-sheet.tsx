"use client";

// SCR-PWA-009 구절 메뉴 "보내기" — SCR-PWA-024 사진 카드로 보내기와 같은 시트·같은 그림 틀이다.
// 미리보기는 /words-image 가 원문에서 다시 잘라 그린 이미지 그대로다(보내는 것 = 보이는 것).
// 말씀 카드와 달리 받는 사람 링크 화면이 없어 이미지 파일로만 건넨다(카카오 피드·링크 복사 없음). 고른 모양도 남기지 않는다.
import { ChatCircleIcon } from "@phosphor-icons/react/dist/ssr/ChatCircle";
import { Copy, Download, Lock } from "lucide-react";
import { type ReactNode, useState } from "react";
import { ChoiceGroup } from "@/features/hoondok/cards/components/choice-group";
import { ImagePreview, PreparedShareButton, usePreparedImage } from "@/features/hoondok/cards/components/share-sheet";
import {
  BACKGROUND_LABEL,
  bookColorIndex,
  CARD_BACKGROUNDS,
  type CardLook,
  defaultBackground,
  FORMAT_OPTIONS,
  photoSrc,
  type SourceMode,
} from "@/features/hoondok/cards/look";
import { shareImageFile } from "@/features/hoondok/cards/share";
import type { TextRange } from "../highlight-range";
import { phraseFileName, phraseImagePath, phraseRef, phraseSourceLabel } from "../phrase-image";
import { ReaderSheet } from "./reader-sheet";

const SOURCE_OPTIONS: readonly { value: SourceMode; label: string }[] = [
  { value: "full", label: "자세히" },
  { value: "book", label: "책 이름만" },
];

export function PhraseShareSheet({
  volume,
  page,
  workTitle,
  range,
  onCopy,
  onShared,
  onClose,
  toast,
}: {
  volume: string;
  /** 원문 API 구간 번호(화면이 본 구간) — 이미지 라우트가 같은 구간을 다시 읽는다 */
  page: number;
  workTitle: string;
  range: TextRange;
  /** 글로 복사(원문 뷰의 복사와 같은 글) */
  onCopy: () => void;
  /** 공유 시트로 건넸다 — 부르는 쪽이 시트를 닫고 알린다 */
  onShared: () => void;
  onClose: () => void;
  toast?: ReactNode;
}) {
  // 처음 모양: 4:5 · 시작 단락마다 정해진 사진 · 자세히(말씀 카드의 기본과 같은 규칙)
  const [look, setLook] = useState<CardLook>(() => ({
    format: "feed",
    bg: defaultBackground(range.chunkId),
    src: "full",
  }));
  const ref = phraseRef(volume, page, range);
  const imageUrl = phraseImagePath(ref, look);
  const fileName = phraseFileName(look.format);
  const prepared = usePreparedImage(imageUrl, fileName);
  const [isUnsupported, setIsUnsupported] = useState(false);
  const book = bookColorIndex(workTitle);
  const source = phraseSourceLabel({ work_title: workTitle, volume }, ref);

  function change(next: Partial<CardLook>) {
    setLook((previous) => ({ ...previous, ...next }));
  }
  async function handleShare() {
    const result = await shareImageFile({ file: prepared.file, title: workTitle });
    if (result === "none") setIsUnsupported(true);
    if (result === "file") onShared();
  }

  return (
    <ReaderSheet title="사진 카드로 보내기" onClose={onClose} toast={toast}>
      <div className="pcs pcs--send">
        <ImagePreview
          src={imageUrl}
          format={look.format}
          attempt={prepared.attempt}
          alt={`보낼 사진 카드: ${range.quote} (${look.src === "book" ? "책 이름" : source})`}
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
        <ChoiceGroup label="출처" value={look.src} options={SOURCE_OPTIONS} onChange={(src) => change({ src })} />
        <p className="pcs-lock">
          <Lock size={18} aria-hidden="true" />
          출처와 훈독 표시는 카드에 늘 함께 가요
        </p>
        {isUnsupported && (
          <p className="pcs-notice" role="status" aria-live="polite">
            이 브라우저에서는 바로 보낼 수 없어요. 사진 저장을 눌러 저장한 뒤 보내 주세요
          </p>
        )}
        <div className="bmk-row2 pcs-more">
          <a className="btn btn-line" href={imageUrl} download={fileName}>
            <Download size={20} aria-hidden="true" />
            사진 저장
          </a>
          <button className="btn btn-line" type="button" onClick={onCopy}>
            <Copy size={20} aria-hidden="true" />
            글로 복사
          </button>
        </div>
        <div className="pcs-dock">
          <PreparedShareButton
            prepared={prepared}
            onShare={() => void handleShare()}
            label="카카오톡·다른 앱으로 보내기"
            icon={<ChatCircleIcon size={22} weight="fill" />}
          />
        </div>
      </div>
    </ReaderSheet>
  );
}
