# TrueWords Platform — 앱을 가로지르는 검증·로컬 인프라·배포·운영 명령
# 사용법: `make` (도움말) / `make <target>`
#
# 앱 하나의 dev·build·test·lint 는 pnpm 스크립트를 쓴다 (`pnpm dev`, `pnpm dev:api`, `pnpm test`,
# `pnpm --filter @truewords/<앱> <script>`). 여기에는 pnpm 스크립트로 대신할 수 없는 것만 둔다 (예외: 자주 쓰는 `backend-test`).

.DEFAULT_GOAL := help
# 배포의 `docker save | gzip -1 > 파일` 등 파이프는 기본 sh 에서 마지막 명령의
# 종료 코드만 반영한다. 스트림이 중간에 잘려도 성공으로 보이므로 pipefail 을 켠다.
SHELL       := /bin/bash
.SHELLFLAGS := -o pipefail -c
# ~/.ssh/config의 Host 별칭.
ORACLE ?= truewords-oracle
# 이미지 태그 = 커밋 sha 앞 12자 (release.yml·deploy.sh 와 같은 규칙). 이름은 GHCR 과 같다.
IMAGE_PREFIX := ghcr.io/woosung-dev/truewords
# --short=12 는 모호하면 더 길어진다 — deploy.sh 가 sha 앞 12자로 계산하는 태그와 어긋나지 않게 자른다.
TAG      ?= $(shell git rev-parse HEAD | cut -c1-12)
DEPLOY_SHA = $(shell git rev-parse HEAD)
IMG      := $(IMAGE_PREFIX)-backend:$(TAG)
ADMIN_IMG := $(IMAGE_PREFIX)-admin:$(TAG)
WEB_IMG := $(IMAGE_PREFIX)-web:$(TAG)
# 운영 web/admin 빌드 인자의 원본 — release.yml 과 같은 파일을 읽는다.
BUILD_ARGS_FILE := infra/oracle-vm/build-args.env
build_arg = $(shell sed -n 's/^$(1)=//p' $(BUILD_ARGS_FILE) | tail -1)
WEB_URL ?= $(call build_arg,NEXT_PUBLIC_WEB_URL)
ADMIN_URL ?= $(call build_arg,NEXT_PUBLIC_ADMIN_URL)
# 배포 가드 예외. 비워 두면 deploy-guard 가 "HEAD ∈ origin/main + 클린 트리 + 운영 태그가 HEAD 의 조상" 을 강제한다.
FORCE_DEPLOY ?=
# 후퇴 배포 검사가 읽을 VM .env 태그 변수 이름(BACKEND|ADMIN|WEB). deploy-* 호출부가 넘긴다.
# 비어 있으면 어느 서비스의 운영 태그와 비교할지 알 수 없어 그 검사만 건너뛴다.
DEPLOY_SERVICE ?=

help: ## 사용 가능한 명령 목록
	@awk 'BEGIN {FS = ":.*## "} /^##@ / {printf "\n\033[1m%s\033[0m\n", substr($$0, 5)} /^[a-z0-9-]+:.*## / {printf "  \033[36m%-24s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

##@ 로컬 인프라 (Docker — PostgreSQL + Qdrant)
# apps/api/docker-compose.yml 의 postgres/qdrant 서비스만 사용. API 는 호스트에서 `pnpm dev:api` 로 띄운다.
infra-up: ## postgres + qdrant 컨테이너 기동 (백그라운드, healthy 까지 대기)
	@cd apps/api && docker compose up -d --wait postgres qdrant

infra-down: ## postgres + qdrant 컨테이너 정지 (볼륨은 보존)
	@cd apps/api && docker compose down

##@ 검증 — 로컬 사전 점검 · GitHub Actions 대체
#
# `make ci` 는 .github/workflows/ci.yml 의 검사 집합을 로컬에서 재현한다. E2E 만
# 별도 `make e2e` 다 — 격리 compose·시드가 필요해서다. GHA 청구 차단(2026-07-24~31,
# 08-07~31)처럼 PR 게이트가 사라졌을 때 임시 게이트가 된다. 명령이 갈라지면 로컬
# 통과가 무의미해지므로 ci.yml 을 바꿀 때 이 두 target 도 같이 바꾼다.
# 전제: uv · pnpm · Docker 데몬(contracts:check·migrations-check 컨테이너, e2e compose) · origin/main.
fix: ## 자동 수정 — lint --fix → format 순서 (FE·API 전체) + 검사 끄기 주석 baseline 낮추기
	@pnpm fix

verify: ## 작업 완료 전 단일 검증 — `make fix` 뒤 `make ci`
	@pnpm install --frozen-lockfile
	@$(MAKE) --no-print-directory fix
	@$(MAKE) --no-print-directory ci

ci: ## ci.yml 과 같은 검증 (API·웹·관리자·계약·저장소 검사). E2E 는 `make e2e`
	@cd apps/api && uv sync --frozen
	@cd apps/api && GEMINI_API_KEY=test-key-for-ci EMBED_BATCH_SLEEP=0.001 uv run --frozen pytest -q
	@cd apps/api && uv run --frozen ruff check .
	@cd apps/api && uv run --frozen ruff format --check .
	@cd apps/api && uv run --frozen basedpyright -p pyproject.toml
	@$(MAKE) --no-print-directory migrations-check
	@pnpm install --frozen-lockfile
	@pnpm ignores:check
	@pnpm contracts:check
	@pnpm tooling:test
	@pnpm docs:check
	@pnpm boundaries:check
	@pnpm hoondok:check
	@for s in infra/oracle-vm/*.sh tooling/*.sh; do bash -n "$$s" || exit 1; done
	@pnpm test && pnpm lint && pnpm build && pnpm typecheck

migrations-check: ## 모델과 Alembic revision 일치 검사 — ci-api.yml 의 migrations job 과 같은 명령 (임시 Postgres)
	@# DATABASE_URL 을 넘기지 않으면 alembic 이 apps/api/.env 의 개발 DB 를 고친다. 컨테이너·포트를 확보하지 못하면 그 전에 멈춘다.
	@# 볼륨 없이 임의 포트로 띄우고, 이 target 이 만든 컨테이너만 멈춘다(--rm 이라 멈추면 사라진다).
	@cid=$$(docker run --rm -d --tmpfs /var/lib/postgresql/data -p 127.0.0.1::5432 \
	  -e POSTGRES_USER=truewords -e POSTGRES_PASSWORD=truewords -e POSTGRES_DB=alembic_check postgres:17-alpine) || exit 1; \
	trap 'docker stop "$$cid" >/dev/null' EXIT; \
	for i in {1..60}; do \
	  docker exec "$$cid" pg_isready -q -h 127.0.0.1 -U truewords -d alembic_check && break; \
	  [ $$i -lt 60 ] || { echo "❌ 임시 Postgres 가 준비되지 않았습니다"; exit 1; }; sleep 0.5; \
	done; \
	port=$$(docker port "$$cid" 5432/tcp | sed 's/.*://'); [ -n "$$port" ] || exit 1; \
	export DATABASE_URL="postgresql+asyncpg://truewords:truewords@127.0.0.1:$$port/alembic_check" GEMINI_API_KEY=test-key-for-ci; \
	cd apps/api && uv run --frozen alembic upgrade head && uv run --frozen alembic check

E2E_ADMIN_EMAIL ?= demo-admin@example.com
e2e: ## 두 앱 + API 통합 E2E — ci-e2e.yml 과 같은 격리 compose·시드·env (끝나면 compose down)
	@# 시드 없이 돌리면 로그인 의존 테스트가 통째로 죽는다(2026-07-30 사전 결함 기록). 순서를 여기 고정한다.
	@docker compose -f apps/api/docker-compose.e2e.yml up -d --wait
	@trap 'docker compose -f apps/api/docker-compose.e2e.yml down' EXIT; \
	export ENVIRONMENT=development GEMINI_API_KEY=e2e-fixture-no-external-llm GEMINI_HELIUM_API_KEY= \
	  ADMIN_JWT_SECRET=e2e-only-not-a-production-secret COOKIE_SECURE=false \
	  DATABASE_URL=postgresql+asyncpg://truewords:truewords@127.0.0.1:15432/truewords_e2e \
	  QDRANT_URL=http://127.0.0.1:16333 ADMIN_FRONTEND_URL=http://localhost:3001 \
	  WEB_FRONTEND_URL=http://127.0.0.1:3000 EMBED_BATCH_SLEEP=0.001 \
	  DEMO_ADMIN_EMAIL=$(E2E_ADMIN_EMAIL) E2E_ADMIN_EMAIL=$(E2E_ADMIN_EMAIL); \
	(cd apps/api && uv run --frozen alembic upgrade head \
	  && uv run --frozen python scripts/create_admin.py $(E2E_ADMIN_EMAIL) test1234 \
	  && uv run --frozen python scripts/create_admin.py admin@test.com test1234 \
	  && uv run --frozen python scripts/seed_chatbot_configs.py \
	  && uv run --frozen python scripts/seed_daily_readings.py \
	  && uv run --frozen python scripts/seed_hoondok_user.py hoondok@example.com test1234 --name 시드식구 \
	  && uv run --frozen python scripts/seed_hoondok_journey.py \
	  && uv run --frozen python scripts/seed_hoondok_summaries.py) \
	&& pnpm test:e2e

backend-test: ## backend 전체 pytest (ci-api.yml 과 같은 env·범위)
	@cd apps/api && GEMINI_API_KEY=test-key-for-ci EMBED_BATCH_SLEEP=0.001 uv run --frozen pytest

##@ 배포 — 비상 경로 (정상 경로는 GitHub Actions Release, infra/oracle-vm/README.md §배포와 롤백)
#
# GitHub 이 멈췄을 때만 쓴다. 이미지 빌드·전송만 로컬이고, VM 안의 교체·검사·롤백·기록·GC 는
# Actions 와 같은 infra/oracle-vm/deploy.sh 가 한다(로컬 트리의 사본을 ~/truewords/breakglass 로 rsync).
# 순서: deploy-guard → ops-check(advisory) → arm64 빌드 → 이미지 검사 → 전송(docker load) → deploy.sh.
# 이미지 태그는 커밋 sha($(TAG))다. 태그가 곧 "운영에 무엇이 올라가 있나" 의 근거이므로
# 가드가 HEAD ∈ origin/main + 클린 트리를 강제한다 (2026-08-06 브랜치 HEAD 배포 사고).
# 여기에 더해 가드는 현재 운영 태그가 HEAD 의 조상인지 본다 — main 안이면서 운영보다
# 뒤인 커밋으로 배포하면 이미 나간 기능이 조용히 사라지기 때문이다 (2026-09-20 미수 사고).
GUARD_MODE = $(if $(FORCE_DEPLOY),forced,guarded)
# backend 이미지의 alembic head 가 DB 와 다르면 deploy.sh 가 종료 3 으로 멈춘다. 승인하면 MIGRATE=1.
MIGRATE ?=

# VM 의 deploy.sh 실행. $(1)=deploy.log 경로 칸(guarded|forced|manual), $(2)=deploy.sh 인자.
# rsync 가 실패하면 옛 사본으로 돌지 않게 즉시 멈춘다. 종료 코드는 deploy.sh 계약을 그대로 올린다.
# TW_SRC_SHA: 동기화하는 파일의 원본 커밋(가드를 통과한 HEAD). pin·rollback 은 파일을 동기화하지 않는다.
define VM_DEPLOY_SH
rsync -a --delete infra/oracle-vm/ "$(ORACLE):truewords/breakglass/" || exit 1; \
rc=0; ssh "$(ORACLE)" 'DEPLOY_MODE=$(1) TW_SRC_SHA=$(DEPLOY_SHA) bash ~/truewords/breakglass/deploy.sh $(2)' || rc=$$?; \
$(if $(filter deploy,$(firstword $(2))),[ $$rc -ne 3 ] || echo "ℹ️  DB migration 이 필요해 아무것도 바꾸지 않았습니다 — 승인하면 MIGRATE=1 make deploy-backend";) \
exit $$rc
endef

# deploy-* 는 HEAD 만 배포한다. TAG 를 넘기면 deploy.sh 가 sha 로 계산한 태그와 이미지 이름이 어긋난다.
define HEAD_ONLY
[ "$(origin TAG)" = "file" ] || { echo "❌ deploy-* 는 HEAD 로만 배포합니다 (TAG 지정 불가 — 되돌리기는 rollback-*)"; exit 1; }
endef

# 이미지 전송 — 로컬 tgz 파일 → rsync --partial → VM 에서 docker load.
# 예전 `docker save | gzip | ssh 'gunzip | docker load'` 한 줄 파이프는 ssh 가 끊기면 조용히 멈추고
# 재개할 수 없었다(2026-09-06 deploy-admin 55분 정지). 파일로 나누면 각 단계를 다시 실행할 수 있다.
# $(1)=이미지(repo:tag), $(2)=VM 임시 파일 이름. 로컬 임시 파일은 종료 시 지운다.
define TRANSFER_IMAGE
tmp=$$(mktemp -t twimg); trap 'rm -f "$$tmp"' EXIT; \
docker save $(1) | gzip -1 > "$$tmp" && \
ssh "$(ORACLE)" 'mkdir -p ~/truewords/tmp' && \
rsync --partial --inplace "$$tmp" "$(ORACLE):~/truewords/tmp/$(2).tgz" && \
ssh "$(ORACLE)" 'gunzip -c ~/truewords/tmp/$(2).tgz | sudo docker load && rm -f ~/truewords/tmp/$(2).tgz'
endef

deploy-guard: ## 배포 전 가드 — HEAD ∈ origin/main + 클린 트리 + 운영 태그가 HEAD 의 조상 (예외: FORCE_DEPLOY=1)
	@# 트리가 더럽거나 main 밖이면 태그($(TAG))와 이미지 내용이 어긋나 롤백·추적 근거가 사라진다.
	@# main push 마다 ci.yml 이 돌아 "main 은 green" 을 남기므로, 이 규칙이 곧 "검증된 것만 배포" 다.
	@# 세 번째 조건은 후퇴 배포 차단이다. "main 안" 만 보면 운영보다 뒤인 커밋도 통과한다 —
	@# 2026-09-20 에 운영 backend 가 c066b02 인데 브리핑의 4e15f8c 로 배포할 뻔했고, 그대로 갔으면
	@# API-HD-012 가 운영에서 사라졌다 (docs/runbooks/hoondok-pwa-rollout.md §실행 기록).
	@# 운영 태그 조회는 원격 grep 의 exit 0(찾음)·1(미설정) 만 삼키고 그 밖의 코드는 ssh 로 그대로 올려보낸다.
	@# `|| true` 를 원격 셸 안에 두면 미일치(1)와 ".env 를 못 읽음"(2)이 한데 뭉개져, 파일이 없거나 권한이
	@# 없을 때도 빈 문자열 → "첫 배포" 로 통과한다 — "확인하지 못한 채 배포하지 않는다" 는 이 가드의
	@# 존재 이유가 정확히 그 방식으로 무너진다. ssh 자체 실패(255)와 .env 실패(그 외)는 메시지로 구분한다.
	@if [ -n "$(FORCE_DEPLOY)" ]; then echo "⚠️  FORCE_DEPLOY=1 — 가드 생략 (deploy.log 에 forced 로 남습니다)"; exit 0; fi; \
	git fetch -q origin main; \
	git merge-base --is-ancestor HEAD origin/main \
	  || { echo "❌ HEAD($(TAG)) 가 origin/main 에 없습니다. 머지 후 배포하거나 FORCE_DEPLOY=1 로 명시 예외 처리하세요."; exit 1; }; \
	[ -z "$$(git status --porcelain)" ] \
	  || { echo "❌ 작업 트리가 깨끗하지 않습니다 — 커밋되지 않은 변경이 $(TAG) 이미지에 섞입니다."; exit 1; }; \
	if [ -z "$(DEPLOY_SERVICE)" ]; then \
	  echo "⚠️  DEPLOY_SERVICE 가 없어 후퇴 배포 검사를 건너뜁니다 (호출부에서 DEPLOY_SERVICE=BACKEND|ADMIN|WEB 를 넘기세요)"; exit 0; \
	fi; \
	live_line=$$(ssh "$(ORACLE)" 'grep "^$(DEPLOY_SERVICE)_TAG=" ~/truewords/.env; rc=$$?; [ $$rc -le 1 ] || exit $$rc'); \
	read_status=$$?; \
	if [ $$read_status -eq 255 ]; then \
	  echo "❌ 운영 태그를 읽지 못했습니다 — ssh $(ORACLE) 연결 실패(255). 확인하지 못한 채 배포하면 이 가드가 무의미하므로 중단합니다."; exit 1; \
	elif [ $$read_status -ne 0 ]; then \
	  echo "❌ 운영 태그를 읽지 못했습니다 — VM 의 ~/truewords/.env 를 읽을 수 없습니다 (원격 grep 종료 $$read_status — 파일 없음·권한). 확인하지 못한 채 배포하면 이 가드가 무의미하므로 중단합니다."; exit 1; \
	fi; \
	live=$${live_line#*=}; live=$${live%%[[:space:]]*}; \
	if [ -z "$$live" ]; then \
	  echo "ℹ️  VM .env 에 $(DEPLOY_SERVICE)_TAG 가 없습니다 — 첫 배포로 보고 후퇴 검사를 건너뜁니다."; exit 0; \
	fi; \
	git cat-file -e "$$live^{commit}" 2>/dev/null \
	  || { echo "❌ 운영 태그 $$live 를 로컬 git 에서 찾을 수 없어 비교할 수 없습니다. git fetch --all 후 다시 시도하거나 FORCE_DEPLOY=1 로 명시 예외 처리하세요."; exit 1; }; \
	git merge-base --is-ancestor "$$live" HEAD && exit 0; \
	echo "❌ 후퇴 배포입니다 — 운영($$live) 에 있고 배포할 HEAD($(TAG)) 에 없는 커밋:"; \
	git log --oneline "HEAD..$$live"; \
	echo "   의도한 되돌리기면 rollback 타깃(make rollback-backend|admin|web TAG=<이전 sha>)을, 그래도 강행하려면 FORCE_DEPLOY=1 을 쓰세요."; \
	exit 1

deploy-backend: ## [비상] backend 배포 — 로컬 arm64 빌드 → VM deploy.sh (migration 승인은 MIGRATE=1).
	@$(HEAD_ONLY)
	@$(MAKE) --no-print-directory deploy-guard DEPLOY_SERVICE=BACKEND
	@# 배포는 사람이 VM 을 들여다보는 몇 안 되는 순간이다. 예약 작업이 조용히
	@# 죽어 있으면 여기서라도 눈에 들어오게 한다. 배포를 막지는 않는다 —
	@# 백업이 낡았다고 배포를 못 하게 하는 건 인과가 뒤집힌 것이다.
	@$(MAKE) --no-print-directory ops-check || echo "⚠️  ops-check 위반 있음 — 배포는 계속합니다. 위 DETAIL 확인."
	@docker buildx build --platform linux/arm64 -f apps/api/Dockerfile -t $(IMG) \
		--label org.opencontainers.image.revision=$(DEPLOY_SHA) --load .
	@docker run --rm --network none --entrypoint sh $(IMG) -c "alembic --version && uvicorn --version && test -s /app/ALEMBIC_EXPECTED_HEAD"
	@$(call TRANSFER_IMAGE,$(IMG),backend-$(TAG))
	@$(call VM_DEPLOY_SH,$(GUARD_MODE),deploy $(DEPLOY_SHA) backend$(if $(MIGRATE), --migrate,))

rollback-backend: ## ⚠️ 이전 backend 이미지로 롤백 (`TAG=<이전 sha>` 필수). 직전 배포 되돌리기는 rollback-last.
	@# TAG 기본값(현재 HEAD)으로 롤백하면 방금 배포한 태그를 재기록하는 no-op 이 된다.
	@# 배포 실패 직후 반사적으로 호출하는 경로라, 롤백된 줄 알고 장애가 이어진다. 명시 전달을 강제한다.
	@[ "$(origin TAG)" != "file" ] || { echo "❌ 롤백은 TAG=<이전 sha> 를 명시해야 합니다 (예: make rollback-backend TAG=abc1234)"; exit 1; }
	@$(call VM_DEPLOY_SH,manual,pin backend $(TAG))

deploy-admin: ## [비상] admin 배포 (DEMO_ADMIN_EMAIL 필수 — 저장소 Variable·VM .env 와 같은 값).
	@$(HEAD_ONLY)
	@# 시연 관리자 게이트 계정은 클라이언트 라우팅 힌트로 빌드에 구워진다. 비우면 모든 계정이 access-denied 로 간다.
	@[ -n "$(DEMO_ADMIN_EMAIL)" ] || { echo "DEMO_ADMIN_EMAIL=<시연 관리자 이메일> 을 명시하세요 (VM .env 의 값과 같아야 합니다)"; exit 1; }
	@# 빌드 인자 원본은 build-args.env 다. 다르게 빌드하면 GHCR 의 같은 태그와 내용이 갈라진다.
	@[ -n "$(FORCE_DEPLOY)" ] || [ "$(WEB_URL) $(ADMIN_URL)" = "$(call build_arg,NEXT_PUBLIC_WEB_URL) $(call build_arg,NEXT_PUBLIC_ADMIN_URL)" ] \
		|| { echo "❌ WEB_URL·ADMIN_URL 이 $(BUILD_ARGS_FILE) 와 다릅니다 — 파일을 고쳐 머지하거나 FORCE_DEPLOY=1 로 명시하세요"; exit 1; }
	@$(MAKE) --no-print-directory deploy-guard DEPLOY_SERVICE=ADMIN
	@$(MAKE) --no-print-directory ops-check || echo "⚠️  ops-check 위반 있음 — 배포는 계속합니다. 위 DETAIL 확인."
	@# NEXT_PUBLIC_API_URL 은 rewrites 가 빌드 타임에 구워지므로 build-arg 로 넣는다(컨테이너 내부 DNS).
	@docker buildx build --platform linux/arm64 -f apps/admin/Dockerfile \
		--build-arg NEXT_PUBLIC_API_URL=$(call build_arg,NEXT_PUBLIC_API_URL) \
		--build-arg NEXT_PUBLIC_DEMO_ADMIN_EMAIL=$(DEMO_ADMIN_EMAIL) \
		--build-arg NEXT_PUBLIC_SENTRY_DSN=$(call build_arg,NEXT_PUBLIC_SENTRY_DSN_ADMIN) \
		--build-arg NEXT_PUBLIC_WEB_URL=$(WEB_URL) --build-arg NEXT_PUBLIC_ADMIN_URL=$(ADMIN_URL) \
		--label org.opencontainers.image.revision=$(DEPLOY_SHA) -t $(ADMIN_IMG) --load .
	@$(call TRANSFER_IMAGE,$(ADMIN_IMG),admin-$(TAG))
	@$(call VM_DEPLOY_SH,$(GUARD_MODE),deploy $(DEPLOY_SHA) admin)

rollback-admin: ## ⚠️ 이전 admin 이미지로 롤백 (`TAG=<이전 sha>` 필수).
	@# deploy-backend 와 같은 이유로 TAG 명시를 강제한다 (기본값 롤백은 no-op).
	@[ "$(origin TAG)" != "file" ] || { echo "❌ 롤백은 TAG=<이전 sha> 를 명시해야 합니다 (예: make rollback-admin TAG=abc1234)"; exit 1; }
	@$(call VM_DEPLOY_SH,manual,pin admin $(TAG))

# 훈독 플래그 — 기본값은 build-args.env(운영 값)다. 다른 값으로 배포하려면 FORCE_DEPLOY=1 이 필요하고
# deploy.log 에 forced 로 남는다(같은 태그의 GHCR 이미지와 내용이 갈라지므로). 정상 경로는 파일 변경 PR 이다.
HOONDOK_ENABLED ?= $(call build_arg,NEXT_PUBLIC_HOONDOK_ENABLED)
HOONDOK_CARDS ?= $(call build_arg,NEXT_PUBLIC_HOONDOK_CARDS)
HOONDOK_MASCOT ?= $(call build_arg,NEXT_PUBLIC_HOONDOK_MASCOT)
deploy-web: ## [비상] 사용자 웹 배포. 빌드 인자는 build-args.env (다른 값은 FORCE_DEPLOY=1).
	@$(HEAD_ONLY)
	@[ -n "$(FORCE_DEPLOY)" ] || [ "$(WEB_URL) $(ADMIN_URL) $(HOONDOK_ENABLED) $(HOONDOK_CARDS) $(HOONDOK_MASCOT)" = \
		"$(call build_arg,NEXT_PUBLIC_WEB_URL) $(call build_arg,NEXT_PUBLIC_ADMIN_URL) $(call build_arg,NEXT_PUBLIC_HOONDOK_ENABLED) $(call build_arg,NEXT_PUBLIC_HOONDOK_CARDS) $(call build_arg,NEXT_PUBLIC_HOONDOK_MASCOT)" ] \
		|| { echo "❌ 빌드 인자가 $(BUILD_ARGS_FILE) 와 다릅니다 — 파일을 고쳐 머지하거나(정상) 비상이면 FORCE_DEPLOY=1"; exit 1; }
	@$(MAKE) --no-print-directory deploy-guard DEPLOY_SERVICE=WEB
	@$(MAKE) --no-print-directory ops-check || echo "⚠️  ops-check 위반 있음 — 배포는 계속합니다. 위 DETAIL 확인."
	@docker buildx build --platform linux/arm64 -f apps/web/Dockerfile \
		--build-arg NEXT_PUBLIC_API_URL=$(call build_arg,NEXT_PUBLIC_API_URL) \
		--build-arg NEXT_PUBLIC_WEB_URL=$(WEB_URL) --build-arg NEXT_PUBLIC_ADMIN_URL=$(ADMIN_URL) \
		--build-arg NEXT_PUBLIC_HOONDOK_ENABLED=$(HOONDOK_ENABLED) \
		--build-arg NEXT_PUBLIC_HOONDOK_CARDS=$(HOONDOK_CARDS) \
		--build-arg NEXT_PUBLIC_HOONDOK_MASCOT=$(HOONDOK_MASCOT) \
		--build-arg NEXT_PUBLIC_KAKAO_JS_KEY=$(call build_arg,NEXT_PUBLIC_KAKAO_JS_KEY) \
		--build-arg NEXT_PUBLIC_GA_ID=$(call build_arg,NEXT_PUBLIC_GA_ID) \
		--build-arg NEXT_PUBLIC_CLARITY_ID=$(call build_arg,NEXT_PUBLIC_CLARITY_ID) \
		--build-arg NEXT_PUBLIC_SENTRY_DSN=$(call build_arg,NEXT_PUBLIC_SENTRY_DSN_WEB) \
		--label org.opencontainers.image.revision=$(DEPLOY_SHA) -t $(WEB_IMG) --load .
	@$(call TRANSFER_IMAGE,$(WEB_IMG),web-$(TAG))
	@$(call VM_DEPLOY_SH,$(GUARD_MODE),deploy $(DEPLOY_SHA) web)

rollback-web: ## ⚠️ 이전 사용자 웹 이미지로 롤백 (`TAG=<이전 sha>` 필수).
	@[ "$(origin TAG)" != "file" ] || { echo "TAG=<이전 sha>를 명시하세요"; exit 1; }
	@$(call VM_DEPLOY_SH,manual,pin web $(TAG))

rollback-last: ## ⚠️ 직전 배포(Actions·make 모두)를 그 직전 태그로 되돌림. migration 이 포함됐으면 거부.
	@$(call VM_DEPLOY_SH,manual,rollback)

prune-images: ## VM 의 오래된 truewords 이미지·빌드 캐시 정리 (최신 3개 + 실행 중은 보존)
	@# `docker image prune` 은 여기서 무효다 — 구버전 이미지가 전부 커밋 sha 태그를
	@# 달고 있어 dangling 이 아니다(실측 dangling 0개). 스크립트가 생성시각순으로
	@# 정렬해 최신 N개만 남긴다. `KEEP=5` / `DRY_RUN=1` 로 조정할 수 있다.
	@ssh "$(ORACLE)" '$(if $(KEEP),KEEP=$(KEEP) ,)$(if $(DRY_RUN),DRY_RUN=$(DRY_RUN) ,)bash ~/truewords/prune-images.sh'

oracle-logs: ## Oracle Cloud VM Docker Compose 로그 follow (최근 100줄).
	@ssh -t "$(ORACLE)" 'cd ~/truewords && sudo docker compose logs -f --tail=100'

##@ 운영 점검 — VM 예약 작업의 수동 실행·검증 진입점
#
# 예약 작업은 VM cron 이 주인이다. 아래 target 들은 수동 실행·검증용 진입점이며
# 실제 스케줄은 VM crontab 에 있다 (infra/oracle-vm/README.md §정기 작업).
ops-check: ## 운영 불변식 점검 — 예약 작업이 "안 돈" 것까지 결과 기준으로 잡는다
	@ssh "$(ORACLE)" 'bash ~/truewords/ops-check.sh'

smoke-web: ## 배포 직후 공개 URL 스모크 (WEB_URL 필수 · HOONDOK_ENABLED 는 배포 때 넘긴 값)
	@# ops-check 는 VM 안을 본다. 컨테이너가 전부 healthy 인데 사용자에게는 404 인
	@# 고장(터널이 구 컨테이너를 가리킴, 빌드 ARG 누락, 헤더 누락)은 바깥에서 HTTP 로만 보인다.
	@# ssh 를 쓰지 않는다 — 검사 대상이 공개 경로 그 자체다.
	@case "$(WEB_URL)" in *localhost*) echo "WEB_URL 에 검사할 origin 을 명시하세요 (예: WEB_URL=https://hoondok.woosung.dev)"; exit 1;; esac
	@bash infra/oracle-vm/smoke.sh --url $(WEB_URL) --hoondok $(HOONDOK_ENABLED)

gemini-check: ## Gemini 운영 키 생존 확인 (ops-check 의 gemini-key 항목만 단독 실행)
	@# GCP 프로젝트·키를 건드린 직후 "챗봇이 아직 살아 있나" 를 즉시 확인하는 용도.
	@# ops-check 전체(백업·DB·컨테이너)를 돌릴 필요가 없는 순간이 실제로 있었다.
	@ssh "$(ORACLE)" 'cd ~/truewords && sudo docker compose --env-file .env exec -T backend python scripts/gemini_key_probe.py'

cron-cache-cleanup: ## semantic_cache TTL 만료 정리 수동 실행 (`ARGS=--dry-run` 지원)
	@ssh "$(ORACLE)" 'bash ~/truewords/cache-cleanup.sh $(ARGS)'

cron-refresh-questions: ## 봇별 추천 질문 갱신 수동 실행 (`ARGS=--dry-run` 지원)
	@ssh "$(ORACLE)" 'cd ~/truewords && sudo docker compose --env-file .env exec -T backend python scripts/refresh_suggested_questions.py $(if $(ARGS),$(ARGS),--execute)'

restore-drill: ## Postgres 백업 복구 리허설 (운영 DB 는 읽기만, 임시 DB 로 대조)
	@ssh "$(ORACLE)" 'bash ~/truewords/restore-drill.sh'

##@ 로컬 정리
worktree-gc: ## 로컬 worktree GC — main 에 머지된 것만 제거 (기본 예행, 실제 제거는 `DRY_RUN=0`)
	@# prune-images 는 VM 디스크, 이쪽은 로컬 디스크다. 2026-09-20 실측에서
	@# `.claude/worktrees/` 가 7.5G 였다 — worktree 마다 node_modules·.next 가
	@# 새로 생성된 결과다(복사가 아니다. 추적 파일만 체크아웃되므로).
	@# Claude Code 자동 스윕은 `cleanupPeriodDays`(여기선 3650=10년) 보다 오래된
	@# 것만, 그것도 미푸시 커밋이 없을 때만 지운다. 그래서 따로 둔다.
	@# --force 를 쓰지 않으므로 실행 중(잠김)·미커밋·미머지 worktree 는 손대지 않는다.
	@$(if $(DRY_RUN),DRY_RUN=$(DRY_RUN) ,)bash tooling/worktree-gc.sh
