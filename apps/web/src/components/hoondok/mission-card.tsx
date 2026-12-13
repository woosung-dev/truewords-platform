import type { Icon } from "@phosphor-icons/react";
import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check";
import Link from "next/link";
import type { ReactNode } from "react";

// 미션 카드 (DES-PWA-003 §2.1). 카드 본체는 <a>, 체크는 형제 <button> — 중첩 인터랙티브 금지.
// Phase 1 은 표시·이동만이며 체크 기록(mission_logs)은 Phase 2 다.
export type MissionCardProps = {
  kind: string;
  title: string;
  meta: ReactNode;
  /** 아이콘 자리. art 를 주면 아이콘 대신 그것을 그린다(네 단계 훈독의 부엉이) */
  icon?: Icon;
  art?: ReactNode;
  /** art 를 담는 아이콘 칸에 더하는 클래스(홈의 그림 아이콘) */
  artClassName?: string;
  /** 메타 아래 덧붙이는 줄(네 단계 훈독의 진행 막대) */
  extra?: ReactNode;
  className?: string;
  href?: string;
  isDone?: boolean;
  /** 준비 중 (기도하기·말씀 읽기). 이동·체크 모두 비활성 */
  isDisabled?: boolean;
  /** 불러오는 중 — 제목·메타 자리에 한 줄씩 회색 막대를 두어 카드 높이를 지킨다 */
  isPending?: boolean;
  onToggle?: () => void;
};

export function MissionCard({
  kind,
  title,
  meta,
  icon: Icon,
  art,
  artClassName,
  extra,
  className,
  href,
  isDone,
  isDisabled,
  isPending,
  onToggle,
}: MissionCardProps) {
  const body = (
    <>
      <span className={artClassName ? `mission__ic ${artClassName}` : "mission__ic"}>
        {art ?? (Icon && <Icon size={24} aria-hidden="true" />)}
      </span>
      <span className="mission__bd">
        <span className="mission__kind">{isDisabled ? `${kind} · 준비 중` : kind}</span>
        <span className="mission__title">
          {isPending ? <span className="mission__skel" aria-hidden="true" /> : title}
        </span>
        <span className="mission__meta">
          {isPending ? <span className="mission__skel" aria-hidden="true" /> : meta}
        </span>
        {extra}
      </span>
    </>
  );
  return (
    <div
      className={className ? `mission ${className}` : "mission"}
      data-done={isDone ? "" : undefined}
      data-disabled={isDisabled ? "" : undefined}
      data-pending={isPending ? "" : undefined}
    >
      {href && !isDisabled ? (
        <Link className="mission__link" href={href} aria-busy={isPending || undefined}>
          {body}
        </Link>
      ) : (
        <span className="mission__link" aria-disabled={isDisabled ? "true" : undefined}>
          {body}
        </span>
      )}
      <button
        type="button"
        className="check"
        aria-pressed={Boolean(isDone)}
        aria-label={`${kind} 완료`}
        disabled={isDisabled || !onToggle}
        onClick={onToggle}
      >
        <CheckIcon size={16} weight="bold" aria-hidden="true" />
      </button>
    </div>
  );
}
