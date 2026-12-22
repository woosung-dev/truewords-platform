# 훈독 배경음 프로토타입 자산

`scripts/generate_hoondok_bgm_prototype.py`가 외부 음원·샘플·그림 없이 사인파, 필터를 거친 잡음, 수식만으로 만든 파일이다.
누구의 저작물도 쓰지 않았으며 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)으로 둔다.
로컬·시연 전용이다. 합성음이라 "기계음처럼 들린다"는 피드백이 있었으므로 운영에는 올리지 않는다. 정식 음원은 관리자 화면(배경음)에서 권리가 확인된 파일로 바꾼다.

| 파일 | 제목 | 성격 |
| --- | --- | --- |
| `quiet-river.*` | 고요한 강가 | 물소리 + 느린 화음 |
| `dawn-forest.*` | 새벽 기도의 숲 | 바람 + 맑은 화음 |
| `starlight.*` | 말씀 위의 별빛 | 오르골 같은 오음 음계 |
| `peaceful-field.*` | 평화의 들판 | 따뜻한 화음만(가장 잔잔함) |

각 음원은 48초 길이이며 반복 재생할 때 이음새가 덜 들리도록 만들었다. 다시 만들려면 `uv run python scripts/generate_hoondok_bgm_prototype.py`를 실행한다. ffmpeg가 필요하다.
로컬 DB와 미디어 폴더에 넣으려면 `uv run python scripts/seed_hoondok_bgm.py --execute`를 실행한다.

## 운영 음원 기준과 권리 기록

운영 음원은 저장소에 두지 않는다. 관리자 화면에 올리기 전에 원본 페이지에서 라이선스를 확인하고 아래 표에 남긴다.

- 목소리(가사·허밍·합창·내레이션)가 없고, 느리며, 갑자기 커지는 곳이 없는 3분 이상의 연주나 자연음을 쓴다.
- 음량은 -25 LUFS 안팎으로 맞춘다. iOS Safari는 앱에서 음량을 낮출 수 없어 파일의 음량이 그대로 들린다.
- 비영리(NC)·변경 금지(ND) 조건의 음원은 쓰지 않는다. CC BY 음원은 곡 설명에 제목·저작자·라이선스와 편집 사실을 적는다.

아래는 교체 후보다. 들어 보고 고른 뒤 운영에 올리면 상태를 고친다.

| 앱 제목(안) | 원곡·저작자 | 라이선스 | 원본 | 확인일 | 상태 |
| --- | --- | --- | --- | --- | --- |
| 말씀 곁의 피아노 | Sleep (Piano Only) — Scott Buckley | CC BY 4.0 | <https://www.scottbuckley.com.au/library/sleep/> | 2026-12-22 | 후보 |
| 새벽 숲과 시냇물 | 새소리 — SamsterBirdies, 시냇물 — BurghRecords | CC0 1.0 | <https://freesound.org/people/SamsterBirdies/sounds/578523/>, <https://freesound.org/people/BurghRecords/sounds/446019/> | 2026-12-22 | 후보 |
| 맑은 아침 | 바흐 골드베르크 변주곡 아리아 — Kimiko Ishizaka 연주 | CC0 1.0 | <https://commons.wikimedia.org/wiki/Category:Open_Goldberg_Variations> | 2026-12-22 | 후보 |
| 깊은 정성 | Solace — Scott Buckley | CC BY 4.0 | <https://www.scottbuckley.com.au/library/solace/> | 2026-12-22 | 후보 |
