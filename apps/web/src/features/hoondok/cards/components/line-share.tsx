"use client";
import { useEffect, useState } from "react";
import { ReaderSheet } from "../../library/components/reader-sheet";
import { lineImage } from "../line-image";
import { bookColorIndex, defaultLook } from "../look";
import type { PickCard } from "../picker";
import { shareImageFile } from "../share";
import { useMarkMeditationShared } from "../use-meditation-cards";
import { ImagePreview, PhotoOptions, PreparedShareButton } from "./share-sheet";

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
  const [look, setLook] = useState(() => defaultLook(card.id));
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{ file: File; url: string } | null>(null);
  const [error, setError] = useState(false);
  const [notice, setNotice] = useState("");
  const mark = useMarkMeditationShared();
  useEffect(() => {
    let disposed = false,
      url = "";
    lineImage(card, look)
      .then((file) => {
        if (disposed) return;
        url = URL.createObjectURL(file);
        setResult({ file, url });
      })
      .catch(() => {
        if (!disposed) setError(true);
      });
    return () => {
      disposed = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [card, look]);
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
          book={bookColorIndex(card.work_title)}
          look={look}
          change={(next) => {
            setResult(null);
            setNotice("");
            setError(false);
            setLook({ ...look, ...next });
          }}
        />
        {notice && (
          <p className="pcs-notice" role="status">
            {notice}
          </p>
        )}
        <div className="bmk-row2 pcs-more">
          {result ? (
            <a className="btn btn-line" href={result.url} download={result.file.name}>
              사진 저장
            </a>
          ) : null}
          <button type="button" className="btn btn-line" onClick={copy}>
            글로 복사
          </button>
        </div>
        <div className="pcs-dock">
          <PreparedShareButton
            prepared={{
              file: result?.file ?? null,
              status: error ? "error" : result ? "ready" : "loading",
              attempt,
              retry: () => {
                setError(false);
                retry(attempt + 1);
                setLook({ ...look });
              },
            }}
            label="카카오톡·다른 앱으로 보내기"
            onShare={share}
          />
        </div>
      </div>
    </ReaderSheet>
  );
}
