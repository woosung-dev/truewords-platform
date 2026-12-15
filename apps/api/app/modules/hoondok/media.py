"""훈독 관리자 업로드 그림 검증. AI 훈독·서고 표지·배경음 그림이 같은 기준을 쓴다."""

from io import BytesIO

from app.core.errors import DomainError, InvalidError

MAX_IMAGE_BYTES = 10 * 1024 * 1024
IMAGE_TYPES = {
    "PNG": ("image/png", "png"),
    "JPEG": ("image/jpeg", "jpg"),
    "WEBP": ("image/webp", "webp"),
}


def read_image(blob: bytes) -> tuple[str, str, int, int]:
    """(mime, 확장자, 가로, 세로). 요약 이미지와 같은 기준 — PNG·JPEG·WebP, 10MB, 3,600만 화소."""
    if len(blob) > MAX_IMAGE_BYTES:
        raise DomainError(status_code=413, detail="그림은 10MB 이하로 올려 주세요")
    from PIL import Image, UnidentifiedImageError

    try:
        with Image.open(BytesIO(blob)) as image:
            if image.format not in IMAGE_TYPES:
                raise ValueError("지원하지 않는 이미지 형식")
            if image.width * image.height > 36_000_000:
                raise ValueError("이미지 해상도 초과")
            image_format, width, height = image.format, image.width, image.height
            image.verify()
        with Image.open(BytesIO(blob)) as image:
            image.load()
    except (
        UnidentifiedImageError,
        OSError,
        ValueError,
        SyntaxError,
        Image.DecompressionBombError,
    ):
        raise InvalidError(
            "손상되지 않은 PNG·JPEG·WebP 그림(3,600만 화소 이하)을 올려 주세요"
        ) from None
    mime, extension = IMAGE_TYPES[image_format]
    return mime, extension, width, height
