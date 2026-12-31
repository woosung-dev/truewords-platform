import { proxyPrivateQuery } from "@/lib/private-query-proxy";

// 공개 질문 목록(`?q=` 검색). 로그인했으면 서버가 담기 표시(bookmarked)를 채우므로 쿠키를 전달한다.
export function GET(request: Request): Promise<Response> {
  return proxyPrivateQuery(request, "/hoondok/questions", {
    cookie: true,
    failure: { error_code: "QUESTIONS_FAILED", message: "추천 질문을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요." },
  });
}
