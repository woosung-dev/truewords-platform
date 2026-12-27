"""훈독 관리자 업로드 그림 검증. AI 훈독·서고 표지·배경음 그림이 같은 기준을 쓴다."""

from io import BytesIO

from app.core.errors import DomainError, InvalidError

MAX_IMAGE_BYTES = 10 * 1024 * 1024
IMAGE_TYPES = {
    "PNG": ("image/png", "png"),
    "JPEG": ("image/jpeg", "jpg"),
    "WEBP": ("image/webp", "webp"),
}


MAX_JPEG_SCANS = 30  # 보통 progressive 사진은 10스캔 안팎


def reject_many_scans(blob: bytes) -> None:
    """스캔이 지나치게 많은 JPEG 를 디코드 전에 거른다 — 52KB 파일 하나가 CPU 를 10초 넘게 썼다.

    압축 데이터의 0xFF 뒤에는 0x00·RST 만 오므로 FFDA 는 스캔 시작(SOS)이다. 브라우저 canvas 로 만든 사진을 받는
    사용자 라우트에서만 쓴다(관리자 원본 파일에는 우연히 같은 바이트가 든 부가 데이터가 있을 수 있다).
    """
    if blob.count(b"\xff\xda") > MAX_JPEG_SCANS:
        raise ValueError("JPEG 스캔 수 초과")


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
        raise InvalidError("손상되지 않은 PNG·JPEG·WebP 그림(3,600만 화소 이하)을 올려 주세요") from None
    mime, extension = IMAGE_TYPES[image_format]
    return mime, extension, width, height
