// 공유 그림을 한 번에 한 장만 그리는지 — 동시에 그리면 웹 서버가 메모리 한도를 넘어 꺼진다.
import { beforeEach, expect, it, vi } from "vitest";

const drawing = vi.hoisted(() => ({ now: 0, max: 0, fail: false }));

vi.mock("next/og", () => ({
  ImageResponse: class {
    status = 200;
    headers = new Headers({ "Cache-Control": "public, max-age=600" });
    constructor() {
      drawing.now += 1;
      drawing.max = Math.max(drawing.max, drawing.now);
    }
    async arrayBuffer() {
      await new Promise((done) => setTimeout(done, 1));
      drawing.now -= 1;
      if (drawing.fail) throw new Error("그리기 실패");
      return new ArrayBuffer(3);
    }
  },
}));

import { renderImage } from "@/features/hoondok/cards/og/render-image";

const draw = () => renderImage(null as never);

beforeEach(() => Object.assign(drawing, { now: 0, max: 0, fail: false }));

it("한 번에 한 장만 그리고 줄이 차면 503 으로 답한다", async () => {
  const results = await Promise.all(Array.from({ length: 10 }, draw));
  expect(drawing.max).toBe(1);
  expect(results.map((r) => r.status)).toEqual([...Array(8).fill(200), 503, 503]);
  expect(results[0].headers.get("cache-control")).toBe("public, max-age=600");
  expect(results[9].headers.get("cache-control")).toBe("no-store");
});

it("그리기가 실패해도 다음 요청은 그린다", async () => {
  drawing.fail = true;
  await expect(draw()).rejects.toThrow("그리기 실패");
  drawing.fail = false;
  expect((await draw()).status).toBe(200);
});
