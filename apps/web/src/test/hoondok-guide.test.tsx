import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import HoondokGuidePage from "@/app/(hoondok)/settings/guide/page";

// SCR-PWA-040 훈독 사용법 — 설정에서 들어오는 한 장. 하루 경계(새벽 5시)를 여기에 적는다(DEC-PWA-033).
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("훈독 사용법", () => {
  it("하루가 새벽 5시에 바뀌고 자정~5시는 전날로 본다고 적는다", () => {
    render(<HoondokGuidePage />);
    expect(screen.getByRole("heading", { name: "하루는 새벽 5시에 바뀌어요" })).toBeInTheDocument();
    expect(screen.getByText(/자정부터 새벽 5시까지는 전날로 보고/)).toBeInTheDocument();
  });

  it("말씀 카드가 꺼진 빌드에서는 말씀 카드 설명을 두지 않는다", () => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "");
    render(<HoondokGuidePage />);
    expect(screen.queryByRole("heading", { name: "말씀 카드는 한 주에 한 장이에요" })).toBeNull();
  });

  it("말씀 카드가 켜진 빌드에서는 한 주 한 장과 월요일 새벽 5시 자동 꽂힘을 적는다", () => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "1");
    render(<HoondokGuidePage />);
    expect(screen.getByRole("heading", { name: "말씀 카드는 한 주에 한 장이에요" })).toBeInTheDocument();
    expect(screen.getByText(/월요일 새벽 5시에 저절로 꽂혀요/)).toBeInTheDocument();
  });
});
