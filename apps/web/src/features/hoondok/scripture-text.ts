// 원문(PDF 추출) 본문의 줄바꿈을 화면용으로만 정리한다. 저장된 글자는 바꾸지 않는다.
// 한 문단 안의 줄바꿈(PDF 조판 줄 끝)은 공백 하나로 잇고, 빈 줄(문단 나눔)은 그대로 둔다.
// 줄 끝이 낱말 중간인지(예: "목적\n을")는 글자만으로 안전하게 알 수 없으므로 붙이지 않고 늘 공백 하나로 잇는다.
export function joinSoftLineBreaks(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n\s*/)
    .map((paragraph) => paragraph.replace(/[ \t]*\n[ \t]*/g, " ").trim())
    .filter((paragraph) => paragraph.length > 0)
    .join("\n\n");
}
