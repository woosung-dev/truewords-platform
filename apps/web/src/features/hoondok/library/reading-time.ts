// 읽는 시간 어림. 화면에 "약 n분" 으로만 보이고 기록·판정에는 쓰지 않는다.
// 소리 내어 읽는 훈독 기준으로 1분에 400자쯤으로 본다. 청크 하나는 표시 글자가 550자 안팎이다.
const CHARS_PER_MINUTE = 400;
const CHARS_PER_CHUNK = 550;

export function charsMinutes(chars: number): number {
  return Math.max(1, Math.round(chars / CHARS_PER_MINUTE));
}
/** 글자 수를 모를 때(목차·다음 구간) 청크 수로 어림한다 */
export function chunksMinutes(chunks: number, charsPerChunk = CHARS_PER_CHUNK): number {
  return charsMinutes(chunks * charsPerChunk);
}
