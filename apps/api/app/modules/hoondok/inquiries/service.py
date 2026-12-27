import base64
import binascii
import logging
import uuid
from datetime import datetime
from io import BytesIO
from typing import Literal

from fastapi import HTTPException
from PIL import Image
from pydantic import BaseModel, ConfigDict, Field, model_validator
from starlette.concurrency import run_in_threadpool

from app.modules.admin.service import AdminService
from app.modules.hoondok.media import reject_many_scans

from .repository import Inquiry, InquiryRepository

logger = logging.getLogger(__name__)

# 익명 문의 사진 전체의 상한. 매일 덤프에 그대로 실려 14일치로 불어나므로 디스크보다 훨씬 작게 둔다.
# 차면 사진만 거절한다 — 처리한 문의를 관리자가 지우면 다시 받는다.
MAX_STORED_PHOTO_BYTES = 100 * 1024 * 1024
PHOTO_REFUSED = "지금은 사진을 받을 수 없어요. 사진을 빼고 보내 주세요."


class InquiryInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    kind: Literal["question", "problem", "idea"]
    message: str = Field(min_length=1, max_length=1000)
    image: str | None = Field(default=None, max_length=1400000)

    @model_validator(mode="before")
    @classmethod
    def refuse_extra_keys_at_once(cls, data: object) -> object:
        """모르는 키마다 오류를 만들면 본문 하나가 워커를 수백 ms 멈춘다 — 개수만 보고 끝낸다."""
        if isinstance(data, dict) and len(data) > len(cls.model_fields):
            raise ValueError("모르는 항목이 있어요.")
        return data


class InquiryReceipt(BaseModel):
    id: uuid.UUID


class InquirySummary(InquiryReceipt):
    kind: str
    created_at: datetime
    preview: str
    resolved: bool
    has_image: bool


class InquiryPage(BaseModel):
    items: list[InquirySummary]
    more: bool


class InquiryDetail(InquiryReceipt):
    message: str
    image: str | None
    resolved: bool


class InquiryUpdate(BaseModel):
    resolved: bool


def clean_image(value: str) -> bytes:
    # JPEG만 재인코딩해 메타데이터와 원본에 덧붙은 내용을 제거한다.
    try:
        raw = base64.b64decode(value, validate=True)
        reject_many_scans(raw)
        with Image.open(BytesIO(raw), formats=["JPEG"]) as image:
            if max(image.size) > 2400:
                raise ValueError
            out = BytesIO()
            image.convert("RGB").save(out, format="JPEG", quality=88)
            if out.tell() > 1500000:
                raise ValueError
            return out.getvalue()
    except (ValueError, binascii.Error, OSError, Image.DecompressionBombError) as exc:
        raise HTTPException(422, "첨부한 사진을 확인해 주세요.") from exc


class InquiryService:
    def __init__(self, repo: InquiryRepository):
        self.repo = repo

    async def submit(self, data: InquiryInput) -> InquiryReceipt:
        image = None
        if data.image is not None:
            image = await run_in_threadpool(clean_image, data.image)
            if await self.repo.stored_photo_bytes() >= MAX_STORED_PHOTO_BYTES:
                logger.error("문의 사진 보관 한도에 닿아 사진을 거절했다 — 처리한 문의를 지워야 다시 받는다")
                raise HTTPException(503, PHOTO_REFUSED)
        row = Inquiry(kind=data.kind, message=data.message, image=image)
        receipt = InquiryReceipt(id=row.id)
        await self.repo.save(row)
        return receipt

    async def page(self, offset: int) -> InquiryPage:
        rows = await self.repo.page(offset)
        return InquiryPage(
            items=[
                InquirySummary(id=k, kind=t, created_at=d, resolved=r, preview=m[:60], has_image=i)
                for k, t, d, r, m, i in rows[:20]
            ],
            more=len(rows) > 20,
        )

    async def require(self, key: uuid.UUID) -> Inquiry:
        row = await self.repo.get(key)
        if row is None:
            raise HTTPException(404, "문의를 찾을 수 없습니다.")
        return row

    async def detail(self, key: uuid.UUID) -> InquiryDetail:
        row = await self.require(key)
        return InquiryDetail(
            id=row.id,
            message=row.message,
            image=base64.b64encode(row.image).decode("ascii") if row.image else None,
            resolved=row.resolved,
        )

    async def change(
        self,
        key: uuid.UUID,
        update: InquiryUpdate | None,
        admin_id: uuid.UUID,
        audit: AdminService,
    ) -> None:
        row = await self.require(key)
        await audit.log_audit(
            admin_user_id=admin_id,
            action="inquiry.delete" if update is None else "inquiry.update",
            target_table="hoondok_inquiries",
            target_id=key,
            changes=update.model_dump() if update else {},
            commit=False,
        )
        if update is None:
            await self.repo.remove(row)
        else:
            row.resolved = update.resolved
            await self.repo.save(row)
