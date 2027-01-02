"""원문·낭독이 같은 청크를 같은 글로 표시하는 계약."""

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from sqlalchemy import update
from sqlalchemy.ext.asyncio import create_async_engine
from sqlmodel import SQLModel
from sqlmodel.ext.asyncio.session import AsyncSession

from app.modules.hoondok.models import ContentRight
from app.modules.hoondok.reading.journey_repository import JourneyRepository
from app.modules.hoondok.reading.library_repository import LibraryRepository
from app.modules.hoondok.reading.reading_content import ReaderContent
from app.modules.hoondok.voice_skip import ranges

OVERLAP = "겹치는 문장이 여기 있습니다. 앞 청크의 끝과 이 청크의 시작이 같은 글입니다."


def reader(texts=None, total=22, patterns=None):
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
        right_for=AsyncMock(
            return_value=ContentRight(
                volume="v",
                work_title="원문",
                status="allowed",
                scope_full_text=True,
            )
        ),
        release=AsyncMock(),
    )
    skips = AsyncMock()
    skips.patterns_of.return_value = patterns or []
    return ReaderContent(repo, client, skips=skips), repo


@pytest.mark.asyncio
async def test_page_and_audio_share_text():
    content, _ = reader()
    # 청크 22개 · 목차 없음 → 3청크씩, 21 은 여덟째 구간(마지막 한 청크)
    page = await content.words("v", 8, None)
    assert [chunk.chunk_index for chunk in page.chunks] == [21]
    for chunk in page.chunks:
        assert chunk.display_text == await content.chunk_spoken_text(chunk.chunk_id)
    assert page.chunks[0].display_text.startswith("새로운 문장입니다.")
    assert "겹치는" not in page.chunks[0].display_text


@pytest.mark.asyncio
async def test_dimmed_letters_are_exactly_the_ones_not_spoken():
    """흐리게 보이는 글자와 소리에서 빠지는 글자가 같다 — 출처가 두 청크에 걸쳐 잘려도."""
    texts = {
        0: "하나님은 부모이십니다. (12-34, 1959.1.2) 참사랑의 근원입니다. (140-316, 86.2.14, p.",
        1: "89) 다음 말씀입니다.",
    }
    content, _ = reader(texts, total=2, patterns=[r"\([^()]*\d-\s*\d[^()]*\)"])
    page = await content.words("v", 1, None)
    skipped = [[c.display_text[r.start : r.end] for r in c.skip_ranges] for c in page.chunks]
    assert skipped == [["(12-34, 1959.1.2)", "(140-316, 86.2.14, p."], ["89)"]]
    for chunk in page.chunks:
        dimmed = [(r.start, r.end) for r in chunk.skip_ranges]
        assert await content.chunk_spoken_text(chunk.chunk_id) == ranges.remove(chunk.display_text, dimmed)
    assert (await content.chunk_spoken_text("1") or "").strip() == "다음 말씀입니다."


@pytest.mark.asyncio
async def test_a_slow_pattern_reads_everything_instead_of_failing():
    content, _ = reader({0: "a" * 60 + "b"}, total=1, patterns=[r"(a|aa)+$"])
    page = await content.words("v", 1, None)
    assert page.chunks[0].skip_ranges == []
    assert await content.chunk_spoken_text("0") == page.chunks[0].display_text


@pytest.mark.asyncio
async def test_rights_withdrawn_during_read_are_not_returned():
    content, repo = reader()
    withdrawn = ContentRight(volume="v", work_title="원문", status="withdrawn", scope_full_text=True)
    repo.right_for.side_effect = [repo.right_for.return_value, withdrawn]
    with pytest.raises(HTTPException) as caught:
        await content.words("v", 8, None)
    assert caught.value.status_code == 404
    assert repo.right_for.await_count == 2  # Qdrant 를 읽은 뒤의 두 번째 확인이 막는다


@pytest.mark.asyncio
@pytest.mark.parametrize("repository", [JourneyRepository, LibraryRepository])
async def test_right_for_sees_withdrawal_from_another_session(tmp_path, repository):
    """이미 읽은 행이 세션에 남아 있어도 다른 요청이 철회한 권리를 다시 읽는다."""
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path}/rights.db")
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[SQLModel.metadata.tables["content_rights"]])
    async with (
        AsyncSession(engine, expire_on_commit=False) as reading,
        AsyncSession(engine, expire_on_commit=False) as admin,
    ):
        admin.add(ContentRight(volume="v", work_title="원문", status="allowed", scope_full_text=True))
        await admin.commit()
        repo = repository(reading)
        before = await repo.right_for("v")  # 변수로 쥐어 세션에 남긴다
        assert before is not None and before.allows_full_text
        await reading.commit()

        await admin.execute(update(ContentRight).values(status="withdrawn"))
        await admin.commit()

        after = await repo.right_for("v")
        assert after is not None and not after.allows_full_text
        assert await repo.right_for("other") is None
    await engine.dispose()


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
