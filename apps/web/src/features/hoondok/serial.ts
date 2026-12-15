/**
 * 보내기 줄 하나를 만든다. 넘긴 작업을 한 번에 하나씩 차례로 돌리고, 앞 작업이 실패해도 다음 작업은 돈다.
 * 모듈마다 따로 만들어 쓴다 — 줄은 만든 쪽 모듈 안에서만 이어진다.
 */
export function createSerial(): <T>(task: () => Promise<T>) => Promise<T> {
  let chain: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = chain.then(task, task);
    chain = run.catch(() => undefined);
    return run;
  };
}
