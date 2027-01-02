# Qdrant 업그레이드 절차 (1.12.4 → 1.20.4)

운영 서버 작업이다. 시작 전에 사용자 승인을 받는다. 명령은 VM 의 `~/truewords` 에서 실행한다.

## 지켜야 할 것

- **마이너 버전을 건너뛰지 않는다.** 순서는 1.12.4 → 1.13.6 → 1.14.1 → 1.15.5 → 1.16.3 → 1.17.1 → 1.18.3 → 1.19.2 → 1.20.4 다.
- **단계마다 데이터 폴더 사본을 새로 만든다.** 되돌릴 때 쓰는 것은 이 사본이다. 올린 데이터를 옛 버전으로 여는 것은 되돌리기가 아니다.
- **스냅숏은 같은 버전과 바로 다음 마이너에만 복원된다.** 1.12.4 스냅숏은 1.20.4 에 복원되지 않는다.
- Qdrant 를 띄울 때는 늘 `--no-deps qdrant` 를 붙인다. 다른 서비스가 함께 재생성되지 않는다.

## 시작 전

1. 디스크 여유를 본다. `sudo du -sh /opt/qdrant/data` 의 2배 이상이 비어 있어야 한다. 모자라면 쓰기가 `No space left on device` 로 실패한다.
2. 실제 버전과 컬렉션 목록을 적는다: `curl -s -H "api-key: $QDRANT_API_KEY" http://127.0.0.1:6333/` 와 `/collections`.
3. 03시(KST) 캐시 정리가 작업 중에 돌지 않게 한다: `gh workflow disable cache-cleanup.yml`. 끝나면 `enable` 한다.
4. 관리자 적재와 자료 삭제를 멈춘다. 작업 중 검색·질문은 끊긴다.
5. 스왑을 막아 둔 상태라면 먼저 되돌린다. 1.15 부터 세그먼트를 다시 합치면서 메모리를 더 쓴다.

## 단계 (버전마다 되풀이)

```bash
set -a; . ./.env; set +a
NEXT=v1.13.6   # 이번에 올릴 버전

# 1. 올리기 전 값을 적는다
for C in malssum_poc_v5 semantic_cache; do
  curl -sS -X POST -H "api-key: $QDRANT_API_KEY" -H 'Content-Type: application/json' \
    -d '{"exact":true}' "http://127.0.0.1:6333/collections/$C/points/count"; echo
  curl -sS -X POST -H "api-key: $QDRANT_API_KEY" "http://127.0.0.1:6333/collections/$C/snapshots?wait=true"; echo
done

# 2. 멈추고 사본을 만든다
sudo docker compose --env-file .env stop qdrant
sudo cp -a /opt/qdrant/data "/opt/qdrant/data-before-$NEXT"

# 3. 태그를 바꿔 띄운다
sudo sed -i "s#qdrant/qdrant:v[0-9.]*#qdrant/qdrant:$NEXT#" docker-compose.yml
sudo docker compose --env-file .env up -d --no-deps --wait qdrant
```

다음으로 넘어가기 전에 본다.

| 확인 | 기준 |
|---|---|
| exact count (두 컬렉션) | 올리기 전과 같다 |
| 지정한 ID 몇 개의 payload, `source`·`volume` 필터 건수 | 정확히 같다 |
| 같은 질문의 상위 20개 | 겹침으로 본다. 동점 순서가 바뀔 수 있어 완전히 같지 않아도 된다 |
| 점 하나 쓰고 지우기 | 성공한다 |
| `status` | `green` 또는 `grey`. `yellow` 는 합치는 중이니 끝날 때까지 기다린다. `red` 면 되돌린다 |

`grey` 는 합칠 세그먼트가 있지만 아직 시작하지 않은 상태다. 1.15 부터 나타나고, 다음 쓰기가 들어오면 합치기를 시작한다. 그동안 `docker stats qdrant` 로 메모리를 본다.

확인이 끝나면 **두 단계 전** 사본을 지운다.

## 되돌리기

```bash
PREV=v1.12.4; FAILED=v1.13.6   # 직전 버전, 실패한 버전
sudo docker compose --env-file .env stop qdrant
sudo mv /opt/qdrant/data "/opt/qdrant/data-failed-$FAILED"
sudo cp -a "/opt/qdrant/data-before-$FAILED" /opt/qdrant/data
sudo sed -i "s#qdrant/qdrant:v[0-9.]*#qdrant/qdrant:$PREV#" docker-compose.yml
sudo docker compose --env-file .env up -d --no-deps --wait qdrant
```

사본 뒤에 들어온 쓰기는 사라진다. 그래서 적재를 멈추고 작업한다.

## 끝난 뒤

1. `infra/oracle-vm/docker-compose.yml` 의 태그를 main 에 반영한다. 안 하면 다음 compose 동기화가 옛 버전으로 되돌린다.
2. 캐시 정리를 다시 켜고, 다음 날 결과를 본다.
3. 스왑 제한을 다시 넣고 cgroup 값을 확인한다.

## 리허설 결과 (2027-01-02, 로컬, 합성 자료)

1536차원 dense + sparse 6,000점과 캐시 600점으로 8단계를 모두 지났다.

- 건수·필터·지정 ID·facet·scroll 은 단계마다 정확히 같았다. 쓰기·payload 수정·삭제도 단계마다 성공했다.
- 상위 20개 겹침은 dense·sparse·필터 검색 100%, RRF 99.6~100% 였다.
- 직전 사본과 직전 버전으로 되돌리기에 성공했다. 1.20.4 데이터를 1.12.4 로 열면 기동에 실패했다.

**확인하지 못한 것**: 운영 크기(약 41만 점)에서 합치기에 걸리는 시간과 메모리, `/opt/qdrant/config` 설정이 새 버전에서도 통하는지. 운영 전에 운영 사본으로 1.14.1 → 1.15.5 구간을 먼저 재 본다.
