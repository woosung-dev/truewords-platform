"use client";

// 마친 순간 새김에서 고른 줄이 이번 주 책갈피 카드의 엮인 줄 자리로 날아가 꽂히는 연출(DEC-PWA-039 D18).
// 설명 문구 없이 움직임만 보인다. 이 기기에서 처음 한 번은 천천히 움직이고, 그 뒤로는 짧게 지나간다.
// 움직임 줄이기 설정이면 CSS 가 그리지 않는다. 같은 문장은 아래 카드에 이미 있으므로 읽기 프로그램에는 숨긴다.
import { useEffect, useState } from "react";
import { hasSeenPickFly, markPickFlySeen } from "../first-time";

export function PickFly({ text }: { text: string }) {
  // 날기 시작한 순간의 문장·속도로 고정한다(뒤에 문장을 바꿔 골라도 다시 날지 않는다)
  const [shot] = useState(() => ({ text, isSlow: !hasSeenPickFly() }));
  const [isLanded, setIsLanded] = useState(false);

  useEffect(() => {
    markPickFlySeen();
  }, []);

  if (isLanded) return null;
  return (
    <p
      className="md-fly"
      data-pace={shot.isSlow ? "slow" : "quick"}
      aria-hidden="true"
      onAnimationEnd={() => setIsLanded(true)}
    >
      <mark className="md-mark">{shot.text}</mark>
    </p>
  );
}
