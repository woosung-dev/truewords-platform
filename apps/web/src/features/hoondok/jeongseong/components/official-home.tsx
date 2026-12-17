"use client";

// 공식 정성(협회가 정한 정성) 홈 조각 — 시안 12. 말씀은 그날의 공통 훈독 그대로이고 공식 정성은 이름·소개·기간만 가진다.
// - 훈독 판 아래 한 줄 "○○이 진행 중이에요 [함께하기]" (OfficialJeongseongLine). 팝업·시트는 띄우지 않는다.
// - 함께한 뒤 하늘 칩은 공식 정성이 먼저 "○○ 12일째", 누르면 칩 아래 작은 창에 공식 정성과 내 정성이 함께 보인다 (OfficialJeongseongChip).
// 참여 식구 수는 서버가 10명 이상일 때만 숫자를 준다. 이름·목록은 없다.
import { ApiError } from "@truewords/api-client-ts";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { onboardingHref } from "@/features/identity/gate";
import { useCurrentUser } from "@/features/identity/use-current-user";
import type { JeongseongOfficialPeriod } from "../../jeongseong-api";
import { useJoinOfficialJeongseong, useLeaveOfficialJeongseong, useOfficialJeongseong } from "../../use-jeongseong";
import { formatMonthDay } from "../theme-state";
import { useThemeJeongseong } from "../use-theme";

const HOME = "/";

/** 받침이 있으면 "이", 없으면 "가". 한글로 끝나지 않으면 null(조사 없이 쓴다). */
function subjectParticle(word: string): "이" | "가" | null {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  if (Number.isNaN(code) || code < 0 || code > 11171) return null;
  return code % 28 === 0 ? "가" : "이";
}

/** "협회 40일 특별정성이 진행 중이에요" · 한글로 끝나지 않으면 "Advent 40 · 진행 중이에요" */
function withSubject(name: string, rest: string): string {
  const particle = subjectParticle(name);
  return particle ? `${name}${particle} ${rest}` : `${name} · ${rest}`;
}

/** 하늘 칩 글자 — 진행 중이면 "○○ 12일째", 예정이면 "○○ · 12월 6일부터". 끝났거나 모르면 null(내 정성 칩으로 돌아간다). */
export function officialChipText(official: JeongseongOfficialPeriod | null): string | null {
  if (!official) return null;
  if (official.today_day != null) return `${official.name} ${official.today_day}일째`;
  if (official.progress.state === "upcoming") return `${official.name} · ${formatMonthDay(official.started_on)}부터`;
  return null;
}

/** http(s) 링크만 연다 — 관리자가 넣은 값이라도 다른 스킴은 그리지 않는다 */
const isWebLink = (url: string | null): url is string => Boolean(url && /^https?:\/\//i.test(url));

/** 훈독 판 아래 한 줄. 지금 공식 정성이 있고 아직 함께하지 않을 때만 그린다. 함께하면 이 줄은 사라지고 칩이 바뀐다. */
export function OfficialJeongseongLine() {
  const router = useRouter();
  const { user, isLoading } = useCurrentUser();
  const { state, official: joined } = useThemeJeongseong();
  const query = useOfficialJeongseong();
  const join = useJoinOfficialJeongseong();
  const [message, setMessage] = useState<string | null>(null);
  const official = query.data;

  if (!official || isLoading) return null;
  // 로그인했으면 내 참여를 안 뒤에 그린다 — 함께한 사람에게 한 줄이 잠깐 보이지 않게
  if (user && state === null) return null;
  if (joined?.official_id === official.id) return null;

  const text =
    official.state === "ongoing"
      ? withSubject(official.name, "진행 중이에요")
      : withSubject(official.name, `${formatMonthDay(official.started_on)}부터 시작해요`);

  const onJoin = () => {
    setMessage(null);
    join.mutate(official.id, {
      onError: (error) => {
        if (error instanceof ApiError && error.status === 401) {
          router.push(onboardingHref(HOME));
          return;
        }
        setMessage(
          error instanceof ApiError && error.status === 409
            ? "지금 함께할 수 있는 정성이 아니에요"
            : "함께하지 못했어요. 잠시 뒤 다시 시도해 주세요",
        );
      },
    });
  };

  return (
    <section className="sect oj-line" aria-label="공식 정성">
      <div className="card jt-row">
        <div className="jt-row__bd">
          <p className="jt-row__t">{text}</p>
          {message && (
            <p className="jt-row__s oj-line__err" role="alert">
              {message}
            </p>
          )}
        </div>
        {user ? (
          <button type="button" className="btn btn-line btn--sm" onClick={onJoin} disabled={join.isPending}>
            함께하기
          </button>
        ) : (
          <Link className="btn btn-line btn--sm" href={onboardingHref(HOME)}>
            함께하기
          </Link>
        )}
      </div>
    </section>
  );
}

/** 하늘 칩(공식 정성 먼저). personal = 내 정성 한 줄(없으면 null), 작은 창에 함께 보인다. */
export function OfficialJeongseongChip({
  official,
  text,
  personal,
}: {
  official: JeongseongOfficialPeriod;
  text: string;
  personal: { text: string; href: string } | null;
}) {
  const panelId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const publicQuery = useOfficialJeongseong();
  const leave = useLeaveOfficialJeongseong();
  const participants = publicQuery.data?.id === official.official_id ? publicQuery.data.participants : null;
  const period = `${formatMonthDay(official.started_on)} ~ ${formatMonthDay(official.progress.end_on)}`;

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen]);

  return (
    <>
      <button
        type="button"
        className="jt-chip oj-chip"
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={() => {
          setIsOpen((open) => !open);
          setIsConfirming(false);
        }}
      >
        {text}
      </button>
      {isOpen && (
        <div className="card oj-pop" id={panelId}>
          <p className="oj-pop__head">
            <span className="oj-pop__tag">협회</span>
            <span className="oj-pop__t">
              {text} · {period}
            </span>
          </p>
          {official.intro && <p className="oj-pop__s">{official.intro}</p>}
          {participants != null && (
            <p className="oj-pop__s">식구 {participants.toLocaleString("ko-KR")}명이 함께해요</p>
          )}
          {isWebLink(official.notice_url) && (
            <a className="oj-pop__link" href={official.notice_url} target="_blank" rel="noopener noreferrer">
              협회 공지 보기
            </a>
          )}
          {personal && (
            <Link className="oj-pop__mine" href={personal.href}>
              <span className="oj-pop__tag oj-pop__tag--mine">내 정성</span>
              <span>{personal.text}</span>
            </Link>
          )}
          {isConfirming ? (
            <div className="oj-pop__confirm">
              <p className="oj-pop__s">공식 정성을 그만할까요? 내 정성은 그대로 이어져요.</p>
              <div className="oj-pop__actions">
                <button
                  type="button"
                  className="btn btn-line btn--sm"
                  disabled={leave.isPending}
                  onClick={() => leave.mutate(undefined, { onSuccess: () => setIsOpen(false) })}
                >
                  그만하기
                </button>
                <button type="button" className="btn btn-ghost btn--sm" onClick={() => setIsConfirming(false)}>
                  계속하기
                </button>
              </div>
              {leave.isError && (
                <p className="oj-pop__s" role="alert">
                  그만하지 못했어요. 잠시 뒤 다시 시도해 주세요
                </p>
              )}
            </div>
          ) : (
            <button type="button" className="oj-pop__leave" onClick={() => setIsConfirming(true)}>
              공식 정성 그만하기
            </button>
          )}
        </div>
      )}
    </>
  );
}
