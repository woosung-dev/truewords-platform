"""답변 용어 치환 규칙 — 관리자 CRUD·중복 409·감사 기록·챗봇별 적용 범위."""

import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.core.config import settings
from app.main import app
from app.modules.admin import answer_term_models  # noqa: F401 — 테이블 등록
from app.modules.admin.answer_term_dependencies import get_answer_term_rule_service
from app.modules.admin.answer_term_repository import AnswerTermRuleRepository
from app.modules.admin.answer_term_service import AnswerTermRuleService
from app.modules.admin.dependencies import get_admin_service, get_current_admin
from app.modules.admin.models import AdminAuditLog
from app.modules.admin.repository import AdminRepository
from app.modules.admin.service import AdminService
from app.modules.safety.term_substitution import TermRule

XHR = {"X-Requested-With": "XMLHttpRequest"}
URL = "/admin/answer-term-rules"


@pytest.fixture
async def ctx():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    async with engine.begin() as conn:
        await conn.run_sync(
            SQLModel.metadata.create_all,
            tables=[SQLModel.metadata.tables[name] for name in ("answer_term_rules", "admin_audit_logs")],
        )
    session = AsyncSession(engine, expire_on_commit=False)
    service = AnswerTermRuleService(AnswerTermRuleRepository(session))
    app.dependency_overrides[get_answer_term_rule_service] = lambda: service
    app.dependency_overrides[get_admin_service] = lambda: AdminService(AdminRepository(session))
    app.dependency_overrides[get_current_admin] = lambda: {
        "user_id": uuid.uuid4(),
        "email": settings.demo_admin_email,
    }
    client = TestClient(app)
    client.session = session  # type: ignore[attr-defined]
    client.service = service  # type: ignore[attr-defined]
    try:
        yield client
    finally:
        for provider in (get_answer_term_rule_service, get_admin_service, get_current_admin):
            app.dependency_overrides.pop(provider, None)
        await session.close()
        await engine.dispose()


def create(client: TestClient, **body):
    return client.post(URL, json={"source_term": "아멘", "target_term": "아주", **body}, headers=XHR)


async def test_crud_and_audit(ctx: TestClient):
    made = create(ctx, chatbot_ids=["malssum_priority"])
    assert made.status_code == 201
    rule = made.json()
    assert rule["chatbot_ids"] == ["malssum_priority"] and rule["enabled"] is True

    updated = ctx.put(
        f"{URL}/{rule['id']}",
        json={"source_term": " 아멘 ", "target_term": "아주", "enabled": False, "chatbot_ids": None},
        headers=XHR,
    )
    assert updated.status_code == 200
    assert updated.json()["source_term"] == "아멘" and updated.json()["enabled"] is False

    assert [r["id"] for r in ctx.get(URL).json()] == [rule["id"]]
    assert ctx.delete(f"{URL}/{rule['id']}", headers=XHR).status_code == 204
    assert ctx.get(URL).json() == []

    audit = (await ctx.session.execute(select(AdminAuditLog))).scalars().all()  # type: ignore[attr-defined]
    assert [a.action for a in audit] == [
        "answer_term_rule.create",
        "answer_term_rule.update",
        "answer_term_rule.delete",
    ]


async def test_duplicate_source_is_409(ctx: TestClient):
    first = create(ctx).json()
    assert create(ctx).status_code == 409

    other = create(ctx, source_term="하나님", target_term="하늘 부모님").json()
    renamed = ctx.put(f"{URL}/{other['id']}", json={"source_term": "아멘", "target_term": "x"}, headers=XHR)
    assert renamed.status_code == 409
    # 자기 자신으로 저장하는 것은 중복이 아니다
    same = ctx.put(f"{URL}/{first['id']}", json={"source_term": "아멘", "target_term": "아주"}, headers=XHR)
    assert same.status_code == 200


@pytest.mark.parametrize(
    "body",
    [
        {"source_term": "   ", "target_term": "아주"},
        {"source_term": "아멘", "target_term": "아주", "chatbot_ids": []},
    ],
)
async def test_rejects_blank_term_and_empty_bot_list(ctx: TestClient, body: dict):
    assert ctx.post(URL, json=body, headers=XHR).status_code == 422


async def test_missing_rule_is_404(ctx: TestClient):
    missing = f"{URL}/{uuid.uuid4()}"
    assert ctx.put(missing, json={"source_term": "a", "target_term": "b"}, headers=XHR).status_code == 404
    assert ctx.delete(missing, headers=XHR).status_code == 404


async def test_rules_for_filters_by_bot_and_enabled(ctx: TestClient):
    create(ctx)  # 모든 챗봇
    create(ctx, source_term="하나님", target_term="하늘 부모님", chatbot_ids=["all"])
    create(ctx, source_term="꺼짐", target_term="x", enabled=False)
    service: AnswerTermRuleService = ctx.service  # type: ignore[attr-defined]

    assert set(await service.rules_for("all")) == {TermRule("아멘", "아주"), TermRule("하나님", "하늘 부모님")}
    assert await service.rules_for("malssum_priority") == [TermRule("아멘", "아주")]
    # 챗봇을 모르면 '모든 챗봇' 규칙만
    assert await service.rules_for(None) == [TermRule("아멘", "아주")]
