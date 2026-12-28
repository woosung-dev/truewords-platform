// /privacy — 개인정보 처리방침. 비로그인으로도 읽히는 정적 화면이며 구글 OAuth 동의 화면의 처리방침 링크가 여기를 가리킨다.
// 개인정보 보호법 제30조·시행령 제31조의 기재사항만 짧게 쓴다. 업체·나라 표는 /privacy/vendors 로 나눠 버튼으로 잇는다.
// 바뀌는 값(항목·문의처·업체·시행일)은 features/hoondok/privacy/policy.ts 한 곳에 둔다.
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import {
  PRIVACY_CONTACT,
  PRIVACY_EFFECTIVE_DATE,
  PRIVACY_ITEMS,
  PRIVACY_VERSION,
} from "@/features/hoondok/privacy/policy";

export const metadata: Metadata = {
  title: "개인정보 처리방침 · 훈독",
  description: "훈독 운영팀이 처리하는 개인정보의 항목·목적·보유 기간과 정보주체의 권리를 안내합니다.",
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="pv-sect">
      <h2 className="pv-sect__title">{title}</h2>
      {children}
    </section>
  );
}

export default function HoondokPrivacyPage() {
  return (
    <article className="col col--read pv">
      <header className="pv-head">
        <p className="pv-head__lede">훈독 운영팀이 「개인정보 보호법」 제30조에 따라 알려 드립니다.</p>
        <p className="pv-head__date">
          시행일 {PRIVACY_EFFECTIVE_DATE} · 버전 {PRIVACY_VERSION}
        </p>
      </header>

      <Section title="1. 처리하는 정보와 보관 기간">
        <p>아래 정보만 처리하며, 따로 적지 않은 것은 계정을 삭제할 때까지 보관합니다.</p>
        <dl className="pv-items">
          {PRIVACY_ITEMS.map((r) => (
            <div key={r.purpose}>
              <dt>{r.purpose}</dt>
              <dd>{r.items}</dd>
            </div>
          ))}
        </dl>
        <p>근거는 서비스 이용 계약의 이행(「개인정보 보호법」 제15조 제1항 제4호)입니다. 광고에는 쓰지 않습니다.</p>
      </Section>

      <Section title="2. 파기">
        <p>
          보관 기간이 끝나면 복구할 수 없게 지웁니다. 백업과 임시 저장에 남은 정보는 최대 90일 뒤 자동으로 지워집니다.
        </p>
      </Section>

      <Section title="3. 다른 이용자에게 보이는 정보">
        <p>
          공개를 고른 AI 질문은 이름 없이 보입니다. 훈독 나눔은 그날 훈독을 마친 이용자에게 보이며, 이름은 표시를 켠
          경우에만 나옵니다. 신앙이나 마음처럼 민감한 내용도 보일 수 있으니 원하지 않으면 공개하지 마세요. 언제든 직접
          내릴 수 있습니다.
        </p>
      </Section>

      <Section title="4. 맡기는 일과 국외 이전">
        <p>
          개인정보를 팔지 않습니다. 서버 보관, 로그인, AI 답변처럼 운영에 필요한 일만 업체에 맡기며, 이 과정에서 정보가
          국외로 이전됩니다. 원하지 않으면 이메일로 계정 삭제를 요청할 수 있습니다.
        </p>
        <p>
          AI 질문과 답은 이름·이메일 없이 Google에 보내며, Google이 서비스 개선에 쓸 수 있습니다. 질문에 개인정보나
          민감한 내용은 적지 마세요.
        </p>
        <Link className="pv-go" href="/privacy/vendors">
          맡기는 업체와 국외 이전 현황 보기
        </Link>
      </Section>

      <Section title="5. 쿠키">
        <p>
          로그인 유지와 방문 통계에 쿠키를 씁니다. 브라우저 설정에서 거부할 수 있지만, 그러면 로그인이 안 될 수
          있습니다.
        </p>
      </Section>

      <Section title="6. 권리와 문의">
        <p>
          본인과 법정대리인은 언제든 열람, 정정, 삭제, 처리정지를 요청할 수 있습니다. 이메일로 보내 주시면 10일 안에
          처리합니다.
        </p>
        <p>
          담당: {PRIVACY_CONTACT.department}
          <br />
          <a className="pv-link" href={`mailto:${PRIVACY_CONTACT.email}`}>
            {PRIVACY_CONTACT.email}
          </a>
        </p>
        <p>다른 도움이 필요하면 개인정보침해 신고센터(118), 개인정보 분쟁조정위원회(1833-6972)에 문의할 수 있습니다.</p>
      </Section>

      <Section title="7. 안전 조치">
        <p>통신과 비밀번호를 암호화하고, 접근 권한을 최소 인원으로 제한하며, 정기적으로 백업합니다.</p>
      </Section>

      <Section title="8. 변경 안내">
        <p>
          내용이 바뀌면 시행일과 바뀐 점을 이 화면에 알립니다. 이번에는 글을 줄이고 업체 현황을 따로 나눴으며, 훈독
          나눔과 AI 질문 안내를 더했습니다.
        </p>
      </Section>
    </article>
  );
}
