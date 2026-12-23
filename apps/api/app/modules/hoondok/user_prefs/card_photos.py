"""개인 바탕은 카드용 JPEG로 다시 인코딩한다. 위치 정보와 원본은 저장하지 않는다."""

import base64
import io
import uuid

from fastapi import HTTPException
from PIL import Image
from pydantic import BaseModel, Field

from app.modules.hoondok.media import reject_many_scans
from app.modules.hoondok.user_prefs_models import CardPhotoRow


class CardPhotoInput(BaseModel):
    owner: uuid.UUID
    jpeg: str = Field(repr=False)


class CardPhoto(BaseModel):
    id: uuid.UUID
    jpeg: str = Field(repr=False)

    @classmethod
    def from_row(cls, row: CardPhotoRow) -> "CardPhoto":
        return cls(id=row.id, jpeg=base64.b64encode(row.jpeg).decode("ascii"))


def clean_photo(data: str) -> bytes:
    if len(data) > 960000:
        raise HTTPException(413, "사진 용량이 너무 큽니다.")
    try:
        raw = base64.b64decode(data, validate=True)
        reject_many_scans(raw)
        with Image.open(io.BytesIO(raw), formats=["JPEG"]) as image:
            if max(image.size) > 1920:
                raise ValueError
            out = io.BytesIO()
            clean = image.convert("RGB")
            clean.info.clear()
            clean.save(out, "JPEG", quality=86)
            return out.getvalue()
    except ValueError, OSError, Image.DecompressionBombError:
        raise HTTPException(422, "사진을 읽지 못했습니다.") from None
