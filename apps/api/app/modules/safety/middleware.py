"""Rate Limiting FastAPI 의존성 + 공용 client IP 추출 helper."""

from ipaddress import ip_address

from fastapi import Request

from app.modules.safety.rate_limiter import RateLimiter, get_rate_limiter

# 로그인(훈독·관리자) 시도 상한. bcrypt 가 요청마다 CPU 를 쓰므로 비밀번호 대입·부하를 IP 단위로 묶는다.
# 교회 Wi-Fi 처럼 NAT 하나 뒤에서 여럿이 로그인해도 막히지 않게 30회/60초로 둔다(초대 코드 limiter 와 같은 기준).
login_limiter = RateLimiter(max_requests=30, window_seconds=60)

# 공개 질문 조회 기록 상한 — 채팅 질문 한도와 따로 센다(목록을 훑어보다 질문 한도를 쓰지 않게).
question_view_limiter = RateLimiter(max_requests=60, window_seconds=60)
# 인증 없는 답변 피드백 쓰기(POST·DELETE /chat/feedback) — 행을 무한히 만들지 못하게 IP 당 분당 30회.
feedback_limiter = RateLimiter(max_requests=30, window_seconds=60)


def extract_client_ip(request: Request) -> str:
    """횟수 제한에 쓰는 원 클라이언트 IP — `X-Forwarded-For` 를 오른쪽부터 봐서 처음 나오는 공인 IP.

    진입 경로가 둘이라 클라이언트가 심을 수 없는 자리만 믿는다.
    - Cloudflare Tunnel: 받은 XFF 뒤에 실제 IP 를 덧붙인다. 앞쪽 값은 위조할 수 있다.
    - 협회 도메인의 호스트 edge-caddy: XFF 는 실제 IP 로 새로 쓰지만 `CF-Connecting-IP` 같은 다른 헤더는 받은
      그대로 넘긴다. 그래서 `CF-Connecting-IP` 는 쓰지 않는다.

    공인 IP 가 없으면(로컬 개발·내부 호출) XFF 첫 토큰 → socket peer → "unknown".
    """
    # 헤더가 여러 줄로 올 수 있다 — 첫 줄만 읽으면 클라이언트가 심은 줄을 믿게 된다.
    hops = [hop.strip() for hop in ",".join(request.headers.getlist("x-forwarded-for")).split(",")]
    for hop in reversed(hops):
        try:
            if ip_address(hop).is_global:
                return hop
        except ValueError:
            continue
    if hops[0]:
        return hops[0]
    if request.client is not None:
        return request.client.host
    return "unknown"


async def check_rate_limit(request: Request) -> None:
    """FastAPI Depends로 사용. IP 기반 요청 빈도 제한."""
    client_ip = extract_client_ip(request)
    limiter = get_rate_limiter()
    limiter.check(client_ip)


async def check_feedback_rate_limit(request: Request) -> None:
    """익명 답변 피드백 전용 IP 상한(채팅 상한과 따로 센다)."""
    feedback_limiter.check(extract_client_ip(request))


async def check_login_rate_limit(request: Request) -> None:
    """로그인 엔드포인트 전용 IP 상한(채팅 상한과 따로 센다)."""
    login_limiter.check(extract_client_ip(request))


async def check_question_view_rate_limit(request: Request) -> None:
    """공개 질문 조회 기록 전용 IP 상한(채팅 상한과 따로 센다)."""
    question_view_limiter.check(extract_client_ip(request))
