// 듣는 시간 재기. 소리가 나는 동안만 센다 — 멈춰 두면 남은 시간도 멈춘다.
// 화면이 꺼지면 setTimeout 이 늦어질 수 있어 예약하지 않고, 문장이 끝날 때 heard() 를 물어 멈출지 정한다.
export function createListenTimer() {
  let before = 0;
  let since: number | null = null;
  return {
    run() {
      since ??= Date.now();
    },
    hold() {
      if (since !== null) before += Date.now() - since;
      since = null;
    },
    /** 처음부터 다시 센다. 재고 있던 중이면 지금부터 이어 잰다. */
    restart() {
      before = 0;
      if (since !== null) since = Date.now();
    },
    /** 지금까지 들은 시간(ms) */
    heard: () => before + (since === null ? 0 : Date.now() - since),
  };
}
