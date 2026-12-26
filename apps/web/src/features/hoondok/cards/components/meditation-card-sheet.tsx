"use client";

// 내 카드의 훈독 카드 한 장 (D-8). 다시 보내기는 마침 화면 "보내기"와 같은 글(문장·출처·켠 다짐)을 기기 공유 창이나 복사로 보낸다.
// 보낸 뒤에는 보냄을 적는다(API-HD-110, 처음 보낸 시각은 서버가 유지). 모음에 담기는 같은 담기 시트를 쓴다.
import { FolderPlus, Share2 } from "lucide-react";
import { useState } from "react";
import { DialogSheet, HoondokButton } from "@/components/hoondok";
import { meditationShareText, shareText } from "../../meditate/card-keep";
import type { MeditationCard } from "../api";
import { defaultBackground } from "../look";
import { useMarkMeditationShared } from "../use-meditation-cards";
import { PhotoCard } from "./photo-card";

export function MeditationCardSheet({
  card,
  onClose,
  onCollect,
}: {
  card: MeditationCard;
  onClose: () => void;
  onCollect: () => void;
}) {
  const markShared = useMarkMeditationShared();
  // 모달 밖 토스트는 배경막 뒤에 가려지므로 결과를 시트 안에 보인다
  const [notice, setNotice] = useState("");

  async function handleShare() {
    const result = await shareText(meditationShareText(card.sentence, card.source_label, card.vow));
    if (result === "shared" || result === "copied") markShared.mutate(card.record_id);
    if (result === "copied") setNotice("문장을 복사했어요");
    else if (result === "failed") setNotice("복사하지 못했어요. 다시 눌러 주세요");
    else setNotice("");
  }

  return (
    <DialogSheet title="훈독 카드" onClose={onClose} showCloseButton>
      <div className="mcs-card">
        <PhotoCard
          card={{ text: card.sentence, source_label: card.source_label, work_title: card.work_title, volume: "" }}
          bg={defaultBackground(card.record_id)}
          label="훈독 카드"
        />
        {card.vow && <p className="mcs-vow">오늘의 다짐 · {card.vow}</p>}
      </div>
      {notice && (
        <p className="pcs-notice" role="status">
          {notice}
        </p>
      )}
      <div className="mcs-acts">
        <HoondokButton variant="primary" onClick={() => void handleShare()}>
          <Share2 size={20} aria-hidden="true" />
          {card.shared_at ? "다시 보내기" : "보내기"}
        </HoondokButton>
        <HoondokButton variant="line" onClick={onCollect}>
          <FolderPlus size={20} aria-hidden="true" />
          모음에 담기
        </HoondokButton>
      </div>
    </DialogSheet>
  );
}
