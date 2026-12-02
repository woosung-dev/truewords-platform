// 분석 화면 공용 날짜·시각 표시 (ko-KR 짧은 형식)
export function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("ko-KR", {
      dateStyle: "short",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
}
