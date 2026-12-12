# 훈독 배경음 프로토타입 자산

`scripts/generate_hoondok_bgm_prototype.py`가 외부 음원·샘플·그림 없이 사인파, 필터를 거친 잡음, 수식만으로 만든 파일이다.
누구의 저작물도 쓰지 않았으며 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)으로 둔다. 운영에서도 그대로 쓸 수 있다.
다만 시연용 품질이므로, 정식 음원은 관리자 화면(배경음)에서 권리가 확인된 파일로 바꾼다.

| 파일 | 제목 | 성격 |
| --- | --- | --- |
| `quiet-river.*` | 고요한 강가 | 물소리 + 느린 화음 |
| `dawn-forest.*` | 새벽 기도의 숲 | 바람 + 맑은 화음 |
| `starlight.*` | 말씀 위의 별빛 | 오르골 같은 오음 음계 |
| `peaceful-field.*` | 평화의 들판 | 따뜻한 화음만(가장 잔잔함) |

각 음원은 48초 길이이며 반복 재생할 때 이음새가 덜 들리도록 만들었다. 다시 만들려면 `uv run python scripts/generate_hoondok_bgm_prototype.py`를 실행한다. ffmpeg가 필요하다.
로컬 DB와 미디어 폴더에 넣으려면 `uv run python scripts/seed_hoondok_bgm.py --execute`를 실행한다.
