"use client";

// SCR-PWA-007 말씀 서고. PLAN-HD-007 로 저작물(works) → 권 → 장 3계층의 첫 칸이 됐다.
// 머리는 인사 + 큰 검색창 + 작은 부엉이(결정 11), 그 아래 이어 읽기(기록이 없으면 처음 방문) 카드다.
// 이어 읽기는 로그인 시 서버 값 우선, 없으면 기기 값 1회 업로드(§2-13). 최근 읽은 목록은 로그인만 보인다(결정 17).
// 책 카드는 AI 요약 수를 보이고, 핀(전체 메뉴와 같은 즐겨찾기 저작물)으로 즐겨찾기 필터에 모은다(결정 15·16).
import { PushPinIcon } from "@phosphor-icons/react/dist/ssr/PushPin";
import { useQuery } from "@tanstack/react-query";
import type { LibraryItem, LibraryWork, ReadingPositionItem } from "@truewords/api-client-ts/types";
import { BookOpenText, ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { AuthorityBadge, HoondokMascot } from "@/components/hoondok";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { FavoriteLoginSheet } from "../../menu/components/favorite-login-sheet";
import { FAVORITE_WORKS_MAX, shelfSeriesOf, toggleWorkFavorite, useFavorites } from "../../menu/favorites";
import { aiSummaryListKey, sectionsKey } from "../../query-keys";
import { summariesAPI } from "../../summaries/api";
import { useKstDate } from "../../use-kst-date";
import { libraryAPI, seriesHref, verseNumber, wordsHref, wordsSectionHref } from "../api";
import { libraryQueryOptions, shelfCategories } from "../library-query";
import { isLeafSection } from "../read-ranges";
import { pickResume, type ResumeReading, recentDayLabel, resumeDayLabel, resumeHref, sectionAt } from "../resume";
import { useReadingSync } from "../use-read-sync";
import { useLastReading, useReadingPositions } from "../use-reading";
import { LibraryToday } from "./library-today";
import { ReaderToast, useReaderToast } from "./reader-toast";

function GradeBadge({ grade }: { grade: LibraryItem["authority_grade"] }) {
  // 공식성을 모르는(R) 권은 "확인되지 않음" 배지를 그리지 않는다 — 아는 등급만 보인다
  return grade === "R" ? null : <AuthorityBadge grade={grade} />;
}

/** 저작물 카드의 부제 — 전권이 열려 있으면 권 수만, 일부면 공개 비율을 적는다. */
function volumeSummary(work: LibraryWork): string {
  return work.allowed_count >= work.volume_count
    ? `${work.volume_count}권`
    : `${work.allowed_count}/${work.volume_count}권 공개`;
}

/**
 * 저작물 표지 — 관리자가 올린 그림(API-HD-091)이 있으면 그 그림을, 없거나 불러오지 못하면 제목 글자만 놓는
 * 종이색 표지(A안)를 그린다. 글자 표지는 카드 아래에 같은 제목이 다시 나오므로 장식으로 숨긴다.
 */
function WorkCover({ title, coverUrl }: { title: string; coverUrl?: string | null }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (coverUrl && failedUrl !== coverUrl) {
    return (
      <span className="cover cover--image">
        {/* biome-ignore lint/performance/noImgElement: API 프록시 파일 — next/image 최적화 대상이 아니다 */}
        <img className="cover__img" src={coverUrl} alt={title} loading="lazy" onError={() => setFailedUrl(coverUrl)} />
      </span>
    );
  }
  return (
    <span className="cover" aria-hidden="true">
      <span className="cover__t">{title}</span>
    </span>
  );
}

/** 권 이름 — 라벨이 저작물 이름과 같으면 두 번 쓰지 않는다(홈 이어 읽기 카드와 같은 규칙). */
function volumeName(workTitle: string, label: string | null): string {
  return label && label !== workTitle ? `${workTitle} ${label}` : workTitle;
}

/** 서고 머리 — 앱 셸의 보이는 검색 버튼을 통해 같은 모달과 모바일 뒤로 가기를 사용한다. */
function LibraryGreet() {
  return (
    <div className="lib-greet">
      <h2 className="lib-greet__t">
        오늘은 어떤 말씀을
        <br /> 펼칠까요?
      </h2>
      <Link
        className="lib-search"
        href="/search"
        aria-haspopup="dialog"
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          const trigger = Array.from(
            document.querySelectorAll<HTMLButtonElement>("button.nav__search, button.icon-btn--search"),
          ).find((button) => button.getClientRects().length > 0);
          if (!trigger) return;
          event.preventDefault();
          trigger.click();
        }}
      >
        <Search size={20} aria-hidden="true" />
        <span className="lib-search__ph">단어, 구절, 상황을 입력해 주세요</span>
      </Link>
      <span className="lib-greet__owl">
        <HoondokMascot pose="reading" size={72} motion="none" />
      </span>
    </div>
  );
}

/**
 * 이어 읽기 카드. 제목은 시안대로 장 제목이다 — 원문 머리글(API-HD-016)과 같은 sectionAt 로 고르고,
 * 장 목차가 없거나 아직·못 불러오면 권 이름으로 둔다(카드 자체는 숨기지 않는다).
 */
function ResumeCard({ resume, cover }: { resume: ResumeReading; cover: LibraryWork | null }) {
  const today = useKstDate();
  const sections = useQuery({
    queryKey: sectionsKey(resume.volume),
    queryFn: ({ signal }) => libraryAPI.sections(resume.volume, signal),
    retry: false,
    staleTime: 0,
  });
  const section = sections.data ? sectionAt(sections.data.sections, resume.chunkIndex) : null;
  const name = volumeName(resume.workTitle, resume.label);
  const meta = [resumeDayLabel(resume.updatedAt, today), resume.source === "device" ? "이 기기에서 읽던 곳" : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <article className="lib-cont" aria-labelledby="lib-cont-t">
      <div className="lib-cont__top">
        <div className="lib-cont__txt">
          <p className="lib-cont__where">
            이어 읽기 · {resume.workTitle}
            {resume.label && resume.label !== resume.workTitle && ` · ${resume.label}`}
          </p>
          <h3 id="lib-cont-t" className="lib-cont__t">
            {section?.title ?? name}
          </h3>
          {meta && <p className="lib-cont__meta">{meta}</p>}
        </div>
        {cover && <WorkCover title={cover.title} coverUrl={cover.cover_url} />}
      </div>
      <div className="lib-cont__bot">
        <Link className="btn btn-primary lib-cont__go" href={resumeHref(resume)}>
          {verseNumber(resume.chunkIndex)}단락부터 이어 읽기
          <ChevronRight size={18} aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}

/**
 * 처음 방문(이어 읽기 기록이 하나도 없음) 카드. 서버 순서의 첫 공개 권을 첫 구간으로 연다.
 * 8차 결정: 제목은 시안대로 그 권의 첫 구간(목차의 첫 잎 구간) 제목, 윗줄은 "하루 한 구간씩"까지만 둔다.
 * "약 3분"은 제품이 계산하지 않는 읽기 속도 약속이라 뺀다. 목차를 불러오는 중·실패·목차 없음이면 책 이름과 권 첫머리로 둔다.
 * 제목이 구간 제목이면 아래 줄에 책 이름을 글자로 함께 쓴다 — 글자 표지는 보조 기술에 숨겨져 있고 표지가 없을 수도 있다.
 */
function FirstVisitCard({ item, cover }: { item: LibraryItem; cover: LibraryWork | null }) {
  const sections = useQuery({
    queryKey: sectionsKey(item.volume),
    queryFn: ({ signal }) => libraryAPI.sections(item.volume, signal),
    retry: false,
    staleTime: 0,
  });
  const all = sections.data?.sections ?? [];
  const first = all.find((section) => isLeafSection(all, section)) ?? null;
  return (
    <article className="lib-cont" aria-labelledby="lib-cont-t">
      <div className="lib-cont__top">
        <div className="lib-cont__txt">
          <p className="lib-cont__where">처음이라면 여기서 시작해요 · 하루 한 구간씩</p>
          <h3 id="lib-cont-t" className="lib-cont__t">
            {first?.title ?? item.work_title}
          </h3>
          <p className="lib-cont__meta">
            {first ? `${item.work_title} · 첫 구간부터 차례로 읽어요` : "첫 구간부터 차례로 읽어요"}
          </p>
        </div>
        {cover && <WorkCover title={cover.title} coverUrl={cover.cover_url} />}
      </div>
      <div className="lib-cont__bot">
        <Link
          className="btn btn-primary lib-cont__go"
          href={first ? wordsSectionHref(item.volume, first.position) : wordsHref(item.volume)}
        >
          첫 구간 읽기
          <ChevronRight size={18} aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}

/** 최근 읽은 말씀 — 로그인 계정 기록(API-HD-025, 최대 5건)만 쓴다. 비로그인은 이 칸을 그리지 않는다(결정 17). */
function RecentReadings({ positions }: { positions: readonly ReadingPositionItem[] }) {
  const today = useKstDate();
  return (
    <section className="sect lib-recent" aria-labelledby="lib-recent-h">
      <div className="sect__head">
        <h2 id="lib-recent-h" className="sect__title">
          최근 읽은 말씀
        </h2>
      </div>
      {positions.length === 0 ? (
        <p className="lib-empty">읽기 시작하면 여기에 이어서 볼 말씀이 쌓여요.</p>
      ) : (
        <ul className="lib-recent__list">
          {positions.map((item) => {
            const name = volumeName(item.work_title, item.label);
            const when = recentDayLabel(item.updated_at, today);
            return (
              <li key={item.volume}>
                <Link
                  className="lib-recent__row"
                  href={resumeHref({ volume: item.volume, chunkIndex: item.chunk_index })}
                  aria-label={`${name} ${verseNumber(item.chunk_index)}단락부터 이어 읽기`}
                >
                  <span className="lib-recent__t">
                    <b>{name}</b>
                    <span>
                      {verseNumber(item.chunk_index)}단락부터{when && ` · ${when}`}
                    </span>
                  </span>
                  <span className="lib-recent__go" aria-hidden="true">
                    이어 읽기
                    <ChevronRight size={14} />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * 책 카드(결정 15·16). 원문 읽기는 허용 권이 하나뿐이면 바로 원문, 아니면 권 목록으로 간다.
 * AI 요약 수는 요약 목록을 book_series 로 센 값이고, 목록을 받아 0건임을 알 때만 "아직 없어요"를 쓴다.
 */
function BookCard({
  work,
  volumes,
  summaryCount,
  isPinned,
  onTogglePin,
}: {
  work: LibraryWork;
  volumes: readonly LibraryItem[];
  summaryCount: number | null;
  isPinned: boolean;
  onTogglePin: () => void;
}) {
  const only = volumes.length === 1 && volumes[0].scope_full_text ? volumes[0] : null;
  // [가정] 요약 목록은 권(volume)으로만 거를 수 있다 — 한 권짜리 책만 그 권으로 거르고, 나머지는 전체 요약 목록으로 간다
  const summaryHref = only ? `/summaries?volume=${encodeURIComponent(only.volume)}` : "/summaries";
  return (
    <article className="bk" aria-label={work.title}>
      <div className="bk__hd">
        <WorkCover title={work.title} coverUrl={work.cover_url} />
        <div className="bk__nm">
          <b>{work.title}</b>
          <span>{volumeSummary(work)}</span>
          <GradeBadge grade={work.authority_grade} />
        </div>
        <button
          className="bk__pin"
          type="button"
          aria-pressed={isPinned}
          aria-label={`${work.title} 즐겨찾기`}
          onClick={onTogglePin}
        >
          <PushPinIcon size={22} weight={isPinned ? "fill" : "regular"} aria-hidden="true" />
        </button>
      </div>
      <div className="bk__ft">
        <Link
          className="bk__read"
          href={only ? wordsHref(only.volume) : seriesHref(work.series)}
          aria-label={`${work.title} 원문 읽기`}
        >
          원문 읽기
        </Link>
        {summaryCount === null ? null : summaryCount > 0 ? (
          <Link className="bk__sum" href={summaryHref} aria-label={`${work.title} AI 요약 ${summaryCount}개`}>
            AI 요약 {summaryCount}개
            <ChevronRight size={16} aria-hidden="true" />
          </Link>
        ) : (
          <span className="bk__none">AI 요약은 아직 없어요</span>
        )}
      </div>
    </article>
  );
}

export function LibraryScreen() {
  const query = useQuery({ ...libraryQueryOptions, retry: false, staleTime: 0 });
  const { user, isLoading: isUserLoading } = useCurrentUser();
  const isLoggedIn = Boolean(user);
  const device = useLastReading();
  const positions = useReadingPositions(isLoggedIn);
  const items = query.data?.items ?? [];
  const works = query.data?.works ?? [];
  // 책 카드의 AI 요약 수. 요약 목록 화면(/summaries)과 같은 쿼리라 캐시를 함께 쓴다
  const summaries = useQuery({
    queryKey: aiSummaryListKey(),
    queryFn: ({ signal }) => summariesAPI.list(signal),
    retry: false,
    staleTime: 0,
  });
  // 목록은 책 순서이므로 공개된 개정본 시각으로 표지만 따로 정렬한다.
  const published = summaries.data ?? [];
  const covers = published
    .filter((item) => item.cover_url)
    .sort((a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? ""))
    .slice(0, 3);
  const favorites = useFavorites();
  // "all"·"fav" 또는 분류 칩 key("c:{id}"·"etc"). 한 번에 하나만 고른다
  const [filter, setFilter] = useState("all");
  // 책 핀은 로그인해야 켠다 — 비로그인이 누르면 로그인 시트를 연다
  const [isAskingLogin, setAskingLogin] = useState(false);
  const toast = useReaderToast();
  // [가정] 상한 안내 문구
  const showPinFull = () => toast.show(`즐겨찾기는 ${FAVORITE_WORKS_MAX}권까지 둘 수 있어요`);
  // 상한은 지금 서고에 있는 책만 센다 — 서고 목록을 받은 뒤에만 서고에서 빠진 옛 핀을 정리한다(전체 메뉴 서랍과 같은 규칙)
  const togglePin = (work: LibraryWork) => {
    if (!isLoggedIn) {
      // 로그인 확인 중에는 아무것도 하지 않는다 — 로그인한 사람에게 시트가 잘못 뜨지 않게
      if (!isUserLoading) setAskingLogin(true);
      return;
    }
    const shelf = shelfSeriesOf(query.isSuccess, query.data?.works);
    if (!toggleWorkFavorite({ series: work.series, title: work.title }, shelf)) showPinFull();
  };

  // 로그인 뒤 비로그인 기기 기록(읽음 표시·이어 읽기)을 계정으로 한 번 올린다. 반대 방향 복사는 하지 않는다.
  useReadingSync(user?.id ?? null);

  // 홈 이어 읽기 카드와 같은 규칙 — 원문 공개가 허용된 권만 고른다
  const resume = pickResume({ isLoggedIn, positions: positions.items, device, items });
  const readable = (volume: string) => items.some((item) => item.volume === volume && item.scope_full_text);
  const coverOf = (volume: string) => {
    const series = items.find((item) => item.volume === volume)?.book_series;
    return works.find((work) => work.series === series) ?? null;
  };
  // 기록 유무는 로그인 확인·계정 기록·서고 목록이 모두 정해진 뒤에만 판단한다 — 처음 방문 카드가 깜박이지 않게.
  // [가정] 처음 방문 = 이어 읽기 기록이 하나도 없음. 기록이 원문 공개가 닫힌 권만 가리키면 두 카드 모두 그리지 않는다.
  const isRecordKnown = !isUserLoading && (!isLoggedIn || positions.isSuccess) && query.isSuccess;
  const hasRecord = isLoggedIn ? positions.items.length > 0 : device !== null;
  // [미정] 처음 방문의 첫 책 — 지금은 서버 순서의 첫 공개 권이다
  const firstItem = isRecordKnown && !hasRecord ? (items.find((item) => item.scope_full_text) ?? null) : null;
  const recent = positions.items.filter((item) => readable(item.volume));
  const summaryCountOf = (series: string) =>
    summaries.isSuccess ? summaries.data.filter((item) => item.book_series === series).length : null;
  // 비로그인 기기에 남은 옛 핀은 보이지 않는다(로그인하면 계정으로 올라간다)
  const isPinned = (series: string) => isLoggedIn && favorites.works.some((saved) => saved.series === series);
  // 즐겨찾기 수는 지금 서고에 있는 책만 센다 — 공개가 닫힌 저작물의 옛 핀은 세지 않는다
  const pinned = works.filter((work) => isPinned(work.series));
  // 관리자 서고 분류 칩. 분류가 0개면(빈 상태로 시작) 전체·즐겨찾기까지 칩 줄째 숨긴다.
  // 다시 읽기가 실패하면 React Query 가 옛 data 를 남긴 채 오류가 되므로 칩 줄은 query.isSuccess 로 가린다
  const categories = shelfCategories(works, query.data?.categories);
  const showFilter = query.isSuccess && works.length > 0 && categories.length > 0;
  const category = categories.find((item) => item.key === filter) ?? null;
  // 칩 줄이 숨거나 고른 분류가 새로 불러온 목록에서 사라지면 전체로 돌아간다
  const active = showFilter && ((filter === "fav" && isLoggedIn) || category) ? filter : "all";
  const books = active === "fav" ? pinned : (category?.works ?? works);

  return (
    <section className="col lib">
      <LibraryGreet />
      <div className="lib-top">
        {resume ? (
          <ResumeCard resume={resume} cover={coverOf(resume.volume)} />
        ) : (
          firstItem && <FirstVisitCard item={firstItem} cover={coverOf(firstItem.volume)} />
        )}
        {/* 오른쪽 칸(PC)·이어 읽기 아래(모바일): 오늘 훈독 칸과 AI 요약 입구 */}
        <div className="lib-side">
          <LibraryToday readable={readable} />
          <Link className="card sum-entry" href="/summaries">
            {covers.length > 0 && (
              <span className="sum-preview" aria-hidden="true">
                {covers.map((item) => (
                  // 공개 요약 목록과 동일한 미디어 경로를 쓴다.
                  // biome-ignore lint/performance/noImgElement: 같은 출처의 권한 검사 경로를 유지한다
                  <img
                    key={item.id}
                    src={item.cover_url ?? undefined}
                    alt=""
                    width={44}
                    height={44}
                    loading="lazy"
                    onError={(event) => {
                      event.currentTarget.hidden = true;
                    }}
                  />
                ))}
              </span>
            )}
            <span className="resume__bd">
              <b>AI 요약</b>
              <span className="resume__meta">
                {published.length > 0 && `${published.length}개 · `}그림과 핵심 한 줄로 먼저 읽어요
              </span>
            </span>
            <ChevronRight size={18} aria-hidden="true" />
          </Link>
        </div>
      </div>
      <section className="sect" aria-labelledby="lib-books-h">
        <div className="sect__head lib-books-head">
          <h2 id="lib-books-h" className="sect__title">
            책
            {query.isSuccess && (
              <span className="lib-books-head__n">{works.length > 0 ? books.length : items.length}</span>
            )}
          </h2>
          {showFilter && (
            // biome-ignore lint/a11y/useSemanticElements: fieldset 은 기본 테두리·여백·min-width 가 생겨 배치가 바뀌므로 div 에 묶음 역할과 이름만 준다
            <div className="lib-seg" role="group" aria-label="책 필터">
              <button type="button" aria-pressed={active === "all"} onClick={() => setFilter("all")}>
                전체
              </button>
              {isLoggedIn && (
                <button type="button" aria-pressed={active === "fav"} onClick={() => setFilter("fav")}>
                  즐겨찾기 <span className="num">{pinned.length}</span>
                </button>
              )}
              {categories.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  data-cat=""
                  aria-pressed={active === item.key}
                  onClick={() => setFilter(item.key)}
                >
                  {item.name}
                </button>
              ))}
            </div>
          )}
        </div>
        {query.isPending ? (
          <p className="sf-status" role="status" aria-busy="true">
            서고를 불러오고 있어요
          </p>
        ) : query.isError ? (
          <div className="empty" role="status">
            <span className="empty__ic">
              <BookOpenText size={26} />
            </span>
            <p className="empty__title">서고를 불러오지 못했어요</p>
            <p className="empty__body">연결을 확인하고 다시 시도해 주세요.</p>
            <button type="button" className="btn btn-line" onClick={() => void query.refetch()}>
              다시 시도
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="empty" role="status">
            <span className="empty__ic">
              <BookOpenText size={26} />
            </span>
            <p className="empty__title">공개된 저작물이 아직 없어요</p>
            <p className="empty__body">원문 공개 권리가 확인되면 이곳에서 읽을 수 있어요.</p>
            <Link className="btn btn-line" href="/">
              오늘 훈독으로 돌아가기
            </Link>
          </div>
        ) : works.length > 0 ? (
          books.length > 0 ? (
            <div className="lib-books">
              {books.map((work) => (
                <BookCard
                  key={work.series}
                  work={work}
                  volumes={items.filter((item) => item.book_series === work.series)}
                  summaryCount={summaryCountOf(work.series)}
                  isPinned={isPinned(work.series)}
                  onTogglePin={() => togglePin(work)}
                />
              ))}
            </div>
          ) : (
            <p className="lib-empty">
              <b>아직 즐겨찾기한 책이 없어요.</b>
              <br />책 카드 오른쪽 위 핀을 누르면 여기에 모여요.
            </p>
          )
        ) : (
          // 원장에 book_series 가 없는 행만 있는 경우. 저작물로 묶지 못하므로 권 목록 그대로 보인다
          <div className="shelf">
            {items.map((work) => {
              const content = (
                <>
                  <b>{work.work_title}</b>
                  {/* 권리 원장에는 volume 과 work_title 이 같은 저작물이 있다 — 같은 글자를 두 줄 쓰지 않는다 */}
                  {work.volume !== work.work_title && <span>{work.volume}</span>}
                  <GradeBadge grade={work.authority_grade} />
                </>
              );
              return work.scope_full_text ? (
                <Link key={work.volume} className="shelf__item" href={wordsHref(work.volume)}>
                  {content}
                </Link>
              ) : (
                <div key={work.volume} className="shelf__item">
                  {content}
                  <span>검색 인용만 허용 · 원문 공개 확인 중</span>
                  <Link href="/search" className="btn btn-line btn--sm">
                    말씀 검색하기
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </section>
      {isLoggedIn && positions.isSuccess && query.isSuccess && <RecentReadings positions={recent} />}
      <p className="notice">
        검색과 원문 공개 권한은 각각 확인합니다. 판본·화자·공식성이 확인되지 않은 값은 지어내지 않습니다.
      </p>
      {toast.toast && <ReaderToast toast={toast.toast} onDismiss={toast.dismiss} />}
      {isAskingLogin && <FavoriteLoginSheet returnTo="/library" onClose={() => setAskingLogin(false)} />}
    </section>
  );
}
