"""훈독 identity 예외 — 중앙 핸들러(app/core/common/exception_handlers.py)가 ErrorResponse 로 바꾼다."""


class IdentityError(Exception):
    """로그인 수단 거절. 클라이언트는 error_code 로 화면을 고른다.

    - 404 OAUTH_PROVIDER_UNAVAILABLE(미등록·미설정 제공자) · IDENTITY_NOT_FOUND(없거나 남의 로그인 수단)
    - 409 LAST_LOGIN_METHOD(마지막 로그인 수단은 해제할 수 없다)
    - 410 PASSWORD_SIGNUP_CLOSED(이메일·비밀번호 가입 종료)
    """

    def __init__(self, status_code: int, error_code: str, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.error_code = error_code
