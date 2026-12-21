// /bookmarks/collections/[collectionId] — 나만의 모음 하나 보기(D-4). 없는·남의 모음은 화면이 "찾을 수 없어요"로 보인다.
import { notFound } from "next/navigation";
import { BookmarksScreen } from "@/features/hoondok/cards/components/bookmarks-screen";
import { isHoondokCardsEnabled } from "@/features/hoondok/flag";

type Props = { params: Promise<{ collectionId: string }> };

export default async function HoondokCollectionPage({ params }: Props) {
  if (!isHoondokCardsEnabled()) notFound();
  const { collectionId } = await params;
  return <BookmarksScreen initialFilter="collections" collectionId={collectionId} />;
}
