"use client";

// SCR-PWA-009 구절 메뉴 "보내기" — SCR-PWA-024 사진 카드로 보내기와 같은 시트·같은 그림 틀이다.
// 미리보기는 /words-image 가 원문에서 다시 잘라 그린 이미지 그대로다(보내는 것 = 보이는 것).
import { type ReactNode, useState } from "react";
import { shareImageFile } from "@/features/hoondok/cards/share";
import { ShareActions } from "../../cards/components/share-actions";
import { ImagePreview, PhotoOptions, usePreparedImage } from "../../cards/components/share-sheet";
import { bookColorIndex, type CardLook, defaultBackground } from "../../cards/look";
import { usePersonalPhotos } from "../../cards/personal-photos";
import type { TextRange } from "../highlight-range";
import { phraseFileName, phraseImagePath, phraseRef, phraseSourceLabel } from "../phrase-image";
import { ReaderSheet } from "./reader-sheet";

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
  const photos = usePersonalPhotos();
  const imageUrl = phraseImagePath(ref, photos.selected ? { ...look, bg: "field" } : look);
  const fileName = phraseFileName(look.format);
  const prepared = usePreparedImage(imageUrl, fileName, photos.selected);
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
          src={prepared.preview}
          format={look.format}
          attempt={prepared.attempt}
          alt={`보낼 사진 카드: ${range.quote} (${look.src === "book" ? "책 이름" : source})`}
        />
        <PhotoOptions look={look} photos={photos} change={change} book={book} />
        {isUnsupported && (
          <p className="pcs-notice" role="status" aria-live="polite">
            이 브라우저에서는 바로 보낼 수 없어요. 사진 저장을 눌러 저장한 뒤 보내 주세요
          </p>
        )}
        <ShareActions
          title={workTitle}
          format={look.format}
          prepared={prepared}
          href={prepared.preview}
          fileName={fileName}
          onCopy={onCopy}
          onShare={handleShare}
          onKakao={onShared}
        />
      </div>
    </ReaderSheet>
  );
}
