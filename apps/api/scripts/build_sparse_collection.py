"""sparse 벡터만 kiwi 토크나이저로 다시 계산해 새 컬렉션을 만든다 (malssum_poc_v5 → v6).

dense 벡터와 payload 는 source 에서 그대로 복사하므로 Gemini 를 호출하지 않는다. sparse 는 payload 의 text 로
다시 계산하고, target 의 sparse 벡터는 modifier=idf 로 만든다. 설정의 SPARSE_TOKENIZER 값과 무관하게 항상 kiwi 다.

source 에는 쓰지 않고 어떤 컬렉션도 삭제하지 않는다. target 이 이미 있으면 --resume 없이는 멈춘다.
재개 지점(scroll offset)은 임시 폴더의 파일에 남긴다. 파일이 없어진 채 --resume 하면 처음부터 다시 upsert 한다
(같은 point id 라 결과는 같다).

사용:
  uv run python scripts/build_sparse_collection.py --dry-run --limit 2000   # 쓰기 없이 속도 측정
  uv run python scripts/build_sparse_collection.py
  uv run python scripts/build_sparse_collection.py --resume

종료 코드: 0 성공 / 1 중단(target 존재, Qdrant 오류) 또는 point 수 불일치
"""

import argparse
import json
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

import httpx

# scripts/ 에서 app/* import 가능하도록 apps/api/ 를 sys.path 에 추가
BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import settings
from app.modules.pipeline.embedder import embed_sparse_batch

# raw httpx (HTTP/1.1) — app/modules/qdrant/raw_client.py 와 같은 정책. 벡터 포함 scroll·upsert 라 넉넉히 둔다.
_TIMEOUT = httpx.Timeout(300.0, connect=10.0)
# source 설정 중 컬렉션 생성 요청에 그대로 넣는 항목 (vectors = dense 설정 전체)
_PARAM_KEYS = (
    "vectors",
    "shard_number",
    "sharding_method",
    "replication_factor",
    "write_consistency_factor",
    "on_disk_payload",
)


def _call(http: httpx.Client, method: str, path: str, body: dict | None = None) -> Any:
    resp = http.request(method, path, json=body)
    resp.raise_for_status()
    return resp.json()["result"]


def _target_config(info: dict) -> dict:
    """source 컬렉션 정보 → target 생성 요청. sparse `sparse` 만 modifier=idf 로 바꾼다."""
    config = info["config"]
    params = config["params"]
    sparse_vectors = dict(params.get("sparse_vectors") or {})
    sparse_vectors["sparse"] = {**sparse_vectors.get("sparse", {}), "modifier": "idf"}
    body = {
        **{key: params.get(key) for key in _PARAM_KEYS},
        "sparse_vectors": sparse_vectors,
        "hnsw_config": config.get("hnsw_config"),
        "optimizers_config": config.get("optimizer_config"),
        "wal_config": config.get("wal_config"),
        "quantization_config": config.get("quantization_config"),
    }
    return {key: value for key, value in body.items() if value is not None}


def _count(http: httpx.Client, name: str) -> int:
    return int(_call(http, "POST", f"/collections/{name}/points/count", {"exact": True})["count"])


def _run(http: httpx.Client, args: argparse.Namespace) -> int:
    info = _call(http, "GET", f"/collections/{args.source}")
    target_exists = any(c["name"] == args.target for c in _call(http, "GET", "/collections")["collections"])
    state_path = Path(tempfile.gettempdir()) / f"build_sparse_collection_{args.source}_{args.target}.json"
    state: dict = {"offset": None, "processed": 0, "done": False}

    if not args.dry_run:
        if target_exists and not args.resume:
            print(f"[stop] {args.target} 이 이미 있다. 이어서 하려면 --resume", file=sys.stderr)
            return 1
        if target_exists and state_path.exists():
            state = json.loads(state_path.read_text(encoding="utf-8"))
        if not target_exists:
            _call(http, "PUT", f"/collections/{args.target}", _target_config(info))
        # 같은 스키마의 인덱스를 다시 만들어도 Qdrant 는 그대로 둔다 — 재개할 때도 매번 맞춘다.
        for field, schema in (info.get("payload_schema") or {}).items():
            index = {"field_name": field, "field_schema": schema.get("params") or schema["data_type"]}
            _call(http, "PUT", f"/collections/{args.target}/index?wait=true", index)
        print(f"[target] {args.target} (재개 파일: {state_path})")
    else:
        print(f"[dry-run] 쓰지 않는다. target 생성 요청: {json.dumps(_target_config(info), ensure_ascii=False)}")

    total = info.get("points_count")
    offset, already, processed, done = state["offset"], state["processed"], 0, state["done"]
    started = time.monotonic()
    while not done and (args.limit is None or processed < args.limit):
        page_size = args.batch if args.limit is None else min(args.batch, args.limit - processed)
        body: dict = {"limit": page_size, "with_payload": True, "with_vector": True}
        if offset is not None:
            body["offset"] = offset
        page = _call(http, "POST", f"/collections/{args.source}/points/scroll", body)
        points = page["points"]
        if points:
            sparse = embed_sparse_batch([(p.get("payload") or {}).get("text") or "" for p in points])
            if not args.dry_run:
                upserts = [
                    {
                        "id": p["id"],
                        "vector": {**p["vector"], "sparse": {"indices": indices, "values": values}},
                        "payload": p.get("payload"),
                    }
                    for p, (indices, values) in zip(points, sparse, strict=True)
                ]
                _call(http, "PUT", f"/collections/{args.target}/points?wait=true", {"points": upserts})
        processed += len(points)
        offset = page.get("next_page_offset")
        done = offset is None
        if not args.dry_run:
            state_path.write_text(
                json.dumps({"offset": offset, "processed": already + processed, "done": done}), encoding="utf-8"
            )
        rate = processed / max(time.monotonic() - started, 1e-9)
        print(f"[progress] {already + processed} / {total}  {rate:.0f} 청크/초", flush=True)

    source_count = _count(http, args.source)
    if args.dry_run:
        print(f"[done] dry-run {processed} 청크 계산. source={source_count}")
        return 0
    target_count = _count(http, args.target)
    same = source_count == target_count
    print(f"[done] source={source_count} target={target_count} {'일치' if same else '불일치'}")
    if not done:
        print("[done] --limit 에서 멈췄다. 나머지는 --resume 으로 이어서 한다.")
        return 0
    return 0 if same else 1


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source", default="malssum_poc_v5")
    parser.add_argument("--target", default="malssum_poc_v6")
    parser.add_argument("--batch", type=int, default=256, help="scroll·upsert 한 번에 다룰 point 수")
    parser.add_argument(
        "--limit", type=int, default=None, help="이번 실행에서 처리할 최대 point 수 (속도·메모리 측정용)"
    )
    parser.add_argument("--resume", action="store_true", help="이미 있는 target 에 이어서 쓴다")
    parser.add_argument("--dry-run", action="store_true", help="scroll 과 sparse 계산만 하고 아무것도 쓰지 않는다")
    args = parser.parse_args()
    if args.source == args.target:
        print("[stop] source 와 target 이 같다.", file=sys.stderr)
        return 1

    settings.sparse_tokenizer = "kiwi"  # 환경 값과 무관하게 이 스크립트는 항상 kiwi 로 계산한다
    api_key = settings.qdrant_api_key.get_secret_value() if settings.qdrant_api_key else ""
    print(f"[config] qdrant={settings.qdrant_url} source={args.source} target={args.target} batch={args.batch}")
    with httpx.Client(
        base_url=settings.qdrant_url.rstrip("/"), headers={"api-key": api_key}, http2=False, timeout=_TIMEOUT
    ) as http:
        try:
            return _run(http, args)
        except httpx.HTTPStatusError as e:
            print(f"[error] Qdrant API: {e.response.status_code} {e.response.text}", file=sys.stderr)
            return 1


if __name__ == "__main__":
    sys.exit(main())
