"""훈독 배경음 (API-HD-083~086).

공개 범위는 `is_active` 곡뿐이다. 그림은 AI 훈독 그림과 같은 검사(PNG·JPEG·WebP, 10MB)를 쓰고, 음원은 앞 바이트로
MP3·M4A(AAC)·OGG·WAV 만 받는다(20MB). 파일 이름은 올릴 때마다 새 uuid 라 주소가 바뀌고 브라우저 캐시를 오래 둬도 된다.
쓰기는 파일을 먼저 쓰고 레코드 flush 뒤 감사 기록이 커밋한다. 실패하면 새 파일을 지운다. 바꾼·지운 옛 파일은 커밋 뒤 지운다.
"""

import uuid
from pathlib import Path

from app.core.common.clock import utcnow
from app.core.config import settings
from app.core.errors import DomainError, InvalidError, NotFoundError
from app.modules.admin.service import AdminService
from app.modules.hoondok.bgm.bgm_repository import BgmRepository
from app.modules.hoondok.bgm.bgm_schemas import (
    BgmTrackAdmin,
    BgmTrackAdminListResponse,
    BgmTrackListResponse,
    BgmTrackPublic,
    BgmTrackUpdate,
)
from app.modules.hoondok.bgm_models import BgmTrack
from app.modules.hoondok.content_admin.ai_daily_service import read_image

MAX_AUDIO_BYTES = 20 * 1024 * 1024
NOT_FOUND = "배경음을 찾을 수 없어요"
TARGET_TABLE = "hoondok_bgm_tracks"


def read_audio(blob: bytes) -> tuple[str, str]:
    """(mime, 확장자). 확장자·Content-Type 은 믿지 않고 앞 바이트를 본다."""
    if len(blob) > MAX_AUDIO_BYTES:
        raise DomainError(status_code=413, detail="음원은 20MB 이하로 올려 주세요")
    head = blob[:16]
    if head.startswith(b"ID3") or (
        len(head) > 1 and head[0] == 0xFF and head[1] & 0xE0 == 0xE0
    ):
        return "audio/mpeg", "mp3"
    if head.startswith(b"OggS"):
        return "audio/ogg", "ogg"
    if head[4:8] == b"ftyp":
        return "audio/mp4", "m4a"
    if head.startswith(b"RIFF") and head[8:12] == b"WAVE":
        return "audio/wav", "wav"
    raise InvalidError("MP3·M4A·OGG·WAV 음원을 올려 주세요")


def file_url(track: BgmTrack, kind: str, admin: bool = False) -> str:
    prefix = "/admin" if admin else ""
    stem = Path(track.image_filename if kind == "image" else track.audio_filename).stem
    return f"/api/backend{prefix}/hoondok/bgm/tracks/{track.id}/{kind}?v={stem}"


def to_public(track: BgmTrack) -> BgmTrackPublic:
    return BgmTrackPublic(
        id=track.id,
        title=track.title,
        description=track.description,
        image_url=file_url(track, "image"),
        audio_url=file_url(track, "audio"),
    )


def to_admin(track: BgmTrack) -> BgmTrackAdmin:
    return BgmTrackAdmin(
        id=track.id,
        title=track.title,
        description=track.description,
        image_url=file_url(track, "image", admin=True),
        audio_url=file_url(track, "audio", admin=True),
        is_active=track.is_active,
        position=track.position,
        audio_mime=track.audio_mime,
        audio_bytes=track.audio_bytes,
        created_at=track.created_at,
        updated_at=track.updated_at,
    )


class BgmService:
    def __init__(
        self, repo: BgmRepository, media_dir: str | Path | None = None
    ) -> None:
        self.repo = repo
        self.media_dir = Path(media_dir or settings.hoondok_bgm_media_dir)

    # --- 공개 ---------------------------------------------------------------

    async def list_public(self) -> BgmTrackListResponse:
        return BgmTrackListResponse(
            items=[to_public(t) for t in await self.repo.list(active_only=True)]
        )

    async def file(
        self, track_id: uuid.UUID, kind: str, *, admin: bool = False
    ) -> tuple[Path, str]:
        """공개 요청은 켜진 곡의 파일만 준다."""
        track = await self.repo.get(track_id)
        if track is None or (not admin and not track.is_active):
            raise NotFoundError(NOT_FOUND)
        name, mime = (
            (track.image_filename, track.image_mime)
            if kind == "image"
            else (track.audio_filename, track.audio_mime)
        )
        path = self.media_dir / name
        if not path.is_file():
            raise NotFoundError(NOT_FOUND)
        return path, mime

    # --- 관리자 -------------------------------------------------------------

    async def list_admin(self) -> BgmTrackAdminListResponse:
        return BgmTrackAdminListResponse(
            items=[to_admin(t) for t in await self.repo.list(active_only=False)]
        )

    async def _get(self, track_id: uuid.UUID) -> BgmTrack:
        track = await self.repo.get(track_id)
        if track is None:
            raise NotFoundError(NOT_FOUND)
        return track

    def _write(self, blob: bytes, extension: str) -> str:
        self.media_dir.mkdir(parents=True, exist_ok=True)
        name = f"{uuid.uuid4()}.{extension}"
        (self.media_dir / name).write_bytes(blob)
        return name

    def _unlink(self, *names: str) -> None:
        for name in names:
            if name:
                (self.media_dir / name).unlink(missing_ok=True)

    async def create(
        self,
        title: str,
        description: str,
        is_active: bool,
        image: bytes,
        audio: bytes,
        audit: AdminService,
        actor: uuid.UUID,
    ) -> BgmTrackAdmin:
        title = title.strip()
        if not title or len(title) > 40:
            raise InvalidError("제목은 1~40자로 적어 주세요")
        description = description.strip()
        if len(description) > 120:
            raise InvalidError("설명은 120자 이하로 적어 주세요")
        image_mime, image_ext, _, _ = read_image(image)
        audio_mime, audio_ext = read_audio(audio)
        image_name = self._write(image, image_ext)
        audio_name = ""
        try:
            audio_name = self._write(audio, audio_ext)
            track = BgmTrack(
                title=title,
                description=description,
                image_filename=image_name,
                image_mime=image_mime,
                audio_filename=audio_name,
                audio_mime=audio_mime,
                audio_bytes=len(audio),
                is_active=is_active,
                position=await self.repo.next_position(),
            )
            await self.repo.save(track)
            await audit.log_audit(
                admin_user_id=actor,
                action="bgm_track.create",
                target_table=TARGET_TABLE,
                target_id=track.id,
                changes={
                    "title": title,
                    "is_active": is_active,
                    "audio_mime": audio_mime,
                },
            )
        except Exception:
            self._unlink(image_name, audio_name)
            raise
        return to_admin(track)

    async def update(
        self,
        track_id: uuid.UUID,
        data: BgmTrackUpdate,
        audit: AdminService,
        actor: uuid.UUID,
    ) -> BgmTrackAdmin:
        track = await self._get(track_id)
        changes = data.model_dump(exclude_unset=True, exclude_none=True)
        if "description" in changes:
            changes["description"] = changes["description"].strip()
        for key, value in changes.items():
            setattr(track, key, value)
        track.updated_at = utcnow()
        await self.repo.save(track)
        await audit.log_audit(
            admin_user_id=actor,
            action="bgm_track.update",
            target_table=TARGET_TABLE,
            target_id=track.id,
            changes=changes,
        )
        return to_admin(track)

    async def replace_file(
        self,
        track_id: uuid.UUID,
        kind: str,
        blob: bytes,
        audit: AdminService,
        actor: uuid.UUID,
    ) -> BgmTrackAdmin:
        """그림 또는 음원만 바꾼다. 새 파일 이름이라 주소의 v 도 바뀐다."""
        track = await self._get(track_id)
        if kind == "image":
            mime, ext, _, _ = read_image(blob)
        else:
            mime, ext = read_audio(blob)
        name = self._write(blob, ext)
        old = track.image_filename if kind == "image" else track.audio_filename
        try:
            if kind == "image":
                track.image_filename, track.image_mime = name, mime
            else:
                track.audio_filename, track.audio_mime, track.audio_bytes = (
                    name,
                    mime,
                    len(blob),
                )
            track.updated_at = utcnow()
            await self.repo.save(track)
            await audit.log_audit(
                admin_user_id=actor,
                action=f"bgm_track.{kind}_replace",
                target_table=TARGET_TABLE,
                target_id=track.id,
                changes={"mime": mime, "bytes": len(blob)},
            )
        except Exception:
            self._unlink(name)
            raise
        self._unlink(old)
        return to_admin(track)

    async def delete(
        self, track_id: uuid.UUID, audit: AdminService, actor: uuid.UUID
    ) -> None:
        track = await self._get(track_id)
        names = (track.image_filename, track.audio_filename)
        await self.repo.delete(track)
        await audit.log_audit(
            admin_user_id=actor,
            action="bgm_track.delete",
            target_table=TARGET_TABLE,
            target_id=track_id,
            changes={"title": track.title},
        )
        # 감사 기록이 커밋한 뒤 파일을 지운다 — 커밋이 실패하면 레코드와 파일이 함께 남는다.
        self._unlink(*names)
