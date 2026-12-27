#!/usr/bin/env bash
# Postgres 일일 백업 — pg_dump 커스텀 포맷(-Fc, 자체 압축) + 보관 기간 경과분 정리.
# 같은 실행에서 /opt/truewords/summary-media 도 tar 로 묶어 같은 위치·보관 기간으로 남긴다.
#
# Neon 에서 VM 로컬 postgres 로 옮기면서 Neon 이 제공하던 자동 백업·PITR 이
# 사라졌다. DB 는 47MB 이고 덤프는 약 10MB 라 매일 전체 덤프를 떠도 부담이 없다.
# 증분(WAL 아카이빙)은 이 규모에 과하고 복구 절차만 복잡해진다.
#
# cron 등록 (6시간마다 = 00/06/12/18 UTC, KST 09/15/21/03시):
#   0 0,6,12,18 * * * /home/ubuntu/truewords/backup-db.sh >> /home/ubuntu/truewords-backup.log 2>&1
#
# 원래 일 1회였다. 2026-07-30 RPO 실측에서 하루치 유실의 실체가 채팅 메시지
# ~43건(다른 출처 없는 유일본)이고 나머지는 파생·분석·재입력 가능임을 확인했다.
# 덤프가 1초 / 11MB 라 4배로 늘려도 로컬 616MB(디스크 97GB) · 원격 4GB(무료
# 20GB)에 그친다. WAL 아카이빙은 이 규모에 과하고, 아카이버 자체가 또 하나의
# 조용한 실패 지점이 된다(2026-07-24 사고와 같은 부류). 빈도 상향이 답이다.
#
# 로그를 /var/log 에 두지 않는다. cron 은 ubuntu 로 돌고 /var/log 는 root 전용이라
# 리다이렉트가 열리는 단계에서 Permission denied 로 죽는다. 스크립트가 실행되지 않고
# 진단할 로그도 남지 않아 백업이 조용히 사라진다.
set -euo pipefail

TW_DIR="${TW_DIR:-${HOME}/truewords}"
BACKUP_DIR="${BACKUP_DIR:-/opt/backups}"
RETAIN_DAYS="${RETAIN_DAYS:-14}"

cd "$TW_DIR"
U=$(grep "^POSTGRES_USER=" .env | cut -d= -f2-)
D=$(grep "^POSTGRES_DB=" .env | cut -d= -f2-)

sudo mkdir -p "$BACKUP_DIR"
STAMP=$(date +%Y-%m-%d-%H%M)
OUT="${BACKUP_DIR}/truewords-${STAMP}.dump"

echo "[$(date '+%F %T')] 백업 시작 → $OUT"

# 컨테이너 안에서 덤프한 뒤 호스트로 꺼낸다. 컨테이너 /tmp 에 잔여물을 남기지 않는다.
sudo docker compose exec -T postgres pg_dump --no-owner --no-acl -Fc -U "$U" -d "$D" -f /tmp/dump.tmp
sudo docker compose cp postgres:/tmp/dump.tmp "$OUT"
sudo docker compose exec -T postgres rm -f /tmp/dump.tmp

SIZE=$(sudo du -h "$OUT" | cut -f1)

# 덤프가 유효한지 확인한다. 헤더를 못 읽으면 손상된 것이므로 즉시 실패시킨다.
if ! sudo pg_restore --list "$OUT" >/dev/null 2>&1; then
  if ! sudo docker compose exec -T postgres sh -c "true"; then :; fi
  # 호스트에 pg_restore 가 없을 수 있으므로 컨테이너로 재검증한다.
  sudo docker compose cp "$OUT" postgres:/tmp/verify.dump
  sudo docker compose exec -T postgres pg_restore --list /tmp/verify.dump >/dev/null
  sudo docker compose exec -T postgres rm -f /tmp/verify.dump
fi

echo "[$(date '+%F %T')] 백업 완료 ($SIZE)"

# Object Storage 업로드 — VM 로컬만으로는 인스턴스·디스크 유실을 못 막는다.
# 인증은 Instance Principal 을 쓴다. VM 에 개인키를 두지 않으므로 유출 위험이 없다.
# 버킷의 90일 lifecycle 규칙이 오래된 객체를 자동 삭제하므로 여기서 정리하지 않는다.
upload() {
  if [ "${SKIP_UPLOAD:-0}" != "1" ] && command -v /usr/local/bin/oci >/dev/null; then
    if /usr/local/bin/oci os object put --auth instance_principal \
         --bucket-name "${BUCKET:-truewords-backups}" \
         --file "$1" --name "$(basename "$1")" --force >/dev/null 2>&1; then
      echo "[$(date '+%F %T')] Object Storage 업로드 완료 ($(basename "$1"))"
    else
      # 업로드 실패가 로컬 백업까지 실패시키지 않도록 경고만 남긴다.
      echo "[$(date '+%F %T')] ⚠️ Object Storage 업로드 실패 ($(basename "$1")) — 로컬 백업은 정상"
    fi
  fi
}
upload "$OUT"

# summary-media 묶음 — AI 요약·훈독 그림·배경음·표지 원본이라 다시 만들 수 없다.
# DB 덤프와 같은 STAMP 를 붙여 같은 복구 시점의 짝으로 남긴다.
# 실패해도 경고만 하고 스크립트는 성공으로 끝낸다. deploy.sh --migrate 가 이 스크립트의
# 종료 코드로 migration 진행 여부를 정하므로, 미디어 문제로 DB 작업을 막지 않는다.
# 이름을 truewords- 로 시작하지 않는다. ops-check 의 원격 신선도 검사가 truewords- 접두사로
# 덤프만 보는데, 미디어 사본이 섞이면 덤프 업로드가 실패해도 신선하다고 나온다.
MEDIA_DIR="${MEDIA_DIR:-/opt/truewords/summary-media}"
MEDIA_OUT="${BACKUP_DIR}/summary-media-${STAMP}.tar.gz"
# /opt/truewords 권한을 ubuntu 가 못 볼 수 있어 sudo 로 확인한다. 아니면 매번 "없음" 으로 넘어간다.
if ! sudo test -d "$MEDIA_DIR"; then
  echo "[$(date '+%F %T')] ⚠️ 미디어 폴더 없음 (${MEDIA_DIR}) — 미디어 백업 건너뜀, DB 백업은 정상"
# 임시 이름으로 쓰고 목록을 읽어 본 뒤에야 정식 이름으로 옮긴다. 깨진 묶음이 정상 백업처럼 남지 않게.
elif sudo tar -czf "${MEDIA_OUT}.tmp" -C "$(dirname "$MEDIA_DIR")" "$(basename "$MEDIA_DIR")" \
     && sudo tar -tzf "${MEDIA_OUT}.tmp" >/dev/null \
     && sudo mv "${MEDIA_OUT}.tmp" "$MEDIA_OUT"; then
  echo "[$(date '+%F %T')] 미디어 백업 완료 → ${MEDIA_OUT} ($(sudo du -h "$MEDIA_OUT" | cut -f1))"
  upload "$MEDIA_OUT"
else
  sudo rm -f "${MEDIA_OUT}.tmp"
  echo "[$(date '+%F %T')] ⚠️ 미디어 백업 실패 — DB 백업은 정상"
fi

# 보관 기간 경과분 삭제. 삭제된 파일명을 남겨 사후 추적이 가능하게 한다.
DELETED=$(sudo find "$BACKUP_DIR" -name "truewords-*.dump" -mtime "+${RETAIN_DAYS}" -print -delete | wc -l)
# 글롭 끝의 * 는 중간에 죽은 실행이 남긴 .tmp 도 함께 지우기 위해서다.
M_DELETED=$(sudo find "$BACKUP_DIR" -name "summary-media-*.tar.gz*" -mtime "+${RETAIN_DAYS}" -print -delete | wc -l)
echo "[$(date '+%F %T')] ${RETAIN_DAYS}일 경과분 덤프 ${DELETED}개 · 미디어 ${M_DELETED}개 삭제"

COUNT=$(sudo find "$BACKUP_DIR" -name "truewords-*.dump" | wc -l)
M_COUNT=$(sudo find "$BACKUP_DIR" -name "summary-media-*.tar.gz" | wc -l)
TOTAL=$(sudo du -sh "$BACKUP_DIR" | cut -f1)
echo "[$(date '+%F %T')] 현재 보관 덤프 ${COUNT}개 · 미디어 ${M_COUNT}개 / ${TOTAL}"
