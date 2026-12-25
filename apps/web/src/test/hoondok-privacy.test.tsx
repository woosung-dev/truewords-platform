import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import HoondokPrivacyPage from "@/app/(hoondok)/privacy/page";
import { PRIVACY_CONTACT, PRIVACY_ITEMS, PRIVACY_PROCESSOR_GROUPS } from "@/features/hoondok/privacy/policy";

// 개인정보 처리방침 (/privacy). 구글 OAuth 동의 화면이 링크하는 공개 화면이다. 필수 기재사항만 짧게 둔다.
describe("개인정보 처리방침", () => {
  it("제1조부터 제8조까지 조문 순서대로 보여주고, 목차·요약 카드·구제 기관 목록은 두지 않는다", () => {
    render(<HoondokPrivacyPage />);
    const titles = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent ?? "");
    expect(titles).toHaveLength(8);
    titles.forEach((t, i) => {
      expect(t.startsWith(`제${i + 1}조 `)).toBe(true);
    });
    expect(screen.queryByRole("navigation", { name: "목차" })).toBeNull();
    expect(screen.queryByText(/개인정보침해 신고센터/)).toBeNull();
    expect(screen.queryByText(/이전 방침 시행일/)).toBeNull();
  });

  it("처리 근거·문의처를 알리고, 개인 이름은 싣지 않는다", () => {
    render(<HoondokPrivacyPage />);
    expect(screen.getByText(/제15조 제1항 제4호\(계약의 이행\)/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: PRIVACY_CONTACT.email })).toHaveAttribute(
      "href",
      `mailto:${PRIVACY_CONTACT.email}`,
    );
    expect(screen.getByText(`담당: ${PRIVACY_CONTACT.department}`)).toBeInTheDocument();
    expect(screen.queryByText(/장우성/)).toBeNull();
  });

  it("목적마다 항목과 보유 기간을 표 한 줄에 적는다", () => {
    render(<HoondokPrivacyPage />);
    const table = screen.getByRole("region", { name: "처리 목적·항목·보유 기간 표" });
    for (const r of PRIVACY_ITEMS) {
      const row = within(table).getByRole("rowheader", { name: r.purpose }).closest("tr");
      expect(row).not.toBeNull();
      expect(within(row as HTMLElement).getByText(r.items)).toBeInTheDocument();
      expect(within(row as HTMLElement).getByText(r.period)).toBeInTheDocument();
    }
  });

  it("맡기는 일마다 항목·기간을 적고, 업체는 이름·나라·연락처를 빠짐없이 단다 (위탁·국외 이전 고지)", () => {
    render(<HoondokPrivacyPage />);
    for (const group of PRIVACY_PROCESSOR_GROUPS) {
      const section = screen.getByRole("heading", { level: 3, name: group.task }).parentElement as HTMLElement;
      expect(within(section).getByText(group.description)).toBeInTheDocument();
      const items = within(section).getAllByRole("listitem");
      expect(items).toHaveLength(group.processors.length);
      group.processors.forEach((p, i) => {
        for (const v of [p.name, p.country, p.contact, ...(p.detail ? [p.detail] : [])])
          expect(items[i]).toHaveTextContent(v);
      });
    }
    // 국외 이전의 법적 근거와 거부 방법·효과
    expect(screen.getByText(/제28조의8 제1항 제3호/)).toBeInTheDocument();
    expect(screen.getByText(/계정 삭제를 요청할 수 있습니다\. 삭제하면/)).toBeInTheDocument();
  });
});
