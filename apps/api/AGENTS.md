# API

## 구조

- Router → Service → Repository로 나눈다. AsyncSession은 Repository에서만 쓴다.
- `/hoondok/words/{volume:path}`는 하위 경로를 모두 잡는다. 그 아래에 라우트를 만들지 않고 `/hoondok/sections/{volume:path}`처럼 다른 접두를 쓴다.
- REST 경로는 `/hoondok/*`이고 웹 화면 주소에는 이 접두가 없다. 서버가 만드는 웹 링크는 `/bookmark`, `/words/…`처럼 쓴다.

## 인증

- 관리자 인증(`admin_token`)과 훈독 사용자 인증(`hoondok_token`)을 섞지 않는다.
- 이메일로 계정을 찾아 로그인·연결·병합하지 않는다. 남의 이메일로 먼저 가입한 사람이 계정을 가로챌 수 있다.
- 로그인 수단 연결은 비밀번호가 없는 계정도 기존 수단 재인증 없이 허용하지 않는다. 로그인 수단이 바뀌면 `session_version`을 올린다.

## AI 답변

- 채팅 답변은 RAG 파이프라인과 safety·output filter를 거친다. LLM을 직접 불러 우회하거나 출처를 생략하지 않는다.

## 비밀·개인정보

- API 키와 DB 비밀번호 설정은 `SecretStr`로 선언하고 기본값에 실제 값을 넣지 않는다.
- 예외와 로그 메시지에 질문·검색어 같은 사용자 입력을 넣지 않는다. 처리 안 된 예외와 ERROR 로그가 Sentry로 그대로 전송된다. extra·context에 새 입력 필드를 담으면 `app/core/sentry.py`의 `SENSITIVE_KEYS`에 추가한다.
- 쿼리에 검색어나 토큰을 받는 경로를 추가하면 `app/core/common/middleware.py`의 접근 로그 제거 목록에 넣는다.

## DB 변경·검사

- 컬럼이나 데이터는 두 번에 나눠 지운다. 먼저 코드에서 쓰지 않게 배포하고, 다음 배포에서 지운다. migration이 돈 배포는 backend가 자동으로 롤백되지 않는다.
- 테스트에서 Gemini·Google TTS 같은 유료 API를 부르지 않는다. 검증하려고 운영 DB나 볼륨을 바꾸지 않는다.
- basedpyright를 직접 돌릴 때는 `-p pyproject.toml`을 붙인다. 빼면 다른 설정을 읽어 baseline과 어긋난다.
