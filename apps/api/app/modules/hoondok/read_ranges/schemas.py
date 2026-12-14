"""읽음 표시 계약 (API-HD-096).

범위 한 개는 [처음, 끝] 청크 번호(둘 다 포함)다. 웹 `features/hoondok/library/read-ranges.ts` 의 addRange 와 같은 규칙으로
합친다 — 처음 번호 순으로 놓고, 겹치거나 맞닿으면(다음 처음 ≤ 앞 끝 + 1) 하나로 합치고, 권마다 마지막 400개만 남긴다.
"""

from typing import Annotated

from pydantic import BaseModel, Field, field_validator

RANGE_MAX = 400  # 권마다 범위 수 상한 (웹 MAX_RANGES)
VOLUME_MAX = 40  # 사용자마다 권 수 상한 (웹 MAX_VOLUMES) — 넘으면 오래 안 고친 권부터 지운다
CHUNK_MAX = 1_000_000  # 청크 번호 상한(형식 검사용)
VOLUME_LENGTH_MAX = 512  # content_rights.volume 과 같은 길이

ChunkIndex = Annotated[int, Field(ge=0, le=CHUNK_MAX, strict=True)]
ReadRange = Annotated[list[ChunkIndex], Field(min_length=2, max_length=2)]
Volume = Annotated[str, Field(min_length=1, max_length=VOLUME_LENGTH_MAX)]


def merge_ranges(ranges: list[list[int]], more: list[list[int]]) -> list[list[int]]:
    """웹 addRange 와 같은 합치기. 입력은 바꾸지 않는다."""
    merged: list[list[int]] = []
    for start, end in sorted([*ranges, *more], key=lambda r: r[0]):
        if merged and start <= merged[-1][1] + 1:
            merged[-1][1] = max(merged[-1][1], end)
        else:
            merged.append([start, end])
    return merged[-RANGE_MAX:]


class ReadRanges(BaseModel):
    """한 권의 읽은 범위(합친 뒤 처음 번호 순). 기록이 없으면 ranges=[]."""

    volume: str
    ranges: list[list[int]]


class ReadRangesVolumeInput(BaseModel):
    volume: Volume
    ranges: list[ReadRange] = Field(min_length=1, max_length=RANGE_MAX)

    @field_validator("ranges")
    @classmethod
    def start_not_after_end(cls, value: list[list[int]]) -> list[list[int]]:
        for start, end in value:
            if start > end:
                raise ValueError("범위의 처음이 끝보다 클 수 없습니다")
        return value


class ReadRangesInput(BaseModel):
    """API-HD-096 POST. 보낸 범위를 서버 범위와 합친다. items 앞쪽이 최근에 읽은 권이다(예전 기기 기록 올리기)."""

    items: list[ReadRangesVolumeInput] = Field(min_length=1, max_length=VOLUME_MAX)


class ReadRangesSaved(BaseModel):
    """보낸 권마다 합친 뒤의 범위."""

    items: list[ReadRanges]
