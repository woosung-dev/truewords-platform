import base64
import binascii
import uuid
from datetime import datetime
from io import BytesIO
from typing import Literal

from fastapi import HTTPException
from PIL import Image
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool
from app.modules.admin.service import AdminService
from .repository import Inquiry, InquiryRepository


class InquiryInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    kind: Literal["question", "problem", "idea"]
    message: str = Field(min_length=1, max_length=1000)
    image: str | None = Field(default=None, max_length=1400000)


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
        image = (
            await run_in_threadpool(clean_image, data.image)
            if data.image is not None
            else None
        )
        row = Inquiry(kind=data.kind, message=data.message, image=image)
        receipt = InquiryReceipt(id=row.id)
        await self.repo.save(row)
        return receipt

    async def page(self, offset: int) -> InquiryPage:
        rows = await self.repo.page(offset)
        return InquiryPage(
            items=[
                InquirySummary(
                    id=k, kind=t, created_at=d, resolved=r, preview=m[:60], has_image=i
                )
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
