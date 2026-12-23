// 공유 그림은 웹 서버 전체에서 한 번에 한 장만 그린다. 동시에 그리면 다른 화면이 10초씩 멈추고 메모리 한도(512MB)를 넘어 서버가 꺼진다.
import { ImageResponse } from "next/og";

const MAX_JOBS = 8; // 그리는 중 1 + 기다리는 중 7. 카드 모음 한 장이 약 4초라 끝자리도 30초쯤 안에 받는다
// 라우트마다 번들이 나뉘어도 한 줄로 서도록 globalThis 에 둔다
const shared = globalThis as typeof globalThis & { __ogQueue?: { jobs: number; tail: Promise<unknown> } };
shared.__ogQueue ??= { jobs: 0, tail: Promise.resolve() };
const queue = shared.__ogQueue;

export async function renderImage(...args: ConstructorParameters<typeof ImageResponse>): Promise<Response> {
  if (queue.jobs >= MAX_JOBS) {
    return new Response("Busy", { status: 503, headers: { "Retry-After": "10", "Cache-Control": "no-store" } });
  }
  queue.jobs += 1;
  const job = queue.tail
    .then(async () => {
      // ImageResponse 는 본문을 끝까지 읽어야 다 그린 것이다. 그 뒤에 다음 차례로 넘긴다
      const image = new ImageResponse(...args);
      return new Response(await image.arrayBuffer(), { status: image.status, headers: image.headers });
    })
    .finally(() => {
      queue.jobs -= 1;
    });
  queue.tail = job.catch(() => undefined);
  return job;
}
