import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { OwlHelp } from "@/features/hoondok/help/owl-help";

let path = "/";
vi.mock("next/navigation", () => ({ usePathname: () => path, useRouter: () => ({ push: vi.fn() }) }));

describe("부엉이 도우미가 뜨는 화면", () => {
  it.each(["/", "/ask", "/library", "/garden", "/settings"])("%s 에는 뜬다", (at) => {
    path = at;
    render(<OwlHelp />);
    expect(screen.getByRole("button", { name: "부엉이 도우미 열기" })).toBeInTheDocument();
  });

  it.each(["/meditate", "/words/1", "/ask/new", "/ask/1", "/library/1", "/garden/past", "/settings/guide", "/start"])(
    "%s 에는 뜨지 않는다",
    (at) => {
      path = at;
      render(<OwlHelp />);
      expect(screen.queryByRole("button", { name: "부엉이 도우미 열기" })).not.toBeInTheDocument();
    },
  );
});
