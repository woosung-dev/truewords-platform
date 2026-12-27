<!-- archify 다이어그램 9종 + Mermaid ERD 의 원본·산출물·재생성 절차. -->
# 아키텍처 다이어그램 — 현재 구조 (main `10799e53`)

**이 묶음은 main `10799e53` 의 구조를 그린다.** 코드·compose·workflow·runbook 에서 읽은 사실이며, 운영 증거는 [VM 운영](../../../infra/oracle-vm/README.md)을 따른다. 목록 페이지는 [`index.html`](index.html) 이다.

원본은 `.json`, `.html` 은 자체 포함 인터랙티브 뷰어(테마 · 검색 · 관계 추적 · guided views · 내보내기), `.png` 는 정적 캡처(2048×1320 light)다. `database-erd.html` 만 예외로, `apps/api/scripts/export_erd.py` 가 SQLModel 메타데이터에서 만든 Mermaid ERD 다(원본 JSON·PNG 없음, Mermaid 를 CDN 에서 읽는다).

| 다이어그램 | 유형 | 원본 | 근거로 삼은 코드 |
|-----------|------|------|----------------|
| 운영 아키텍처 | architecture | `system-architecture.architecture.json` | `infra/oracle-vm/docker-compose.yml`, `apps/{web,admin}/next.config.ts`, `apps/api/app/main.py`, `apps/api/app/core/common/gemini.py`, `infra/oracle-vm/{backup-db,ops-check}.sh` |
| 백엔드 구조 | architecture | `backend-architecture.architecture.json` | `apps/api/app/main.py`, `apps/api/app/core/{config,errors,sentry}.py`, `apps/api/app/core/common/database.py`, `apps/api/app/modules/*`(13 모듈), `apps/api/alembic/env.py` |
| 프론트엔드 구조 | architecture | `frontend-architecture.architecture.json` | `apps/{web,admin}/next.config.ts`, `apps/{web,admin}/src/components/providers.tsx`, `apps/web/public/sw.js`, `apps/web/src/lib/sse.ts`, `apps/admin/src/features/auth/components/auth-guard.tsx`, `packages/api-client-ts/src/index.ts` |
| 데이터 모델 (도메인 요약) | architecture | `database-schema.architecture.json` | `apps/api/app/modules/*/models.py`, `apps/api/alembic/versions/*` |
| DB ERD (전체) | Mermaid `erDiagram` | — (스크립트 생성) | `apps/api/scripts/export_erd.py` → `SQLModel.metadata` (64 테이블 · 62 FK) |
| AI 질문 요청 시퀀스 | sequence | `chat-request.sequence.json` | `apps/web/src/lib/sse.ts`, `apps/api/app/modules/hoondok/ask/asks_router.py`, `apps/api/app/modules/chat/{service,pipeline/stages/*}.py`, `apps/api/app/modules/search/*`, `apps/api/app/core/config.py` |
| 데이터 적재 | dataflow | `ingestion.dataflow.json` | `apps/api/app/modules/admin/{data_router,ingest_worker,ingest_service}.py`, `apps/api/app/modules/pipeline/{chunker,embedder,ingestor}.py` |
| 적재 작업 상태 | lifecycle | `ingestion-job.lifecycle.json` | `apps/api/app/modules/admin/ingest_service.py`, `apps/api/app/modules/pipeline/{ingestion_models,ingestion_repository}.py` |
| CI 파이프라인 | workflow (schema v2) | `cicd.workflow.json` | `.github/workflows/ci.yml`, `.github/workflows/ci-{api,web,contracts,e2e}.yml`, `tooling/checks/ci-status.mjs` |
| 운영 배포 | workflow (schema v2) | `deploy.workflow.json` | `.github/workflows/release.yml`, `infra/oracle-vm/{deploy-entry,deploy,smoke}.sh`, `Makefile`(`deploy-*` 비상 경로) |

architecture 4종은 `meta.repository`(revision `10799e53`) + 컴포넌트별 `sources`(≤3개)로 코드 경로를 갖고, `--repo-root .` 로 경로 존재를 검증한다. sequence · dataflow · lifecycle · workflow 는 `sources` 필드가 없어 위 표가 근거 목록이다.

웹의 AI 질문은 `/api/backend/hoondok/ask/stream` 을 쓴다. `/chat/stream` 은 관리자 게이트 전용이며 같은 `ChatService` 파이프라인·SSE 계약을 공유한다. 시퀀스 수치(rate limit 20/60s · 캐시 0.88 첫 턴만 · top-50 · rerank 15/12/8 · 생성 timeout 60s)와 적재 수치(업로드 100MB · 700/150 청크 · 1536-dim · Queue(100) · 50-point upsert)는 `10799e53` 코드에서 다시 확인했다.

## 재생성

[archify](https://github.com/tt-a1i/archify) Skill 이 필요하다(`~/.claude/skills/archify`, 이번 실행은 2.17.0-dev.1). architecture 는 레포 루트에서 `--repo-root .` 로, 나머지는 같은 방식으로 돌린다.

```bash
A=~/.claude/skills/archify/bin/archify.mjs
D=docs/architecture/diagrams

for n in system-architecture backend-architecture frontend-architecture database-schema; do
  node $A deliver architecture $D/$n.architecture.json $D/$n.html --quality showcase --repo-root .
done
node $A deliver sequence  $D/chat-request.sequence.json   $D/chat-request.html  --quality showcase
node $A deliver dataflow  $D/ingestion.dataflow.json      $D/ingestion.html     --quality showcase
node $A deliver lifecycle $D/ingestion-job.lifecycle.json $D/ingestion-job.html --quality showcase
node $A deliver workflow  $D/cicd.workflow.json           $D/cicd.html          --quality showcase
node $A deliver workflow  $D/deploy.workflow.json         $D/deploy.html        --quality showcase

# 브라우저 수납 검사 + 스크린샷 (Chrome 필요). 2048x1320 light 캡처를 <name>.png 로 옮기고 사이드카는 지운다.
for n in system-architecture backend-architecture frontend-architecture database-schema chat-request ingestion ingestion-job cicd deploy; do
  node $A visual-check $D/$n.html
  mv $D/$n.visual-check.2048x1320.light.png $D/$n.png
  rm -f $D/$n.visual-check.*
done
```

ERD 는 DB·네트워크 접속 없이 모델 메타데이터에서 만든다. 새 테이블이 스크립트의 `DOMAINS` 에 없으면 실패하므로 도메인을 정해 넣고 다시 돈다.

```bash
cd apps/api && uv run --frozen python scripts/export_erd.py
```

`deliver` 는 showcase 프로파일 검사 9종(스키마 · 라벨 겹침 · 경로 교차 · 코리도 · 데스크톱 가독성 등)을 통과해야만 HTML 을 쓴다. 실패하면 이전 HTML 이 남는다. `visual-check` 는 1440×900 · 1600×1000 · 1920×1080 · 2048×1320 을 실제 Chrome 에서 열어 스크롤 없이 수납되는지 잰다.

구조가 바뀌면 JSON 의 topology · `sources` · `meta.repository.revision` 을 먼저 고치고 위 명령을 다시 돈다. PNG 만 고쳐 현재 구조인 것처럼 표시하지 않는다.

## 검증 기록 (main `10799e53`)

| 다이어그램 | deliver (showcase) | 수령증 (sha256 앞 12자리) | visual-check |
|-----------|--------------------|---------------------------|--------------|
| system-architecture | pass — errors 0 / warnings 0 | spec `eca4f4d82b4c` · html `9c7a10c95db2` (732,706 B) | pass — 4 뷰포트 무스크롤 |
| backend-architecture | pass — errors 0 / warnings 0 | spec `6f37020746a9` · html `90e2110411f1` (727,022 B) | pass — 4 뷰포트 무스크롤 |
| frontend-architecture | pass — errors 0 / warnings 0 | spec `3bc2569d089e` · html `2e67df7b09d4` (718,519 B) | pass — 4 뷰포트 무스크롤 |
| database-schema | pass — errors 0 / warnings 0 | spec `1f5d2dee20a7` · html `8b8ee2ae608b` (727,476 B) | pass — 4 뷰포트 무스크롤 |
| chat-request | pass — errors 0 / warnings 0 | spec `04a165bfd788` · html `4ea8cbf9f20f` (717,339 B) | pass — 4 뷰포트 무스크롤 |
| ingestion | pass — errors 0 / warnings 0 | spec `a7f8a588b072` · html `1c7ead90586a` (719,885 B) | pass — 4 뷰포트 무스크롤 |
| ingestion-job | pass — errors 0 / warnings 0 (2026-12-26 재업로드 정책 문구만 갱신) | spec `bced624c69ca` · html `86fbfcc38f17` (712,305 B) | pass — 4 뷰포트 무스크롤 |
| cicd | pass — errors 0 / warnings 0 | spec `4de3c31279ec` · html `9b883bf20a12` (717,441 B) | pass — 4 뷰포트 무스크롤 |
| deploy | pass — errors 0 / warnings 0 | spec `d152187ef9d2` · html `f8c3a38de668` (718,651 B) | pass — 4 뷰포트 무스크롤 |

자동 검사는 기하와 수납만 증명한다. 2048×1320 light 캡처는 작성 세션에서 이미지로 열어 라벨 겹침 · 경로 · 카드 줄바꿈을 확인했다(사람의 재검토를 대체하지 않는다).

## 주의

- 콘텐츠는 한국어이지만 뷰어 UI(버튼 · 범례 제목 · `<html lang>`)는 archify 가 지원하는 로케일이 `en` / `zh-CN` 뿐이라 영어로 고정된다.
- `.visual-check.*` 사이드카와 `deliver --json` 출력은 커밋하지 않는다. 캡처 1장만 `<name>.png` 로 남긴다.
- workflow v2 는 `lane`·`col`(0..4) 로 배치한다. 열이 5개를 넘으면 검사에 걸리고, viewBox 가 작으면 최소 크기(예: 1156×652)를 알려 준다 — `cicd` 는 1140×660, `deploy` 는 1200×660 이다. `meta.views[].note` 는 140자 상한.
- 컴포넌트 `sources` 는 3개까지다. 150px 노드의 sublabel 은 26 units(CJK 1자 = 2 units), 180px 노드는 31 units 를 넘으면 1440 폭 가독성 검사(6px)에 걸린다 — 긴 정보는 `tag` 로 뺀다.
