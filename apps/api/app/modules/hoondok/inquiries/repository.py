import uuid
from datetime import datetime

from sqlalchemy import Column, DateTime, LargeBinary, Text, func
from sqlalchemy import select as sa_select
from sqlmodel import Field, SQLModel, col, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.core.common.clock import utcnow


class Inquiry(SQLModel, table=True):
    """사용자가 제출한 글과 첨부만 보관한다. 계정·세션·검색어를 자동으로 붙이지 않는다."""

    __tablename__ = "hoondok_inquiries"  # pyright: ignore[reportAssignmentType]
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    created_at: datetime = Field(
        default_factory=utcnow,
        sa_column=Column(DateTime(timezone=True), nullable=False, index=True),
    )
    kind: str = Field(max_length=16)
    message: str = Field(sa_column=Column(Text, nullable=False))
    image: bytes | None = Field(default=None, sa_column=Column(LargeBinary, nullable=True))
    resolved: bool = False


class InquiryRepository:
    def __init__(self, session: AsyncSession):
        self.session = session

    async def stored_photo_bytes(self) -> int:
        """보관 중인 문의 사진의 총 크기. 사진을 푸는 동안 커넥션을 쥐지 않게 읽고 바로 돌려준다."""
        total = await self.session.scalar(select(func.sum(func.length(col(Inquiry.image)))))
        await self.session.commit()
        return total or 0

    async def save(self, row: Inquiry) -> None:
        self.session.add(row)
        await self.session.commit()

    async def remove(self, row: Inquiry) -> None:
        await self.session.delete(row)
        await self.session.commit()

    async def get(self, key: uuid.UUID) -> Inquiry | None:
        return await self.session.get(Inquiry, key)

    async def page(self, offset: int):
        # 컬럼 5개부터는 SQLModel select 에 타입이 없어 SQLAlchemy select 를 커넥션으로 실행한다
        query = (
            sa_select(
                col(Inquiry.id),
                col(Inquiry.kind),
                col(Inquiry.created_at),
                col(Inquiry.resolved),
                col(Inquiry.message),
                col(Inquiry.image).is_not(None),
            )
            .order_by(col(Inquiry.created_at).desc(), col(Inquiry.id).desc())
            .offset(offset)
            .limit(21)
        )
        return (await (await self.session.connection()).execute(query)).all()
