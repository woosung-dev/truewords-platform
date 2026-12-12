"""훈독 배경음 프로토타입 시드 — 로컬·시연 전용 (ENT-HD-025).

scripts/assets/hoondok-bgm/ 의 자작(CC0) 음원·그림 4곡을 `hoondok_bgm_tracks` 와 미디어 폴더
(HOONDOK_BGM_MEDIA_DIR)에 넣는다. 같은 제목이 이미 있으면 건너뛴다(멱등). `--execute` 가 없으면 dry-run 이다.
운영 투입은 관리자 화면(API-HD-085)에서 한다 — 감사 기록이 남는다.

사용:
  uv run python scripts/seed_hoondok_bgm.py             # dry-run
  uv run python scripts/seed_hoondok_bgm.py --execute
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.common.database import async_session_factory  # noqa: E402
from app.modules.hoondok.bgm.bgm_repository import BgmRepository  # noqa: E402
from app.modules.hoondok.bgm.bgm_service import BgmService, read_audio  # noqa: E402
from app.modules.hoondok.bgm_models import BgmTrack  # noqa: E402
from app.modules.hoondok.content_admin.ai_daily_service import read_image  # noqa: E402

ASSETS = BACKEND_DIR / "scripts" / "assets" / "hoondok-bgm"
TRACKS = [
    ("quiet-river", "고요한 강가", "낮게 흐르는 물소리 위로 느린 화음이 이어져요"),
    ("dawn-forest", "새벽 기도의 숲", "새벽 바람과 맑은 화음 — 마음을 고요히 여는 시간"),
    ("starlight", "말씀 위의 별빛", "오르골처럼 맑은 소리가 별처럼 떨어져요"),
    ("peaceful-field", "평화의 들판", "넓게 퍼지는 따뜻한 화음 — 가장 잔잔한 곡"),
]


async def run(execute: bool) -> int:
    async with async_session_factory() as session:
        repo = BgmRepository(session)
        service = BgmService(repo)
        existing = {t.title for t in await repo.list(active_only=False)}
        for slug, title, description in TRACKS:
            if title in existing:
                print(f"건너뜀(이미 있음): {title}")
                continue
            image = (ASSETS / f"{slug}.jpg").read_bytes()
            audio = (ASSETS / f"{slug}.mp3").read_bytes()
            image_mime, image_ext, _, _ = read_image(image)
            audio_mime, audio_ext = read_audio(audio)
            if not execute:
                print(f"추가 예정: {title} ({len(audio) // 1024}KB)")
                continue
            track = BgmTrack(
                title=title,
                description=description,
                image_filename=service._write(image, image_ext),  # noqa: SLF001 — 같은 저장 규칙을 쓴다
                image_mime=image_mime,
                audio_filename=service._write(audio, audio_ext),  # noqa: SLF001
                audio_mime=audio_mime,
                audio_bytes=len(audio),
                position=await repo.next_position(),
            )
            await repo.save(track)
            await session.commit()
            print(f"추가: {title}")
    if not execute:
        print("dry-run — --execute 로 실제로 넣는다")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--execute", action="store_true")
    return asyncio.run(run(parser.parse_args().execute))


if __name__ == "__main__":
    sys.exit(main())
