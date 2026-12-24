"""원문·낭독이 같은 청크를 같은 글로 표시하는 계약."""

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException

from app.modules.hoondok.models import ContentRight
from app.modules.hoondok.reading.reading_content import ReaderContent

OVERLAP = "겹치는 문장이 여기 있습니다. 앞 청크의 끝과 이 청크의 시작이 같은 글입니다."


def reader(texts=None, total=22):
    texts = texts or {
        20: "페이지 첫 문장입니다. " + OVERLAP,
        21: OVERLAP + " 새로운 문장입니다." * 10,
    }
    points = {
        index: SimpleNamespace(
            id=index,
            score=0.0,
            payload={"volume": "v", "chunk_index": index, "text": text},
        )
        for index, text in texts.items()
    }

    async def scroll(_collection, *, scroll_filter, **_):
        condition = scroll_filter["must"][1]
        if "range" in condition:
            return list(points.values()), None
        return [points[index] for index in condition["match"]["any"] if index in points], None

    client = AsyncMock()
    client.count.return_value = total
    client.scroll.side_effect = scroll
    client.retrieve.side_effect = lambda _collection, *, ids: [points[index] for index in ids if index in points]
    repo = SimpleNamespace(
        list_rights=AsyncMock(
            return_value=[
                ContentRight(
                    volume="v",
                    work_title="원문",
                    status="allowed",
                    scope_full_text=True,
                )
            ]
        ),
        release=AsyncMock(),
    )
    return ReaderContent(repo, client), repo


@pytest.mark.asyncio
async def test_page_and_audio_share_text():
    content, _ = reader()
    # 청크 22개 · 목차 없음 → 3청크씩, 21 은 여덟째 구간(마지막 한 청크)
    page = await content.words("v", 8, None)
    assert [chunk.chunk_index for chunk in page.chunks] == [21]
    for chunk in page.chunks:
        assert chunk.display_text == await content.chunk_display_text(chunk.chunk_id)
    assert page.chunks[0].display_text.startswith("새로운 문장입니다.")
    assert "겹치는" not in page.chunks[0].display_text


@pytest.mark.asyncio
async def test_rights_withdrawn_during_read_are_not_returned():
    content, repo = reader()
    repo.list_rights.side_effect = [repo.list_rights.return_value, []]
    with pytest.raises(HTTPException) as caught:
        await content.words("v", 5, None)
    assert caught.value.status_code == 404


TOC = "| 차 례 |\n\n제1장 참부모란 143\n\n1절 참부모는 누구인가 143\n\n2절 참부모의 사명 150"


@pytest.mark.asyncio
async def test_toc_paragraphs_are_hidden_but_a_toc_only_page_keeps_them():
    # 본문이 함께 있으면 차례 문단만 감춘다
    content, _ = reader({0: TOC + "\n\n선생님은 말씀하셨습니다."}, total=1)
    page = await content.words("v", 1, None)
    shown = page.chunks[0]
    starts = [TOC.index(line) for line in TOC.split("\n\n")]
    assert shown.hidden_starts == starts
    assert shown.display_text[starts[-1] :].endswith("선생님은 말씀하셨습니다.")
    # 차례만 있는 구간은 빈 화면 대신 차례 줄을 그대로 보인다(표지 "| 차 례 |" 만 감춤)
    content, _ = reader({0: TOC}, total=1)
    page = await content.words("v", 1, None)
    assert page.chunks[0].hidden_starts == [0]


@pytest.mark.asyncio
async def test_connection_is_returned_before_waiting_for_qdrant():
    """Qdrant 가 느릴 때 원문을 여는 사람 십여 명이 커넥션 풀을 비우지 않는다."""
    content, repo = reader()
    released: list[bool] = []

    async def count(*_: object, **__: object) -> int:
        released.append(repo.release.await_count > 0)
        return 22

    content.client.count = count
    await content.words("v", 8, None)
    assert released == [True]
