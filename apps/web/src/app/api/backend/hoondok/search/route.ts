import { proxyPrivateQuery } from "@/lib/private-query-proxy";

// 말씀 검색은 로그인과 무관하므로 개인 쿠키를 전달하지 않는다.
export function GET(request: Request): Promise<Response> {
  return proxyPrivateQuery(request, "/hoondok/search", {
    failure: { error_code: "SEARCH_FAILED", message: "검색에 연결할 수 없어요. 잠시 뒤 다시 시도해 주세요." },
  });
}
