// SCR-PWA-025 받은 사람 화면 (PLAN-HD-012). 로그인 없이 열리는 공개 화면이고 열람 수는 세지 않는다.
// 시안 N1: 화면 위쪽을 꽉 채운 사진(브랜드 → 문장 → 출처)이 주인공이고 아래 종이 시트에 머리말 → 설명 → ("원문에서 앞뒤 읽기") → 주 버튼 → 안내 순서다.
// 모바일은 앱바·하단 탭·하단 안내 자리 없이 이 한 장만 보인다(cards.css `:has(.rcv)`, notice-slot SKIP_MATCHES). PC(시안 P-B)는 상단 헤더 아래에 흐린 사진 위로 같은 한 장을 띄운다.
// 사진 카드(PhotoCard)는 갤러리·보내기와 공유하므로 여기서는 전용 마크업을 쓰고 바탕·글자 크기 판정만 같이 쓴다.
// 주 버튼은 이 기기 홈의 오늘 카드와 같은지에 따라 바뀐다(ReceivePrimary). 카톡 링크 카드는 아래 OG(2:1 이미지)로 그려진다.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { loadCard } from "@/features/hoondok/cards/api";
import { quoteSize } from "@/features/hoondok/cards/components/bookmark-card";
import { ReceivePrimary } from "@/features/hoondok/cards/components/receive-primary";
import { defaultBackground, photoSrc } from "@/features/hoondok/cards/look";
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
  // 받은 화면 바탕은 카드 id 로 고른 사진 한 장이다(defaultBackground 는 사진만 돌려준다)
  const src = photoSrc(defaultBackground(card.id));
  // biome-ignore lint/performance/noImgElement: 크기를 맞춘 public 정적 자산. /_next/image 는 SW 오프라인 대체·CSS 크기를 바꾼다
  const backdrop = <img className="rcv__img" src={src} alt="" />;
  // 첫 화면 가장 큰 그림(LCP)이라 먼저 받는다. 같은 주소라 한 번만 받는다
  // biome-ignore lint/performance/noImgElement: 위와 같은 이유
  const photo = <img className="rcv__img" src={src} alt="" fetchPriority="high" />;
  return (
    <section className="rcv">
      {/* PC(P-B): 같은 바탕을 흐리게 깔고 가운데에 한 장을 띄운다. 모바일에서는 그리지 않는다 */}
      <div className="rcv__bg" aria-hidden="true">
        {backdrop}
      </div>
      <div className="rcv__card">
        <div className={`rcv__photo rcv__photo--${quoteSize(card.text)}`}>
          {photo}
          <span className="rcv__shade" aria-hidden="true" />
          <div className="rcv__bar">
            <Link className="rcv__brand" href="/">
              {/* biome-ignore lint/performance/noImgElement: 흰 HD 모노그램 정적 SVG */}
              <img src="/hoondok/icons/hoondok-badge.svg" alt="" width={22} height={22} />
              훈독
            </Link>
          </div>
          <figure className="rcv__word">
            <blockquote className="rcv__q">
              <p>{card.text}</p>
            </blockquote>
            <figcaption className="rcv__src">{card.source_label}</figcaption>
          </figure>
        </div>
        <div className="rcv__sheet">
          <h2 className="rcv__t">건네받은 오늘의 한 장</h2>
          <p className="rcv__d">훈독은 아침마다 말씀 한 장을 꺼내 읽는 곳이에요.</p>
          {card.can_read_full_text && (
            <Link className="btn btn-line rcv__more" href={cardWordsHref(card)}>
              원문에서 앞뒤 읽기
            </Link>
          )}
          <ReceivePrimary cardId={card.id} isThemeHome={isHoondokJeongseongThemeEnabled()} />
          <p className="rcv__note">가입하지 않아도 볼 수 있어요</p>
          <p className="notice rcv__beta">독립 운영 베타</p>
        </div>
      </div>
    </section>
  );
}
