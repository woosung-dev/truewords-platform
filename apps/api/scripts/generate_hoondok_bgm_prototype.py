"""훈독 배경음 프로토타입 음원·그림 만들기 — 로컬·시연 전용.

외부 음원·샘플을 쓰지 않고 사인파·필터 잡음·간단한 수식만으로 합성한다. 결과물은 저작권 문제가 없도록
이 스크립트가 처음부터 만든 것이며 CC0 로 둔다(scripts/assets/hoondok-bgm/README.md).

반복 재생(<audio loop>)에 끊김이 덜 느껴지도록 모든 소리를 "주기 T 로 감기는" 방식으로 만든다:
  - 화음·저음은 T 안에 정수 번 도는 주파수로 맞추고, 화음 바뀜도 T 를 주기로 돈다.
  - 잡음은 주파수 영역에서 모양을 잡아 역FFT 하므로 처음과 끝이 이어진다.
  - 떨어지는 음(오르골·물방울)은 끝을 넘는 꼬리를 앞쪽으로 감아 더한다.
MP3 인코더가 앞뒤에 넣는 아주 짧은 무음 때문에 이음새가 완전히 매끄럽지는 않다 — 이음새 부근 음량을 낮춰 둔다.

사용(ffmpeg 필요):
  uv run python scripts/generate_hoondok_bgm_prototype.py            # scripts/assets/hoondok-bgm/ 에 덮어쓴다
  uv run python scripts/generate_hoondok_bgm_prototype.py --out /tmp/bgm --seconds 48
"""

from __future__ import annotations

import argparse
import subprocess
import sys
import tempfile
import wave
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

SR = 44_100
OUT_DIR = Path(__file__).resolve().parent / "assets" / "hoondok-bgm"
A4 = 440.0


def midi(note: float) -> float:
    return A4 * 2 ** ((note - 69) / 12)


@dataclass
class Ctx:
    seconds: float
    rng: np.random.Generator

    @property
    def n(self) -> int:
        return int(SR * self.seconds)

    @property
    def t(self) -> np.ndarray:
        return np.arange(self.n) / SR

    def snap(self, freq: float) -> float:
        """T 안에 정수 번 도는 가장 가까운 주파수 — 반복 이음새에서 위상이 맞는다."""
        cycles = max(1, round(freq * self.seconds))
        return cycles / self.seconds


def tone(
    ctx: Ctx, freq: float, *, harmonics=(1.0, 0.35, 0.12), detune_cents=4.0
) -> np.ndarray:
    """부드러운 패드 한 음. 살짝 어긋난 두 겹으로 합창 느낌을 준다."""
    out = np.zeros(ctx.n)
    for side in (-1, 1):
        base = ctx.snap(freq * 2 ** (side * detune_cents / 1200))
        for k, amp in enumerate(harmonics, start=1):
            phase = ctx.rng.uniform(0, 2 * np.pi)
            out += amp * np.sin(2 * np.pi * ctx.snap(base * k) * ctx.t + phase)
    return out / (2 * sum(harmonics))


def chord_cycle(ctx: Ctx, chords: list[list[float]]) -> np.ndarray:
    """화음 여러 개를 T 동안 차례로 겹쳐 바꾼다. 창은 cos² 라 이웃 화음과 부드럽게 이어지고 T 를 주기로 돈다."""
    out = np.zeros(ctx.n)
    m = len(chords)
    for i, notes in enumerate(chords):
        center = (i + 0.5) / m
        phase = (ctx.t / ctx.seconds - center + 0.5) % 1.0 - 0.5  # -0.5..0.5, 감김
        window = np.clip(np.cos(np.pi * phase * m / 2), 0, None) ** 2
        layer = sum(tone(ctx, midi(nt)) for nt in notes) / len(notes)
        out += window * layer
    return out


def shaped_noise(ctx: Ctx, *, low: float, high: float, tilt: float) -> np.ndarray:
    """주기적인 잡음. 주파수 영역에서 [low, high] 띠와 기울기(tilt, 클수록 낮은 소리)를 준다."""
    freqs = np.fft.rfftfreq(ctx.n, 1 / SR)
    spectrum = ctx.rng.normal(size=freqs.size) + 1j * ctx.rng.normal(size=freqs.size)
    shape = (
        np.where((freqs > low) & (freqs < high), 1.0, 0.0)
        / np.maximum(freqs, 1.0) ** tilt
    )
    noise = np.fft.irfft(spectrum * shape, n=ctx.n)
    return noise / (np.abs(noise).max() + 1e-9)


def slow_lfo(ctx: Ctx, cycles: int, depth: float) -> np.ndarray:
    return (
        1
        - depth
        + depth
        * 0.5
        * (1 + np.sin(2 * np.pi * cycles * ctx.t / ctx.seconds + ctx.rng.uniform(0, 6)))
    )


def plucks(
    ctx: Ctx, notes: Sequence[float], count: int, *, decay: float, bright: float
) -> np.ndarray:
    """오르골·물방울 같은 떨어지는 음. 꼬리는 처음으로 감아 더한다."""
    out = np.zeros(ctx.n)
    length = int(SR * decay * 5)
    tt = np.arange(length) / SR
    env = np.exp(-tt / decay) * (1 - np.exp(-tt / 0.004))
    for _ in range(count):
        start = int(ctx.rng.uniform(0, ctx.n))
        f = midi(float(ctx.rng.choice(notes)))
        wave_ = np.sin(2 * np.pi * f * tt) + bright * np.sin(
            2 * np.pi * 2 * f * tt
        ) * np.exp(-tt / (decay / 3))
        idx = (start + np.arange(length)) % ctx.n
        np.add.at(out, idx, env * wave_ * ctx.rng.uniform(0.5, 1.0))
    return out


def seam_swell(ctx: Ctx, depth=0.25) -> np.ndarray:
    """이음새(0·T) 부근에서 살짝 작아지는 음량 곡선 — MP3 앞뒤 무음이 덜 들린다."""
    return 1 - depth * 0.5 * (1 + np.cos(2 * np.pi * ctx.t / ctx.seconds))


def stereo(left: np.ndarray, right: np.ndarray, gain_db=-11.0) -> np.ndarray:
    st = np.stack([left, right], axis=1)
    st /= np.abs(st).max() + 1e-9
    return st * 10 ** (gain_db / 20)


# --- 곡 ---------------------------------------------------------------------------


def track_river(ctx: Ctx) -> np.ndarray:
    """고요한 강가 — 낮은 물소리 위에 느린 D 장조 화음."""
    water = shaped_noise(ctx, low=60, high=4000, tilt=0.9) * slow_lfo(ctx, 6, 0.35)
    water_r = shaped_noise(ctx, low=60, high=4000, tilt=0.9) * slow_lfo(ctx, 5, 0.35)
    pad = chord_cycle(
        ctx, [[50, 57, 62, 66], [47, 54, 59, 62], [43, 50, 55, 59], [45, 52, 57, 61]]
    )
    drops = plucks(ctx, [74, 76, 78, 81, 83, 86], 14, decay=0.35, bright=0.2)
    swell = seam_swell(ctx)
    return stereo(
        swell * (0.55 * pad + 0.5 * water + 0.18 * drops),
        swell * (0.55 * pad + 0.5 * water_r + 0.14 * drops),
    )


def track_dawn(ctx: Ctx) -> np.ndarray:
    """새벽 기도의 숲 — 바람 소리와 높은 음역의 맑은 화음."""
    wind = shaped_noise(ctx, low=200, high=6000, tilt=1.2) * slow_lfo(ctx, 3, 0.6)
    pad = chord_cycle(
        ctx, [[55, 62, 67, 71], [52, 59, 64, 67], [48, 55, 60, 64], [50, 57, 62, 66]]
    )
    shimmer = chord_cycle(ctx, [[79, 83], [76, 79], [72, 76], [74, 78]]) * slow_lfo(
        ctx, 8, 0.5
    )
    swell = seam_swell(ctx)
    return stereo(
        swell * (0.6 * pad + 0.22 * wind + 0.12 * shimmer),
        swell * (0.6 * pad + 0.2 * wind[::-1] + 0.12 * shimmer),
    )


def track_starlight(ctx: Ctx) -> np.ndarray:
    """말씀 위의 별빛 — 오르골 같은 오음 음계 선율과 따뜻한 저음."""
    pentatonic = [72, 74, 76, 79, 81, 84, 86, 88]
    bell_l = plucks(ctx, pentatonic, 36, decay=1.1, bright=0.35)
    bell_r = plucks(ctx, pentatonic, 36, decay=1.1, bright=0.35)
    pad = chord_cycle(ctx, [[48, 55, 64], [45, 52, 60], [41, 48, 57], [43, 50, 59]])
    swell = seam_swell(ctx, 0.2)
    return stereo(
        swell * (0.5 * pad + 0.32 * bell_l), swell * (0.5 * pad + 0.32 * bell_r)
    )


def track_field(ctx: Ctx) -> np.ndarray:
    """평화의 들판 — 넓게 퍼지는 따뜻한 화음만. 가장 조용한 곡."""
    pad_l = chord_cycle(
        ctx, [[53, 60, 65, 69], [50, 57, 62, 65], [46, 53, 58, 62], [48, 55, 60, 64]]
    )
    pad_r = chord_cycle(
        ctx, [[53, 60, 65, 69], [50, 57, 62, 65], [46, 53, 58, 62], [48, 55, 60, 64]]
    )
    air = shaped_noise(ctx, low=400, high=8000, tilt=1.5) * 0.08
    swell = seam_swell(ctx, 0.2) * slow_lfo(ctx, 4, 0.15)
    return stereo(swell * (pad_l + air), swell * (pad_r + air), gain_db=-12.0)


# --- 그림 -------------------------------------------------------------------------


def lerp(c1, c2, x):
    return tuple(int(a + (b - a) * x) for a, b in zip(c1, c2, strict=True))


def painting(
    seed: int, sky_top, sky_bottom, layers, *, sun=None, water=None, stars=0, size=512
) -> Image.Image:
    """수채화 느낌의 풍경 — 하늘 그라데이션, 겹치는 언덕, 번짐. 외부 그림 없이 수식으로만 그린다."""
    rng = np.random.default_rng(seed)
    y = np.linspace(0, 1, size)[:, None]
    img = np.zeros((size, size, 3))
    for c in range(3):
        img[..., c] = sky_top[c] + (sky_bottom[c] - sky_top[c]) * y
    xs = np.linspace(0, 1, size)
    if sun:
        cx, cy, r, color = sun
        yy, xx = np.mgrid[0:size, 0:size] / size
        glow = np.exp(-(((xx - cx) ** 2 + (yy - cy) ** 2) / (r**2)))
        for c in range(3):
            img[..., c] = img[..., c] * (1 - glow) + color[c] * glow
    for i in range(stars):
        sx, sy = rng.integers(0, size, 2)
        if sy < size * 0.55:
            img[max(0, sy - 1) : sy + 2, max(0, sx - 1) : sx + 2] = (250, 246, 230)
    for base, amp, color in layers:
        phase = rng.uniform(0, 6, 3)
        ridge = base + amp * (
            0.6 * np.sin(xs * 2.1 * np.pi + phase[0])
            + 0.3 * np.sin(xs * 5.3 * np.pi + phase[1])
            + 0.1 * np.sin(xs * 13 * np.pi + phase[2])
        )
        mask = y >= ridge[None, :]
        for c in range(3):
            img[..., c] = np.where(mask, color[c], img[..., c])
    if water:
        top, color = water
        rows = slice(int(size * top), size)
        shimmer = 0.94 + 0.06 * np.sin(np.linspace(0, 90, size))[:, None]
        for c in range(3):
            img[rows, :, c] = (0.55 * img[rows, :, c] + 0.45 * color[c]) * shimmer[
                : size - int(size * top)
            ]
    paper = rng.normal(0, 6, (size, size, 1))
    img = np.clip(img + paper, 0, 255).astype(np.uint8)
    return Image.fromarray(img).filter(ImageFilter.GaussianBlur(2.2))


TRACKS = [
    {
        "slug": "quiet-river",
        "title": "고요한 강가",
        "description": "낮게 흐르는 물소리 위로 느린 화음이 이어져요",
        "render": track_river,
        "image": lambda: painting(
            11,
            (238, 196, 160),
            (120, 132, 168),
            [(0.48, 0.05, (70, 84, 112)), (0.58, 0.04, (46, 62, 92))],
            sun=(0.7, 0.42, 0.18, (250, 214, 170)),
            water=(0.66, (64, 92, 140)),
        ),
    },
    {
        "slug": "dawn-forest",
        "title": "새벽 기도의 숲",
        "description": "새벽 바람과 맑은 화음 — 마음을 고요히 여는 시간",
        "render": track_dawn,
        "image": lambda: painting(
            23,
            (196, 214, 226),
            (244, 226, 200),
            [
                (0.55, 0.06, (128, 150, 120)),
                (0.66, 0.05, (92, 118, 90)),
                (0.78, 0.04, (64, 90, 66)),
            ],
            sun=(0.3, 0.58, 0.22, (252, 236, 206)),
        ),
    },
    {
        "slug": "starlight",
        "title": "말씀 위의 별빛",
        "description": "오르골처럼 맑은 소리가 별처럼 떨어져요",
        "render": track_starlight,
        "image": lambda: painting(
            37,
            (30, 38, 74),
            (92, 86, 128),
            [(0.7, 0.04, (42, 44, 72)), (0.8, 0.03, (28, 30, 52))],
            sun=(0.75, 0.2, 0.08, (240, 232, 200)),
            stars=90,
        ),
    },
    {
        "slug": "peaceful-field",
        "title": "평화의 들판",
        "description": "넓게 퍼지는 따뜻한 화음 — 가장 잔잔한 곡",
        "render": track_field,
        "image": lambda: painting(
            41,
            (170, 204, 232),
            (236, 240, 230),
            [(0.6, 0.03, (164, 196, 120)), (0.7, 0.025, (132, 176, 96))],
            sun=(0.2, 0.25, 0.15, (255, 252, 236)),
        ),
    },
]


def write_wav(path: Path, data: np.ndarray) -> None:
    pcm = (np.clip(data, -1, 1) * 32767).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--out", type=Path, default=OUT_DIR)
    parser.add_argument("--seconds", type=float, default=48.0)
    parser.add_argument("--bitrate", default="96k")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    for i, spec in enumerate(TRACKS):
        ctx = Ctx(seconds=args.seconds, rng=np.random.default_rng(1000 + i))
        audio = spec["render"](ctx)
        mp3 = args.out / f"{spec['slug']}.mp3"
        with tempfile.TemporaryDirectory() as tmp:
            wav = Path(tmp) / "x.wav"
            write_wav(wav, audio)
            subprocess.run(
                [
                    "ffmpeg",
                    "-y",
                    "-loglevel",
                    "error",
                    "-i",
                    str(wav),
                    "-codec:a",
                    "libmp3lame",
                    "-b:a",
                    args.bitrate,
                    "-metadata",
                    f"title={spec['title']}",
                    "-metadata",
                    "copyright=CC0 1.0",
                    str(mp3),
                ],
                check=True,
            )
        spec["image"]().save(args.out / f"{spec['slug']}.jpg", "JPEG", quality=86)
        print(f"{spec['slug']}: {mp3.stat().st_size // 1024}KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
