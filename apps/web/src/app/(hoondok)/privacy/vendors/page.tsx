// /privacy/vendors — 처리 위탁·국외 이전 현황. 처리방침 본문(/privacy)의 일부이며 비로그인으로 읽힌다.
// 이전 근거·시기와 방법·거부 방법과 효과, 업체별 나라·연락처·항목·기간은 법 제28조의8 제2항의 기재사항이라 빼지 않는다.
import type { Metadata } from "next";
import { PRIVACY_CONTACT, PRIVACY_VENDORS } from "@/features/hoondok/privacy/policy";

export const metadata: Metadata = {
  title: "맡기는 업체와 국외 이전 현황 · 훈독",
  description: "훈독 운영팀이 개인정보 처리를 맡기는 업체와 국외 이전 현황을 안내합니다.",
};

export default function HoondokPrivacyVendorsPage() {
  return (
    <article className="col col--read pv">
      <div className="pv-sect">
        <p>아래 업체에 개인정보 처리를 맡깁니다. 서비스를 이용할 때 암호화 통신(HTTPS)으로 전송합니다.</p>
        <p>근거: 「개인정보 보호법」 제28조의8 제1항 제3호(계약 이행을 위한 처리위탁·보관)</p>
        <p>
          거부 방법:{" "}
          <a className="pv-link" href={`mailto:${PRIVACY_CONTACT.email}`}>
            {PRIVACY_CONTACT.email}
          </a>
          으로 계정 삭제를 요청할 수 있습니다. 삭제하면 로그인이 필요한 기능은 쓸 수 없습니다. 방문 통계와 화면 이용
          분석은 브라우저에서 쿠키를 막아 거부할 수 있습니다.
        </p>
      </div>
      {/* 표 안의 연락처 링크가 초점을 받으므로 키보드로도 가로로 밀린다 */}
      <section className="pv-table-wrap" aria-label="업체 현황 표">
        <table className="pv-table pv-table--wide">
          <thead>
            <tr>
              <th scope="col">맡기는 일</th>
              <th scope="col">업체와 연락처</th>
              <th scope="col">나라</th>
              <th scope="col">넘어가는 정보</th>
              <th scope="col">보관 기간</th>
            </tr>
          </thead>
          <tbody>
            {PRIVACY_VENDORS.map((v) => (
              <tr key={`${v.task} ${v.name}`}>
                <td>{v.task}</td>
                <th scope="row">
                  {v.name}
                  <a className="pv-table__contact" href={`mailto:${v.contact}`}>
                    {v.contact}
                  </a>
                </th>
                <td>{v.country}</td>
                <td>{v.items}</td>
                <td>{v.period}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </article>
  );
}
