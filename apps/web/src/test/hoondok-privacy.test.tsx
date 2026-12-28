import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import HoondokPrivacyPage from "@/app/(hoondok)/privacy/page";
import HoondokPrivacyVendorsPage from "@/app/(hoondok)/privacy/vendors/page";
import { PRIVACY_CONTACT, PRIVACY_ITEMS, PRIVACY_VENDORS } from "@/features/hoondok/privacy/policy";

// 개인정보 처리방침 (/privacy). 구글 OAuth 동의 화면이 링크하는 공개 화면이다. 필수 기재사항만 짧게 둔다.
describe("개인정보 처리방침", () => {
  it("항목·근거·문의처를 알리고, 개인 이름은 싣지 않는다", () => {
    render(<HoondokPrivacyPage />);
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(8);
    for (const r of PRIVACY_ITEMS) {
      expect(screen.getByText(r.purpose)).toBeInTheDocument();
      expect(screen.getByText(r.items)).toBeInTheDocument();
    }
    expect(screen.getByText(/제15조 제1항 제4호/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: PRIVACY_CONTACT.email })).toHaveAttribute(
      "href",
      `mailto:${PRIVACY_CONTACT.email}`,
    );
    expect(screen.queryByText(/장우성/)).toBeNull();
  });

  it("국외 이전 사실과 AI 질문의 이용 조건은 본문에 두고, 업체 현황은 링크로 잇는다", () => {
    render(<HoondokPrivacyPage />);
    expect(screen.getByText(/국외로 이전됩니다/)).toBeInTheDocument();
    expect(screen.getByText(/Google이 서비스 개선에 쓸 수 있습니다/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "맡기는 업체와 국외 이전 현황 보기" })).toHaveAttribute(
      "href",
      "/privacy/vendors",
    );
  });

  it("업체 현황은 업체마다 나라·연락처·항목·기간을, 위에는 근거와 거부 방법을 적는다 (위탁·국외 이전 고지)", () => {
    render(<HoondokPrivacyVendorsPage />);
    const rows = within(screen.getByRole("table")).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(PRIVACY_VENDORS.length);
    PRIVACY_VENDORS.forEach((v, i) => {
      for (const text of [v.task, v.name, v.country, v.contact, v.items, v.period])
        expect(rows[i]).toHaveTextContent(text);
    });
    expect(screen.getByText(/제28조의8 제1항 제3호/)).toBeInTheDocument();
    expect(screen.getByText(/계정 삭제를 요청할 수 있습니다\. 삭제하면/)).toBeInTheDocument();
  });
});
