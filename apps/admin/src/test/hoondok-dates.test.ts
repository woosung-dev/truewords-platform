import { describe, expect, it } from "vitest";
import { kstTodayIso } from "@/features/hoondok/dates";

describe("훈독 날짜 유틸 (KST 문자열)", () => {
  it("kstTodayIso 는 UTC 15시 이후를 KST 다음날로 본다", () => {
    expect(kstTodayIso(new Date("2026-09-19T14:59:00Z"))).toBe("2026-09-19");
    expect(kstTodayIso(new Date("2026-09-19T15:00:00Z"))).toBe("2026-09-20");
  });
});
