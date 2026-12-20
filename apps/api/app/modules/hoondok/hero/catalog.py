"""첫 설치 때 적용되는 분기별 다섯 장면. 장면마다 같은 구도의 빛 네 장을 쓴다."""

from pathlib import Path
from typing import Literal

Slot = Literal["dawn", "day", "dusk", "night"]
SLOTS: tuple[Slot, ...] = ("dawn", "day", "dusk", "night")
ART = Path(__file__).parent / "art"
SCENES = (
    (
        ("1A", "새를 위해 판 물자리"),
        ("2D", "울타리 사이의 개나리"),
        ("B4", "진달래 피는 언덕"),
        ("4B", "우리 손으로 넘기는 한 장"),
        ("window", "책을 둔 창가"),
    ),
    (
        ("1E", "하굣길의 강아지"),
        ("stream", "안주의 시냇가"),
        ("C1", "작은 선착장"),
        ("4G", "엄마 쪽으로 기운 우산"),
        ("3D", "물길 위의 징검돌"),
    ),
    (
        ("1C", "밤나무 위의 마을"),
        ("2E", "나무 아래 독서"),
        ("B7", "두 갈래 길"),
        ("4B2", "이번 장은 제가 넘길게요"),
        ("yard", "감나무 마당"),
    ),
    (
        ("1B", "아버지 등에 업힌 귀갓길"),
        ("2C", "툇마루의 옥수수 바구니"),
        ("C8", "나란히 바라보는 호수"),
        ("4E", "가족이 돌아오는 집"),
        ("4A", "우리 집 창가"),
    ),
)
BUNDLED: dict[str, tuple[str, str, str, Slot]] = {
    f"{code}-{slot}": (f"{week}주", f"{title} · {label}", title, slot)
    for scenes in SCENES
    for week, (code, title) in enumerate(scenes, 1)
    for slot, label in zip(SLOTS, ("새벽", "낮", "저녁", "밤"), strict=True)
}
