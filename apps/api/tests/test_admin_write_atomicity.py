"""관리자 SQL 변경과 감사 기록은 PostgreSQL의 같은 트랜잭션에서 확정한다."""

import os
import time
import traceback
import uuid
from unittest.mock import AsyncMock

import pytest
from sqlalchemy import event, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlmodel import SQLModel, col, select
from sqlmodel.ext.asyncio.session import AsyncSession
from testcontainers.core.container import DockerContainer

import app.main  # noqa: F401 — 모든 FK 모델 등록
from app.core.common.database import drop_values_from_error
from app.core.common.database import engine as app_engine
from app.modules.admin.models import AdminAuditLog, AdminUser
from app.modules.admin.repository import AdminRepository
from app.modules.admin.service import AdminService
from app.modules.chatbot.models import ChatbotConfig
from app.modules.chatbot.repository import ChatbotRepository
from app.modules.chatbot.schemas import ChatbotConfigCreate, ChatbotConfigUpdate
from app.modules.chatbot.service import ChatbotService
from app.modules.hoondok.cards.cards_repository import CardRepository
from app.modules.hoondok.cards.cards_schemas import CardAdminCreate, CardAdminUpdate
from app.modules.hoondok.cards.cards_service import CardAdminService
from app.modules.hoondok.models import (
    ContentRight,
    WordCard,
)
from app.modules.hoondok.practice.repository import JeongseongRepository
from app.modules.hoondok.reading.journey_repository import JourneyRepository
from app.modules.hoondok.reading.journey_schemas import ContentRightInput
from app.modules.hoondok.reading.journey_service import JourneyService
from app.modules.hoondok.reading.library_repository import LibraryRepository
from app.modules.hoondok.reading.library_schemas import BulkRightsInput
from app.modules.hoondok.reading.library_service import LibraryService


@pytest.fixture(scope="module")
def postgres_url():
    supplied = os.environ.get("AUDIT_TEST_DATABASE_URL")
    if supplied:
        assert supplied.startswith("postgresql+asyncpg://")
        yield supplied
        return
    # 운영 DB 대신 테스트 전용 임시 컨테이너를 사용한다. 외부 볼륨은 연결하지 않는다.
    with (
        DockerContainer("postgres:17-alpine")
        .with_env("POSTGRES_USER", "audit")
        .with_env("POSTGRES_PASSWORD", "local-test")
        .with_env("POSTGRES_DB", "audit")
        .with_exposed_ports(5432) as container
    ):
        for _ in range(100):
            if container.exec("pg_isready -h 127.0.0.1 -U audit -d audit")[0] == 0:
                break
            time.sleep(0.1)
        else:
            pytest.fail("테스트 PostgreSQL 준비 시간 초과")
        yield f"postgresql+asyncpg://audit:local-test@{container.get_container_host_ip()}:{container.get_exposed_port(5432)}/audit"


@pytest.fixture
async def database(postgres_url):
    schema = f"audit_{uuid.uuid4().hex}"
    bootstrap = create_async_engine(postgres_url)
    async with bootstrap.begin() as conn:
        await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    engine = create_async_engine(postgres_url, connect_args={"server_settings": {"search_path": schema}})
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all)
    factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    try:
        yield factory
    finally:
        await engine.dispose()
        # 이 fixture가 새로 만든 고유 스키마만 정리한다.
        async with bootstrap.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        await bootstrap.dispose()


async def prepare(session, case, audit, actor):
    """준비 데이터는 먼저 확정하고, 실제 감사 포함 쓰기 interface를 반환한다."""
    if case.startswith("right"):
        service = JourneyService(JourneyRepository(session), AsyncMock(), JeongseongRepository(session))
        data = ContentRightInput(
            volume="v",
            work_title="원문",
            status="allowed",
            scope_full_text=True,
            book_series="father_anthology",
        )
        if case == "right-create":
            return lambda: service.save_right_with_audit(data, audit, actor), ContentRight
        row = await service.save_right(data)
        if case == "right-bulk":
            library = LibraryService(LibraryRepository(session), AsyncMock())
            patch = BulkRightsInput(
                book_series="father_anthology",
                status="withdrawn",
                scope_search=False,
                scope_full_text=False,
                scope_jeongseong=False,
            )
            return lambda: library.bulk_update_with_audit(patch, audit, actor), ContentRight
        patch = data.model_copy(update={"work_title": "변경"})
        return lambda: service.save_right_with_audit(patch, audit, actor, row.id), ContentRight
    if case.startswith("card"):
        service = CardAdminService(CardRepository(session))
        data = CardAdminCreate(
            text="본문",
            volume="v",
            chunk_id="1",
            chunk_index=0,
            work_title="원문",
            source_label="출처",
        )
        if case == "card-create":
            return lambda: service.create_with_audit(data, audit, actor), WordCard
        row = await service.create(data)
        return lambda: service.update_with_audit(row.id, CardAdminUpdate(status="retired"), audit, actor), WordCard
    if case.startswith("admin-user"):
        from app.modules.admin.schemas import CreateAdminRequest

        if case == "admin-user-create":
            data = CreateAdminRequest(email="new@example.com", password="local-test")
            return lambda: audit.create_admin_with_audit(data, actor), AdminUser
        target = AdminUser(email="trial@example.com", hashed_password="test")
        session.add(target)
        await session.commit()
        return lambda: audit.set_admin_active_with_audit(target.id, False, actor), AdminUser
    service = ChatbotService(ChatbotRepository(session))
    data = ChatbotConfigCreate(chatbot_id="test", display_name="시연")
    if case == "chatbot-create":
        return lambda: service.create_with_audit(data, audit, actor), ChatbotConfig
    row = await service.create(data)
    return lambda: service.update_with_audit(
        row.id, ChatbotConfigUpdate(display_name="변경"), audit, actor
    ), ChatbotConfig


CASES = [
    "right-create",
    "right-update",
    "right-bulk",
    "card-create",
    "card-update",
    "chatbot-create",
    "chatbot-update",
    "admin-user-create",
    "admin-user-update",
]


@pytest.mark.parametrize("case", CASES)
@pytest.mark.parametrize("failure", [None, "insert", "commit"])
async def test_admin_write_and_audit_commit_together(database, case, failure, monkeypatch):
    async with database() as session:
        actor = AdminUser(email="actor@example.com", hashed_password="test")
        session.add(actor)
        await session.commit()
        repo = AdminRepository(session)
        audit = AdminService(repo)
        operation, model = await prepare(session, case, audit, actor.id)
        before = [row.model_dump() for row in (await session.exec(select(model).order_by(col(model.id))))]
        if failure:
            monkeypatch.setattr(
                repo,
                "create_audit_log" if failure == "insert" else "commit",
                AsyncMock(side_effect=RuntimeError("audit failure")),
            )
            with pytest.raises(RuntimeError, match="audit failure"):
                await operation()
        else:
            await operation()
    # 같은 identity map을 보지 않고 새 연결에서 확정된 결과를 확인한다.
    async with database() as fresh:
        after = [row.model_dump() for row in (await fresh.exec(select(model).order_by(col(model.id))))]
        logs = list(await fresh.exec(select(AdminAuditLog)))
        if failure:
            assert after == before
            assert logs == []
        else:
            assert after != before
            assert len(logs) == 1
            assert logs[0].admin_user_id == actor.id


@pytest.mark.parametrize("case", ["right-create", "chatbot-create"])
async def test_failed_mutation_does_not_add_audit(database, case, monkeypatch):
    from fastapi import HTTPException

    async with database() as session:
        actor = AdminUser(email="actor@example.com", hashed_password="test")
        session.add(actor)
        await session.commit()
        audit = AdminService(AdminRepository(session))
        operation, model = await prepare(session, case, audit, actor.id)
        await operation()
        log = AsyncMock(wraps=audit.log_audit)
        monkeypatch.setattr(audit, "log_audit", log)
        with pytest.raises(HTTPException) as caught:
            await operation()
        assert caught.value.status_code == 409
        log.assert_not_awaited()
    async with database() as fresh:
        assert len(list(await fresh.exec(select(model)))) == 1
        assert len(list(await fresh.exec(select(AdminAuditLog)))) == 1


async def test_database_errors_do_not_carry_member_text(postgres_url):
    """실패한 문장의 예외를 로그처럼 원인까지 펼쳐도 회원이 쓴 글은 없고, 어떤 제약에 걸렸는지는 남는다."""
    engine = create_async_engine(postgres_url, hide_parameters=True)
    event.listen(engine.sync_engine, "handle_error", drop_values_from_error)
    logged: list[str] = []
    reported: list[str] = []
    try:
        for value in ("비밀 기도", "비밀 기도 \ud83d"):  # 겹친 값(DETAIL) · 저장할 수 없는 글자(DataError)
            with pytest.raises(DBAPIError) as caught:
                async with engine.begin() as conn:
                    await conn.execute(text("CREATE TEMP TABLE probe (word text CONSTRAINT uq_probe_word UNIQUE)"))
                    for _ in range(2):
                        await conn.execute(text("INSERT INTO probe VALUES (:word)"), {"word": value})
            logged.append("".join(traceback.format_exception(caught.value)))
            reported.append(str(caught.value))  # 적재 실패 사유처럼 예외를 글로 바꿔 쓰는 곳이 있다
            error: BaseException | None = caught.value
            while error is not None:  # Sentry 는 글 대신 message·detail 속성을 먼저 읽는다
                reported += [str(getattr(error, name, None)) for name in ("message", "detail")]
                error = error.__cause__
    finally:
        await engine.dispose()
    assert "uq_probe_word" in logged[0] and "UniqueViolationError" in logged[0]
    assert "DataError" in logged[1]
    assert not any("비밀 기도" in entry for entry in logged + reported)
    assert event.contains(app_engine.sync_engine, "handle_error", drop_values_from_error)
