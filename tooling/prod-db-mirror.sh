#!/usr/bin/env bash
# 운영 DB 최신 백업(VM /opt/backups)을 로컬 격리 Postgres(127.0.0.1:15432, tmpfs)에 복원한다.
#
# - VM 은 읽기만 한다: 이미 만들어진 최신 덤프를 받아 올 뿐 백업을 새로 만들거나 운영 DB 에 접속하지 않는다.
# - 대상은 apps/api/docker-compose.e2e.yml(tw-monorepo-e2e)의 postgres 하나다. 개발 볼륨(backend_*)·5432 는 건드리지 않는다.
# - 덤프는 실제 사용자 개인정보다. 저장소 밖(~/.cache)에 600 권한으로 두고 커밋하지 않는다.
#
# 실행: bash tooling/prod-db-mirror.sh   → DB truewords_prod 를 지우고 다시 만든다
set -euo pipefail
cd "$(dirname "$0")/.."

ORACLE=${ORACLE:-truewords-oracle}
DB=truewords_prod
DUMP_DIR=${DUMP_DIR:-$HOME/.cache/truewords/prod-dumps}
COMPOSE=(docker compose -f apps/api/docker-compose.e2e.yml)

# 1. 최신 백업 받기 (같은 이름이 이미 있으면 다시 받지 않는다)
REMOTE=$(ssh "$ORACLE" 'sudo ls -1t /opt/backups/truewords-*.dump | head -1')
REMOTE_SIZE=$(ssh "$ORACLE" "sudo stat -c %s '$REMOTE'")
mkdir -p "$DUMP_DIR" && chmod 700 "$DUMP_DIR"
LOCAL="$DUMP_DIR/$(basename "$REMOTE")"
if [ ! -s "$LOCAL" ] || [ "$(stat -f %z "$LOCAL")" != "$REMOTE_SIZE" ]; then
  echo "== 받는 중: $ORACLE:$REMOTE ($((REMOTE_SIZE / 1024 / 1024))MB)"
  (umask 077 && ssh "$ORACLE" "sudo cat '$REMOTE'" > "$LOCAL.part")
  [ "$(stat -f %z "$LOCAL.part")" = "$REMOTE_SIZE" ] || { echo "크기가 다르다 — 전송 실패" >&2; rm -f "$LOCAL.part"; exit 1; }
  mv "$LOCAL.part" "$LOCAL"
else
  echo "== 이미 받은 덤프 사용: $LOCAL"
fi

# 2. 격리 Postgres 기동 + 대상 확인 (127.0.0.1:15432 가 아니면 멈춘다)
"${COMPOSE[@]}" up -d --wait postgres
BOUND=$("${COMPOSE[@]}" port postgres 5432)
[ "$BOUND" = "127.0.0.1:15432" ] || { echo "대상이 127.0.0.1:15432 가 아니다($BOUND) — 중단" >&2; exit 1; }

pgx() { "${COMPOSE[@]}" exec -T postgres "$@"; }

# 3. 복원
pgx psql -U truewords -d postgres -q -c "DROP DATABASE IF EXISTS ${DB} WITH (FORCE);"
pgx createdb -U truewords "$DB"
"${COMPOSE[@]}" cp "$LOCAL" postgres:/tmp/mirror.dump
if ! pgx pg_restore --no-owner --no-acl -U truewords -d "$DB" /tmp/mirror.dump; then
  pgx rm -f /tmp/mirror.dump || true
  echo "== 복원 실패" >&2
  exit 1
fi
pgx rm -f /tmp/mirror.dump

# 4. 확인: 스키마 버전(브랜치 head 와 같아야 이 브랜치 API 가 그대로 뜬다)·사용자 수
q() { pgx psql -U truewords -d "$DB" -t -A -c "$1"; }
echo "== 복원 완료: $DB @ 127.0.0.1:15432 (덤프 $(basename "$LOCAL"))"
echo "   alembic: $(q 'select version_num from alembic_version')  / 브랜치 head: $(cd apps/api && uv run --frozen alembic heads 2>/dev/null | awk '{print $1}')"
echo "   users: $(q 'select count(*) from users')  / 마지막 완료 기록: $(q 'select max(completed_at) from mission_logs')"
echo "   DATABASE_URL=postgresql+asyncpg://truewords:truewords@127.0.0.1:15432/${DB}"
