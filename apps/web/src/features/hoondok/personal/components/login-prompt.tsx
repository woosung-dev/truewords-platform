// 고르는 화면의 비로그인 자리. 관심 주제·요즘 마음은 계정에 저장하므로(API-HD-093) 고르기 대신 로그인으로 보내고,
// 로그인 뒤 returnTo 로 이 화면에 돌아온다.
import { Sprout } from "lucide-react";
import Link from "next/link";
import { onboardingHref } from "@/features/identity/gate";

/** 홈 책갈피 판·요즘 마음 줄의 한 줄 안내 */
export const LOGIN_LINE = "로그인하면 나에게 맞춘 책갈피를 받아요";
export const LOGIN_TITLE = "로그인하면 관심 주제와 요즘 마음을 고를 수 있어요";
export const LOGIN_BODY = "고른 답은 계정에 저장되고, 그 답에 맞춰 홈 책갈피에 꽂아 두는 장이 바뀌어요.";

export function PersonalLoginPrompt({ returnTo }: { returnTo: string }) {
  return (
    <div className="empty ps-login">
      <span className="empty__ic" aria-hidden="true">
        <Sprout size={28} />
      </span>
      <h2 className="empty__title">{LOGIN_TITLE}</h2>
      <p className="empty__body">{LOGIN_BODY}</p>
      <p className="ps-login__cta">
        <Link className="btn btn-primary" href={onboardingHref(returnTo)}>
          로그인하고 고르기
        </Link>
      </p>
    </div>
  );
}
