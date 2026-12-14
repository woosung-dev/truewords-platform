// "더 보기" 글자 버튼. 누르면 숨은 선택지를 펴고 사라진다(다시 접지 않는다 — 고른 것이 가려지지 않게).
import { ChevronDown } from "lucide-react";

export function MoreButton({
  label = "더 보기",
  context,
  className,
  onClick,
}: {
  label?: string;
  /** 어느 묶음을 펴는지 — 화면에는 보이지 않고 이름으로만 읽힌다 */
  context?: string;
  className?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`onb-text-btn more-btn${className ? ` ${className}` : ""}`}
      aria-label={context ? `${context} ${label}` : undefined}
      aria-expanded={false}
      onClick={onClick}
    >
      {label}
      <ChevronDown size={18} aria-hidden="true" />
    </button>
  );
}
