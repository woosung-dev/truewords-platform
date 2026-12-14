// 서버(Gemini) 생성 버튼을 보일지. 기본은 꺼짐 — 관리자는 내 AI로 만든다.
// 빌드 시 NEXT_PUBLIC_AI_DAILY_SERVER_GENERATION=true 로 켜면 다시 보인다. 함수 안에서 읽어 테스트가 env 를 stub 할 수 있다.
export function serverGenerationEnabled(): boolean {
  return process.env.NEXT_PUBLIC_AI_DAILY_SERVER_GENERATION?.trim() === "true";
}
