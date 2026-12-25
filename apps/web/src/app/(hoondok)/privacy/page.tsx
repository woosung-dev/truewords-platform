// /privacy — 개인정보 처리방침. 비로그인으로도 읽히는 정적 화면이며 구글 OAuth 동의 화면의 처리방침 링크가 여기를 가리킨다.
// 개인정보 보호법 제30조·시행령 제31조의 필수 기재사항만 짧게 쓴다(권장 항목인 권익침해 구제 기관 목록 등은 두지 않는다).
// 꾸밈(요약 카드·아이콘·목차·이미지) 없이 제목·문장·표만 둔다. 바뀌는 값(문의처·위탁처·시행일)은 features/hoondok/privacy/policy.ts 한 곳에 둔다.
import type { Metadata } from "next";
import type { ReactNode } from "react";
import {
  PRIVACY_CONTACT,
  PRIVACY_EFFECTIVE_DATE,
  PRIVACY_ITEMS,
  PRIVACY_PROCESSOR_GROUPS,
  PRIVACY_VERSION,
} from "@/features/hoondok/privacy/policy";

export const metadata: Metadata = {
  title: "개인정보 처리방침 · 훈독",
  description: "훈독 운영팀이 처리하는 개인정보의 항목·목적·보유 기간과 정보주체의 권리를 안내합니다.",
};

const ARTICLES = [
  { id: "items", title: "처리 목적, 항목, 보유 기간" },
  { id: "destroy", title: "파기" },
  { id: "processors", title: "처리 위탁 및 국외 이전" },
  { id: "cookies", title: "쿠키 등 자동 수집 장치" },
  { id: "rights", title: "이용자의 권리" },
  { id: "security", title: "안전성 확보조치" },
  { id: "officer", title: "개인정보 문의처" },
  { id: "changes", title: "처리방침의 변경" },
] as const;

type ArticleId = (typeof ARTICLES)[number]["id"];

function Article({ id, children }: { id: ArticleId; children: ReactNode }) {
  const index = ARTICLES.findIndex((a) => a.id === id);
  return (
    <section className="pv-sect" id={id} aria-labelledby={`${id}-title`}>
      <h2 className="pv-sect__title" id={`${id}-title`}>
        제{index + 1}조 {ARTICLES[index].title}
      </h2>
      {children}
    </section>
  );
}

/** 가로로 넓은 표. 좁은 화면에서는 표만 가로로 밀린다 */
function WideTable({
  label,
  head,
  rows,
}: {
  label: string;
  head: readonly string[];
  rows: readonly (readonly string[])[];
}) {
  return (
    <section
      className="pv-table-wrap"
      aria-label={label}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: 넓은 표를 키보드로 가로 스크롤하려면 포커스가 필요하다
      tabIndex={0}
    >
      <table className="pv-table pv-table--wide">
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([first, ...rest]) => (
            <tr key={first}>
              <th scope="row">{first}</th>
              {rest.map((v, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: 열 순서가 고정된 표다
                <td key={i}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export default function HoondokPrivacyPage() {
  return (
    <article className="col col--read pv">
      <header className="pv-head">
        <p className="pv-head__lede">
          훈독 운영팀(이하 &quot;운영팀&quot;)은 「개인정보 보호법」 제30조에 따라 다음과 같이 개인정보 처리방침을
          공개합니다.
        </p>
        <p className="pv-head__date">
          시행일 {PRIVACY_EFFECTIVE_DATE} · 버전 {PRIVACY_VERSION}
        </p>
      </header>

      <Article id="items">
        <WideTable
          label="처리 목적·항목·보유 기간 표"
          head={["목적", "항목", "보유 기간"]}
          rows={PRIVACY_ITEMS.map((r) => [r.purpose, r.items, r.period])}
        />
        <p>
          서비스 제공에 꼭 필요한 정보만 「개인정보 보호법」 제15조 제1항 제4호(계약의 이행)에 따라 처리하며, 광고에는
          쓰지 않습니다. 주민등록번호·전화번호·주소·위치정보는 받지 않습니다.
        </p>
      </Article>

      <Article id="destroy">
        <p>
          보유 기간이 끝난 정보는 복구할 수 없게 바로 지웁니다. 서버 백업은 6시간마다 만들고 90일 뒤 자동으로 지웁니다.
        </p>
      </Article>

      <Article id="processors">
        <p>운영팀은 개인정보를 제3자에게 제공하지 않습니다. 법령에 따른 요구는 예외입니다.</p>
        <p>
          서비스를 운영하는 데 필요한 일만 업체에 맡기며, 이 과정에서 일부 정보가 국외로 이전됩니다. 작은 글씨는 업체
          이름, 나라, 개인정보 문의처입니다.
        </p>
        {PRIVACY_PROCESSOR_GROUPS.map((group) => (
          <div className="pv-task" key={group.task}>
            <h3 className="pv-task__title">{group.task}</h3>
            <p className="pv-task__desc">{group.description}</p>
            <ul className="pv-task__list">
              {group.processors.map((p) => (
                <li key={p.name}>
                  {p.detail && <p className="pv-task__desc">{p.detail}</p>}
                  {p.name} · {p.country} · <span className="pv-task__contact">{p.contact}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <p className="pv-task__basis">
          근거: 「개인정보 보호법」 제28조의8 제1항 제3호(계약 이행을 위한 위탁·보관). 서비스를 이용할 때 인터넷(HTTPS
          암호화)으로 전송됩니다.
        </p>
        <p>
          국외 이전을 원하지 않으면 제7조의 이메일로 계정 삭제를 요청할 수 있습니다. 삭제하면 로그인이 필요한 기능은 쓸
          수 없습니다.
        </p>
      </Article>

      <Article id="cookies">
        <p>
          로그인 유지와 방문 통계(Google 애널리틱스·Microsoft Clarity)를 위해 쿠키를 씁니다. 광고용 쿠키는 쓰지
          않습니다. 브라우저 설정에서 쿠키를 거부할 수 있으며, 거부하면 로그인이 필요한 기능은 쓸 수 없습니다.
          로그인하지 않고 남긴 기록은 그 기기의 브라우저에만 두었다가 로그인하면 계정으로 옮깁니다.
        </p>
      </Article>

      <Article id="rights">
        <p>
          이용자(만 14세 미만은 법정대리인 포함)는 언제든지 개인정보의 열람·정정·삭제·처리정지를 요청할 수 있습니다.
          제7조의 이메일로 요청하면 10일 이내에 처리합니다.
        </p>
      </Article>

      <Article id="security">
        <p>
          접근 권한을 최소 인원으로 제한하고, 모든 통신을 암호화(HTTPS)하며, 비밀번호는 일방향 암호화하고, 정기적으로
          백업합니다.
        </p>
      </Article>

      <Article id="officer">
        <ul className="pv-list">
          <li>담당: {PRIVACY_CONTACT.department}</li>
          <li>
            이메일:{" "}
            <a className="pv-link" href={`mailto:${PRIVACY_CONTACT.email}`}>
              {PRIVACY_CONTACT.email}
            </a>
          </li>
        </ul>
      </Article>

      <Article id="changes">
        <p>
          이 방침은 {PRIVACY_EFFECTIVE_DATE}부터 시행합니다. 이번에 제3조를 맡기는 일별로 다시 정리하고, 업체 연락처와
          국외 이전 근거, 알림을 전달하는 Microsoft를 더했습니다. 내용을 바꾸면 이 화면에 공개합니다.
        </p>
      </Article>
    </article>
  );
}
