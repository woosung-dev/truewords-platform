// SCR-PWA-025 받은 사람 화면 (PLAN-HD-012). 로그인 없이 열리는 공개 화면이고 열람 수는 세지 않는다.
// 시안 N1: 사진 카드가 주인공이고 아래 시트에 머리말 → 설명 → ("원문에서 앞뒤 읽기") → 주 버튼 → 안내 순서다.
// 주 버튼은 이 기기 홈의 오늘 카드와 같은지에 따라 바뀐다(ReceivePrimary). 카톡 링크 카드는 아래 OG(2:1 이미지)로 그려진다.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { loadCard } from "@/features/hoondok/cards/api";
import { PhotoCard } from "@/features/hoondok/cards/components/photo-card";
import { ReceivePrimary } from "@/features/hoondok/cards/components/receive-primary";
import { defaultBackground } from "@/features/hoondok/cards/look";
import { cardImagePath, cardWordsHref } from "@/features/hoondok/cards/share";
import { isHoondokCardsEnabled, isHoondokJeongseongThemeEnabled } from "@/features/hoondok/flag";
import { WEB_ORIGIN } from "@/lib/origins";

type Props = { params: Promise<{ id: string }> };

// 메타데이터와 화면이 같은 요청 안에서 카드를 한 번만 읽는다.
const getCard = cache((id: string) => loadCard(id));

/** 설명: 본문 앞부분(80자). 줄바꿈은 공백으로. */
function excerpt(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const chars = Array.from(flat);
  return chars.length > 80 ? `${chars.slice(0, 80).join("")}…` : flat;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  if (!isHoondokCardsEnabled()) return {};
  const { id } = await params;
  const card = await getCard(id).catch(() => null);
  if (!card) return {};
  const title = `오늘의 책갈피 · ${card.work_title}`;
  const description = excerpt(card.text);
  const image = { url: cardImagePath(card.id, "link"), width: 800, height: 400, alt: `${card.source_label} · 훈독` };
  return {
    metadataBase: new URL(WEB_ORIGIN),
    title,
    description,
    openGraph: { type: "article", siteName: "훈독", title, description, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image.url] },
  };
}

export default async function HoondokCardPage({ params }: Props) {
  if (!isHoondokCardsEnabled()) notFound();
  const { id } = await params;
  const card = await getCard(id);
  if (!card) notFound();
  return (
    <section className="col rcv">
      <PhotoCard card={card} bg={defaultBackground(card.id)} label="건네받은 말씀 카드" />
      <div className="rcv__sheet">
        <h2 className="rcv__t">건네받은 오늘의 한 장</h2>
        <p className="rcv__d">훈독은 아침마다 말씀 한 장을 꺼내 읽는 곳이에요.</p>
        {card.can_read_full_text && (
          <Link className="btn btn-line" href={cardWordsHref(card)}>
            원문에서 앞뒤 읽기
          </Link>
        )}
        <ReceivePrimary cardId={card.id} isThemeHome={isHoondokJeongseongThemeEnabled()} />
        <p className="rcv__note">가입하지 않아도 볼 수 있어요</p>
      </div>
      <p className="notice">독립 운영 베타</p>
    </section>
  );
}
