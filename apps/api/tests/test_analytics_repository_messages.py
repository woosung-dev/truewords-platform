"""AnalyticsRepository 의 메시지별 출처·피드백 매핑을 가짜 세션으로 확인한다."""

import uuid
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any, cast
from unittest.mock import MagicMock

import pytest
from sqlmodel.ext.asyncio.session import AsyncSession

from app.modules.admin.analytics_repository import AnalyticsRepository

_AT = datetime(2026, 12, 1, tzinfo=UTC)
_WITH_DETAIL = uuid.uuid4()
_WITHOUT_DETAIL = uuid.uuid4()

_CITATION = {
    "source": "A",
    "volume": "천성경",
    "chapter": "1장",
    "text_snippet": "본문",
    "relevance_score": 0.5,
}
_FEEDBACK = {"feedback_type": "HELPFUL", "comment": "좋아요", "created_at": _AT}


class FakeSession:
    """SQL 이 읽는 테이블 이름으로 준비된 행을 돌려준다. 먼저 적힌 이름이 우선한다."""

    def __init__(self, rows_by_table: dict[str, list[SimpleNamespace]]) -> None:
        self.rows_by_table = rows_by_table
        self.ids_by_table: dict[str, Any] = {}

    async def connection(self) -> FakeSession:
        return self

    async def execute(self, statement: Any, params: dict[str, Any]) -> MagicMock:
        sql = str(statement)
        table = next(t for t in self.rows_by_table if t in sql)
        self.ids_by_table[table] = params.get("ids")
        rows = self.rows_by_table[table]
        result = MagicMock()
        result.all.return_value = rows
        result.one_or_none.return_value = rows[0] if rows else None
        result.scalar_one.return_value = 2
        return result


def _detail_rows() -> dict[str, list[SimpleNamespace]]:
    return {
        "FROM answer_citations": [
            SimpleNamespace(message_id=_WITH_DETAIL, rank_position=rank, **_CITATION) for rank in (1, 2)
        ],
        "FROM answer_feedback": [SimpleNamespace(message_id=_WITH_DETAIL, **_FEEDBACK)],
    }


def _assert_details(session: FakeSession, messages: list[dict]) -> None:
    ids = [_WITH_DETAIL, _WITHOUT_DETAIL]
    assert session.ids_by_table["FROM answer_citations"] == ids
    assert session.ids_by_table["FROM answer_feedback"] == ids
    assert messages[0]["citations"] == [{**_CITATION, "rank_position": 1}, {**_CITATION, "rank_position": 2}]
    assert messages[0]["feedback"] == _FEEDBACK
    # 출처·피드백이 없는 메시지
    assert messages[1]["citations"] == []
    assert messages[1]["feedback"] is None


@pytest.mark.asyncio
async def test_query_details_maps_citations_and_feedback() -> None:
    occurrences = [
        SimpleNamespace(
            search_event_id=uuid.uuid4(),
            assistant_message_id=message_id,
            session_id=uuid.uuid4(),
            chatbot_id=None,
            chatbot_name=None,
            participant_name=None,
            participant_category=None,
            rewritten_query=None,
            search_tier=0,
            total_results=1,
            latency_ms=10,
            applied_filters=None,
            answer_text="답변",
            answered_at=_AT,
        )
        for message_id in (_WITH_DETAIL, _WITHOUT_DETAIL)
    ]
    session = FakeSession({**_detail_rows(), "JOIN LATERAL": [], "FROM search_events": occurrences})

    result = await AnalyticsRepository(cast(AsyncSession, session)).get_query_details("질문")

    assert result["returned_count"] == 2
    _assert_details(session, result["occurrences"])


@pytest.mark.asyncio
async def test_session_detail_maps_citations_and_feedback() -> None:
    session_row = SimpleNamespace(
        id=uuid.uuid4(),
        chatbot_config_id=None,
        chatbot_name=None,
        started_at=_AT,
        ended_at=None,
        participant_name=None,
        participant_category=None,
    )
    messages = [
        SimpleNamespace(
            id=message_id,
            role="ASSISTANT",
            content="답변",
            created_at=_AT,
            resolved_answer_mode=None,
            persona_overridden=False,
        )
        for message_id in (_WITH_DETAIL, _WITHOUT_DETAIL)
    ]
    session = FakeSession(
        {**_detail_rows(), "FROM research_sessions": [session_row], "FROM session_messages": messages}
    )

    result = await AnalyticsRepository(cast(AsyncSession, session)).get_session_detail(session_row.id)

    assert result is not None
    _assert_details(session, result["messages"])
