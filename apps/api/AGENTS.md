# API 작업 지침

- Router / Service / Repository 경계를 유지하고 AsyncSession은 Repository에서 사용한다. 권한은 서버에서 검사한다.
- `/hoondok/words/{volume:path}`는 하위 경로까지 잡는 greedy 라우트다. 그 아래에 경로를 만들지 않고 목차처럼 별도 접두(`/hoondok/sections/{volume:path}`)를 쓴다.
- REST 경로는 `/hoondok/*`지만 웹 화면 주소는 루트 기준이다. 푸시 `url` 등 서버가 만드는 웹 링크는 `/bookmark`·`/words/…` 처럼 접두 없이 쓴다.
- 관리자 인증(`admin_token`)과 훈독 사용자 인증(`hoondok_token`)의 경계를 유지한다.
- 훈독 계정은 이메일로 찾아 로그인·연결·병합하지 않는다(사전 가입으로 인한 계정 탈취 방지). 로그인 수단이 바뀌면 `session_version`을 올린다. 로그인 수단 연결(link)은 비밀번호가 없는 계정도 기존 수단 재인증 없이 허용하지 않는다.
- 채팅 답변은 기존 RAG 파이프라인과 safety/output filter를 통과시킨다. 검색 근거와 출처를 생략하거나 별도 LLM 직접 호출로 우회하지 않는다.
- 운영 배포는 이미지와 DB의 Alembic revision이 다르면 `production-migrate` 승인 없이는 멈추고, migration이 돈 배포는 backend를 자동 롤백하지 않는다(이전 이미지는 새 revision을 몰라 기동하지 못한다). 그래서 컬럼·데이터 삭제는 두 번에 나눠 배포한다: 먼저 코드에서 사용을 멈추고, 다음 배포에서 삭제한다.
- API 키·DB 비밀번호 설정은 `SecretStr`로 선언하고 기본값에 실제 값을 넣지 않는다.
- Sentry는 처리 안 된 예외와 ERROR 이상 로그를 보낸다. 예외·로그 메시지는 지워지지 않으므로 질문·검색어 같은 사용자 입력을 넣지 않는다. 새 사용자 입력 필드를 extra·context에 담으면 `app/core/sentry.py`의 `SENSITIVE_KEYS`에 추가한다.
- 쿼리에 검색어·토큰이 들어가는 경로를 추가하면 접근 로그에 남지 않게 `app/core/common/middleware.py`의 제거 목록에 넣는다.
- 테스트는 Gemini·Google TTS 같은 유료 API를 부르지 않는다. 유료 평가와 운영 DB·볼륨 변경은 검증에 포함하지 않는다.
- basedpyright를 직접 돌리면 `-p pyproject.toml`이 필요하다(없으면 루트 `pyrightconfig.json`을 읽어 baseline과 어긋난다).
