"""채팅 SSE 프레임 형식. 만드는 쪽(chat)과 읽는 쪽(hoondok ask)이 이 모듈만 본다."""

import json
from typing import Any


def sse_frame(event: str, data: object) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def parse_sse_frame(frame: str) -> tuple[str, Any]:
    """sse_frame 이 만든 프레임을 (event, data) 로 되돌린다."""
    head, body = frame.split("\ndata: ", 1)
    return head.removeprefix("event: "), json.loads(body)
