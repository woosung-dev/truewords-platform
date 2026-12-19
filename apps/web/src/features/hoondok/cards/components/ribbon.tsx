import type { Ref } from "react";

// 책갈피 리본 한 줄(술 + 끈 + 하트). em 으로 그려 부모 font-size 가 크기를 정하고, 자리는 className 이 정한다.
// 받는 순간의 책 속 리본과 홈에서 정원으로 날아가는 카드 위 리본이 같은 그림을 쓴다. 장식이라 읽지 않는다.
export function Ribbon({
  className,
  ref,
  tasselRef,
}: {
  className: string;
  ref?: Ref<HTMLDivElement>;
  tasselRef?: Ref<HTMLSpanElement>;
}) {
  return (
    <div className={className} ref={ref} aria-hidden="true">
      <span className="rib__tas" ref={tasselRef} />
      <span className="rib__body" />
      <HeartIcon className="rib__heart" />
    </div>
  );
}

/** 리본 위 하트 (시안의 lucide heart 채움). 장식이라 읽지 않는다. */
export function HeartIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5" />
    </svg>
  );
}
