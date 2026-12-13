import Link from "next/link";
import type { NoticeDetail } from "../api";
import { formatNoticeDate, noticeParagraphs, noticesListHref } from "../format";

// 공지 상세 — 블로그 글처럼 분류 · 제목 · 날짜, 얇은 선, 본문, 아래 목록 보기 · 이전글 · 다음글.
// 행사 글이라도 따로 꾸미지 않는다(버튼·색 강조 없음).
export function NoticeArticle({ notice }: { notice: NoticeDetail }) {
  return (
    <article className="col col--read nt-article">
      <header className="nt-article__head">
        {notice.category && <p className="nt-article__cat">{notice.category.name}</p>}
        <h2 className="nt-article__title">{notice.title}</h2>
        <time className="nt-article__date" dateTime={notice.published_at}>
          {formatNoticeDate(notice.published_at)}
        </time>
      </header>
      <div className="nt-article__body">
        {noticeParagraphs(notice.body).map((paragraph, index) => (
          // 문단은 순서 그대로 다시 그려지지 않으므로 순번 키로 충분하다
          // biome-ignore lint/suspicious/noArrayIndexKey: 정적 본문
          <p key={index}>{paragraph}</p>
        ))}
      </div>
      <nav className="nt-article__nav" aria-label="공지 이동">
        <Link className="nt-article__list" href={noticesListHref()}>
          목록 보기
        </Link>
        {(notice.prev || notice.next) && (
          <ul className="nt-article__near">
            {notice.next && (
              <li>
                <Link href={`/notices/${notice.next.id}`}>
                  <span className="nt-article__near-lab">다음글</span>
                  <span className="nt-article__near-title">{notice.next.title}</span>
                </Link>
              </li>
            )}
            {notice.prev && (
              <li>
                <Link href={`/notices/${notice.prev.id}`}>
                  <span className="nt-article__near-lab">이전글</span>
                  <span className="nt-article__near-title">{notice.prev.title}</span>
                </Link>
              </li>
            )}
          </ul>
        )}
      </nav>
    </article>
  );
}
