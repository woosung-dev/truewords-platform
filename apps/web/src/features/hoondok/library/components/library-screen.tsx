"use client";

// SCR-PWA-007 말씀 서고. PLAN-HD-007 로 저작물(works) → 권 → 장 3계층의 첫 칸이 됐다.
// 이어 읽기는 로그인 시 서버 값 우선, 없으면 기기 값 1회 업로드(§2-13).
import { useQuery } from "@tanstack/react-query";
import type { LibraryItem, LibraryWork } from "@truewords/api-client-ts/types";
import { BookOpenText, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AuthorityBadge } from "@/components/hoondok";
import { LIBRARY_KEY } from "@/features/hoondok/query-keys";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { libraryAPI, seriesHref, wordsAtHref, wordsHref } from "../api";
import { pickResume, resumeFromPhrase } from "../resume";
import { useLastReading, useReadingPositions, useReadingPositionWriter } from "../use-reading";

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

export function LibraryScreen() {
  const query = useQuery({ queryKey: LIBRARY_KEY, queryFn: libraryAPI.list, retry: false, staleTime: 0 });
  const { user } = useCurrentUser();
  const isLoggedIn = Boolean(user);
  const device = useLastReading();
  const positions = useReadingPositions(isLoggedIn);
  const items = query.data?.items ?? [];
  const works = query.data?.works ?? [];

  // §2-13 병합: 서버가 비어 있고 기기에만 기록이 있으면 한 번만 올린다. 반대 방향 복사는 하지 않는다.
  const shouldUpload = isLoggedIn && positions.isSuccess && positions.items.length === 0 && device !== null;
  const remember = useReadingPositionWriter();
  useEffect(() => {
    if (shouldUpload && device) remember(device.volume, device.chunkIndex);
  }, [shouldUpload, device, remember]);

  // 홈 이어 읽기 카드와 같은 규칙 — 원문 공개가 허용된 권만 고른다
  const resume = pickResume({ isLoggedIn, positions: positions.items, device, items });

  return (
    <section className="col lib">
      <Link className="search-field" href="/search">
        <Search size={20} aria-hidden="true" />
        <span>단어, 구절, 상황을 입력해 주세요</span>
      </Link>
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
      {resume && (
        <div className="sect">
          <div className="sect__head">
            <h2 className="sect__title">이어 읽기</h2>
            <span className="sect__meta">
              {resume.source === "account" ? "계정에 저장된 위치" : "이 기기의 마지막 구간"}
            </span>
          </div>
          <Link className="card resume" href={wordsAtHref(resume.volume, resume.chunkIndex)}>
            <span className="resume__bd">
              <b>{resume.workTitle}</b>
              <span className="resume__meta">
                {resume.label && resume.label !== resume.workTitle && `${resume.label} · `}
                {resumeFromPhrase(resume.chunkIndex)}
              </span>
            </span>
            <GradeBadge grade={resume.authorityGrade} />
          </Link>
        </div>
      )}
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
      <p className="notice">
        검색과 원문 공개 권한은 각각 확인합니다. 판본·화자·공식성이 확인되지 않은 값은 지어내지 않습니다.
      </p>
    </section>
  );
}
