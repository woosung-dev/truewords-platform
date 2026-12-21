"use client";

import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { openDialog } from "@/components/hoondok/dialog-sheet";

/** 말씀의 AI 설명과 매일 훈독에서 같은 원본을 크게 본다. */
export function IllustrationZoom({
  label,
  src,
  alt,
  caption,
  onClose,
}: {
  label: string;
  src: string;
  alt: string;
  caption?: string | null;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (ref.current) openDialog(ref.current);
  }, []);
  function close() {
    const dialog = ref.current;
    if (dialog?.close) dialog.close();
    else onClose();
  }

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: 배경을 누르면 닫고 키보드에서는 네이티브 dialog의 Esc를 쓴다
    <dialog
      ref={ref}
      className="sum-zoom"
      aria-label={label}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <button type="button" className="sum-zoom__close" onClick={close} aria-label="크게 보기 닫기">
        <X size={22} aria-hidden="true" />
      </button>
      {/* biome-ignore lint/performance/noImgElement: 같은 origin의 권리 검사를 거치는 그림은 이미지 프록시 캐시에 넣지 않는다 */}
      <img src={src} alt={alt} />
      {caption && <p className="sum-zoom__caption">{caption}</p>}
    </dialog>
  );
}
