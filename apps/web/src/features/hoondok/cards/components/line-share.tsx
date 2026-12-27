"use client";
import { useEffect, useState } from "react";
import { ReaderSheet } from "../../library/components/reader-sheet";
import { lineImage } from "../line-image";
import { bookColorIndex, defaultLook } from "../look";
import { usePersonalPhotos } from "../personal-photos";
import type { PickCard } from "../picker";
import { shareImageFile } from "../share";
import { useMarkMeditationShared } from "../use-meditation-cards";
import { ShareActions } from "./share-actions";
import { ImagePreview, PhotoOptions } from "./share-sheet";

export function LineShare({
  card,
  onClose,
  onShared,
  copyText,
  onCopied,
}: {
  card: Extract<PickCard, { kind: "line" }>;
  onClose: () => void;
  onShared: () => void;
  copyText?: string;
  onCopied?: () => void;
}) {
  const photos = usePersonalPhotos();
  const [look, setLook] = useState(() => defaultLook(card.id));
  const [attempt, retry] = useState(0);
  const [built, setResult] = useState<{
    file: File;
    url: string;
    photo?: string;
    look: typeof look;
    card: typeof card;
  } | null>(null);
  const result = built && built.photo === photos.selected && built.look === look && built.card === card ? built : null;
  const [failed, setFailed] = useState<{ look: typeof look; photo?: string }>();
  const error = failed?.look === look && failed.photo === photos.selected;
  const [notice, setNotice] = useState("");
  const mark = useMarkMeditationShared();
  useEffect(() => {
    let disposed = false,
      url = "";

    lineImage(card, look, photos.selected)
      .then((file) => {
        if (disposed) return;
        url = URL.createObjectURL(file);
        setResult({ file, url, photo: photos.selected, look, card });
      })
      .catch(() => {
        if (!disposed) setFailed({ look, photo: photos.selected });
      });
    return () => {
      disposed = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [card, look, photos.selected]);
  async function share() {
    if (!result) return;
    const status = await shareImageFile({ file: result.file, title: card.work_title });
    if (status === "file") {
      if (card.recordId) mark.mutate(card.recordId);
      onShared();
    } else if (status === "none") setNotice("사진을 저장한 뒤 대화방에 첨부해 주세요.");
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(copyText ?? `${card.text}\n— ${card.source_label} · 훈독`);
      if (card.recordId) mark.mutate(card.recordId);
      onCopied?.();
      setNotice("말씀과 출처를 복사했어요");
    } catch {
      setNotice("복사하지 못했어요. 다시 시도해 주세요.");
    }
  }
  return (
    <ReaderSheet title="사진 카드로 보내기" onClose={onClose}>
      <div className="pcs pcs--send">
        {result ? (
          <ImagePreview src={result.url} format={look.format} alt={card.text} />
        ) : (
          <p role="status">{error ? "사진을 만들지 못했어요. 글로도 복사할 수 있어요." : "사진을 준비하고 있어요."}</p>
        )}
        <PhotoOptions
          photos={photos}
          book={bookColorIndex(card.work_title)}
          look={look}
          change={(next) => {
            setResult(null);
            setNotice("");

            setLook({ ...look, ...next });
          }}
        />
        {notice && (
          <p className="pcs-notice" role="status">
            {notice}
          </p>
        )}
        <ShareActions
          title={card.work_title}
          format={look.format}
          href={result?.url}
          fileName={result?.file.name ?? "hoondok.png"}
          onCopy={copy}
          onKakao={() => {
            if (card.recordId) mark.mutate(card.recordId);
            onShared();
          }}
          prepared={{
            file: result?.file ?? null,
            status: error ? "error" : result ? "ready" : "loading",
            attempt,
            retry: () => {
              retry(attempt + 1);
              setLook({ ...look });
            },
          }}
          onShare={share}
        />
      </div>
    </ReaderSheet>
  );
}
