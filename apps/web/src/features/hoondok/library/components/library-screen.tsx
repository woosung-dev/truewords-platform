"use client";

// SCR-PWA-007 말씀 서고. PLAN-HD-007 로 저작물(works) → 권 → 장 3계층의 첫 칸이 됐다.
// 머리는 인사 + 큰 검색창 + 작은 부엉이(결정 11), 그 아래 이어 읽기(기록이 없으면 처음 방문) 카드다.
// 이어 읽기는 로그인 시 서버 값 우선, 없으면 기기 값 1회 업로드(§2-13). 최근 읽은 목록은 로그인만 보인다(결정 17).
import { useQuery } from "@tanstack/react-query";
import type { LibraryItem, LibraryWork, ReadingPositionItem } from "@truewords/api-client-ts/types";
import { BookOpenText, ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { AuthorityBadge, HoondokMascot } from "@/components/hoondok";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { sectionsKey } from "../../query-keys";
import { useKstDate } from "../../use-kst-date";
import { libraryAPI, seriesHref, verseNumber, wordsHref } from "../api";
import { libraryQueryOptions } from "../library-query";
import { pickResume, type ResumeReading, resumeDayLabel, resumeHref, sectionAt } from "../resume";
import { useReadingSync } from "../use-read-sync";
import { useLastReading, useReadingPositions } from "../use-reading";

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

/** 서고 머리 — 인사 한 줄, 큰 검색창, 작은 부엉이(결정 11). Ctrl K 는 앱 셸의 검색 단축키를 알리는 표시만이다. */
function LibraryGreet() {
  return (
    <div className="lib-greet">
      <h2 className="lib-greet__t">
        오늘은 어떤 말씀을
        <br /> 펼칠까요?
      </h2>
      <Link className="lib-search" href="/search">
        <Search size={20} aria-hidden="true" />
        <span className="lib-search__ph">단어, 구절, 상황을 입력해 주세요</span>
        <span className="lib-search__kbd" aria-hidden="true">
          <kbd>Ctrl K</kbd>
        </span>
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

/** 처음 방문(이어 읽기 기록이 하나도 없음) 카드. 서버 순서의 첫 공개 권을 첫 구간으로 연다. */
function FirstVisitCard({ item, cover }: { item: LibraryItem; cover: LibraryWork | null }) {
  return (
    <article className="lib-cont" aria-labelledby="lib-cont-t">
      <div className="lib-cont__top">
        <div className="lib-cont__txt">
          <p className="lib-cont__where">처음이라면 여기서 시작해요</p>
          <h3 id="lib-cont-t" className="lib-cont__t">
            {item.work_title}
          </h3>
          <p className="lib-cont__meta">첫 구간부터 차례로 읽어요</p>
        </div>
        {cover && <WorkCover title={cover.title} coverUrl={cover.cover_url} />}
      </div>
      <div className="lib-cont__bot">
        <Link className="btn btn-primary lib-cont__go" href={wordsHref(item.volume)}>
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
            const when = resumeDayLabel(item.updated_at, today);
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

export function LibraryScreen() {
  const query = useQuery({ ...libraryQueryOptions, retry: false, staleTime: 0 });
  const { user, isLoading: isUserLoading } = useCurrentUser();
  const isLoggedIn = Boolean(user);
  const device = useLastReading();
  const positions = useReadingPositions(isLoggedIn);
  const items = query.data?.items ?? [];
  const works = query.data?.works ?? [];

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

  return (
    <section className="col lib">
      <LibraryGreet />
      <div className="lib-top">
        {resume ? (
          <ResumeCard resume={resume} cover={coverOf(resume.volume)} />
        ) : (
          firstItem && <FirstVisitCard item={firstItem} cover={coverOf(firstItem.volume)} />
        )}
        <Link className="card sum-entry" href="/summaries">
          <svg className="sumx-art" viewBox="0 0 72 64" aria-hidden="true">
            <rect className="s-card s-card--b" x="20" y="6" width="44" height="50" rx="6" transform="rotate(7 42 31)" />
            <rect className="s-card" x="8" y="8" width="44" height="50" rx="6" />
            <path className="s-sky" d="M12 12h36a2 2 0 0 1 2 2v20H10V14a2 2 0 0 1 2-2Z" />
            <circle className="s-sun" cx="38" cy="22" r="5" />
            <path className="s-hill" d="M10 34c8-9 14-9 20-3s12 4 20-3v6H10Z" />
            <path className="s-ln" d="M15 42h30M15 48h20" />
          </svg>
          <span className="resume__bd">
            <b>AI 요약으로 살펴보기</b>
            <span className="resume__meta">원문을 이미지와 해설로 한 구간씩 읽어요</span>
          </span>
        </Link>
      </div>
      <div className="sect">
        <div className="sect__head lb-works-head">
          <h2 className="sect__title">저작물</h2>
          <span className="sect__meta">검색·원문 공개 권리를 확인한 저작물</span>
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
          <div className="shelf shelf--works">
            {works.map((work) => {
              const volumes = items.filter((item) => item.book_series === work.series);
              // 허용 권이 하나뿐이면 권 목록 한 칸을 건너뛰고 바로 원문으로 간다
              const only = volumes.length === 1 && volumes[0].scope_full_text ? volumes[0] : null;
              return (
                <Link
                  key={work.series}
                  className="shelf__item"
                  href={only ? wordsHref(only.volume) : seriesHref(work.series)}
                >
                  <WorkCover title={work.title} coverUrl={work.cover_url} />
                  <b>{work.title}</b>
                  <span>{volumeSummary(work)}</span>
                  <GradeBadge grade={work.authority_grade} />
                </Link>
              );
            })}
          </div>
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
      </div>
      {isLoggedIn && positions.isSuccess && query.isSuccess && <RecentReadings positions={recent} />}
      <p className="notice">
        검색과 원문 공개 권한은 각각 확인합니다. 판본·화자·공식성이 확인되지 않은 값은 지어내지 않습니다.
      </p>
    </section>
  );
}
