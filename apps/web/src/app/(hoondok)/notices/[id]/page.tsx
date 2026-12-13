// /notices/{id} — 공지 상세 (API-HD-079). 공개 글이라 로그인 없이 열린다. 초안·없음·잘못된 id 는 404.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { loadNotice } from "@/features/hoondok/notices/api";
import { NoticeArticle } from "@/features/hoondok/notices/components/notice-article";

type Props = { params: Promise<{ id: string }> };

// 메타데이터와 화면이 같은 요청 안에서 공지를 한 번만 읽는다.
const getNotice = cache((id: string) => loadNotice(id));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const notice = await getNotice(id).catch(() => null);
  return notice ? { title: `${notice.title} · 공지` } : {};
}

export default async function HoondokNoticePage({ params }: Props) {
  const { id } = await params;
  const notice = await getNotice(id);
  if (!notice) notFound();
  return <NoticeArticle notice={notice} />;
}
